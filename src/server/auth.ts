import "server-only";
import { cookies, headers } from "next/headers";
import { redirect } from "next/navigation";
import { createHash, randomBytes } from "node:crypto";
import { hashPassword, verifyPassword } from "./password";
import { and, eq, gt } from "drizzle-orm";
import { db, schema } from "@/server/db";
import { permissionsFor, type Permission } from "@/lib/permissions";
import { audit, ForbiddenError, type Ctx } from "@/server/services/core";

const COOKIE = "klas_session";
const SESSION_DAYS = 14;
const MAX_FAILED = 5;
const LOCK_MINUTES = 15;

export { hashPassword, verifyPassword };

const sha256 = (s: string) => createHash("sha256").update(s).digest("hex");

// ── Simple in-memory rate limiter (per IP) for auth endpoints ──
const buckets = new Map<string, { count: number; reset: number }>();
export function rateLimit(key: string, limit = 10, windowMs = 60_000): boolean {
  const now = Date.now();
  const b = buckets.get(key);
  if (!b || b.reset < now) {
    buckets.set(key, { count: 1, reset: now + windowMs });
    return true;
  }
  b.count++;
  return b.count <= limit;
}

async function clientIp() {
  const h = await headers();
  return h.get("x-forwarded-for")?.split(",")[0]?.trim() ?? h.get("x-real-ip") ?? "local";
}

export async function login(email: string, password: string): Promise<{ ok: true } | { ok: false; error: string }> {
  const ip = await clientIp();
  if (!rateLimit(`login:${ip}`, 20)) return { ok: false, error: "Too many attempts. Please wait a minute and try again." };
  const user = db.select().from(schema.users).where(eq(schema.users.email, email.trim().toLowerCase())).get();
  const generic = { ok: false as const, error: "Incorrect email or password." };
  if (!user) {
    verifyPassword(password, hashPassword("timing-equaliser"));
    return generic;
  }
  if (user.lockedUntil && Date.parse(user.lockedUntil) > Date.now()) {
    return { ok: false, error: `This account is temporarily locked after repeated failed sign-ins. Try again in ${LOCK_MINUTES} minutes.` };
  }
  const membership = db.select().from(schema.memberships)
    .where(and(eq(schema.memberships.userId, user.id), eq(schema.memberships.status, "active"))).get();
  if (!verifyPassword(password, user.passwordHash)) {
    const failed = user.failedLogins + 1;
    db.update(schema.users)
      .set({ failedLogins: failed, lockedUntil: failed >= MAX_FAILED ? new Date(Date.now() + LOCK_MINUTES * 60_000).toISOString() : null })
      .where(eq(schema.users.id, user.id))
      .run();
    if (membership) {
      audit(db, { schoolId: membership.schoolId, userId: user.id, userName: user.name, ip },
        { action: "auth.login_failed", entityType: "user", entityId: user.id, summary: `Failed sign-in attempt for ${user.email}` });
    }
    return generic;
  }
  await startSession(user.id, membership?.schoolId ?? null);
  db.update(schema.users).set({ failedLogins: 0, lockedUntil: null, lastLoginAt: new Date().toISOString() }).where(eq(schema.users.id, user.id)).run();
  if (membership) {
    audit(db, { schoolId: membership.schoolId, userId: user.id, userName: user.name, ip },
      { action: "auth.login", entityType: "user", entityId: user.id, summary: `${user.name} signed in` });
  }
  return { ok: true };
}

export async function startSession(userId: string, schoolId: string | null) {
  const token = randomBytes(32).toString("base64url");
  const h = await headers();
  db.insert(schema.authSessions)
    .values({
      id: sha256(token),
      userId,
      activeSchoolId: schoolId,
      expiresAt: new Date(Date.now() + SESSION_DAYS * 86_400_000).toISOString(),
      userAgent: h.get("user-agent")?.slice(0, 200) ?? null,
      ip: await clientIp(),
    })
    .run();
  (await cookies()).set(COOKIE, token, {
    httpOnly: true,
    sameSite: "lax",
    secure: process.env.NODE_ENV === "production" && process.env.KLAS_INSECURE_COOKIES !== "1",
    path: "/",
    maxAge: SESSION_DAYS * 86400,
  });
}

export async function logout() {
  const jar = await cookies();
  const token = jar.get(COOKIE)?.value;
  if (token) {
    db.update(schema.authSessions)
      .set({ expiresAt: new Date(0).toISOString() })
      .where(eq(schema.authSessions.id, sha256(token)))
      .run();
  }
  jar.set(COOKIE, "", { path: "/", maxAge: 0 });
}

async function currentSession() {
  const token = (await cookies()).get(COOKIE)?.value;
  if (!token) return null;
  return (
    db.select().from(schema.authSessions)
      .where(and(eq(schema.authSessions.id, sha256(token)), gt(schema.authSessions.expiresAt, new Date().toISOString())))
      .get() ?? null
  );
}

export async function switchSchool(schoolId: string) {
  const session = await currentSession();
  if (!session) redirect("/login");
  const m = db.select().from(schema.memberships)
    .where(and(eq(schema.memberships.userId, session.userId), eq(schema.memberships.schoolId, schoolId), eq(schema.memberships.status, "active")))
    .get();
  if (!m) throw new ForbiddenError("school.switch");
  db.update(schema.authSessions).set({ activeSchoolId: schoolId }).where(eq(schema.authSessions.id, session.id)).run();
}

/**
 * Resolve the request's actor. Permissions are re-read from the database on every request, so a
 * permission removed mid-session is enforced on the very next protected call.
 */
export async function getCtx(): Promise<Ctx | null> {
  const session = await currentSession();
  if (!session) return null;
  const user = db.select().from(schema.users).where(eq(schema.users.id, session.userId)).get();
  if (!user) return null;
  let membership = session.activeSchoolId
    ? db.select().from(schema.memberships)
        .where(and(eq(schema.memberships.userId, user.id), eq(schema.memberships.schoolId, session.activeSchoolId), eq(schema.memberships.status, "active")))
        .get()
    : undefined;
  if (!membership) {
    membership = db.select().from(schema.memberships)
      .where(and(eq(schema.memberships.userId, user.id), eq(schema.memberships.status, "active"))).get();
    if (!membership) return null;
    db.update(schema.authSessions).set({ activeSchoolId: membership.schoolId }).where(eq(schema.authSessions.id, session.id)).run();
  }
  return {
    userId: user.id,
    userName: user.name,
    email: user.email,
    schoolId: membership.schoolId,
    roles: membership.roles,
    permissions: permissionsFor(membership.roles),
    assignedClassIds: membership.assignedClassIds ?? [],
    ip: session.ip,
  };
}

export async function hasSession() {
  return (await currentSession()) !== null;
}

/** For pages: redirect to sign-in when anonymous; show the 403 page when lacking permission. */
export async function requireCtx(permission?: Permission): Promise<Ctx> {
  const ctx = await getCtx();
  if (!ctx) redirect("/login");
  if (permission && !ctx.permissions.has(permission)) redirect(`/forbidden?p=${encodeURIComponent(permission)}`);
  return ctx;
}

/** For server actions: throw instead of redirecting so the caller gets a structured error. */
export async function actionCtx(permission?: Permission): Promise<Ctx> {
  const ctx = await getCtx();
  if (!ctx) throw new ForbiddenError("session");
  if (permission && !ctx.permissions.has(permission)) throw new ForbiddenError(permission);
  return ctx;
}

export function userSchools(userId: string) {
  const ms = db.select().from(schema.memberships)
    .where(and(eq(schema.memberships.userId, userId), eq(schema.memberships.status, "active"))).all();
  const out: { id: string; name: string; shortName: string; roles: string[] }[] = [];
  for (const m of ms) {
    const s = db.select().from(schema.schools).where(eq(schema.schools.id, m.schoolId)).get();
    if (s) out.push({ id: s.id, name: s.name, shortName: s.shortName, roles: m.roles });
  }
  return out;
}

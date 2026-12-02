import { db, schema, type DB } from "@/server/db";
import { eq } from "drizzle-orm";
import { newId } from "@/lib/ids";
import { nowIso } from "@/lib/dates";
import { PERMISSIONS, type Permission } from "@/lib/permissions";
import type { Role } from "@/server/db/schema";

export type Tx = Parameters<Parameters<DB["transaction"]>[0]>[0] | DB;

/** The authenticated, tenant-scoped actor every service call runs as. */
export type Ctx = {
  userId: string;
  userName: string;
  email: string;
  schoolId: string;
  roles: Role[];
  permissions: Set<Permission>;
  assignedClassIds: string[];
  ip?: string | null;
};

export class DomainError extends Error {
  constructor(message: string, public code: string = "invalid") {
    super(message);
    this.name = "DomainError";
  }
}

export class ForbiddenError extends DomainError {
  constructor(permission: string) {
    super(`You don't have permission to do this (${permission}).`, "forbidden");
    this.name = "ForbiddenError";
  }
}

export function assertCan(ctx: Ctx, permission: Permission) {
  if (!ctx.permissions.has(permission)) throw new ForbiddenError(permission);
}

export function can(ctx: Ctx, permission: Permission) {
  return ctx.permissions.has(permission);
}

export function audit(
  tx: Tx,
  ctx: Pick<Ctx, "schoolId" | "userId" | "userName"> & { ip?: string | null },
  e: { action: string; entityType: string; entityId?: string | null; summary: string; before?: unknown; after?: unknown; at?: string },
) {
  tx.insert(schema.auditEvents)
    .values({
      id: newId(),
      schoolId: ctx.schoolId,
      actorId: ctx.userId,
      actorName: ctx.userName,
      action: e.action,
      entityType: e.entityType,
      entityId: e.entityId ?? null,
      summary: e.summary,
      before: (e.before ?? null) as never,
      after: (e.after ?? null) as never,
      ip: ctx.ip ?? null,
      createdAt: e.at ?? nowIso(),
    })
    .run();
}

export function timeline(
  tx: Tx,
  ctx: Pick<Ctx, "schoolId" | "userName">,
  e: { studentId: string; type: string; title: string; detail?: string; refType?: string; refId?: string; at?: string },
) {
  tx.insert(schema.studentTimeline)
    .values({
      id: newId(),
      schoolId: ctx.schoolId,
      studentId: e.studentId,
      type: e.type,
      title: e.title,
      detail: e.detail ?? null,
      refType: e.refType ?? null,
      refId: e.refId ?? null,
      actorName: ctx.userName,
      occurredAt: e.at ?? nowIso(),
    })
    .run();
}

export function getSchool(schoolId: string, tx: Tx = db) {
  const s = tx.select().from(schema.schools).where(eq(schema.schools.id, schoolId)).get();
  if (!s) throw new DomainError("School not found", "not_found");
  return s;
}

/** Atomically take the next number from a school counter (must be called inside a transaction). */
export function nextNumber(
  tx: Tx,
  schoolId: string,
  counter: "nextReceiptNo" | "nextInvoiceNo" | "nextExpenseNo" | "nextAdjustmentNo" | "nextAdmissionNo",
): number {
  const s = getSchool(schoolId, tx);
  const n = s[counter];
  tx.update(schema.schools).set({ [counter]: n + 1 }).where(eq(schema.schools.id, schoolId)).run();
  return n;
}

export function notify(
  tx: Tx,
  schoolId: string,
  n: { roles: Role[]; type: string; title: string; body?: string; link?: string; severity?: "info" | "success" | "warning" | "critical"; dedupeKey?: string },
) {
  tx.insert(schema.notifications)
    .values({
      id: newId(),
      schoolId,
      roles: n.roles,
      type: n.type,
      severity: n.severity ?? "info",
      title: n.title,
      body: n.body ?? null,
      link: n.link ?? null,
      dedupeKey: n.dedupeKey ?? null,
    })
    .onConflictDoNothing()
    .run();
}

/** System actor used by background jobs, webhooks and seeders. */
export function systemCtx(schoolId: string, name = "Klas System"): Ctx {
  return {
    userId: "system",
    userName: name,
    email: "system@klas.local",
    schoolId,
    roles: ["proprietor"],
    permissions: new Set(Object.keys(PERMISSIONS) as Permission[]),
    assignedClassIds: [],
  };
}

/** Search, notifications, settings, academic setup, users & roles, audit log, saved views. */
import { and, desc, eq, gte, like, lte, or, sql } from "drizzle-orm";
import { db, schema } from "@/server/db";
import { newId } from "@/lib/ids";
import { naira } from "@/lib/money";
import { fullName } from "@/lib/utils";
import type { Role, SchoolSettings } from "@/server/db/schema";
import { assertCan, audit, can, DomainError, getSchool, type Ctx } from "./core";
import { classMap, className } from "./academic";

// ─────────────────────────── Global search ───────────────────────────

export type SearchHit = { type: "student" | "household" | "guardian" | "receipt" | "invoice" | "staff" | "expense"; id: string; title: string; subtitle: string; href: string };

export function globalSearch(ctx: Ctx, q: string): SearchHit[] {
  const term = q.trim().toLowerCase();
  if (term.length < 2) return [];
  const pat = `%${term}%`;
  const hits: SearchHit[] = [];
  const classes = classMap(ctx.schoolId);
  if (can(ctx, "students.view")) {
    const scope = ctx.roles.length === 1 && ctx.roles[0] === "teacher" ? new Set(ctx.assignedClassIds) : null;
    db.select().from(schema.students)
      .where(and(eq(schema.students.schoolId, ctx.schoolId), or(sql`lower(${schema.students.firstName} || ' ' || ${schema.students.lastName}) like ${pat}`, sql`lower(${schema.students.admissionNo}) like ${pat}`)))
      .limit(8).all()
      .filter((s) => !scope || (s.classId && scope.has(s.classId)))
      .forEach((s) => hits.push({ type: "student", id: s.id, title: fullName(s), subtitle: `${s.admissionNo} · ${s.classId ? classes.get(s.classId)?.name : s.status}`, href: `/students/${s.id}` }));
    if (!scope) {
      db.select().from(schema.households).where(and(eq(schema.households.schoolId, ctx.schoolId), or(sql`lower(${schema.households.name}) like ${pat}`, sql`lower(${schema.households.code}) like ${pat}`))).limit(5).all()
        .forEach((h) => hits.push({ type: "household", id: h.id, title: h.name, subtitle: h.code, href: `/households/${h.id}` }));
      db.select().from(schema.guardians).where(and(eq(schema.guardians.schoolId, ctx.schoolId), or(sql`lower(${schema.guardians.firstName} || ' ' || ${schema.guardians.lastName}) like ${pat}`, can(ctx, "students.view_contacts") ? like(schema.guardians.phone, `%${term.replace(/^0/, "")}%`) : sql`0`))).limit(5).all()
        .forEach((g) => hits.push({ type: "guardian", id: g.id, title: `${g.firstName} ${g.lastName}`, subtitle: `${g.relationship} · parent`, href: `/households/${g.householdId}` }));
    }
  }
  if (can(ctx, "payments.view")) {
    db.select().from(schema.payments).where(and(eq(schema.payments.schoolId, ctx.schoolId), or(sql`lower(${schema.payments.receiptNo}) like ${pat}`, sql`lower(coalesce(${schema.payments.reference},'')) like ${pat}`))).limit(5).all()
      .forEach((p) => hits.push({ type: "receipt", id: p.id, title: p.receiptNo, subtitle: `${naira(p.amountKobo)} · ${p.reference ?? p.method}`, href: `/payments/${p.id}` }));
  }
  if (can(ctx, "fees.view")) {
    db.select().from(schema.invoices).where(and(eq(schema.invoices.schoolId, ctx.schoolId), sql`lower(coalesce(${schema.invoices.number},'')) like ${pat}`)).limit(5).all()
      .forEach((i) => hits.push({ type: "invoice", id: i.id, title: i.number ?? "Draft", subtitle: `${naira(i.totalKobo)} · ${i.status}`, href: `/invoices/${i.id}` }));
  }
  if (can(ctx, "staff.view")) {
    db.select().from(schema.staff).where(and(eq(schema.staff.schoolId, ctx.schoolId), or(sql`lower(${schema.staff.firstName} || ' ' || ${schema.staff.lastName}) like ${pat}`, sql`lower(${schema.staff.employeeId}) like ${pat}`))).limit(5).all()
      .forEach((s) => hits.push({ type: "staff", id: s.id, title: `${s.firstName} ${s.lastName}`, subtitle: `${s.jobTitle} · ${s.employeeId}`, href: `/staff/${s.id}` }));
  }
  if (can(ctx, "expenses.view")) {
    db.select().from(schema.expenses).where(and(eq(schema.expenses.schoolId, ctx.schoolId), or(sql`lower(${schema.expenses.number}) like ${pat}`, sql`lower(${schema.expenses.payee}) like ${pat}`))).limit(4).all()
      .forEach((e) => hits.push({ type: "expense", id: e.id, title: `${e.number} · ${e.payee}`, subtitle: naira(e.amountKobo), href: `/expenses?q=${e.number}` }));
  }
  return hits.slice(0, 24);
}

// ─────────────────────────── Notifications ───────────────────────────

export function listNotifications(ctx: Ctx, limit = 30) {
  const rows = db.select().from(schema.notifications).where(eq(schema.notifications.schoolId, ctx.schoolId)).orderBy(desc(schema.notifications.createdAt)).limit(200).all();
  return rows.filter((n) => n.roles.some((r) => ctx.roles.includes(r))).slice(0, limit).map((n) => ({ ...n, read: n.readBy.includes(ctx.userId) }));
}

export function markNotificationsRead(ctx: Ctx, ids?: string[]) {
  const rows = listNotifications(ctx, 200).filter((n) => !n.read && (!ids || ids.includes(n.id)));
  db.transaction((tx) => {
    for (const n of rows) tx.update(schema.notifications).set({ readBy: [...n.readBy, ctx.userId] }).where(eq(schema.notifications.id, n.id)).run();
  });
}

// ─────────────────────────── School settings ───────────────────────────

export function updateSchoolProfile(ctx: Ctx, patch: Partial<Pick<typeof schema.schools.$inferInsert, "name" | "shortName" | "motto" | "address" | "city" | "state" | "phone" | "email" | "website" | "bankName" | "bankAccountName" | "bankAccountNumber" | "receiptFooter" | "receiptPrefix" | "invoicePrefix" | "admissionPrefix" | "brandColor">>) {
  assertCan(ctx, "settings.manage");
  const before = getSchool(ctx.schoolId);
  db.update(schema.schools).set(patch).where(eq(schema.schools.id, ctx.schoolId)).run();
  audit(db, ctx, { action: "settings.profile_updated", entityType: "school", entityId: ctx.schoolId, summary: "Updated school profile", before, after: patch });
}

export function updateSchoolSettings(ctx: Ctx, patch: Partial<SchoolSettings>) {
  assertCan(ctx, "settings.manage");
  const s = getSchool(ctx.schoolId);
  const next = { ...s.settings, ...patch };
  db.update(schema.schools).set({ settings: next }).where(eq(schema.schools.id, ctx.schoolId)).run();
  audit(db, ctx, { action: "settings.updated", entityType: "school", entityId: ctx.schoolId, summary: `Updated settings: ${Object.keys(patch).join(", ")}`, before: s.settings, after: next });
}

// ─────────────────────────── Academic setup ───────────────────────────

export function saveTerm(ctx: Ctx, input: { sessionId: string; number: number; name: string; startDate: string; endDate: string; feeDueDate: string }, termId?: string) {
  assertCan(ctx, "settings.manage");
  if (input.endDate <= input.startDate) throw new DomainError("Term must end after it starts.");
  if (termId) {
    const t = db.select().from(schema.terms).where(and(eq(schema.terms.id, termId), eq(schema.terms.schoolId, ctx.schoolId))).get();
    if (!t) throw new DomainError("Term not found", "not_found");
    if (t.status === "closed" || t.status === "archived") throw new DomainError("A closed term can't be edited.");
    db.update(schema.terms).set(input).where(eq(schema.terms.id, termId)).run();
    audit(db, ctx, { action: "term.updated", entityType: "term", entityId: termId, summary: `Updated ${input.name}`, before: t, after: input });
    return termId;
  }
  const id = newId();
  db.insert(schema.terms).values({ id, schoolId: ctx.schoolId, ...input, status: "upcoming" }).run();
  audit(db, ctx, { action: "term.created", entityType: "term", entityId: id, summary: `Created ${input.name}` });
  return id;
}

export function createSession(ctx: Ctx, input: { name: string; startDate: string; endDate: string; terms: { name: string; startDate: string; endDate: string; feeDueDate: string }[] }) {
  assertCan(ctx, "settings.manage");
  const id = newId();
  db.transaction((tx) => {
    tx.insert(schema.academicSessions).values({ id, schoolId: ctx.schoolId, name: input.name, startDate: input.startDate, endDate: input.endDate, status: "draft" }).run();
    input.terms.forEach((t, i) => tx.insert(schema.terms).values({ id: newId(), schoolId: ctx.schoolId, sessionId: id, number: i + 1, ...t, status: "upcoming" }).run());
    audit(tx, ctx, { action: "session.created", entityType: "academic_session", entityId: id, summary: `Created session ${input.name} with ${input.terms.length} terms` });
  });
  return id;
}

export function saveClass(ctx: Ctx, input: { levelId: string; arm: string; teacherName?: string; capacity?: number }, classId?: string) {
  assertCan(ctx, "settings.manage");
  const level = db.select().from(schema.classLevels).where(and(eq(schema.classLevels.id, input.levelId), eq(schema.classLevels.schoolId, ctx.schoolId))).get();
  if (!level) throw new DomainError("Level not found");
  const armCount = db.select().from(schema.classes).where(eq(schema.classes.levelId, level.id)).all().filter((c) => c.id !== classId).length + 1;
  const name = className(level.name, input.arm, armCount);
  if (classId) {
    db.update(schema.classes).set({ ...input, name }).where(and(eq(schema.classes.id, classId), eq(schema.classes.schoolId, ctx.schoolId))).run();
  } else {
    classId = newId();
    db.insert(schema.classes).values({ id: classId, schoolId: ctx.schoolId, ...input, name }).run();
  }
  audit(db, ctx, { action: "class.saved", entityType: "class", entityId: classId, summary: `Saved class ${name}` });
  return classId;
}

export function setPromotion(ctx: Ctx, levelId: string, nextLevelId: string | null) {
  assertCan(ctx, "settings.manage");
  db.update(schema.classLevels).set({ nextLevelId, isFinal: nextLevelId === null }).where(and(eq(schema.classLevels.id, levelId), eq(schema.classLevels.schoolId, ctx.schoolId))).run();
  audit(db, ctx, { action: "promotion.mapped", entityType: "class_level", entityId: levelId, summary: `Promotion mapping updated` });
}

// ─────────────────────────── Users & roles ───────────────────────────

export function listMembers(ctx: Ctx) {
  assertCan(ctx, "users.manage");
  return db.select({ m: schema.memberships, u: schema.users }).from(schema.memberships)
    .innerJoin(schema.users, eq(schema.users.id, schema.memberships.userId))
    .where(eq(schema.memberships.schoolId, ctx.schoolId)).all();
}

export function updateMemberRoles(ctx: Ctx, membershipId: string, roles: Role[], assignedClassIds: string[], status: "active" | "suspended") {
  assertCan(ctx, "users.manage");
  if (!roles.length) throw new DomainError("Choose at least one role.");
  const m = db.select().from(schema.memberships).where(and(eq(schema.memberships.id, membershipId), eq(schema.memberships.schoolId, ctx.schoolId))).get();
  if (!m) throw new DomainError("Member not found", "not_found");
  if (m.userId === ctx.userId && !roles.includes("proprietor") && m.roles.includes("proprietor")) throw new DomainError("You can't remove your own proprietor role.");
  db.update(schema.memberships).set({ roles, assignedClassIds, status }).where(eq(schema.memberships.id, membershipId)).run();
  audit(db, ctx, { action: "user.roles_changed", entityType: "membership", entityId: membershipId, summary: `Roles changed to ${roles.join(", ")}${status === "suspended" ? " (suspended)" : ""}`, before: { roles: m.roles, status: m.status }, after: { roles, status } });
}

export function inviteMember(ctx: Ctx, input: { name: string; email: string; roles: Role[]; passwordHash: string; title?: string; assignedClassIds?: string[] }) {
  assertCan(ctx, "users.manage");
  const email = input.email.trim().toLowerCase();
  if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) throw new DomainError("Enter a valid email.");
  return db.transaction((tx) => {
    let user = tx.select().from(schema.users).where(eq(schema.users.email, email)).get();
    if (!user) {
      const id = newId();
      tx.insert(schema.users).values({ id, email, name: input.name, passwordHash: input.passwordHash }).run();
      user = tx.select().from(schema.users).where(eq(schema.users.id, id)).get()!;
    }
    const exists = tx.select().from(schema.memberships).where(and(eq(schema.memberships.userId, user.id), eq(schema.memberships.schoolId, ctx.schoolId))).get();
    if (exists) throw new DomainError("This person is already a member of the school.");
    const mid = newId();
    tx.insert(schema.memberships).values({ id: mid, userId: user.id, schoolId: ctx.schoolId, roles: input.roles, assignedClassIds: input.assignedClassIds ?? [], title: input.title ?? null }).run();
    audit(tx, ctx, { action: "user.invited", entityType: "membership", entityId: mid, summary: `Invited ${input.name} (${email}) as ${input.roles.join(", ")}` });
    return mid;
  });
}

// ─────────────────────────── Audit log & saved views ───────────────────────────

export function listAudit(ctx: Ctx, f: { q?: string; entityType?: string; actor?: string; from?: string; to?: string; limit?: number } = {}) {
  assertCan(ctx, "audit.view");
  const conds = [eq(schema.auditEvents.schoolId, ctx.schoolId)];
  if (f.entityType) conds.push(eq(schema.auditEvents.entityType, f.entityType));
  if (f.actor) conds.push(eq(schema.auditEvents.actorName, f.actor));
  if (f.from) conds.push(gte(schema.auditEvents.createdAt, f.from));
  if (f.to) conds.push(lte(schema.auditEvents.createdAt, f.to + "T23:59:59Z"));
  if (f.q) conds.push(sql`(lower(${schema.auditEvents.summary}) like ${`%${f.q.toLowerCase()}%`} or lower(${schema.auditEvents.action}) like ${`%${f.q.toLowerCase()}%`})`);
  return db.select().from(schema.auditEvents).where(and(...conds)).orderBy(desc(schema.auditEvents.createdAt)).limit(f.limit ?? 300).all();
}

export function listSavedViews(ctx: Ctx, page: string) {
  return db.select().from(schema.savedViews).where(and(eq(schema.savedViews.schoolId, ctx.schoolId), eq(schema.savedViews.userId, ctx.userId), eq(schema.savedViews.page, page))).all();
}

export function saveView(ctx: Ctx, page: string, name: string, query: string) {
  db.insert(schema.savedViews).values({ id: newId(), schoolId: ctx.schoolId, userId: ctx.userId, page, name, query }).run();
}

export function deleteView(ctx: Ctx, id: string) {
  db.delete(schema.savedViews).where(and(eq(schema.savedViews.id, id), eq(schema.savedViews.userId, ctx.userId))).run();
}

export function logExport(ctx: Ctx, report: string, format: string, filters: Record<string, unknown>) {
  audit(db, ctx, { action: "report.exported", entityType: "report", entityId: report, summary: `Exported ${report} as ${format.toUpperCase()}`, after: filters });
}

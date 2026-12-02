import { and, asc, desc, eq, inArray, notInArray, sql } from "drizzle-orm";
import { db, schema } from "@/server/db";
import { newId, seq } from "@/lib/ids";
import { nowIso, today } from "@/lib/dates";
import { normalizeNgPhone, fullName } from "@/lib/utils";
import { naira } from "@/lib/money";
import { assertCan, audit, can, DomainError, getSchool, nextNumber, timeline, type Ctx, type Tx } from "./core";
import { classMap, getActiveTerm } from "./academic";
import { householdUnallocated } from "./billing";
import type { StudentStatus } from "@/server/db/schema";

export type BalanceStatus = "paid" | "part_paid" | "owing" | "credit" | "not_invoiced" | "on_hold" | "disputed";

export type StudentListRow = {
  id: string;
  admissionNo: string;
  name: string;
  firstName: string;
  lastName: string;
  gender: string;
  classId: string | null;
  className: string;
  section: string;
  status: StudentStatus;
  householdId: string;
  householdName: string;
  householdCode: string;
  termBilledKobo: number;
  termPaidKobo: number;
  balanceKobo: number; // all outstanding (incl. arrears)
  arrearsKobo: number; // from earlier terms
  balanceStatus: BalanceStatus;
  services: string[];
  category: string;
};

/** Scope students to what the actor may see (teachers → assigned classes). */
function scopeClassIds(ctx: Ctx): string[] | null {
  if (ctx.roles.length === 1 && ctx.roles[0] === "teacher") return ctx.assignedClassIds;
  return null;
}

export function listStudents(ctx: Ctx, f: { q?: string; classId?: string; status?: string; balance?: string; service?: string; termId?: string } = {}): StudentListRow[] {
  assertCan(ctx, "students.view");
  const term = f.termId ? { id: f.termId } : getActiveTerm(ctx.schoolId);
  const classes = classMap(ctx.schoolId);
  const scope = scopeClassIds(ctx);
  const conds = [eq(schema.students.schoolId, ctx.schoolId)];
  if (scope) conds.push(inArray(schema.students.classId, scope.length ? scope : ["-"]));
  if (f.classId) conds.push(eq(schema.students.classId, f.classId));
  if (f.status && f.status !== "all") conds.push(eq(schema.students.status, f.status as StudentStatus));
  else if (!f.status) conds.push(notInArray(schema.students.status, ["archived", "graduated", "withdrawn", "transferred"]));
  if (f.q) {
    const q = `%${f.q.toLowerCase()}%`;
    conds.push(sql`(lower(${schema.students.firstName} || ' ' || ${schema.students.lastName}) like ${q} or lower(${schema.students.lastName} || ' ' || ${schema.students.firstName}) like ${q} or lower(${schema.students.admissionNo}) like ${q} or lower(${schema.households.name}) like ${q})`);
  }
  const rows = db
    .select({ s: schema.students, hName: schema.households.name, hCode: schema.households.code })
    .from(schema.students)
    .innerJoin(schema.households, eq(schema.households.id, schema.students.householdId))
    .where(and(...conds))
    .orderBy(asc(schema.students.lastName), asc(schema.students.firstName))
    .all();
  const ids = rows.map((r) => r.s.id);
  const showFinance = can(ctx, "fees.view");
  const inv = ids.length && showFinance
    ? db.select({ studentId: schema.invoices.studentId, termId: schema.invoices.termId, total: schema.invoices.totalKobo, paid: schema.invoices.paidKobo, bal: schema.invoices.balanceKobo, status: schema.invoices.status })
        .from(schema.invoices)
        .where(and(eq(schema.invoices.schoolId, ctx.schoolId), notInArray(schema.invoices.status, ["draft", "cancelled"]))).all()
    : [];
  const invBy = new Map<string, typeof inv>();
  for (const i of inv) (invBy.get(i.studentId) ?? invBy.set(i.studentId, []).get(i.studentId)!).push(i);
  const subs = term
    ? db.select({ studentId: schema.serviceSubscriptions.studentId, name: schema.services.name, type: schema.services.type })
        .from(schema.serviceSubscriptions)
        .innerJoin(schema.services, eq(schema.services.id, schema.serviceSubscriptions.serviceId))
        .where(and(eq(schema.serviceSubscriptions.schoolId, ctx.schoolId), eq(schema.serviceSubscriptions.termId, term.id), eq(schema.serviceSubscriptions.status, "active"))).all()
    : [];
  const subsBy = new Map<string, { name: string; type: string }[]>();
  for (const s of subs) (subsBy.get(s.studentId) ?? subsBy.set(s.studentId, []).get(s.studentId)!).push(s);
  const credits = new Map<string, number>();

  let out = rows.map(({ s, hName, hCode }) => {
    const c = s.classId ? classes.get(s.classId) : undefined;
    const list = invBy.get(s.id) ?? [];
    const cur = list.filter((i) => term && i.termId === term.id);
    const billed = cur.reduce((a, i) => a + i.total, 0);
    const paid = cur.reduce((a, i) => a + i.paid, 0);
    const balance = list.reduce((a, i) => a + Math.max(0, i.bal), 0);
    const arrears = list.filter((i) => !term || i.termId !== term.id).reduce((a, i) => a + Math.max(0, i.bal), 0);
    let bs: BalanceStatus;
    if (s.status === "on_hold") bs = "on_hold";
    else if (list.some((i) => i.status === "disputed")) bs = "disputed";
    else if (!cur.length && balance === 0) bs = "not_invoiced";
    else if (balance === 0) {
      if (!credits.has(s.householdId)) credits.set(s.householdId, showFinance ? householdUnallocated(db, ctx.schoolId, s.householdId) : 0);
      bs = credits.get(s.householdId)! > 0 ? "credit" : "paid";
    } else bs = paid > 0 ? "part_paid" : "owing";
    return {
      id: s.id, admissionNo: s.admissionNo, name: fullName(s), firstName: s.firstName, lastName: s.lastName, gender: s.gender,
      classId: s.classId, className: c?.name ?? "Unplaced", section: c?.section ?? "", status: s.status,
      householdId: s.householdId, householdName: hName, householdCode: hCode,
      termBilledKobo: billed, termPaidKobo: paid, balanceKobo: balance, arrearsKobo: arrears, balanceStatus: bs,
      services: (subsBy.get(s.id) ?? []).map((x) => x.name), category: s.category,
    } satisfies StudentListRow;
  });
  if (f.balance === "owing") out = out.filter((r) => r.balanceKobo > 0);
  else if (f.balance === "arrears") out = out.filter((r) => r.arrearsKobo > 0);
  else if (f.balance === "paid") out = out.filter((r) => r.balanceKobo === 0 && r.balanceStatus !== "not_invoiced");
  else if (f.balance === "not_invoiced") out = out.filter((r) => r.balanceStatus === "not_invoiced");
  if (f.service === "bus") out = out.filter((r) => (subsBy.get(r.id) ?? []).some((x) => x.type === "bus"));
  else if (f.service === "any") out = out.filter((r) => r.services.length > 0);
  return out;
}

export function getStudentProfile(ctx: Ctx, studentId: string) {
  assertCan(ctx, "students.view");
  const s = db.select().from(schema.students).where(and(eq(schema.students.id, studentId), eq(schema.students.schoolId, ctx.schoolId))).get();
  if (!s) return null;
  const scope = scopeClassIds(ctx);
  if (scope && (!s.classId || !scope.includes(s.classId))) return null;
  const classes = classMap(ctx.schoolId);
  const hh = db.select().from(schema.households).where(eq(schema.households.id, s.householdId)).get()!;
  const guardians = can(ctx, "students.view_contacts")
    ? db.select().from(schema.guardians).where(eq(schema.guardians.householdId, hh.id)).all()
    : db.select().from(schema.guardians).where(eq(schema.guardians.householdId, hh.id)).all().map((g) => ({ ...g, phone: null, whatsapp: null, email: null }));
  const siblings = db.select().from(schema.students).where(and(eq(schema.students.householdId, hh.id), sql`${schema.students.id} != ${s.id}`)).all();
  const timelineRows = db.select().from(schema.studentTimeline).where(eq(schema.studentTimeline.studentId, s.id)).orderBy(desc(schema.studentTimeline.occurredAt)).limit(60).all();
  const subs = db.select({ sub: schema.serviceSubscriptions, svc: schema.services, term: schema.terms })
    .from(schema.serviceSubscriptions)
    .innerJoin(schema.services, eq(schema.services.id, schema.serviceSubscriptions.serviceId))
    .innerJoin(schema.terms, eq(schema.terms.id, schema.serviceSubscriptions.termId))
    .where(eq(schema.serviceSubscriptions.studentId, s.id)).orderBy(desc(schema.terms.startDate)).all();
  const discounts = db.select({ sd: schema.studentDiscounts, scheme: schema.discountSchemes })
    .from(schema.studentDiscounts)
    .innerJoin(schema.discountSchemes, eq(schema.discountSchemes.id, schema.studentDiscounts.schemeId))
    .where(eq(schema.studentDiscounts.studentId, s.id)).all();
  return {
    student: { ...s, medicalNotes: can(ctx, "students.view_sensitive") ? s.medicalNotes : s.medicalNotes ? "Restricted" : null },
    className: s.classId ? classes.get(s.classId)?.name ?? "—" : "Unplaced",
    household: hh,
    guardians,
    siblings: siblings.map((x) => ({ ...x, className: x.classId ? classes.get(x.classId)?.name ?? "—" : "—" })),
    timeline: timelineRows,
    services: subs,
    discounts,
  };
}

// ─────────────────────────── Duplicate detection ───────────────────────────

const norm = (s: string | null | undefined) => (s ?? "").toLowerCase().replace(/[^a-z]/g, "");

export function findDuplicateStudents(schoolId: string, p: { firstName: string; lastName: string; dateOfBirth?: string | null; admissionNo?: string | null; guardianPhone?: string | null }, tx: Tx = db) {
  const all = tx.select().from(schema.students).where(eq(schema.students.schoolId, schoolId)).all();
  const phone = normalizeNgPhone(p.guardianPhone);
  const phoneHouseholds = phone
    ? new Set(tx.select({ h: schema.guardians.householdId }).from(schema.guardians).where(and(eq(schema.guardians.schoolId, schoolId), eq(schema.guardians.phone, phone))).all().map((r) => r.h))
    : new Set<string>();
  const out: { student: typeof all[number]; reasons: string[]; score: number }[] = [];
  for (const s of all) {
    const reasons: string[] = [];
    let score = 0;
    if (p.admissionNo && s.admissionNo.toLowerCase() === p.admissionNo.toLowerCase()) { reasons.push("Same admission number"); score += 100; }
    const sameName = norm(s.firstName) === norm(p.firstName) && norm(s.lastName) === norm(p.lastName);
    const swapped = norm(s.firstName) === norm(p.lastName) && norm(s.lastName) === norm(p.firstName);
    if (sameName || swapped) { reasons.push(swapped ? "Same names (swapped order)" : "Same name"); score += 40; }
    if (p.dateOfBirth && s.dateOfBirth === p.dateOfBirth && (sameName || swapped || norm(s.lastName) === norm(p.lastName))) { reasons.push("Same date of birth"); score += 30; }
    if (phoneHouseholds.has(s.householdId) && norm(s.firstName) === norm(p.firstName)) { reasons.push("Same guardian phone & first name"); score += 40; }
    if (score >= 40) out.push({ student: s, reasons, score });
  }
  return out.sort((a, b) => b.score - a.score).slice(0, 5);
}

// ─────────────────────────── Mutations ───────────────────────────

export type GuardianInput = {
  title?: string; firstName: string; lastName: string; relationship: string; phone?: string; whatsapp?: string; email?: string;
  occupation?: string; preferredChannel?: "whatsapp" | "sms" | "email"; isBillingContact?: boolean; canPickup?: boolean; isEmergencyContact?: boolean;
};

export function createHousehold(ctx: Ctx, input: { name: string; address?: string; guardians: GuardianInput[] }, tx: Tx = db, at?: string) {
  assertCan(ctx, "students.manage");
  const count = tx.select({ n: sql<number>`count(*)` }).from(schema.households).where(eq(schema.households.schoolId, ctx.schoolId)).get()!.n;
  const id = newId();
  const code = seq("HH", count + 1, 4);
  tx.insert(schema.households).values({ id, schoolId: ctx.schoolId, code, name: input.name, address: input.address ?? null, createdAt: at ?? nowIso() }).run();
  input.guardians.forEach((g, i) => addGuardian(ctx, id, { ...g, isBillingContact: g.isBillingContact ?? i === 0 }, tx));
  audit(tx, ctx, { action: "household.created", entityType: "household", entityId: id, summary: `Created household ${input.name} (${code})`, at });
  return { id, code };
}

export function addGuardian(ctx: Ctx, householdId: string, g: GuardianInput, tx: Tx = db) {
  assertCan(ctx, "students.manage");
  if (g.phone && !normalizeNgPhone(g.phone)) throw new DomainError(`“${g.phone}” isn't a valid Nigerian mobile number.`);
  const id = newId();
  tx.insert(schema.guardians).values({
    id, schoolId: ctx.schoolId, householdId, title: g.title ?? null, firstName: g.firstName.trim(), lastName: g.lastName.trim(),
    relationship: g.relationship || "Parent", phone: normalizeNgPhone(g.phone), whatsapp: normalizeNgPhone(g.whatsapp || g.phone),
    email: g.email?.trim().toLowerCase() || null, occupation: g.occupation ?? null, preferredChannel: g.preferredChannel ?? "whatsapp",
    isBillingContact: !!g.isBillingContact, canPickup: g.canPickup ?? true, isEmergencyContact: !!g.isEmergencyContact,
  }).run();
  return id;
}

export type StudentInput = {
  firstName: string; middleName?: string; lastName: string; preferredName?: string; dateOfBirth?: string; gender?: "female" | "male" | "unspecified";
  admissionDate?: string; classId: string | null; status?: StudentStatus; category?: "regular" | "staff_child" | "scholarship";
  medicalNotes?: string; notes?: string; admissionNo?: string;
};

export function createStudent(ctx: Ctx, householdId: string, input: StudentInput, opts: { allowDuplicate?: boolean; at?: string } = {}, tx: Tx = db) {
  assertCan(ctx, "students.manage");
  if (!input.firstName?.trim() || !input.lastName?.trim()) throw new DomainError("First and last name are required.");
  if (!opts.allowDuplicate) {
    const dups = findDuplicateStudents(ctx.schoolId, input, tx);
    if (dups.length) throw new DomainError(`Possible duplicate of ${fullName(dups[0]!.student)} (${dups[0]!.student.admissionNo}): ${dups[0]!.reasons.join(", ")}.`, "duplicate");
  }
  const school = getSchool(ctx.schoolId, tx);
  const admissionNo = input.admissionNo?.trim() || seq(school.admissionPrefix, nextNumber(tx, ctx.schoolId, "nextAdmissionNo"), 4);
  const id = newId();
  const at = opts.at ?? nowIso();
  tx.insert(schema.students).values({
    id, schoolId: ctx.schoolId, householdId, admissionNo, firstName: input.firstName.trim(), middleName: input.middleName?.trim() || null,
    lastName: input.lastName.trim(), preferredName: input.preferredName?.trim() || null, dateOfBirth: input.dateOfBirth || null,
    gender: input.gender ?? "unspecified", admissionDate: input.admissionDate || today(), classId: input.classId, status: input.status ?? "active",
    category: input.category ?? "regular", medicalNotes: input.medicalNotes?.trim() || null, notes: input.notes?.trim() || null, createdAt: at,
  }).run();
  timeline(tx, ctx, { studentId: id, type: "status", title: input.status === "applicant" ? "Application received" : "Admitted", detail: admissionNo, at });
  audit(tx, ctx, { action: "student.created", entityType: "student", entityId: id, summary: `Admitted ${input.firstName} ${input.lastName} (${admissionNo})`, at });
  return { id, admissionNo };
}

export function updateStudent(ctx: Ctx, studentId: string, patch: Partial<StudentInput>) {
  assertCan(ctx, "students.manage");
  return db.transaction((tx) => {
    const s = tx.select().from(schema.students).where(and(eq(schema.students.id, studentId), eq(schema.students.schoolId, ctx.schoolId))).get();
    if (!s) throw new DomainError("Student not found", "not_found");
    const classes = classMap(ctx.schoolId, tx);
    const set: Partial<typeof schema.students.$inferInsert> = {};
    for (const k of ["firstName", "middleName", "lastName", "preferredName", "dateOfBirth", "gender", "classId", "category", "notes"] as const) {
      if (patch[k] !== undefined) (set as Record<string, unknown>)[k] = patch[k] === "" ? null : patch[k];
    }
    if (patch.medicalNotes !== undefined) {
      assertCan(ctx, "students.view_sensitive");
      set.medicalNotes = patch.medicalNotes || null;
    }
    tx.update(schema.students).set(set).where(eq(schema.students.id, studentId)).run();
    if (patch.classId !== undefined && patch.classId !== s.classId) {
      timeline(tx, ctx, { studentId, type: "class_change", title: `Moved to ${patch.classId ? classes.get(patch.classId)?.name : "Unplaced"}`, detail: `From ${s.classId ? classes.get(s.classId)?.name : "Unplaced"}` });
    }
    audit(tx, ctx, { action: "student.updated", entityType: "student", entityId: studentId, summary: `Updated ${fullName(s)}`, before: s, after: set });
  });
}

export function changeStudentStatus(ctx: Ctx, studentId: string, status: StudentStatus, reason: string, at?: string, tx0?: Tx) {
  assertCan(ctx, "students.manage");
  const run = (tx: Tx) => {
    const s = tx.select().from(schema.students).where(and(eq(schema.students.id, studentId), eq(schema.students.schoolId, ctx.schoolId))).get();
    if (!s) throw new DomainError("Student not found", "not_found");
    const exiting = ["withdrawn", "transferred", "graduated", "archived"].includes(status);
    tx.update(schema.students).set({ status, exitDate: exiting ? (at?.slice(0, 10) ?? today()) : null, exitReason: exiting ? reason : null }).where(eq(schema.students.id, studentId)).run();
    if (exiting) {
      tx.update(schema.serviceSubscriptions).set({ status: "ended", endDate: at?.slice(0, 10) ?? today() })
        .where(and(eq(schema.serviceSubscriptions.studentId, studentId), eq(schema.serviceSubscriptions.status, "active"))).run();
    }
    timeline(tx, ctx, { studentId, type: "status", title: `Status: ${status.replace("_", " ")}`, detail: reason, at });
    audit(tx, ctx, { action: "student.status_changed", entityType: "student", entityId: studentId, summary: `${fullName(s)}: ${s.status} → ${status}${reason ? ` (${reason})` : ""}`, before: { status: s.status }, after: { status }, at });
  };
  return tx0 ? run(tx0) : db.transaction(run);
}

// ─────────────────────────── Households ───────────────────────────

export function listHouseholds(ctx: Ctx, q?: string) {
  assertCan(ctx, "students.view");
  const conds = [eq(schema.households.schoolId, ctx.schoolId)];
  if (q) conds.push(sql`lower(${schema.households.name}) like ${`%${q.toLowerCase()}%`} or lower(${schema.households.code}) like ${`%${q.toLowerCase()}%`}`);
  const hhs = db.select().from(schema.households).where(and(...conds)).orderBy(asc(schema.households.name)).all();
  const students = db.select().from(schema.students).where(eq(schema.students.schoolId, ctx.schoolId)).all();
  const bal = db.select({ h: schema.invoices.householdId, v: sql<number>`sum(case when ${schema.invoices.balanceKobo} > 0 then ${schema.invoices.balanceKobo} else 0 end)` })
    .from(schema.invoices).where(and(eq(schema.invoices.schoolId, ctx.schoolId), notInArray(schema.invoices.status, ["draft", "cancelled"])))
    .groupBy(schema.invoices.householdId).all();
  const balBy = new Map(bal.map((b) => [b.h, b.v]));
  const guardians = db.select().from(schema.guardians).where(and(eq(schema.guardians.schoolId, ctx.schoolId), eq(schema.guardians.isBillingContact, true))).all();
  const gBy = new Map(guardians.map((g) => [g.householdId, g]));
  return hhs.map((h) => {
    const kids = students.filter((s) => s.householdId === h.id);
    return {
      ...h,
      students: kids,
      activeCount: kids.filter((k) => k.status === "active").length,
      balanceKobo: balBy.get(h.id) ?? 0,
      billingContact: gBy.get(h.id) ?? null,
    };
  });
}

export function getHouseholdAccount(ctx: Ctx, householdId: string) {
  assertCan(ctx, "students.view");
  const hh = db.select().from(schema.households).where(and(eq(schema.households.id, householdId), eq(schema.households.schoolId, ctx.schoolId))).get();
  if (!hh) return null;
  const classes = classMap(ctx.schoolId);
  const students = db.select().from(schema.students).where(eq(schema.students.householdId, hh.id)).all();
  const invoices = db.select({ inv: schema.invoices, term: schema.terms }).from(schema.invoices)
    .innerJoin(schema.terms, eq(schema.terms.id, schema.invoices.termId))
    .where(and(eq(schema.invoices.householdId, hh.id), sql`${schema.invoices.status} != 'draft'`)).orderBy(desc(schema.terms.startDate)).all();
  const payments = db.select().from(schema.payments).where(eq(schema.payments.householdId, hh.id)).orderBy(desc(schema.payments.transactionDate)).all();
  const credits = db.select().from(schema.credits).where(eq(schema.credits.householdId, hh.id)).all();
  const guardians = db.select().from(schema.guardians).where(eq(schema.guardians.householdId, hh.id)).all();
  const messages = db.select().from(schema.messages).where(eq(schema.messages.householdId, hh.id)).orderBy(desc(schema.messages.createdAt)).limit(20).all();
  const outstanding = invoices.filter((i) => i.inv.status !== "cancelled").reduce((a, i) => a + Math.max(0, i.inv.balanceKobo), 0);
  const unallocated = householdUnallocated(db, ctx.schoolId, hh.id);
  return {
    household: hh,
    guardians: can(ctx, "students.view_contacts") ? guardians : guardians.map((g) => ({ ...g, phone: null, whatsapp: null, email: null })),
    students: students.map((s) => ({
      ...s,
      className: s.classId ? classes.get(s.classId)?.name ?? "—" : "—",
      balanceKobo: invoices.filter((i) => i.inv.studentId === s.id && i.inv.status !== "cancelled").reduce((a, i) => a + Math.max(0, i.inv.balanceKobo), 0),
    })),
    invoices,
    payments,
    credits,
    messages,
    outstandingKobo: outstanding,
    unallocatedKobo: unallocated,
    netPositionKobo: outstanding - unallocated,
  };
}

export function updateGuardian(ctx: Ctx, guardianId: string, patch: Partial<GuardianInput> & { optOutNonEssential?: boolean }) {
  assertCan(ctx, "students.manage");
  const g = db.select().from(schema.guardians).where(and(eq(schema.guardians.id, guardianId), eq(schema.guardians.schoolId, ctx.schoolId))).get();
  if (!g) throw new DomainError("Guardian not found", "not_found");
  if (patch.phone && !normalizeNgPhone(patch.phone)) throw new DomainError("Invalid Nigerian phone number.");
  db.transaction((tx) => {
    if (patch.isBillingContact) tx.update(schema.guardians).set({ isBillingContact: false }).where(eq(schema.guardians.householdId, g.householdId)).run();
    tx.update(schema.guardians).set({
      ...patch,
      phone: patch.phone !== undefined ? normalizeNgPhone(patch.phone) : undefined,
      whatsapp: patch.whatsapp !== undefined ? normalizeNgPhone(patch.whatsapp) : undefined,
    }).where(eq(schema.guardians.id, guardianId)).run();
    audit(tx, ctx, { action: "guardian.updated", entityType: "guardian", entityId: guardianId, summary: `Updated guardian ${g.firstName} ${g.lastName}`, before: g, after: patch });
  });
}

export function studentFinance(ctx: Ctx, studentId: string) {
  assertCan(ctx, "fees.view");
  const invoices = db.select({ inv: schema.invoices, term: schema.terms }).from(schema.invoices)
    .innerJoin(schema.terms, eq(schema.terms.id, schema.invoices.termId))
    .where(and(eq(schema.invoices.studentId, studentId), eq(schema.invoices.schoolId, ctx.schoolId))).orderBy(desc(schema.terms.startDate)).all();
  return { invoices, outstandingKobo: invoices.filter((i) => !["draft", "cancelled"].includes(i.inv.status)).reduce((a, i) => a + Math.max(0, i.inv.balanceKobo), 0) };
}

export const BALANCE_LABEL: Record<BalanceStatus, string> = {
  paid: "Paid", part_paid: "Part-paid", owing: "Owing", credit: "Credit", not_invoiced: "Not invoiced", on_hold: "On hold", disputed: "Disputed",
};

export function describeBalance(kobo: number) {
  return kobo > 0 ? `${naira(kobo)} owing` : kobo < 0 ? `${naira(-kobo)} credit` : "Settled";
}

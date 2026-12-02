/**
 * Term rollover — a controlled migration, not a bulk edit (spec §4.4, §5.11).
 *
 * pre-flight → plan (dry run) → review exceptions & overrides → publish (locked snapshot)
 * → optional rollback while no new-term transactions exist.
 *
 * Arrears stay on their original invoices (so payments can still settle them and nothing is counted
 * twice); each carried amount gets an identifiable carry_forwards row referencing its source.
 */
import { and, desc, eq, gt, inArray, ne, notInArray } from "drizzle-orm";
import { db, schema } from "@/server/db";
import { newId } from "@/lib/ids";
import { nowIso } from "@/lib/dates";
import { naira } from "@/lib/money";
import { fullName } from "@/lib/utils";
import type { RolloverDecision, RolloverSummary } from "@/server/db/schema";
import { assertCan, audit, DomainError, getSchool, notify, timeline, type Ctx } from "./core";
import { getTerm, listClasses, listLevels } from "./academic";
import { getTemplates, householdUnallocated } from "./billing";

export type PreflightCheck = { key: string; label: string; status: "pass" | "warn" | "fail"; detail: string; link?: string };

export function preflight(ctx: Ctx, fromTermId: string, toTermId: string): PreflightCheck[] {
  assertCan(ctx, "rollover.prepare");
  const from = getTerm(ctx.schoolId, fromTermId);
  const to = getTerm(ctx.schoolId, toTermId);
  const checks: PreflightCheck[] = [];
  const published = db.select().from(schema.rollovers)
    .where(and(eq(schema.rollovers.schoolId, ctx.schoolId), eq(schema.rollovers.fromTermId, fromTermId), eq(schema.rollovers.toTermId, toTermId), eq(schema.rollovers.status, "published"))).get();
  checks.push(published
    ? { key: "rerun", label: "Not already rolled over", status: "fail", detail: `A rollover from ${from.label} to ${to.label} was published on ${published.publishedAt?.slice(0, 10)}. Re-running would duplicate carry-forwards.` }
    : { key: "rerun", label: "Not already rolled over", status: "pass", detail: "No previous rollover for this pair of terms." });
  checks.push(to.startDate > from.startDate
    ? { key: "order", label: "Destination follows source", status: "pass", detail: `${to.label} starts ${to.startDate}.` }
    : { key: "order", label: "Destination follows source", status: "fail", detail: "The destination term must start after the source term." });
  checks.push(["draft", "upcoming"].includes(to.status)
    ? { key: "dest", label: "Destination term is not yet active", status: "pass", detail: `Status: ${to.status}.` }
    : { key: "dest", label: "Destination term is not yet active", status: "fail", detail: `Destination term is already ${to.status}.` });

  const drafts = db.select({ id: schema.invoices.id }).from(schema.invoices)
    .where(and(eq(schema.invoices.schoolId, ctx.schoolId), eq(schema.invoices.termId, fromTermId), eq(schema.invoices.status, "draft"))).all();
  checks.push(drafts.length
    ? { key: "drafts", label: "No unpublished draft invoices", status: "warn", detail: `${drafts.length} draft invoice(s) in ${from.label} will not be carried forward.`, link: "/invoices?status=draft" }
    : { key: "drafts", label: "No unpublished draft invoices", status: "pass", detail: "All source-term invoices are published." });

  const unalloc = db.select().from(schema.payments)
    .where(and(eq(schema.payments.schoolId, ctx.schoolId), inArray(schema.payments.status, ["confirmed", "partially_allocated"]))).all()
    .filter((p) => p.amountKobo - p.allocatedKobo - p.refundedKobo > 0);
  checks.push(unalloc.length
    ? { key: "unalloc", label: "Unallocated payments reviewed", status: "warn", detail: `${unalloc.length} payment(s) hold unallocated funds; they'll carry forward as credits.`, link: "/payments?status=unallocated" }
    : { key: "unalloc", label: "Unallocated payments reviewed", status: "pass", detail: "No unallocated payments." });

  const unplaced = db.select({ id: schema.students.id }).from(schema.students)
    .where(and(eq(schema.students.schoolId, ctx.schoolId), eq(schema.students.status, "active"))).all().length;
  const noClass = db.select().from(schema.students).where(and(eq(schema.students.schoolId, ctx.schoolId), eq(schema.students.status, "active"))).all().filter((s) => !s.classId).length;
  checks.push(noClass
    ? { key: "placement", label: "Every active student has a class", status: "warn", detail: `${noClass} active student(s) have no class and will need manual placement.`, link: "/students" }
    : { key: "placement", label: "Every active student has a class", status: "pass", detail: `${unplaced} active students placed.` });

  const levels = listLevels(ctx.schoolId);
  const tpls = getTemplates(ctx.schoolId, toTermId);
  const missing = levels.filter((l) => !tpls.some((t) => t.levelId === l.id));
  checks.push(missing.length
    ? { key: "templates", label: "Fee templates ready for destination term", status: "warn", detail: `Missing for: ${missing.map((m) => m.shortName).join(", ")}. You can still roll over and add them before invoicing.`, link: `/fees?term=${toTermId}` }
    : { key: "templates", label: "Fee templates ready for destination term", status: "pass", detail: "All class levels have templates." });

  if (from.sessionId !== to.sessionId) {
    const broken = levels.filter((l) => !l.isFinal && !l.nextLevelId);
    checks.push(broken.length
      ? { key: "mapping", label: "Promotion mapping complete", status: "fail", detail: `No next level set for ${broken.map((b) => b.name).join(", ")}.`, link: "/settings/academic" }
      : { key: "mapping", label: "Promotion mapping complete", status: "pass", detail: "Every level promotes or graduates." });
  }
  return checks;
}

export type PlanRow = RolloverDecision & {
  name: string;
  admissionNo: string;
  fromClassName: string;
  toClassName: string;
  arrearsKobo: number;
  creditKobo: number;
  status: string;
  issues: string[];
};

export function buildPlan(ctx: Ctx, fromTermId: string, toTermId: string, overrides: RolloverDecision[] = []) {
  assertCan(ctx, "rollover.prepare");
  const from = getTerm(ctx.schoolId, fromTermId);
  const to = getTerm(ctx.schoolId, toTermId);
  const sessionChange = from.sessionId !== to.sessionId;
  const classes = listClasses(ctx.schoolId);
  const classById = new Map(classes.map((c) => [c.id, c]));
  const levels = new Map(listLevels(ctx.schoolId).map((l) => [l.id, l]));
  const students = db.select().from(schema.students)
    .where(and(eq(schema.students.schoolId, ctx.schoolId), inArray(schema.students.status, ["active", "on_hold", "applicant"]))).all();
  const ov = new Map(overrides.map((o) => [o.studentId, o]));

  // Outstanding balances on invoices up to and including the source term.
  const termStart = new Map(db.select().from(schema.terms).where(eq(schema.terms.schoolId, ctx.schoolId)).all().map((t) => [t.id, t.startDate]));
  const openInv = db.select().from(schema.invoices)
    .where(and(eq(schema.invoices.schoolId, ctx.schoolId), notInArray(schema.invoices.status, ["draft", "cancelled"]), gt(schema.invoices.balanceKobo, 0))).all()
    .filter((i) => (termStart.get(i.termId) ?? "") <= from.startDate);
  const arrearsBy = new Map<string, number>();
  for (const i of openInv) arrearsBy.set(i.studentId, (arrearsBy.get(i.studentId) ?? 0) + i.balanceKobo);

  // Household credit attributed to the eldest active child (credits are household-level).
  const creditBy = new Map<string, number>();
  const byHousehold = new Map<string, typeof students>();
  for (const s of students.filter((x) => x.status !== "applicant")) (byHousehold.get(s.householdId) ?? byHousehold.set(s.householdId, []).get(s.householdId)!).push(s);
  for (const [hid, kids] of byHousehold) {
    const credit = householdUnallocated(db, ctx.schoolId, hid);
    if (credit > 0) {
      const eldest = [...kids].sort((a, b) => (levels.get(classById.get(b.classId ?? "")?.levelId ?? "")?.order ?? 0) - (levels.get(classById.get(a.classId ?? "")?.levelId ?? "")?.order ?? 0))[0]!;
      creditBy.set(eldest.id, credit);
    }
  }

  const rows: PlanRow[] = [];
  for (const s of students) {
    const cur = s.classId ? classById.get(s.classId) : undefined;
    const issues: string[] = [];
    let d: RolloverDecision;
    if (s.status === "applicant") {
      if (s.admissionDate > to.endDate) continue;
      d = { studentId: s.id, action: "keep", fromClassId: s.classId, toClassId: s.classId, note: "New intake" };
      if (!s.classId) issues.push("New intake has no class");
    } else if (s.status === "on_hold") {
      d = { studentId: s.id, action: "hold", fromClassId: s.classId, toClassId: s.classId };
      issues.push("Student is on hold — confirm placement");
    } else if (!sessionChange) {
      d = { studentId: s.id, action: "keep", fromClassId: s.classId, toClassId: s.classId };
    } else if (!cur) {
      d = { studentId: s.id, action: "hold", fromClassId: null, toClassId: null };
      issues.push("No current class");
    } else {
      const lvl = levels.get(cur.levelId);
      if (lvl?.isFinal) {
        d = { studentId: s.id, action: "graduate", fromClassId: cur.id, toClassId: null };
      } else {
        const nextLevel = lvl?.nextLevelId;
        const target = classes.find((c) => c.levelId === nextLevel && c.arm === cur.arm && c.active) ?? classes.find((c) => c.levelId === nextLevel && c.active);
        d = { studentId: s.id, action: "promote", fromClassId: cur.id, toClassId: target?.id ?? null };
        if (!target) issues.push("No class found for the next level");
        else if (target.arm !== cur.arm) issues.push(`Arm ${cur.arm} doesn't exist in ${target.levelName}; placed in ${target.name}`);
      }
    }
    const o = ov.get(s.id);
    if (o) d = { ...d, ...o };
    const arrears = arrearsBy.get(s.id) ?? 0;
    if (arrears > 0 && d.action === "graduate") issues.push(`Graduating with ${naira(arrears)} unpaid`);
    rows.push({
      ...d,
      name: fullName(s), admissionNo: s.admissionNo, status: s.status,
      fromClassName: d.fromClassId ? classById.get(d.fromClassId)?.name ?? "—" : "—",
      toClassName: d.action === "graduate" ? "Graduates (Alumni)" : d.action === "withdraw" ? "Withdrawn" : d.toClassId ? classById.get(d.toClassId)?.name ?? "—" : "Needs placement",
      arrearsKobo: arrears, creditKobo: creditBy.get(s.id) ?? 0, issues,
    });
  }
  const summary: RolloverSummary = {
    promoted: rows.filter((r) => r.action === "promote").length,
    repeated: rows.filter((r) => r.action === "repeat").length,
    graduated: rows.filter((r) => r.action === "graduate").length,
    withdrawn: rows.filter((r) => r.action === "withdraw").length,
    held: rows.filter((r) => r.action === "hold").length,
    kept: rows.filter((r) => r.action === "keep" && r.note !== "New intake").length,
    newIntake: rows.filter((r) => r.note === "New intake").length,
    arrearsCount: rows.filter((r) => r.arrearsKobo > 0).length,
    arrearsKobo: rows.reduce((a, r) => a + r.arrearsKobo, 0),
    creditsCount: rows.filter((r) => r.creditKobo > 0).length,
    creditsKobo: rows.reduce((a, r) => a + r.creditKobo, 0),
    exceptions: rows.filter((r) => r.issues.length).map((r) => ({ studentId: r.studentId, name: r.name, issue: r.issues.join("; ") })),
  };
  return { from, to, sessionChange, rows, summary, openInvoices: openInv };
}

export function saveRolloverDraft(ctx: Ctx, fromTermId: string, toTermId: string, overrides: RolloverDecision[]) {
  assertCan(ctx, "rollover.prepare");
  const existing = db.select().from(schema.rollovers)
    .where(and(eq(schema.rollovers.schoolId, ctx.schoolId), eq(schema.rollovers.fromTermId, fromTermId), eq(schema.rollovers.toTermId, toTermId), eq(schema.rollovers.status, "draft"))).get();
  if (existing) {
    db.update(schema.rollovers).set({ decisions: overrides }).where(eq(schema.rollovers.id, existing.id)).run();
    return existing.id;
  }
  const id = newId();
  const from = getTerm(ctx.schoolId, fromTermId);
  const to = getTerm(ctx.schoolId, toTermId);
  db.insert(schema.rollovers).values({
    id, schoolId: ctx.schoolId, fromTermId, toTermId, isSessionChange: from.sessionId !== to.sessionId, status: "draft", decisions: overrides,
    initiatedBy: ctx.userId, initiatedByName: ctx.userName,
  }).run();
  audit(db, ctx, { action: "rollover.drafted", entityType: "rollover", entityId: id, summary: `Started rollover ${from.label} → ${to.label}` });
  return id;
}

export function publishRollover(ctx: Ctx, rolloverId: string, opts: { at?: string } = {}) {
  assertCan(ctx, "rollover.publish");
  const school = getSchool(ctx.schoolId);
  const ro = db.select().from(schema.rollovers).where(and(eq(schema.rollovers.id, rolloverId), eq(schema.rollovers.schoolId, ctx.schoolId))).get();
  if (!ro) throw new DomainError("Rollover not found", "not_found");
  if (ro.status !== "draft") throw new DomainError(`This rollover is already ${ro.status.replace("_", " ")}.`);
  if (school.settings.makerChecker && ro.initiatedBy === ctx.userId && !ctx.roles.includes("proprietor")) {
    throw new DomainError("Maker-checker is on: a different user must approve and publish this rollover.");
  }
  const failing = preflight(ctx, ro.fromTermId, ro.toTermId).filter((c) => c.status === "fail");
  if (failing.length) throw new DomainError(`Pre-flight failed: ${failing.map((f) => f.label).join(", ")}`);
  const plan = buildPlan(ctx, ro.fromTermId, ro.toTermId, ro.decisions);
  const blocking = plan.rows.filter((r) => (r.action === "promote" || r.action === "repeat") && !r.toClassId);
  if (blocking.length) throw new DomainError(`${blocking.length} student(s) still need a destination class.`);
  const at = opts.at ?? nowIso();
  const classes = new Map(listClasses(ctx.schoolId).map((c) => [c.id, c]));

  return db.transaction((tx) => {
    // Guard against a concurrent publish of the same pair (idempotency).
    const dup = tx.select().from(schema.rollovers)
      .where(and(eq(schema.rollovers.schoolId, ctx.schoolId), eq(schema.rollovers.fromTermId, ro.fromTermId), eq(schema.rollovers.toTermId, ro.toTermId), eq(schema.rollovers.status, "published"))).get();
    if (dup) throw new DomainError("This rollover has already been published.");
    const finalDecisions: RolloverDecision[] = [];
    for (const r of plan.rows) {
      finalDecisions.push({ studentId: r.studentId, action: r.action, fromClassId: r.fromClassId, toClassId: r.toClassId, note: r.note });
      if (r.action === "promote" || r.action === "repeat" || (r.action === "keep" && r.toClassId !== r.fromClassId)) {
        tx.update(schema.students).set({ classId: r.toClassId }).where(eq(schema.students.id, r.studentId)).run();
        timeline(tx, ctx, { studentId: r.studentId, type: "class_change", title: r.action === "repeat" ? `Repeating ${classes.get(r.toClassId!)?.name}` : `Promoted to ${classes.get(r.toClassId!)?.name}`, detail: `Rollover to ${plan.to.label}`, refType: "rollover", refId: rolloverId, at });
      }
      if (r.note === "New intake" && r.status === "applicant") {
        tx.update(schema.students).set({ status: "active" }).where(eq(schema.students.id, r.studentId)).run();
        timeline(tx, ctx, { studentId: r.studentId, type: "status", title: "Enrolled (new intake)", detail: plan.to.label, refType: "rollover", refId: rolloverId, at });
      }
      if (r.action === "graduate") {
        tx.update(schema.students).set({ status: "graduated", exitDate: at.slice(0, 10), exitReason: `Graduated ${plan.from.sessionName}` }).where(eq(schema.students.id, r.studentId)).run();
        timeline(tx, ctx, { studentId: r.studentId, type: "status", title: "Graduated — moved to Alumni", detail: plan.from.sessionName, refType: "rollover", refId: rolloverId, at });
      }
      if (r.action === "withdraw") {
        tx.update(schema.students).set({ status: "withdrawn", exitDate: at.slice(0, 10), exitReason: r.note ?? "Withdrawn at rollover" }).where(eq(schema.students.id, r.studentId)).run();
        timeline(tx, ctx, { studentId: r.studentId, type: "status", title: "Withdrawn at rollover", detail: r.note, refType: "rollover", refId: rolloverId, at });
      }
    }
    // Carry-forward records (exactly once — unique index on student/from/to/type/rollover).
    const hhOf = new Map(tx.select({ id: schema.students.id, h: schema.students.householdId }).from(schema.students).where(eq(schema.students.schoolId, ctx.schoolId)).all().map((x) => [x.id, x.h]));
    for (const inv of plan.openInvoices) {
      tx.insert(schema.carryForwards).values({
        id: newId(), schoolId: ctx.schoolId, rolloverId, studentId: inv.studentId, householdId: inv.householdId, fromTermId: ro.fromTermId, toTermId: ro.toTermId,
        type: "arrears", amountKobo: inv.balanceKobo, sourceInvoiceId: inv.id, createdAt: at,
      }).onConflictDoNothing().run();
    }
    for (const r of plan.rows.filter((x) => x.creditKobo > 0)) {
      tx.insert(schema.carryForwards).values({
        id: newId(), schoolId: ctx.schoolId, rolloverId, studentId: r.studentId, householdId: hhOf.get(r.studentId)!, fromTermId: ro.fromTermId, toTermId: ro.toTermId,
        type: "credit", amountKobo: r.creditKobo, createdAt: at,
      }).onConflictDoNothing().run();
    }
    tx.update(schema.terms).set({ status: "closed" }).where(eq(schema.terms.id, ro.fromTermId)).run();
    tx.update(schema.terms).set({ status: "active" }).where(eq(schema.terms.id, ro.toTermId)).run();
    if (plan.sessionChange) {
      tx.update(schema.academicSessions).set({ status: "closed" }).where(eq(schema.academicSessions.id, plan.from.sessionId)).run();
      tx.update(schema.academicSessions).set({ status: "active" }).where(eq(schema.academicSessions.id, plan.to.sessionId)).run();
    }
    tx.update(schema.rollovers).set({
      status: "published", decisions: finalDecisions, summary: plan.summary, approvedBy: ctx.userId, approvedByName: ctx.userName, publishedAt: at,
    }).where(eq(schema.rollovers.id, rolloverId)).run();
    audit(tx, ctx, {
      action: "rollover.published", entityType: "rollover", entityId: rolloverId,
      summary: `Rolled over ${plan.from.label} → ${plan.to.label}: ${plan.summary.promoted} promoted, ${plan.summary.graduated} graduated, ${naira(plan.summary.arrearsKobo)} arrears carried`,
      after: plan.summary, at,
    });
    notify(tx, ctx.schoolId, {
      roles: ["proprietor", "bursar", "administrator"], type: "rollover", severity: "success",
      title: `Rollover to ${plan.to.label} completed`, body: `${plan.summary.exceptions.length} exception(s) flagged. ${naira(plan.summary.arrearsKobo)} arrears and ${naira(plan.summary.creditsKobo)} credits carried forward.`,
      link: `/rollover/${rolloverId}`, dedupeKey: `rollover:${rolloverId}`,
    });
    return plan.summary;
  });
}

/** Controlled rollback: only before any new-term transactions are posted. */
export function rollbackRollover(ctx: Ctx, rolloverId: string, reason: string) {
  assertCan(ctx, "rollover.publish");
  if (!reason.trim()) throw new DomainError("A reason is required.");
  const ro = db.select().from(schema.rollovers).where(and(eq(schema.rollovers.id, rolloverId), eq(schema.rollovers.schoolId, ctx.schoolId))).get();
  if (!ro || ro.status !== "published") throw new DomainError("Only a published rollover can be rolled back.");
  const newTermInvoices = db.select({ id: schema.invoices.id }).from(schema.invoices)
    .where(and(eq(schema.invoices.schoolId, ctx.schoolId), eq(schema.invoices.termId, ro.toTermId), ne(schema.invoices.status, "draft"), ne(schema.invoices.status, "cancelled"))).all();
  const paymentsSince = db.select({ id: schema.payments.id }).from(schema.payments)
    .where(and(eq(schema.payments.schoolId, ctx.schoolId), gt(schema.payments.receivedAt, ro.publishedAt!))).all();
  if (newTermInvoices.length || paymentsSince.length) {
    throw new DomainError(`New-term transactions exist (${newTermInvoices.length} invoices, ${paymentsSince.length} payments). Correct with adjustments instead of rolling back.`);
  }
  const from = getTerm(ctx.schoolId, ro.fromTermId);
  const to = getTerm(ctx.schoolId, ro.toTermId);
  return db.transaction((tx) => {
    for (const d of ro.decisions) {
      const s = tx.select().from(schema.students).where(eq(schema.students.id, d.studentId)).get();
      if (!s) continue;
      const restoreStatus = d.action === "graduate" || d.action === "withdraw" ? "active" : d.note === "New intake" ? "applicant" : s.status;
      tx.update(schema.students).set({ classId: d.fromClassId, status: restoreStatus, exitDate: restoreStatus === "active" ? null : s.exitDate, exitReason: restoreStatus === "active" ? null : s.exitReason }).where(eq(schema.students.id, d.studentId)).run();
      timeline(tx, ctx, { studentId: d.studentId, type: "class_change", title: "Rollover rolled back", detail: reason, refType: "rollover", refId: rolloverId });
    }
    tx.update(schema.carryForwards).set({ status: "rolled_back" }).where(eq(schema.carryForwards.rolloverId, rolloverId)).run();
    tx.update(schema.terms).set({ status: "active" }).where(eq(schema.terms.id, ro.fromTermId)).run();
    tx.update(schema.terms).set({ status: "upcoming" }).where(eq(schema.terms.id, ro.toTermId)).run();
    if (from.sessionId !== to.sessionId) {
      tx.update(schema.academicSessions).set({ status: "active" }).where(eq(schema.academicSessions.id, from.sessionId)).run();
      tx.update(schema.academicSessions).set({ status: "draft" }).where(eq(schema.academicSessions.id, to.sessionId)).run();
    }
    tx.update(schema.rollovers).set({ status: "rolled_back", rolledBackAt: nowIso(), rollbackReason: reason }).where(eq(schema.rollovers.id, rolloverId)).run();
    audit(tx, ctx, { action: "rollover.rolled_back", entityType: "rollover", entityId: rolloverId, summary: `Rolled back ${from.label} → ${to.label}: ${reason}` });
  });
}

export function listRollovers(schoolId: string) {
  return db.select().from(schema.rollovers).where(eq(schema.rollovers.schoolId, schoolId)).orderBy(desc(schema.rollovers.createdAt)).all();
}

export function getRollover(schoolId: string, id: string) {
  const ro = db.select().from(schema.rollovers).where(and(eq(schema.rollovers.id, id), eq(schema.rollovers.schoolId, schoolId))).get();
  if (!ro) return null;
  const cf = db.select({ cf: schema.carryForwards, st: schema.students }).from(schema.carryForwards)
    .innerJoin(schema.students, eq(schema.students.id, schema.carryForwards.studentId))
    .where(eq(schema.carryForwards.rolloverId, id)).all();
  return { rollover: ro, carryForwards: cf, from: getTerm(schoolId, ro.fromTermId), to: getTerm(schoolId, ro.toTermId) };
}

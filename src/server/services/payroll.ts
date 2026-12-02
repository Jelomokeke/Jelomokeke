/**
 * Payroll preparation. Draft → Reviewed → Approved → Disbursed (→ Archived by period).
 *
 * Compliance note: statutory components (pension, PAYE, NHF) are configurable and computed from
 * effective-dated rules. The PAYE table below is an ESTIMATE and must be validated with a qualified
 * Nigerian payroll/tax professional before being relied on for filing.
 */
import { and, asc, desc, eq, inArray } from "drizzle-orm";
import { db, schema } from "@/server/db";
import { newId } from "@/lib/ids";
import { nowIso } from "@/lib/dates";
import { applyBps, naira } from "@/lib/money";
import type { PayslipBreakdown } from "@/server/db/schema";
import { assertCan, audit, can, DomainError, getSchool, notify, type Ctx } from "./core";

/** Annual progressive bands (kobo, rate bps). Estimate — verify before filing. */
export const PAYE_BANDS: { upToKobo: number; rateBps: number }[] = [
  { upToKobo: 800_000_00, rateBps: 0 },
  { upToKobo: 3_000_000_00, rateBps: 1500 },
  { upToKobo: 12_000_000_00, rateBps: 1800 },
  { upToKobo: 25_000_000_00, rateBps: 2100 },
  { upToKobo: 50_000_000_00, rateBps: 2300 },
  { upToKobo: Number.MAX_SAFE_INTEGER, rateBps: 2500 },
];

export function annualPaye(annualTaxableKobo: number): number {
  let tax = 0, lower = 0;
  for (const b of PAYE_BANDS) {
    if (annualTaxableKobo <= lower) break;
    const slice = Math.min(annualTaxableKobo, b.upToKobo) - lower;
    tax += applyBps(slice, b.rateBps);
    lower = b.upToKobo;
  }
  return tax;
}

type Component = typeof schema.salaryComponents.$inferSelect;
type Loan = typeof schema.staffLoans.$inferSelect;

/** Pure payslip calculation — deterministic and unit-tested. */
export function computePayslip(basicKobo: number, components: Component[], loans: Loan[], period: string) {
  const b: PayslipBreakdown = { allowances: [], bonuses: [], deductions: [], loans: [] };
  const amt = (c: Component) => (c.calc === "percent_of_basic" ? applyBps(basicKobo, c.value) : c.value);
  const applicable = components.filter((c) =>
    c.active && (c.recurring || c.period === period) &&
    (!c.effectiveFrom || c.effectiveFrom.slice(0, 7) <= period) && (!c.effectiveTo || c.effectiveTo.slice(0, 7) >= period),
  );
  for (const c of applicable.filter((c) => c.type === "allowance")) b.allowances.push({ name: c.name, amountKobo: amt(c) });
  for (const c of applicable.filter((c) => c.type === "bonus")) b.bonuses.push({ name: c.name, amountKobo: amt(c) });
  const allowances = b.allowances.reduce((a, x) => a + x.amountKobo, 0);
  const bonuses = b.bonuses.reduce((a, x) => a + x.amountKobo, 0);
  const gross = basicKobo + allowances + bonuses;
  let pension = 0;
  for (const c of applicable.filter((c) => c.type === "deduction" && c.statutory !== "paye")) {
    const v = amt(c);
    if (c.statutory === "pension") pension += v;
    b.deductions.push({ name: c.name, amountKobo: v, statutory: c.statutory });
  }
  const paye = applicable.find((c) => c.type === "deduction" && c.statutory === "paye");
  if (paye) {
    const monthlyTaxable = Math.max(0, gross - pension);
    const tax = Math.round(annualPaye(monthlyTaxable * 12) / 12);
    b.deductions.push({ name: paye.name, amountKobo: tax, statutory: "paye" });
  }
  const deductions = b.deductions.reduce((a, x) => a + x.amountKobo, 0);
  let available = gross - deductions;
  for (const l of loans.filter((l) => l.status === "active" && l.startPeriod <= period)) {
    const remaining = l.principalKobo - l.recoveredKobo;
    const take = Math.max(0, Math.min(remaining, l.monthlyRecoveryKobo, available));
    if (take > 0) {
      b.loans.push({ loanId: l.id, label: l.type === "advance" ? "Salary advance recovery" : "Staff loan recovery", amountKobo: take });
      available -= take;
    }
  }
  const loanRecovery = b.loans.reduce((a, x) => a + x.amountKobo, 0);
  return { breakdown: b, basicKobo, allowancesKobo: allowances, bonusesKobo: bonuses, grossKobo: gross, deductionsKobo: deductions, loanRecoveryKobo: loanRecovery, netKobo: gross - deductions - loanRecovery };
}

export function preparePayroll(ctx: Ctx, period: string, payDate: string, opts: { at?: string } = {}) {
  assertCan(ctx, "payroll.prepare");
  if (!/^\d{4}-\d{2}$/.test(period)) throw new DomainError("Period must be YYYY-MM.");
  return db.transaction((tx) => {
    let run = tx.select().from(schema.payrollRuns).where(and(eq(schema.payrollRuns.schoolId, ctx.schoolId), eq(schema.payrollRuns.period, period))).get();
    if (run && run.status !== "draft") throw new DomainError(`Payroll for ${period} is already ${run.status}. Cancel it to re-prepare.`);
    const runId = run?.id ?? newId();
    if (run) {
      tx.delete(schema.payrollLines).where(eq(schema.payrollLines.runId, runId)).run(); // draft lines only — never posted
    } else {
      tx.insert(schema.payrollRuns).values({ id: runId, schoolId: ctx.schoolId, period, payDate, status: "draft", preparedBy: ctx.userId, preparedByName: ctx.userName, createdAt: opts.at ?? nowIso() }).run();
    }
    const staff = tx.select().from(schema.staff).where(and(eq(schema.staff.schoolId, ctx.schoolId), inArray(schema.staff.status, ["active", "on_leave"]))).all()
      .filter((s) => s.startDate.slice(0, 7) <= period);
    const comps = tx.select().from(schema.salaryComponents).where(eq(schema.salaryComponents.schoolId, ctx.schoolId)).all();
    const loans = tx.select().from(schema.staffLoans).where(and(eq(schema.staffLoans.schoolId, ctx.schoolId), eq(schema.staffLoans.status, "active"))).all();
    let gross = 0, ded = 0, net = 0;
    for (const s of staff) {
      const slip = computePayslip(s.basicSalaryKobo, comps.filter((c) => c.staffId === null || c.staffId === s.id), loans.filter((l) => l.staffId === s.id), period);
      tx.insert(schema.payrollLines).values({
        id: newId(), schoolId: ctx.schoolId, runId, staffId: s.id, staffName: `${s.firstName} ${s.lastName}`, department: s.department,
        basicKobo: slip.basicKobo, allowancesKobo: slip.allowancesKobo, bonusesKobo: slip.bonusesKobo, grossKobo: slip.grossKobo,
        deductionsKobo: slip.deductionsKobo, loanRecoveryKobo: slip.loanRecoveryKobo, netKobo: slip.netKobo, breakdown: slip.breakdown,
        bankName: s.bankName, accountNumber: s.accountNumber, accountName: s.accountName,
      }).run();
      gross += slip.grossKobo; ded += slip.deductionsKobo + slip.loanRecoveryKobo; net += slip.netKobo;
    }
    tx.update(schema.payrollRuns).set({ grossKobo: gross, deductionsKobo: ded, netKobo: net, headcount: staff.length, payDate, preparedBy: ctx.userId, preparedByName: ctx.userName })
      .where(eq(schema.payrollRuns.id, runId)).run();
    audit(tx, ctx, { action: "payroll.prepared", entityType: "payroll_run", entityId: runId, summary: `Prepared ${period} payroll: ${staff.length} staff, net ${naira(net)}`, at: opts.at });
    return runId;
  });
}

const TRANSITIONS: Record<string, { to: string; perm: "payroll.prepare" | "payroll.approve" | "payroll.disburse" }> = {
  review: { to: "reviewed", perm: "payroll.prepare" },
  approve: { to: "approved", perm: "payroll.approve" },
  disburse: { to: "disbursed", perm: "payroll.disburse" },
};

export function advancePayroll(ctx: Ctx, runId: string, action: "review" | "approve" | "disburse" | "cancel", opts: { reference?: string; note?: string; at?: string } = {}) {
  const school = getSchool(ctx.schoolId);
  return db.transaction((tx) => {
    const run = tx.select().from(schema.payrollRuns).where(and(eq(schema.payrollRuns.id, runId), eq(schema.payrollRuns.schoolId, ctx.schoolId))).get();
    if (!run) throw new DomainError("Payroll run not found", "not_found");
    const at = opts.at ?? nowIso();
    if (action === "cancel") {
      assertCan(ctx, "payroll.approve");
      if (run.status === "disbursed") throw new DomainError("A disbursed payroll can't be cancelled.");
      tx.update(schema.payrollRuns).set({ status: "cancelled", notes: opts.note ?? null }).where(eq(schema.payrollRuns.id, runId)).run();
      audit(tx, ctx, { action: "payroll.cancelled", entityType: "payroll_run", entityId: runId, summary: `Cancelled ${run.period} payroll`, at });
      return;
    }
    const t = TRANSITIONS[action]!;
    assertCan(ctx, t.perm);
    const expectedFrom = { review: "draft", approve: "reviewed", disburse: "approved" }[action];
    if (run.status !== expectedFrom) throw new DomainError(`Payroll must be ${expectedFrom} to ${action} (it is ${run.status}).`);
    if (action === "approve" && school.settings.makerChecker && run.preparedBy === ctx.userId) {
      throw new DomainError("Maker-checker is on: the person who prepared this payroll can't approve it.");
    }
    const set: Partial<typeof schema.payrollRuns.$inferInsert> = { status: t.to as never };
    if (action === "review") Object.assign(set, { reviewedBy: ctx.userId, reviewedByName: ctx.userName });
    if (action === "approve") Object.assign(set, { approvedBy: ctx.userId, approvedByName: ctx.userName });
    if (action === "disburse") {
      Object.assign(set, { disbursedAt: at, paymentReference: opts.reference ?? null });
      tx.update(schema.payrollLines).set({ disbursementStatus: "paid" }).where(eq(schema.payrollLines.runId, runId)).run();
      const lines = tx.select().from(schema.payrollLines).where(eq(schema.payrollLines.runId, runId)).all();
      for (const l of lines) for (const lr of l.breakdown.loans) {
        const loan = tx.select().from(schema.staffLoans).where(eq(schema.staffLoans.id, lr.loanId)).get();
        if (!loan) continue;
        const recovered = loan.recoveredKobo + lr.amountKobo;
        tx.update(schema.staffLoans).set({ recoveredKobo: recovered, status: recovered >= loan.principalKobo ? "settled" : "active" }).where(eq(schema.staffLoans.id, loan.id)).run();
      }
    }
    tx.update(schema.payrollRuns).set(set).where(eq(schema.payrollRuns.id, runId)).run();
    audit(tx, ctx, { action: `payroll.${t.to}`, entityType: "payroll_run", entityId: runId, summary: `${run.period} payroll ${t.to}${opts.reference ? ` (ref ${opts.reference})` : ""} — net ${naira(run.netKobo)}`, at });
    if (action === "review") notify(tx, ctx.schoolId, { roles: ["proprietor"], type: "payroll", severity: "warning", title: `${run.period} payroll awaiting approval`, body: `Net ${naira(run.netKobo)} for ${run.headcount} staff.`, link: `/payroll/${runId}`, dedupeKey: `payroll-review:${runId}` });
  });
}

export function listPayrollRuns(ctx: Ctx) {
  assertCan(ctx, "payroll.view");
  return db.select().from(schema.payrollRuns).where(eq(schema.payrollRuns.schoolId, ctx.schoolId)).orderBy(desc(schema.payrollRuns.period)).all();
}

export function getPayrollRun(ctx: Ctx, runId: string) {
  assertCan(ctx, "payroll.view");
  const run = db.select().from(schema.payrollRuns).where(and(eq(schema.payrollRuns.id, runId), eq(schema.payrollRuns.schoolId, ctx.schoolId))).get();
  if (!run) return null;
  const showBank = can(ctx, "staff.view_bank");
  const lines = db.select().from(schema.payrollLines).where(eq(schema.payrollLines.runId, runId)).orderBy(asc(schema.payrollLines.department), asc(schema.payrollLines.staffName)).all()
    .map((l) => (showBank ? l : { ...l, accountNumber: l.accountNumber ? `••••${l.accountNumber.slice(-4)}` : null }));
  const byDept = new Map<string, { gross: number; net: number; count: number }>();
  for (const l of lines) {
    const d = byDept.get(l.department) ?? { gross: 0, net: 0, count: 0 };
    d.gross += l.grossKobo; d.net += l.netKobo; d.count++;
    byDept.set(l.department, d);
  }
  return { run, lines, byDept: [...byDept.entries()].map(([department, v]) => ({ department, ...v })) };
}

export function listStaff(ctx: Ctx) {
  assertCan(ctx, "staff.view");
  const showBank = can(ctx, "staff.view_bank");
  const showPay = can(ctx, "payroll.view");
  const rows = db.select().from(schema.staff).where(eq(schema.staff.schoolId, ctx.schoolId)).orderBy(asc(schema.staff.department), asc(schema.staff.lastName)).all();
  return rows.map((s) => ({
    ...s,
    accountNumber: showBank ? s.accountNumber : s.accountNumber ? `••••${s.accountNumber.slice(-4)}` : null,
    basicSalaryKobo: showPay ? s.basicSalaryKobo : null,
  }));
}

export function getStaff(ctx: Ctx, staffId: string) {
  assertCan(ctx, "staff.view");
  const s = listStaff(ctx).find((x) => x.id === staffId);
  if (!s) return null;
  const components = can(ctx, "payroll.view")
    ? db.select().from(schema.salaryComponents).where(and(eq(schema.salaryComponents.schoolId, ctx.schoolId))).all().filter((c) => c.staffId === null || c.staffId === staffId)
    : [];
  const loans = can(ctx, "payroll.view") ? db.select().from(schema.staffLoans).where(eq(schema.staffLoans.staffId, staffId)).all() : [];
  const slips = can(ctx, "payroll.view")
    ? db.select({ line: schema.payrollLines, run: schema.payrollRuns }).from(schema.payrollLines)
        .innerJoin(schema.payrollRuns, eq(schema.payrollRuns.id, schema.payrollLines.runId))
        .where(eq(schema.payrollLines.staffId, staffId)).orderBy(desc(schema.payrollRuns.period)).all()
    : [];
  return { staff: s, components, loans, slips };
}

export type StaffInput = {
  employeeId?: string; firstName: string; lastName: string; jobTitle: string; department: string; employmentType?: "full_time" | "part_time" | "contract";
  startDate: string; phone?: string; email?: string; bankName?: string; accountNumber?: string; accountName?: string; basicSalaryKobo: number; pensionPin?: string; taxId?: string;
};

export function saveStaff(ctx: Ctx, input: StaffInput, staffId?: string) {
  assertCan(ctx, "staff.manage");
  if (input.accountNumber && !/^\d{10}$/.test(input.accountNumber)) throw new DomainError("NUBAN account numbers have 10 digits.");
  if (input.basicSalaryKobo < 0) throw new DomainError("Salary can't be negative.");
  return db.transaction((tx) => {
    if (staffId) {
      const before = tx.select().from(schema.staff).where(and(eq(schema.staff.id, staffId), eq(schema.staff.schoolId, ctx.schoolId))).get();
      if (!before) throw new DomainError("Staff not found", "not_found");
      tx.update(schema.staff).set({ ...input, employeeId: input.employeeId || before.employeeId }).where(eq(schema.staff.id, staffId)).run();
      audit(tx, ctx, { action: "staff.updated", entityType: "staff", entityId: staffId, summary: `Updated staff record ${input.firstName} ${input.lastName}`, before: { ...before, accountNumber: "redacted" }, after: { ...input, accountNumber: "redacted" } });
      return staffId;
    }
    const n = tx.select().from(schema.staff).where(eq(schema.staff.schoolId, ctx.schoolId)).all().length + 1;
    const id = newId();
    tx.insert(schema.staff).values({ id, schoolId: ctx.schoolId, ...input, employeeId: input.employeeId || `EMP-${String(n).padStart(3, "0")}` }).run();
    audit(tx, ctx, { action: "staff.created", entityType: "staff", entityId: id, summary: `Added staff ${input.firstName} ${input.lastName}` });
    return id;
  });
}

export function addLoan(ctx: Ctx, input: { staffId: string; type: "advance" | "loan"; principalKobo: number; monthlyRecoveryKobo: number; reason: string; startPeriod: string }) {
  assertCan(ctx, "staff.manage");
  if (input.principalKobo <= 0 || input.monthlyRecoveryKobo <= 0) throw new DomainError("Amounts must be greater than zero.");
  const id = newId();
  db.insert(schema.staffLoans).values({ id, schoolId: ctx.schoolId, ...input }).run();
  audit(db, ctx, { action: "staff.loan_created", entityType: "staff", entityId: input.staffId, summary: `${input.type === "advance" ? "Salary advance" : "Loan"} of ${naira(input.principalKobo)} recorded` });
  return id;
}

export function addComponent(ctx: Ctx, input: { staffId: string | null; name: string; type: "allowance" | "deduction" | "bonus"; calc: "fixed" | "percent_of_basic"; value: number; recurring: boolean; period?: string | null; statutory?: "none" | "pension" | "paye" | "nhf" }) {
  assertCan(ctx, "staff.manage");
  const id = newId();
  db.insert(schema.salaryComponents).values({ id, schoolId: ctx.schoolId, ...input, statutory: input.statutory ?? "none", period: input.period ?? null }).run();
  audit(db, ctx, { action: "salary_component.created", entityType: "salary_component", entityId: id, summary: `Added ${input.type} “${input.name}”${input.staffId ? "" : " (all staff)"}` });
  return id;
}

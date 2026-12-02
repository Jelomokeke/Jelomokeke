import { and, asc, desc, eq, gte, inArray, lte, sql } from "drizzle-orm";
import { db, schema } from "@/server/db";
import { newId, seq } from "@/lib/ids";
import { nowIso, today } from "@/lib/dates";
import { naira } from "@/lib/money";
import type { ExpenseSplit } from "@/server/db/schema";
import { assertCan, audit, DomainError, getSchool, nextNumber, notify, type Ctx, type Tx } from "./core";
import { getTerm, listTerms } from "./academic";

export function listExpenseCategories(schoolId: string) {
  return db.select().from(schema.expenseCategories).where(eq(schema.expenseCategories.schoolId, schoolId)).orderBy(asc(schema.expenseCategories.name)).all();
}

export type ExpenseInput = {
  date: string; payee: string; categoryId: string; description: string; amountKobo: number; method: string; campusId?: string | null;
  recurring?: "none" | "monthly" | "termly"; splits?: ExpenseSplit[] | null; attachmentName?: string | null; attachmentPath?: string | null; submit?: boolean;
};

function termForDate(schoolId: string, date: string, tx: Tx = db) {
  return listTerms(schoolId, tx).find((t) => t.startDate <= date && date <= t.endDate) ?? listTerms(schoolId, tx).filter((t) => t.startDate <= date).pop() ?? null;
}

function thresholdFor(schoolId: string, categoryId: string) {
  const school = getSchool(schoolId);
  const cat = db.select().from(schema.expenseCategories).where(eq(schema.expenseCategories.id, categoryId)).get();
  return cat?.approvalThresholdKobo ?? school.settings.expenseApprovalThresholdKobo;
}

export function createExpense(ctx: Ctx, input: ExpenseInput, opts: { at?: string; autoApprove?: boolean } = {}) {
  assertCan(ctx, "expenses.create");
  if (!(input.amountKobo > 0)) throw new DomainError("Amount must be greater than zero.");
  if (!input.payee.trim() || !input.description.trim()) throw new DomainError("Payee and description are required.");
  if (input.splits?.length) {
    const s = input.splits.reduce((a, x) => a + x.amountKobo, 0);
    if (s !== input.amountKobo) throw new DomainError(`Split allocation (${naira(s)}) must equal the expense amount (${naira(input.amountKobo)}).`);
  }
  const school = getSchool(ctx.schoolId);
  const threshold = thresholdFor(ctx.schoolId, input.categoryId);
  const needsApproval = input.amountKobo > threshold;
  return db.transaction((tx) => {
    const id = newId();
    const number = seq(school.expensePrefix, nextNumber(tx, ctx.schoolId, "nextExpenseNo"));
    const term = termForDate(ctx.schoolId, input.date, tx);
    const canSelfApprove = !needsApproval || opts.autoApprove;
    const status = input.submit === false ? "draft" : canSelfApprove ? "approved" : "submitted";
    tx.insert(schema.expenses).values({
      id, schoolId: ctx.schoolId, number, date: input.date, payee: input.payee.trim(), categoryId: input.categoryId, description: input.description.trim(),
      amountKobo: input.amountKobo, method: input.method, campusId: input.campusId ?? null, termId: term?.id ?? null, status,
      splits: input.splits?.length ? input.splits : null, recurring: input.recurring ?? "none", attachmentName: input.attachmentName ?? null,
      attachmentPath: input.attachmentPath ?? null, recordedBy: ctx.userId, recordedByName: ctx.userName,
      approvedBy: status === "approved" ? (opts.autoApprove ? ctx.userId : "auto") : null,
      approvedByName: status === "approved" ? (opts.autoApprove ? ctx.userName : "Auto (below threshold)") : null,
      approvedAt: status === "approved" ? (opts.at ?? nowIso()) : null, createdAt: opts.at ?? nowIso(),
    }).run();
    audit(tx, ctx, { action: "expense.created", entityType: "expense", entityId: id, summary: `${number}: ${naira(input.amountKobo)} to ${input.payee} (${status})`, at: opts.at });
    if (status === "submitted") {
      notify(tx, ctx.schoolId, { roles: ["proprietor", "accountant"], type: "expense", severity: "warning", title: `Expense ${number} needs approval`, body: `${naira(input.amountKobo)} to ${input.payee} exceeds the ${naira(threshold)} threshold.`, link: `/expenses?status=submitted` });
    }
    if (term) checkBudget(tx, ctx.schoolId, term.id, input.categoryId);
    return { id, number, status };
  });
}

export function decideExpense(ctx: Ctx, expenseId: string, decision: "approve" | "reject" | "pay" | "reverse" | "submit", opts: { reason?: string; reference?: string; at?: string } = {}) {
  if (decision === "submit") assertCan(ctx, "expenses.create");
  else assertCan(ctx, "expenses.approve");
  const school = getSchool(ctx.schoolId);
  return db.transaction((tx) => {
    const e = tx.select().from(schema.expenses).where(and(eq(schema.expenses.id, expenseId), eq(schema.expenses.schoolId, ctx.schoolId))).get();
    if (!e) throw new DomainError("Expense not found", "not_found");
    const at = opts.at ?? nowIso();
    const allowed: Record<string, string[]> = { submit: ["draft"], approve: ["submitted"], reject: ["submitted"], pay: ["approved"], reverse: ["approved", "paid"] };
    if (!allowed[decision]!.includes(e.status)) throw new DomainError(`Can't ${decision} an expense that is ${e.status}.`);
    if (decision === "approve" && school.settings.makerChecker && e.recordedBy === ctx.userId && !ctx.roles.includes("proprietor")) {
      throw new DomainError("Maker-checker is on: you can't approve an expense you recorded.");
    }
    if ((decision === "reject" || decision === "reverse") && !opts.reason?.trim()) throw new DomainError("A reason is required.");
    const set: Partial<typeof schema.expenses.$inferInsert> = {};
    if (decision === "submit") set.status = e.amountKobo > thresholdFor(ctx.schoolId, e.categoryId) ? "submitted" : "approved";
    if (decision === "approve") Object.assign(set, { status: "approved", approvedBy: ctx.userId, approvedByName: ctx.userName, approvedAt: at });
    if (decision === "reject") Object.assign(set, { status: "rejected", rejectionReason: opts.reason });
    if (decision === "pay") Object.assign(set, { status: "paid", paidAt: at, paymentReference: opts.reference ?? null });
    if (decision === "reverse") Object.assign(set, { status: "reversed", reversalReason: opts.reason });
    tx.update(schema.expenses).set(set).where(eq(schema.expenses.id, expenseId)).run();
    audit(tx, ctx, { action: `expense.${decision}`, entityType: "expense", entityId: expenseId, summary: `${e.number} ${set.status}${opts.reason ? `: ${opts.reason}` : ""}`, before: { status: e.status }, after: set, at });
    if (e.termId) checkBudget(tx, ctx.schoolId, e.termId, e.categoryId);
  });
}

const SPEND_STATUSES = ["approved", "paid"] as const;

/** Notify finance users when a budget line crosses configured thresholds (deduped per threshold). */
export function checkBudget(tx: Tx, schoolId: string, termId: string, categoryId: string) {
  const budget = tx.select().from(schema.budgets).where(and(eq(schema.budgets.termId, termId), eq(schema.budgets.categoryId, categoryId))).get();
  if (!budget || budget.amountKobo <= 0) return;
  const spent = tx.select({ v: sql<number>`coalesce(sum(${schema.expenses.amountKobo}),0)` }).from(schema.expenses)
    .where(and(eq(schema.expenses.termId, termId), eq(schema.expenses.categoryId, categoryId), inArray(schema.expenses.status, [...SPEND_STATUSES]))).get()!.v;
  const school = getSchool(schoolId, tx);
  const cat = tx.select().from(schema.expenseCategories).where(eq(schema.expenseCategories.id, categoryId)).get();
  const usedPct = (spent / budget.amountKobo) * 100;
  for (const th of [...school.settings.budgetAlertThresholds].sort((a, b) => b - a)) {
    if (usedPct >= th) {
      notify(tx, schoolId, {
        roles: ["proprietor", "bursar", "accountant"], type: "budget", severity: th >= 100 ? "critical" : "warning",
        title: `${cat?.name ?? "Budget"} at ${Math.round(usedPct)}% of budget`,
        body: `${naira(spent)} of ${naira(budget.amountKobo)} used this term.`, link: "/budgets", dedupeKey: `budget:${budget.id}:${th}`,
      });
      break;
    }
  }
}

export function listExpenses(ctx: Ctx, f: { status?: string; categoryId?: string; from?: string; to?: string; q?: string; termId?: string } = {}) {
  assertCan(ctx, "expenses.view");
  const conds = [eq(schema.expenses.schoolId, ctx.schoolId)];
  if (f.status) conds.push(eq(schema.expenses.status, f.status as never));
  if (f.categoryId) conds.push(eq(schema.expenses.categoryId, f.categoryId));
  if (f.termId) conds.push(eq(schema.expenses.termId, f.termId));
  if (f.from) conds.push(gte(schema.expenses.date, f.from));
  if (f.to) conds.push(lte(schema.expenses.date, f.to));
  if (f.q) conds.push(sql`(lower(${schema.expenses.payee}) like ${`%${f.q.toLowerCase()}%`} or lower(${schema.expenses.description}) like ${`%${f.q.toLowerCase()}%`} or lower(${schema.expenses.number}) like ${`%${f.q.toLowerCase()}%`})`);
  return db.select({ e: schema.expenses, category: schema.expenseCategories.name })
    .from(schema.expenses)
    .innerJoin(schema.expenseCategories, eq(schema.expenseCategories.id, schema.expenses.categoryId))
    .where(and(...conds)).orderBy(desc(schema.expenses.date), desc(schema.expenses.number)).all();
}

export function budgetVariance(ctx: Ctx, termId: string) {
  assertCan(ctx, "expenses.view");
  const term = getTerm(ctx.schoolId, termId);
  const cats = listExpenseCategories(ctx.schoolId);
  const budgets = db.select().from(schema.budgets).where(and(eq(schema.budgets.schoolId, ctx.schoolId), eq(schema.budgets.termId, termId))).all();
  const ex = db.select().from(schema.expenses).where(and(eq(schema.expenses.schoolId, ctx.schoolId), eq(schema.expenses.termId, termId))).all();
  const elapsed = Math.min(1, Math.max(0, (Date.parse(today()) - Date.parse(term.startDate)) / (Date.parse(term.endDate) - Date.parse(term.startDate) || 1)));
  const rows = cats.map((c) => {
    const b = budgets.find((x) => x.categoryId === c.id);
    const actual = ex.filter((e) => e.categoryId === c.id && (e.status === "approved" || e.status === "paid")).reduce((a, e) => a + e.amountKobo, 0);
    const committed = ex.filter((e) => e.categoryId === c.id && e.status === "submitted").reduce((a, e) => a + e.amountKobo, 0);
    const budget = b?.amountKobo ?? 0;
    const forecast = elapsed > 0.05 ? Math.round(actual / elapsed) : actual;
    return {
      categoryId: c.id, category: c.name, budgetId: b?.id ?? null, budgetKobo: budget, actualKobo: actual, committedKobo: committed,
      remainingKobo: budget - actual - committed, varianceKobo: budget - actual, utilization: budget ? (actual / budget) * 100 : null,
      forecastKobo: forecast, forecastOverspend: budget > 0 && forecast > budget,
    };
  });
  return { term, elapsed, rows: rows.filter((r) => r.budgetKobo > 0 || r.actualKobo > 0 || r.committedKobo > 0) };
}

export function saveBudget(ctx: Ctx, termId: string, categoryId: string, amountKobo: number) {
  assertCan(ctx, "budgets.manage");
  if (amountKobo < 0) throw new DomainError("Budget can't be negative.");
  const existing = db.select().from(schema.budgets).where(and(eq(schema.budgets.termId, termId), eq(schema.budgets.categoryId, categoryId), eq(schema.budgets.schoolId, ctx.schoolId))).get();
  db.transaction((tx) => {
    if (existing) tx.update(schema.budgets).set({ amountKobo }).where(eq(schema.budgets.id, existing.id)).run();
    else tx.insert(schema.budgets).values({ id: newId(), schoolId: ctx.schoolId, termId, categoryId, amountKobo }).run();
    audit(tx, ctx, { action: "budget.saved", entityType: "budget", entityId: existing?.id, summary: `Budget set to ${naira(amountKobo)}`, before: existing ? { amountKobo: existing.amountKobo } : null, after: { amountKobo } });
    checkBudget(tx, ctx.schoolId, termId, categoryId);
  });
}

"use server";

import { actionCtx } from "@/server/auth";
import { run } from "./run";
import * as rollover from "@/server/services/rollover";
import * as payroll from "@/server/services/payroll";
import * as expenses from "@/server/services/expenses";
import * as ops from "@/server/services/operations";
import { parseNaira, naira } from "@/lib/money";
import { DomainError } from "@/server/services/core";
import type { RolloverDecision } from "@/server/db/schema";
import { saveUpload } from "@/server/uploads";

const kobo = (v: string) => {
  const k = parseNaira(v);
  if (k === null) throw new DomainError(`“${v}” isn't a valid amount.`);
  return k;
};

// ── Rollover ──
export async function saveRolloverAction(fromTermId: string, toTermId: string, overrides: RolloverDecision[]) {
  return run(async () => rollover.saveRolloverDraft(await actionCtx("rollover.prepare"), fromTermId, toTermId, overrides), "Rollover plan saved as draft.");
}
export async function publishRolloverAction(rolloverId: string) {
  return run(async () => rollover.publishRollover(await actionCtx("rollover.publish"), rolloverId), (s) => `Rollover published: ${s.promoted} promoted, ${s.graduated} graduated, ${naira(s.arrearsKobo, { decimals: false })} arrears carried.`);
}
export async function rollbackRolloverAction(rolloverId: string, reason: string) {
  return run(async () => rollover.rollbackRollover(await actionCtx("rollover.publish"), rolloverId, reason), "Rollover rolled back.");
}

// ── Payroll ──
export async function preparePayrollAction(period: string, payDate: string) {
  return run(async () => payroll.preparePayroll(await actionCtx("payroll.prepare"), period, payDate), "Payroll prepared as a draft.");
}
export async function advancePayrollAction(runId: string, action: "review" | "approve" | "disburse" | "cancel", note?: string) {
  return run(async () => payroll.advancePayroll(await actionCtx(), runId, action, { reference: note, note }), `Payroll ${action === "review" ? "marked reviewed" : action === "approve" ? "approved" : action === "disburse" ? "marked disbursed" : "cancelled"}.`);
}
export async function saveStaffAction(input: Omit<payroll.StaffInput, "basicSalaryKobo"> & { basicSalary: string; id?: string }) {
  return run(async () => {
    const { basicSalary, id, ...rest } = input;
    return payroll.saveStaff(await actionCtx("staff.manage"), { ...rest, basicSalaryKobo: kobo(basicSalary) }, id);
  }, "Staff record saved.");
}
export async function addLoanAction(input: { staffId: string; type: "advance" | "loan"; principal: string; monthly: string; reason: string; startPeriod: string }) {
  return run(async () => payroll.addLoan(await actionCtx("staff.manage"), { staffId: input.staffId, type: input.type, principalKobo: kobo(input.principal), monthlyRecoveryKobo: kobo(input.monthly), reason: input.reason, startPeriod: input.startPeriod }), "Recorded. Recovery starts on the next payroll.");
}
export async function addComponentAction(input: { staffId: string | null; name: string; type: "allowance" | "deduction" | "bonus"; calc: "fixed" | "percent_of_basic"; value: string; recurring: boolean; period?: string }) {
  return run(async () => payroll.addComponent(await actionCtx("staff.manage"), { ...input, value: input.calc === "fixed" ? kobo(input.value) : Math.round(Number(input.value) * 100) }), "Pay component added.");
}

// ── Expenses ──
export async function createExpenseAction(form: FormData) {
  return run(async () => {
    const ctx = await actionCtx("expenses.create");
    const file = form.get("attachment");
    const upload = file instanceof File && file.size > 0 ? await saveUpload(ctx.schoolId, "expenses", file) : null;
    const splitsRaw = String(form.get("splits") ?? "");
    const splits = splitsRaw ? (JSON.parse(splitsRaw) as { categoryId: string; amount: string }[]).filter((s) => s.amount).map((s) => ({ categoryId: s.categoryId, amountKobo: kobo(s.amount) })) : null;
    return expenses.createExpense(ctx, {
      date: String(form.get("date")), payee: String(form.get("payee") ?? ""), categoryId: String(form.get("categoryId")), description: String(form.get("description") ?? ""),
      amountKobo: kobo(String(form.get("amount") ?? "")), method: String(form.get("method") ?? "bank_transfer"), recurring: (String(form.get("recurring") ?? "none") as "none"),
      splits: splits?.length ? splits : null, attachmentName: upload?.name ?? null, attachmentPath: upload?.path ?? null, submit: form.get("submit") !== "draft",
    });
  }, (r) => (r.status === "submitted" ? `${r.number} submitted for approval.` : r.status === "draft" ? `${r.number} saved as draft.` : `${r.number} recorded and approved (below threshold).`));
}
export async function decideExpenseAction(id: string, decision: "approve" | "reject" | "pay" | "reverse" | "submit", reason?: string) {
  return run(async () => expenses.decideExpense(await actionCtx(), id, decision, { reason, reference: reason }), `Expense ${decision === "pay" ? "marked paid" : decision + "d"}.`);
}
export async function saveBudgetAction(termId: string, categoryId: string, amount: string) {
  return run(async () => expenses.saveBudget(await actionCtx("budgets.manage"), termId, categoryId, kobo(amount)), "Budget saved.");
}

// ── Inventory ──
export async function moveStockAction(input: { itemId: string; type: "receive" | "issue" | "return" | "damage" | "adjust"; quantity: number; unitCost?: string; note?: string }) {
  return run(async () => ops.moveStock(await actionCtx("inventory.manage"), { ...input, unitCostKobo: input.unitCost ? kobo(input.unitCost) : undefined }), "Stock updated.");
}
export async function saveItemAction(input: { id?: string; name: string; category: "uniform" | "book" | "stationery" | "other"; size?: string; sku: string; price: string; cost: string; reorderLevel: number }) {
  return run(async () => ops.saveInventoryItem(await actionCtx("inventory.manage"), { name: input.name, category: input.category, size: input.size, sku: input.sku, priceKobo: kobo(input.price), costKobo: kobo(input.cost), reorderLevel: input.reorderLevel }, input.id), "Item saved.");
}

// ── Services ──
export async function saveServiceAction(input: { id?: string; type: "bus" | "club" | "meal" | "aftercare" | "other"; name: string; price: string; capacity?: number | null; schedule?: string; coordinator?: string; stops?: string }) {
  return run(async () => ops.saveService(await actionCtx("services.manage"), { type: input.type, name: input.name, priceKobo: kobo(input.price), capacity: input.capacity ?? null, schedule: input.schedule, coordinator: input.coordinator, stops: input.stops ? input.stops.split(",").map((s) => s.trim()).filter(Boolean) : [] }, input.id), "Service saved.");
}

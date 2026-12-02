"use server";

import { revalidatePath } from "next/cache";
import { actionCtx } from "@/server/auth";
import { run } from "./run";
import * as billing from "@/server/services/billing";
import * as payments from "@/server/services/payments";
import * as ops from "@/server/services/operations";
import { parseNaira, naira } from "@/lib/money";
import { DomainError } from "@/server/services/core";

const kobo = (v: string | number) => {
  const k = parseNaira(v);
  if (k === null) throw new DomainError(`“${v}” isn't a valid amount.`);
  return k;
};

// ── Fee templates ──
export async function saveTemplateAction(input: { termId: string; levelId: string; name: string; items: { categoryId: string; label: string; amount: string; isOptional: boolean }[] }) {
  return run(async () => {
    const ctx = await actionCtx("fees.manage");
    const id = billing.saveTemplate(ctx, { termId: input.termId, levelId: input.levelId, name: input.name, items: input.items.filter((i) => i.label.trim()).map((i) => ({ categoryId: i.categoryId, label: i.label, amountKobo: kobo(i.amount), isOptional: i.isOptional })) });
    revalidatePath("/fees");
    return id;
  }, "Fee template saved. Existing invoices keep their original snapshot.");
}

export async function copyTemplatesAction(fromTermId: string, toTermId: string, upliftPct: number) {
  return run(async () => {
    const ctx = await actionCtx("fees.manage");
    return billing.copyTemplates(ctx, fromTermId, toTermId, Math.round(upliftPct * 100));
  }, (n) => `Copied ${n} templates.`);
}

// ── Invoices ──
export async function generateDraftsAction(input: { termId: string; classIds: string[]; includeOptionalItemIds: string[] }) {
  return run(async () => {
    const ctx = await actionCtx("invoices.publish");
    return billing.generateDraftInvoices(ctx, input);
  }, (s) => `${s.created} draft invoices ready for review.`);
}

export async function publishInvoicesAction(ids: string[]) {
  return run(async () => {
    const ctx = await actionCtx("invoices.publish");
    const r = billing.publishInvoices(ctx, ids);
    revalidatePath("/invoices");
    return r;
  }, (r) => `Published ${r.published} invoice(s) totalling ${naira(r.totalKobo, { decimals: false })}.`);
}

export async function discardDraftsAction(ids: string[]) {
  return run(async () => billing.discardDrafts(await actionCtx("invoices.publish"), ids), (n) => `Discarded ${n} draft(s).`);
}

export async function adjustmentAction(input: { invoiceId: string; type: "debit" | "credit" | "waiver"; amount: string; reason: string; lineId?: string; description?: string }) {
  return run(async () => billing.addAdjustment(await actionCtx("invoices.adjust"), { ...input, amountKobo: kobo(input.amount) }), (n) => `${n} recorded.`);
}

export async function cancelInvoiceAction(invoiceId: string, reason: string) {
  return run(async () => billing.cancelInvoice(await actionCtx("invoices.adjust"), invoiceId, reason), "Invoice cancelled.");
}

export async function disputeAction(invoiceId: string, disputed: boolean, note: string) {
  return run(async () => billing.setDispute(await actionCtx("invoices.adjust"), invoiceId, disputed, note), disputed ? "Marked as disputed." : "Dispute resolved.");
}

export async function adHocInvoiceAction(input: { studentId: string; termId: string; dueDate: string; lines: { description: string; categoryId?: string; quantity: number; unit: string; inventoryItemId?: string }[] }) {
  return run(async () => billing.createAdHocInvoice(await actionCtx("invoices.publish"), {
    ...input, publish: true, lines: input.lines.map((l) => ({ ...l, unitKobo: kobo(l.unit) })),
  }), "One-off invoice issued.");
}

// ── Payments ──
export async function previewAllocationAction(householdId: string, amount: string) {
  return run(async () => {
    const ctx = await actionCtx("payments.record");
    const k = parseNaira(amount) ?? 0;
    return { lines: payments.openLinesForHousehold(ctx.schoolId, householdId), plan: payments.suggestAllocation(ctx.schoolId, householdId, k) };
  });
}

export async function duplicateCheckAction(input: { householdId: string; amount: string; transactionDate: string; reference?: string }) {
  const ctx = await actionCtx("payments.record");
  const k = parseNaira(input.amount);
  if (!k) return [];
  return payments.findPossibleDuplicates(ctx.schoolId, { householdId: input.householdId, amountKobo: k, transactionDate: input.transactionDate, reference: input.reference }).map((p) => ({ id: p.id, receiptNo: p.receiptNo, amountKobo: p.amountKobo, transactionDate: p.transactionDate, reference: p.reference }));
}

export async function recordPaymentAction(input: { householdId: string; amount: string; method: string; reference?: string; payerName?: string; transactionDate: string; notes?: string; idempotencyKey: string; allocations: { invoiceLineId: string; amount: string }[] }) {
  return run(async () => {
    const ctx = await actionCtx("payments.record");
    const r = payments.recordPayment(ctx, {
      householdId: input.householdId, amountKobo: kobo(input.amount), method: input.method, reference: input.reference, payerName: input.payerName,
      transactionDate: input.transactionDate, notes: input.notes, idempotencyKey: input.idempotencyKey,
      allocations: input.allocations.filter((a) => a.amount && parseNaira(a.amount)).map((a) => ({ invoiceLineId: a.invoiceLineId, amountKobo: kobo(a.amount) })),
    });
    revalidatePath("/payments");
    return r;
  }, (r) => (r.duplicate ? `Already recorded as ${r.receiptNo} — no duplicate created.` : `Receipt ${r.receiptNo} issued.`));
}

export async function allocateFundsAction(input: { paymentId?: string; creditId?: string; allocations: { invoiceLineId: string; amount: string }[] }) {
  return run(async () => payments.allocateFunds(await actionCtx("payments.record"), { ...input, allocations: input.allocations.filter((a) => parseNaira(a.amount)).map((a) => ({ invoiceLineId: a.invoiceLineId, amountKobo: kobo(a.amount) })) }), (t) => `Allocated ${naira(t)}.`);
}

export async function reversePaymentAction(paymentId: string, reason: string) {
  return run(async () => payments.reversePayment(await actionCtx("payments.reverse"), paymentId, reason), "Payment reversed. Balances updated; the receipt remains on record.");
}

export async function reverseAllocationAction(allocationId: string, reason: string) {
  return run(async () => payments.reverseAllocation(await actionCtx("payments.reverse"), allocationId, reason), "Allocation reversed; funds returned to unallocated credit.");
}

export async function refundAction(input: { paymentId: string; amount: string; method: string; reference?: string; reason: string }) {
  return run(async () => payments.refundPayment(await actionCtx("payments.refund"), { ...input, amountKobo: kobo(input.amount) }), "Refund recorded.");
}

export async function receiptEventAction(paymentId: string, type: "printed" | "downloaded" | "shared_whatsapp" | "emailed") {
  return run(async () => payments.logReceiptEvent(await actionCtx("payments.view"), paymentId, type));
}

// ── Discounts ──
export async function assignDiscountAction(input: { studentId: string; schemeId: string; termId?: string | null; reason: string }) {
  return run(async () => ops.assignDiscount(await actionCtx("discounts.manage"), input), (r) => (r.pending ? "Discount requested — awaiting proprietor approval." : "Discount granted. It applies from the next invoice generated."));
}

export async function decideDiscountAction(id: string, decision: "approved" | "rejected" | "revoked", reason?: string) {
  return run(async () => ops.decideDiscount(await actionCtx(decision === "revoked" ? "discounts.manage" : "discounts.approve"), id, decision, reason), `Discount ${decision}.`);
}

export async function applySiblingAction(schemeId: string, studentIds: string[]) {
  return run(async () => {
    const ctx = await actionCtx("discounts.manage");
    let n = 0;
    for (const id of studentIds) { ops.assignDiscount(ctx, { studentId: id, schemeId, reason: "Sibling rule (bulk, previewed)" }); n++; }
    return n;
  }, (n) => `Sibling discount assigned to ${n} student(s).`);
}

export async function saveSchemeAction(input: { id?: string; name: string; type: "sibling" | "staff_child" | "scholarship" | "hardship" | "early_payment" | "waiver" | "other"; valueType: "percent" | "fixed"; value: string; categoryIds: string[]; stackable: boolean; priority: number; maxBeneficiaries?: number | null; sponsor?: string; requiresApproval: boolean; active: boolean; description?: string }) {
  return run(async () => {
    const ctx = await actionCtx("discounts.manage");
    const value = input.valueType === "percent" ? Math.round(Number(input.value) * 100) : kobo(input.value);
    if (!Number.isFinite(value)) throw new DomainError("Invalid value");
    const { id, ...rest } = input;
    return ops.saveScheme(ctx, { ...rest, value, maxBeneficiaries: input.maxBeneficiaries ?? null, sponsor: input.sponsor ?? null, description: input.description ?? null }, id);
  }, "Discount scheme saved.");
}

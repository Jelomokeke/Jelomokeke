import { and, asc, eq, inArray } from "drizzle-orm";
import { db, schema } from "@/server/db";
import { assertCan, type Ctx } from "./core";
import { listTerms } from "./academic";

export type LedgerEntry = {
  date: string;
  sortKey: string;
  termId: string;
  type: "charge" | "discount" | "debit_note" | "credit_note" | "payment" | "payment_reversal" | "credit_applied";
  description: string;
  reference: string;
  debitKobo: number; // increases what is owed
  creditKobo: number; // reduces what is owed
  balanceKobo: number; // running
  link?: string;
};

/**
 * Chronological student ledger built from posted records only (invoices, discounts, adjustments,
 * allocations and their reversals). The closing balance always equals the sum of open invoice balances.
 */
export function studentLedger(ctx: Ctx, studentId: string) {
  assertCan(ctx, "fees.view");
  const invoices = db.select().from(schema.invoices)
    .where(and(eq(schema.invoices.schoolId, ctx.schoolId), eq(schema.invoices.studentId, studentId), inArray(schema.invoices.status, ["issued", "part_paid", "paid", "overdue", "disputed", "cancelled"]))).all();
  const invIds = invoices.map((i) => i.id);
  const lines = invIds.length ? db.select().from(schema.invoiceLines).where(inArray(schema.invoiceLines.invoiceId, invIds)).all() : [];
  const adjustments = invIds.length ? db.select().from(schema.invoiceAdjustments).where(inArray(schema.invoiceAdjustments.invoiceId, invIds)).all() : [];
  const allocs = db.select({ a: schema.allocations, p: schema.payments })
    .from(schema.allocations)
    .leftJoin(schema.payments, eq(schema.payments.id, schema.allocations.paymentId))
    .where(and(eq(schema.allocations.schoolId, ctx.schoolId), eq(schema.allocations.studentId, studentId))).orderBy(asc(schema.allocations.createdAt)).all();

  const entries: Omit<LedgerEntry, "balanceKobo">[] = [];
  for (const inv of invoices) {
    const date = inv.issueDate ?? inv.createdAt.slice(0, 10);
    const sortKey = inv.publishedAt ?? inv.createdAt;
    const invLines = lines.filter((l) => l.invoiceId === inv.id && l.kind !== "adjustment");
    const gross = invLines.reduce((a, l) => a + l.amountKobo, 0);
    const disc = invLines.reduce((a, l) => a + l.discountKobo, 0);
    entries.push({ date, sortKey: sortKey + "0", termId: inv.termId, type: "charge", description: `${inv.kind === "opening_balance" ? "Opening balance" : inv.kind === "ad_hoc" ? "One-off charges" : "Term fees"} (${invLines.length} item${invLines.length === 1 ? "" : "s"})`, reference: inv.number ?? "", debitKobo: gross, creditKobo: 0, link: `/invoices/${inv.id}` });
    if (disc) entries.push({ date, sortKey: sortKey + "1", termId: inv.termId, type: "discount", description: "Discounts & scholarships", reference: inv.number ?? "", debitKobo: 0, creditKobo: disc, link: `/invoices/${inv.id}` });
    if (inv.status === "cancelled") {
      const net = gross - disc;
      entries.push({ date, sortKey: sortKey + "2", termId: inv.termId, type: "credit_note", description: `Invoice cancelled: ${inv.cancelReason ?? ""}`, reference: inv.number ?? "", debitKobo: 0, creditKobo: net, link: `/invoices/${inv.id}` });
    }
  }
  for (const adj of adjustments) {
    const inv = invoices.find((i) => i.id === adj.invoiceId)!;
    entries.push({
      date: adj.createdAt.slice(0, 10), sortKey: adj.createdAt, termId: inv.termId, type: adj.type === "debit" ? "debit_note" : "credit_note",
      description: `${adj.type === "debit" ? "Debit note" : adj.type === "waiver" ? "Waiver" : "Credit note"}: ${adj.reason}`, reference: adj.number,
      debitKobo: adj.type === "debit" ? adj.amountKobo : 0, creditKobo: adj.type === "debit" ? 0 : adj.amountKobo, link: `/invoices/${inv.id}`,
    });
  }
  for (const { a, p } of allocs) {
    const inv = invoices.find((i) => i.id === a.invoiceId);
    const termId = inv?.termId ?? "";
    entries.push({
      date: (p?.transactionDate ?? a.createdAt.slice(0, 10)), sortKey: a.createdAt, termId, type: a.creditId ? "credit_applied" : "payment",
      description: a.creditId ? "Credit applied" : `Payment · ${p?.method.replace("_", " ")}${p?.reference ? ` · ${p.reference}` : ""}`,
      reference: p?.receiptNo ?? "Credit", debitKobo: 0, creditKobo: a.amountKobo, link: p ? `/payments/${p.id}` : undefined,
    });
    if (a.status === "reversed") {
      entries.push({
        date: (a.reversedAt ?? a.createdAt).slice(0, 10), sortKey: a.reversedAt ?? a.createdAt, termId, type: "payment_reversal",
        description: `Reversal: ${a.reversalReason ?? ""}`, reference: p?.receiptNo ?? "", debitKobo: a.amountKobo, creditKobo: 0, link: p ? `/payments/${p.id}` : undefined,
      });
    }
  }
  entries.sort((x, y) => x.sortKey.localeCompare(y.sortKey));
  let bal = 0;
  const withBal: LedgerEntry[] = entries.map((e) => {
    bal += e.debitKobo - e.creditKobo;
    return { ...e, balanceKobo: bal };
  });

  // Per-term opening / charges / payments / closing.
  const terms = listTerms(ctx.schoolId).filter((t) => withBal.some((e) => e.termId === t.id));
  let opening = 0;
  const termSummaries = terms.map((t) => {
    const te = withBal.filter((e) => e.termId === t.id);
    const charges = te.filter((e) => e.type === "charge" || e.type === "debit_note" || e.type === "payment_reversal").reduce((a, e) => a + e.debitKobo, 0);
    const reductions = te.filter((e) => e.type === "discount" || e.type === "credit_note").reduce((a, e) => a + e.creditKobo, 0);
    const paid = te.filter((e) => e.type === "payment" || e.type === "credit_applied").reduce((a, e) => a + e.creditKobo, 0);
    const closing = opening + charges - reductions - paid;
    const s = { termId: t.id, label: t.label, openingKobo: opening, chargesKobo: charges, reductionsKobo: reductions, paymentsKobo: paid, closingKobo: closing };
    opening = closing;
    return s;
  });
  return { entries: withBal, termSummaries, closingKobo: bal };
}

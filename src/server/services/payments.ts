import { and, desc, eq, gte, inArray, lte, ne, notInArray, sql } from "drizzle-orm";
import { db, schema } from "@/server/db";
import { newId, seq } from "@/lib/ids";
import { addDays, nowIso, today } from "@/lib/dates";
import { naira } from "@/lib/money";
import { fullName } from "@/lib/utils";
import { assertCan, audit, DomainError, getSchool, nextNumber, notify, timeline, type Ctx, type Tx } from "./core";
import { recomputeInvoice } from "./billing";
import { planAllocation } from "./fee-engine";

export type OpenLine = {
  lineId: string;
  invoiceId: string;
  invoiceNumber: string;
  studentId: string;
  studentName: string;
  termId: string;
  termLabel: string;
  description: string;
  dueDate: string;
  issueOrder: string;
  priority: number;
  netKobo: number;
  paidKobo: number;
  balanceKobo: number;
};

/** All unpaid lines on a household's published invoices, oldest first. */
export function openLinesForHousehold(schoolId: string, householdId: string, tx: Tx = db): OpenLine[] {
  const rows = tx
    .select({ line: schema.invoiceLines, inv: schema.invoices, st: schema.students, term: schema.terms })
    .from(schema.invoiceLines)
    .innerJoin(schema.invoices, eq(schema.invoices.id, schema.invoiceLines.invoiceId))
    .innerJoin(schema.students, eq(schema.students.id, schema.invoices.studentId))
    .innerJoin(schema.terms, eq(schema.terms.id, schema.invoices.termId))
    .where(and(
      eq(schema.invoices.schoolId, schoolId), eq(schema.invoices.householdId, householdId),
      notInArray(schema.invoices.status, ["draft", "cancelled"]),
      sql`${schema.invoiceLines.netKobo} - ${schema.invoiceLines.paidKobo} > 0`,
    ))
    .all();
  return rows
    .map(({ line, inv, st, term }) => ({
      lineId: line.id, invoiceId: inv.id, invoiceNumber: inv.number ?? "", studentId: st.id, studentName: fullName(st),
      termId: term.id, termLabel: term.name, description: line.description, dueDate: inv.dueDate,
      issueOrder: `${term.startDate}|${inv.number}`, priority: line.priority, netKobo: line.netKobo, paidKobo: line.paidKobo,
      balanceKobo: line.netKobo - line.paidKobo,
    }))
    .sort((a, b) => a.dueDate.localeCompare(b.dueDate) || a.issueOrder.localeCompare(b.issueOrder) || a.priority - b.priority);
}

export function suggestAllocation(schoolId: string, householdId: string, amountKobo: number, opts: { studentIds?: string[] } = {}) {
  let lines = openLinesForHousehold(schoolId, householdId);
  if (opts.studentIds?.length) lines = lines.filter((l) => opts.studentIds!.includes(l.studentId));
  return planAllocation(amountKobo, lines);
}

export type RecordPaymentInput = {
  householdId: string;
  amountKobo: number;
  method: string;
  reference?: string | null;
  payerName?: string | null;
  payerPhone?: string | null;
  transactionDate: string;
  notes?: string | null;
  idempotencyKey?: string | null;
  /** Explicit allocations. Omit to auto-allocate oldest-first; pass [] to leave fully unallocated. */
  allocations?: { invoiceLineId: string; amountKobo: number }[];
  source?: "manual" | "gateway" | "import" | "bank_statement";
  at?: string;
};

/** Possible duplicates: same household & amount within 3 days, or a reused bank reference. */
export function findPossibleDuplicates(schoolId: string, input: { householdId: string; amountKobo: number; transactionDate: string; reference?: string | null }) {
  const near = db.select().from(schema.payments)
    .where(and(
      eq(schema.payments.schoolId, schoolId), ne(schema.payments.status, "reversed"),
      eq(schema.payments.householdId, input.householdId), eq(schema.payments.amountKobo, input.amountKobo),
      gte(schema.payments.transactionDate, addDays(input.transactionDate, -3)), lte(schema.payments.transactionDate, addDays(input.transactionDate, 3)),
    )).all();
  const byRef = input.reference?.trim()
    ? db.select().from(schema.payments)
        .where(and(eq(schema.payments.schoolId, schoolId), ne(schema.payments.status, "reversed"), eq(schema.payments.reference, input.reference.trim()))).all()
    : [];
  const m = new Map([...near, ...byRef].map((p) => [p.id, p]));
  return [...m.values()];
}

export function recordPayment(ctx: Ctx, input: RecordPaymentInput) {
  assertCan(ctx, "payments.record");
  if (!Number.isSafeInteger(input.amountKobo) || input.amountKobo <= 0) throw new DomainError("Enter an amount greater than zero.");
  if (!input.method) throw new DomainError("Choose a payment method.");
  if (!/^\d{4}-\d{2}-\d{2}$/.test(input.transactionDate)) throw new DomainError("Enter a valid transaction date.");
  if (input.transactionDate > today()) throw new DomainError("Transaction date can't be in the future.");
  const school = getSchool(ctx.schoolId);

  // Idempotency: a retried submission (double-click, flaky network) returns the original payment.
  if (input.idempotencyKey) {
    const existing = db.select().from(schema.payments)
      .where(and(eq(schema.payments.schoolId, ctx.schoolId), eq(schema.payments.idempotencyKey, input.idempotencyKey))).get();
    if (existing) return { paymentId: existing.id, receiptNo: existing.receiptNo, duplicate: true as const, allocatedKobo: existing.allocatedKobo, unallocatedKobo: existing.amountKobo - existing.allocatedKobo - existing.refundedKobo };
  }

  return db.transaction((tx) => {
    const hh = tx.select().from(schema.households).where(and(eq(schema.households.id, input.householdId), eq(schema.households.schoolId, ctx.schoolId))).get();
    if (!hh) throw new DomainError("Household not found", "not_found");

    const open = openLinesForHousehold(ctx.schoolId, hh.id, tx);
    const byLine = new Map(open.map((l) => [l.lineId, l]));
    const allocs = input.allocations ?? planAllocation(input.amountKobo, open).plan.map((p) => ({ invoiceLineId: p.lineId, amountKobo: p.amountKobo }));
    let allocated = 0;
    for (const a of allocs) {
      if (a.amountKobo <= 0) continue;
      const line = byLine.get(a.invoiceLineId);
      if (!line) throw new DomainError("One of the selected invoice items is not open for this household.");
      if (a.amountKobo > line.balanceKobo) throw new DomainError(`${line.studentName} · ${line.description}: allocation exceeds the outstanding ${naira(line.balanceKobo)}.`);
      allocated += a.amountKobo;
    }
    if (allocated > input.amountKobo) throw new DomainError("Allocated total cannot exceed the amount received.");

    const receiptNo = seq(school.receiptPrefix, nextNumber(tx, ctx.schoolId, "nextReceiptNo"));
    const paymentId = newId();
    const at = input.at ?? nowIso();
    tx.insert(schema.payments).values({
      id: paymentId, schoolId: ctx.schoolId, receiptNo, householdId: hh.id, amountKobo: input.amountKobo, currency: school.currency,
      method: input.method, reference: input.reference?.trim() || null, payerName: input.payerName?.trim() || null, payerPhone: input.payerPhone ?? null,
      transactionDate: input.transactionDate, receivedAt: at, receivedBy: ctx.userId, receivedByName: ctx.userName, notes: input.notes ?? null,
      status: allocated === input.amountKobo ? "allocated" : allocated > 0 ? "partially_allocated" : "confirmed",
      allocatedKobo: allocated, source: input.source ?? "manual", idempotencyKey: input.idempotencyKey ?? null, createdAt: at,
    }).run();

    const touchedInvoices = new Set<string>();
    const perStudent = new Map<string, number>();
    for (const a of allocs) {
      if (a.amountKobo <= 0) continue;
      const line = byLine.get(a.invoiceLineId)!;
      tx.insert(schema.allocations).values({
        id: newId(), schoolId: ctx.schoolId, paymentId, invoiceId: line.invoiceId, invoiceLineId: line.lineId, studentId: line.studentId,
        amountKobo: a.amountKobo, createdBy: ctx.userId, createdAt: at,
      }).run();
      touchedInvoices.add(line.invoiceId);
      perStudent.set(line.studentId, (perStudent.get(line.studentId) ?? 0) + a.amountKobo);
    }
    for (const id of touchedInvoices) recomputeInvoice(tx, id);
    for (const [studentId, amt] of perStudent) {
      timeline(tx, ctx, { studentId, type: "payment", title: `Payment received · ${receiptNo}`, detail: `${naira(amt)} via ${input.method.replace("_", " ")}`, refType: "payment", refId: paymentId, at });
    }
    tx.insert(schema.receiptEvents).values({ id: newId(), schoolId: ctx.schoolId, paymentId, type: "issued", actorName: ctx.userName, createdAt: at }).run();
    audit(tx, ctx, {
      action: "payment.recorded", entityType: "payment", entityId: paymentId,
      summary: `Recorded ${naira(input.amountKobo)} from ${hh.name} (${receiptNo})${input.amountKobo > allocated ? ` — ${naira(input.amountKobo - allocated)} held as credit` : ""}`,
      after: { amountKobo: input.amountKobo, allocatedKobo: allocated, method: input.method, reference: input.reference }, at,
    });
    if (input.amountKobo - allocated > 0 && input.source !== "import") {
      notify(tx, ctx.schoolId, { roles: ["bursar", "proprietor"], type: "payment", severity: "info", title: `Unallocated funds on ${receiptNo}`, body: `${naira(input.amountKobo - allocated)} from ${hh.name} is held as credit.`, link: `/payments/${paymentId}` });
    }
    return { paymentId, receiptNo, duplicate: false as const, allocatedKobo: allocated, unallocatedKobo: input.amountKobo - allocated };
  });
}

/** Allocate a payment's (or credit's) unallocated funds to open lines later — the exception queue workflow. */
export function allocateFunds(ctx: Ctx, input: { paymentId?: string; creditId?: string; allocations: { invoiceLineId: string; amountKobo: number }[] }) {
  assertCan(ctx, "payments.record");
  return db.transaction((tx) => {
    let householdId: string;
    let available: number;
    let label: string;
    if (input.paymentId) {
      const p = tx.select().from(schema.payments).where(and(eq(schema.payments.id, input.paymentId), eq(schema.payments.schoolId, ctx.schoolId))).get();
      if (!p) throw new DomainError("Payment not found", "not_found");
      if (p.status === "reversed") throw new DomainError("This payment was reversed.");
      householdId = p.householdId;
      available = p.amountKobo - p.allocatedKobo - p.refundedKobo;
      label = p.receiptNo;
    } else if (input.creditId) {
      const c = tx.select().from(schema.credits).where(and(eq(schema.credits.id, input.creditId), eq(schema.credits.schoolId, ctx.schoolId))).get();
      if (!c) throw new DomainError("Credit not found", "not_found");
      householdId = c.householdId;
      available = c.amountKobo - c.usedKobo;
      label = "credit";
    } else throw new DomainError("Nothing to allocate.");

    const open = new Map(openLinesForHousehold(ctx.schoolId, householdId, tx).map((l) => [l.lineId, l]));
    const total = input.allocations.reduce((a, b) => a + Math.max(0, b.amountKobo), 0);
    if (total <= 0) throw new DomainError("Enter at least one allocation.");
    if (total > available) throw new DomainError(`Only ${naira(available)} is available to allocate.`);
    const touched = new Set<string>();
    for (const a of input.allocations) {
      if (a.amountKobo <= 0) continue;
      const line = open.get(a.invoiceLineId);
      if (!line) throw new DomainError("Invoice item is not open for this household.");
      if (a.amountKobo > line.balanceKobo) throw new DomainError(`Allocation exceeds ${line.description} balance.`);
      tx.insert(schema.allocations).values({ id: newId(), schoolId: ctx.schoolId, paymentId: input.paymentId ?? null, creditId: input.creditId ?? null, invoiceId: line.invoiceId, invoiceLineId: line.lineId, studentId: line.studentId, amountKobo: a.amountKobo, createdBy: ctx.userId }).run();
      touched.add(line.invoiceId);
      timeline(tx, ctx, { studentId: line.studentId, type: "payment", title: `Credit applied from ${label}`, detail: `${naira(a.amountKobo)} to ${line.description}`, refType: input.paymentId ? "payment" : "credit", refId: input.paymentId ?? input.creditId });
    }
    if (input.paymentId) {
      const p = tx.select().from(schema.payments).where(eq(schema.payments.id, input.paymentId)).get()!;
      const allocated = p.allocatedKobo + total;
      tx.update(schema.payments).set({ allocatedKobo: allocated, status: allocated + p.refundedKobo >= p.amountKobo ? "allocated" : "partially_allocated" }).where(eq(schema.payments.id, p.id)).run();
    } else {
      const c = tx.select().from(schema.credits).where(eq(schema.credits.id, input.creditId!)).get()!;
      tx.update(schema.credits).set({ usedKobo: c.usedKobo + total }).where(eq(schema.credits.id, c.id)).run();
    }
    for (const id of touched) recomputeInvoice(tx, id);
    audit(tx, ctx, { action: "allocation.created", entityType: input.paymentId ? "payment" : "credit", entityId: input.paymentId ?? input.creditId, summary: `Allocated ${naira(total)} from ${label}` });
    return total;
  });
}

/** Reverse a posted payment. Never deletes: the payment and its allocations stay, flagged reversed. */
export function reversePayment(ctx: Ctx, paymentId: string, reason: string) {
  assertCan(ctx, "payments.reverse");
  if (!reason?.trim()) throw new DomainError("A reason is required to reverse a payment.");
  return db.transaction((tx) => {
    const p = tx.select().from(schema.payments).where(and(eq(schema.payments.id, paymentId), eq(schema.payments.schoolId, ctx.schoolId))).get();
    if (!p) throw new DomainError("Payment not found", "not_found");
    if (p.status === "reversed") throw new DomainError("This payment is already reversed.");
    if (p.refundedKobo > 0) throw new DomainError("This payment has refunds recorded against it; reverse the refund first.");
    const allocs = tx.select().from(schema.allocations).where(and(eq(schema.allocations.paymentId, paymentId), eq(schema.allocations.status, "active"))).all();
    const at = nowIso();
    tx.update(schema.allocations).set({ status: "reversed", reversedAt: at, reversalReason: reason }).where(and(eq(schema.allocations.paymentId, paymentId), eq(schema.allocations.status, "active"))).run();
    tx.update(schema.payments).set({ status: "reversed", reversedAt: at, reversedBy: ctx.userName, reversalReason: reason }).where(eq(schema.payments.id, paymentId)).run();
    for (const invId of new Set(allocs.map((a) => a.invoiceId))) recomputeInvoice(tx, invId);
    for (const sid of new Set(allocs.map((a) => a.studentId))) {
      timeline(tx, ctx, { studentId: sid, type: "payment", title: `Payment ${p.receiptNo} reversed`, detail: reason, refType: "payment", refId: p.id });
    }
    audit(tx, ctx, { action: "payment.reversed", entityType: "payment", entityId: p.id, summary: `Reversed ${p.receiptNo} (${naira(p.amountKobo)}): ${reason}`, before: { status: p.status, allocatedKobo: p.allocatedKobo }, after: { status: "reversed" } });
    notify(tx, ctx.schoolId, { roles: ["proprietor"], type: "payment", severity: "warning", title: `Receipt ${p.receiptNo} reversed`, body: `${ctx.userName}: ${reason}`, link: `/payments/${p.id}` });
  });
}

/** Undo a single allocation, returning the funds to the payment's unallocated balance. */
export function reverseAllocation(ctx: Ctx, allocationId: string, reason: string) {
  assertCan(ctx, "payments.reverse");
  if (!reason?.trim()) throw new DomainError("A reason is required.");
  return db.transaction((tx) => {
    const a = tx.select().from(schema.allocations).where(and(eq(schema.allocations.id, allocationId), eq(schema.allocations.schoolId, ctx.schoolId))).get();
    if (!a || a.status !== "active") throw new DomainError("Allocation not found or already reversed.");
    tx.update(schema.allocations).set({ status: "reversed", reversedAt: nowIso(), reversalReason: reason }).where(eq(schema.allocations.id, a.id)).run();
    if (a.paymentId) {
      const p = tx.select().from(schema.payments).where(eq(schema.payments.id, a.paymentId)).get()!;
      const allocated = p.allocatedKobo - a.amountKobo;
      tx.update(schema.payments).set({ allocatedKobo: allocated, status: allocated > 0 ? "partially_allocated" : "confirmed" }).where(eq(schema.payments.id, p.id)).run();
    } else if (a.creditId) {
      const c = tx.select().from(schema.credits).where(eq(schema.credits.id, a.creditId)).get()!;
      tx.update(schema.credits).set({ usedKobo: c.usedKobo - a.amountKobo }).where(eq(schema.credits.id, c.id)).run();
    }
    recomputeInvoice(tx, a.invoiceId);
    audit(tx, ctx, { action: "allocation.reversed", entityType: "allocation", entityId: a.id, summary: `Un-allocated ${naira(a.amountKobo)}: ${reason}` });
  });
}

export function refundPayment(ctx: Ctx, input: { paymentId: string; amountKobo: number; method: string; reference?: string; reason: string }) {
  assertCan(ctx, "payments.refund");
  if (!input.reason?.trim()) throw new DomainError("A reason is required.");
  return db.transaction((tx) => {
    const p = tx.select().from(schema.payments).where(and(eq(schema.payments.id, input.paymentId), eq(schema.payments.schoolId, ctx.schoolId))).get();
    if (!p || p.status === "reversed") throw new DomainError("Payment not found or reversed.");
    const available = p.amountKobo - p.allocatedKobo - p.refundedKobo;
    if (input.amountKobo <= 0 || input.amountKobo > available) throw new DomainError(`You can refund at most ${naira(available)} (the unallocated balance).`);
    tx.insert(schema.refunds).values({ id: newId(), schoolId: ctx.schoolId, paymentId: p.id, householdId: p.householdId, amountKobo: input.amountKobo, method: input.method, reference: input.reference ?? null, reason: input.reason, approvedBy: ctx.userName }).run();
    const refunded = p.refundedKobo + input.amountKobo;
    tx.update(schema.payments).set({ refundedKobo: refunded, status: p.allocatedKobo + refunded >= p.amountKobo ? "allocated" : "partially_allocated" }).where(eq(schema.payments.id, p.id)).run();
    audit(tx, ctx, { action: "payment.refunded", entityType: "payment", entityId: p.id, summary: `Refunded ${naira(input.amountKobo)} from ${p.receiptNo}: ${input.reason}` });
  });
}

export function logReceiptEvent(ctx: Ctx, paymentId: string, type: "printed" | "downloaded" | "shared_whatsapp" | "emailed") {
  assertCan(ctx, "payments.view");
  const p = db.select().from(schema.payments).where(and(eq(schema.payments.id, paymentId), eq(schema.payments.schoolId, ctx.schoolId))).get();
  if (!p) throw new DomainError("Payment not found", "not_found");
  db.insert(schema.receiptEvents).values({ id: newId(), schoolId: ctx.schoolId, paymentId, type, actorName: ctx.userName }).run();
  audit(db, ctx, { action: `receipt.${type}`, entityType: "payment", entityId: paymentId, summary: `Receipt ${p.receiptNo} ${type.replace("_", " ")}` });
}

// ─────────────────────────── Queries ───────────────────────────

export function listPayments(schoolId: string, f: { from?: string; to?: string; method?: string; status?: string; q?: string; householdId?: string; limit?: number } = {}) {
  const conds = [eq(schema.payments.schoolId, schoolId)];
  if (f.from) conds.push(gte(schema.payments.transactionDate, f.from));
  if (f.to) conds.push(lte(schema.payments.transactionDate, f.to));
  if (f.method) conds.push(eq(schema.payments.method, f.method));
  if (f.householdId) conds.push(eq(schema.payments.householdId, f.householdId));
  if (f.status === "unallocated") conds.push(inArray(schema.payments.status, ["confirmed", "partially_allocated"]), sql`${schema.payments.amountKobo} - ${schema.payments.allocatedKobo} - ${schema.payments.refundedKobo} > 0`);
  else if (f.status) conds.push(eq(schema.payments.status, f.status as never));
  if (f.q) {
    const q = `%${f.q.toLowerCase()}%`;
    conds.push(sql`(lower(${schema.payments.receiptNo}) like ${q} or lower(coalesce(${schema.payments.reference},'')) like ${q} or lower(coalesce(${schema.payments.payerName},'')) like ${q} or lower(${schema.households.name}) like ${q})`);
  }
  return db
    .select({ p: schema.payments, household: schema.households.name, householdCode: schema.households.code })
    .from(schema.payments)
    .innerJoin(schema.households, eq(schema.households.id, schema.payments.householdId))
    .where(and(...conds))
    .orderBy(desc(schema.payments.transactionDate), desc(schema.payments.receiptNo))
    .limit(f.limit ?? 500)
    .all();
}

export function getPaymentDetail(schoolId: string, paymentId: string) {
  const p = db.select().from(schema.payments).where(and(eq(schema.payments.id, paymentId), eq(schema.payments.schoolId, schoolId))).get();
  if (!p) return null;
  const hh = db.select().from(schema.households).where(eq(schema.households.id, p.householdId)).get()!;
  const allocs = db
    .select({ a: schema.allocations, line: schema.invoiceLines, inv: schema.invoices, st: schema.students, term: schema.terms })
    .from(schema.allocations)
    .innerJoin(schema.invoiceLines, eq(schema.invoiceLines.id, schema.allocations.invoiceLineId))
    .innerJoin(schema.invoices, eq(schema.invoices.id, schema.allocations.invoiceId))
    .innerJoin(schema.students, eq(schema.students.id, schema.allocations.studentId))
    .innerJoin(schema.terms, eq(schema.terms.id, schema.invoices.termId))
    .where(eq(schema.allocations.paymentId, paymentId))
    .all();
  const events = db.select().from(schema.receiptEvents).where(eq(schema.receiptEvents.paymentId, paymentId)).orderBy(desc(schema.receiptEvents.createdAt)).all();
  const refunds = db.select().from(schema.refunds).where(eq(schema.refunds.paymentId, paymentId)).all();
  const billing = db.select().from(schema.guardians).where(and(eq(schema.guardians.householdId, hh.id), eq(schema.guardians.isBillingContact, true))).get()
    ?? db.select().from(schema.guardians).where(eq(schema.guardians.householdId, hh.id)).get();
  return { payment: p, household: hh, allocations: allocs, events, refunds, billingContact: billing ?? null };
}

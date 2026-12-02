import { and, eq, inArray, ne, notInArray, sql } from "drizzle-orm";
import { db, schema } from "@/server/db";
import { newId, seq } from "@/lib/ids";
import { nowIso, today } from "@/lib/dates";
import { naira } from "@/lib/money";
import { fullName } from "@/lib/utils";
import { assertCan, audit, DomainError, getSchool, nextNumber, timeline, type Ctx, type Tx } from "./core";
import { assess, deriveInvoiceStatus, type DraftLine, type SchemeInput } from "./fee-engine";
import { getTerm, listClasses } from "./academic";

// ─────────────────────────── Fee templates ───────────────────────────

export function listFeeCategories(schoolId: string, tx: Tx = db) {
  return tx.select().from(schema.feeCategories).where(eq(schema.feeCategories.schoolId, schoolId)).orderBy(schema.feeCategories.priority).all();
}

export function getTemplates(schoolId: string, termId: string, tx: Tx = db) {
  const templates = tx.select().from(schema.feeTemplates)
    .where(and(eq(schema.feeTemplates.schoolId, schoolId), eq(schema.feeTemplates.termId, termId))).all();
  const items = templates.length
    ? tx.select().from(schema.feeTemplateItems).where(inArray(schema.feeTemplateItems.templateId, templates.map((t) => t.id))).orderBy(schema.feeTemplateItems.sortOrder).all()
    : [];
  return templates.map((t) => ({ ...t, items: items.filter((i) => i.templateId === t.id) }));
}

export type TemplateItemInput = { categoryId: string; label: string; amountKobo: number; isOptional: boolean; rule?: "fixed" | "per_unit"; defaultQuantity?: number };

export function saveTemplate(ctx: Ctx, input: { termId: string; levelId: string; name: string; items: TemplateItemInput[] }) {
  assertCan(ctx, "fees.manage");
  if (input.items.some((i) => i.amountKobo < 0)) throw new DomainError("Fee amounts cannot be negative.");
  const term = getTerm(ctx.schoolId, input.termId);
  if (term.status === "closed" || term.status === "archived") throw new DomainError("Templates for a closed term can't be edited.");
  return db.transaction((tx) => {
    const existing = tx.select().from(schema.feeTemplates)
      .where(and(eq(schema.feeTemplates.termId, input.termId), eq(schema.feeTemplates.levelId, input.levelId))).get();
    let templateId: string;
    let before: unknown = null;
    if (existing) {
      templateId = existing.id;
      before = tx.select().from(schema.feeTemplateItems).where(eq(schema.feeTemplateItems.templateId, templateId)).all();
      tx.delete(schema.feeTemplateItems).where(eq(schema.feeTemplateItems.templateId, templateId)).run();
      tx.update(schema.feeTemplates).set({ name: input.name, version: existing.version + 1, updatedAt: nowIso() }).where(eq(schema.feeTemplates.id, templateId)).run();
    } else {
      templateId = newId();
      tx.insert(schema.feeTemplates).values({ id: templateId, schoolId: ctx.schoolId, termId: input.termId, levelId: input.levelId, name: input.name }).run();
    }
    input.items.forEach((i, idx) =>
      tx.insert(schema.feeTemplateItems).values({
        id: newId(), templateId, schoolId: ctx.schoolId, categoryId: i.categoryId, label: i.label,
        amountKobo: i.amountKobo, isOptional: i.isOptional, rule: i.rule ?? "fixed", defaultQuantity: i.defaultQuantity ?? 1, sortOrder: idx,
      }).run(),
    );
    audit(tx, ctx, { action: existing ? "fee_template.updated" : "fee_template.created", entityType: "fee_template", entityId: templateId, summary: `${existing ? "Updated" : "Created"} fee template “${input.name}” for ${term.label}`, before, after: input.items });
    return templateId;
  });
}

/** Copy every template from one term into another (e.g. when preparing next term's fees). */
export function copyTemplates(ctx: Ctx, fromTermId: string, toTermId: string, upliftBps = 0) {
  assertCan(ctx, "fees.manage");
  const src = getTemplates(ctx.schoolId, fromTermId);
  let n = 0;
  for (const t of src) {
    saveTemplate(ctx, {
      termId: toTermId,
      levelId: t.levelId,
      name: t.name,
      items: t.items.map((i) => ({
        categoryId: i.categoryId, label: i.label, isOptional: i.isOptional, rule: i.rule, defaultQuantity: i.defaultQuantity,
        amountKobo: Math.round((i.amountKobo * (10000 + upliftBps)) / 10000 / 100) * 100,
      })),
    });
    n++;
  }
  return n;
}

// ─────────────────────────── Assessment ───────────────────────────

function activeSchemesFor(tx: Tx, schoolId: string, studentId: string, termId: string, asOf: string): SchemeInput[] {
  const rows = tx
    .select({ sd: schema.studentDiscounts, scheme: schema.discountSchemes })
    .from(schema.studentDiscounts)
    .innerJoin(schema.discountSchemes, eq(schema.discountSchemes.id, schema.studentDiscounts.schemeId))
    .where(and(eq(schema.studentDiscounts.schoolId, schoolId), eq(schema.studentDiscounts.studentId, studentId), eq(schema.studentDiscounts.status, "approved")))
    .all();
  return rows
    .filter(({ sd, scheme }) =>
      scheme.active &&
      (!sd.termId || sd.termId === termId) &&
      (!scheme.effectiveFrom || scheme.effectiveFrom <= asOf) &&
      (!scheme.effectiveTo || scheme.effectiveTo >= asOf),
    )
    .map(({ sd, scheme }) => ({
      studentDiscountId: sd.id, schemeId: scheme.id, name: scheme.name, valueType: scheme.valueType, value: scheme.value,
      categoryIds: scheme.categoryIds ?? [], stackable: scheme.stackable, priority: scheme.priority,
    }));
}

/** Prior unpaid balances for a student (other invoices, excluding `termId`). */
export function studentArrears(tx: Tx, schoolId: string, studentId: string, excludeTermId?: string) {
  const r = tx
    .select({ v: sql<number>`coalesce(sum(${schema.invoices.balanceKobo}),0)` })
    .from(schema.invoices)
    .where(and(
      eq(schema.invoices.schoolId, schoolId), eq(schema.invoices.studentId, studentId),
      notInArray(schema.invoices.status, ["draft", "cancelled"]),
      excludeTermId ? ne(schema.invoices.termId, excludeTermId) : sql`1=1`,
    ))
    .get();
  return Math.max(0, r?.v ?? 0);
}

export function householdUnallocated(tx: Tx, schoolId: string, householdId: string) {
  const p = tx.select({ v: sql<number>`coalesce(sum(${schema.payments.amountKobo} - ${schema.payments.allocatedKobo} - ${schema.payments.refundedKobo}),0)` })
    .from(schema.payments)
    .where(and(eq(schema.payments.schoolId, schoolId), eq(schema.payments.householdId, householdId), inArray(schema.payments.status, ["confirmed", "partially_allocated"])))
    .get();
  const c = tx.select({ v: sql<number>`coalesce(sum(${schema.credits.amountKobo} - ${schema.credits.usedKobo}),0)` })
    .from(schema.credits)
    .where(and(eq(schema.credits.schoolId, schoolId), eq(schema.credits.householdId, householdId)))
    .get();
  return (p?.v ?? 0) + (c?.v ?? 0);
}

export function buildAssessment(
  tx: Tx,
  schoolId: string,
  student: typeof schema.students.$inferSelect,
  termId: string,
  opts: { includeOptionalItemIds?: string[] } = {},
) {
  const cls = student.classId ? tx.select().from(schema.classes).where(eq(schema.classes.id, student.classId)).get() : undefined;
  if (!cls) return { error: "Student has no class placement" as const };
  const tpl = tx.select().from(schema.feeTemplates)
    .where(and(eq(schema.feeTemplates.termId, termId), eq(schema.feeTemplates.levelId, cls.levelId))).get();
  if (!tpl) return { error: "No fee template for this class and term" as const };
  const items = tx.select().from(schema.feeTemplateItems).where(eq(schema.feeTemplateItems.templateId, tpl.id)).orderBy(schema.feeTemplateItems.sortOrder).all();
  const cats = new Map(listFeeCategories(schoolId, tx).map((c) => [c.id, c]));
  const include = new Set(opts.includeOptionalItemIds ?? []);

  const draft: DraftLine[] = [];
  for (const i of items) {
    if (i.isOptional && !include.has(i.id)) continue;
    const c = cats.get(i.categoryId);
    draft.push({
      key: i.id, categoryId: i.categoryId, categoryName: c?.name ?? "Fee", discountable: c?.discountable ?? true, kind: "fee",
      description: i.label, quantity: i.rule === "per_unit" ? i.defaultQuantity : 1, unitKobo: i.amountKobo, priority: c?.priority ?? 50,
    });
  }
  // Optional services the student is subscribed to for the term.
  const subs = tx.select({ sub: schema.serviceSubscriptions, svc: schema.services })
    .from(schema.serviceSubscriptions)
    .innerJoin(schema.services, eq(schema.services.id, schema.serviceSubscriptions.serviceId))
    .where(and(eq(schema.serviceSubscriptions.studentId, student.id), eq(schema.serviceSubscriptions.termId, termId), ne(schema.serviceSubscriptions.status, "ended")))
    .all();
  for (const { sub, svc } of subs) {
    const c = svc.categoryId ? cats.get(svc.categoryId) : undefined;
    draft.push({
      key: `svc:${sub.id}`, categoryId: svc.categoryId, categoryName: c?.name ?? "Services", discountable: c?.discountable ?? false, kind: "service",
      description: `${svc.name}${sub.pickupPoint ? ` (${sub.pickupPoint})` : ""}`, quantity: 1, unitKobo: sub.priceKobo, priority: c?.priority ?? 60,
      serviceSubscriptionId: sub.id,
    });
  }
  const term = tx.select().from(schema.terms).where(eq(schema.terms.id, termId)).get()!;
  const schemes = activeSchemesFor(tx, schoolId, student.id, termId, term.startDate);
  const result = assess(draft, schemes);
  return { template: tpl, result, schemes };
}

// ─────────────────────────── Draft generation & publishing ───────────────────────────

export type GenerationSummary = {
  batchId: string;
  created: number;
  grossKobo: number;
  discountKobo: number;
  totalKobo: number;
  exceptions: { studentId: string; name: string; className: string; issue: string }[];
  skippedAlreadyInvoiced: number;
};

export function generateDraftInvoices(
  ctx: Ctx,
  input: { termId: string; classIds?: string[]; includeOptionalItemIds?: string[]; at?: string },
): GenerationSummary {
  assertCan(ctx, "invoices.publish");
  const term = getTerm(ctx.schoolId, input.termId);
  if (term.status === "closed" || term.status === "archived") throw new DomainError("Cannot invoice a closed term.");
  const classes = new Map(listClasses(ctx.schoolId).map((c) => [c.id, c]));
  const batchId = newId();
  return db.transaction((tx) => {
    const studentWhere = [eq(schema.students.schoolId, ctx.schoolId), eq(schema.students.status, "active")];
    let students = tx.select().from(schema.students).where(and(...studentWhere)).all();
    if (input.classIds?.length) students = students.filter((s) => s.classId && input.classIds!.includes(s.classId));
    const existing = new Set(
      tx.select({ s: schema.invoices.studentId }).from(schema.invoices)
        .where(and(eq(schema.invoices.schoolId, ctx.schoolId), eq(schema.invoices.termId, input.termId), eq(schema.invoices.kind, "term"), ne(schema.invoices.status, "cancelled")))
        .all().map((r) => r.s),
    );
    const summary: GenerationSummary = { batchId, created: 0, grossKobo: 0, discountKobo: 0, totalKobo: 0, exceptions: [], skippedAlreadyInvoiced: 0 };
    for (const st of students) {
      const className = (st.classId && classes.get(st.classId)?.name) || "Unplaced";
      if (existing.has(st.id)) { summary.skippedAlreadyInvoiced++; continue; }
      const a = buildAssessment(tx, ctx.schoolId, st, input.termId, { includeOptionalItemIds: input.includeOptionalItemIds });
      if ("error" in a) {
        summary.exceptions.push({ studentId: st.id, name: fullName(st), className, issue: a.error! });
        continue;
      }
      const { result } = a;
      if (result.totalKobo === 0) summary.exceptions.push({ studentId: st.id, name: fullName(st), className, issue: "Invoice total is ₦0 (fully discounted) — confirm this is intended" });
      const invoiceId = newId();
      tx.insert(schema.invoices).values({
        id: invoiceId, schoolId: ctx.schoolId, studentId: st.id, householdId: st.householdId, termId: input.termId, kind: "term", status: "draft",
        dueDate: term.feeDueDate, grossKobo: result.grossKobo, discountKobo: result.discountKobo, totalKobo: result.totalKobo,
        balanceKobo: result.totalKobo, batchId, createdBy: ctx.userId, createdAt: input.at ?? nowIso(),
        snapshot: {
          generatedAt: input.at ?? nowIso(), templateId: a.template.id, templateVersion: a.template.version, templateName: a.template.name,
          lines: result.lines.map((l) => ({ label: l.description, category: l.categoryName, quantity: l.quantity, unitKobo: l.unitKobo, amountKobo: l.amountKobo, discountKobo: l.discountKobo })),
          discounts: summarizeApplications(result.applications, a.schemes),
          arrearsBroughtForwardKobo: 0,
          creditsAvailableKobo: 0,
        },
      }).run();
      const lineIds = new Map<string, string>();
      result.lines.forEach((l, idx) => {
        const lineId = newId();
        lineIds.set(l.key, lineId);
        tx.insert(schema.invoiceLines).values({
          id: lineId, schoolId: ctx.schoolId, invoiceId, categoryId: l.categoryId, kind: l.kind, description: l.description,
          quantity: l.quantity, unitKobo: l.unitKobo, amountKobo: l.amountKobo, discountKobo: l.discountKobo, netKobo: l.netKobo,
          priority: l.priority, serviceSubscriptionId: l.serviceSubscriptionId ?? null, sortOrder: idx,
        }).run();
      });
      for (const app of result.applications) {
        tx.insert(schema.invoiceDiscounts).values({
          id: newId(), schoolId: ctx.schoolId, invoiceId, invoiceLineId: lineIds.get(app.lineKey)!, studentDiscountId: app.studentDiscountId,
          schemeId: app.schemeId, schemeName: app.name, amountKobo: app.amountKobo,
        }).run();
      }
      summary.created++;
      summary.grossKobo += result.grossKobo;
      summary.discountKobo += result.discountKobo;
      summary.totalKobo += result.totalKobo;
    }
    audit(tx, ctx, { action: "invoice.drafts_generated", entityType: "invoice_batch", entityId: batchId, summary: `Generated ${summary.created} draft invoices for ${term.label} (${naira(summary.totalKobo)})`, after: { ...summary, exceptions: summary.exceptions.length }, at: input.at });
    return summary;
  });
}

function summarizeApplications(apps: { schemeId: string; name: string; amountKobo: number }[], schemes: SchemeInput[]) {
  const m = new Map<string, { scheme: string; amountKobo: number; rule: string }>();
  for (const a of apps) {
    const s = schemes.find((x) => x.schemeId === a.schemeId);
    const rule = s ? (s.valueType === "percent" ? `${s.value / 100}%` : naira(s.value)) + (s.stackable ? " · stackable" : "") : "";
    const cur = m.get(a.schemeId) ?? { scheme: a.name, amountKobo: 0, rule };
    cur.amountKobo += a.amountKobo;
    m.set(a.schemeId, cur);
  }
  return [...m.values()];
}

export function discardDrafts(ctx: Ctx, invoiceIds: string[]) {
  assertCan(ctx, "invoices.publish");
  return db.transaction((tx) => {
    const drafts = tx.select().from(schema.invoices)
      .where(and(eq(schema.invoices.schoolId, ctx.schoolId), inArray(schema.invoices.id, invoiceIds), eq(schema.invoices.status, "draft"))).all();
    const ids = drafts.map((d) => d.id);
    if (!ids.length) return 0;
    // Drafts were never posted, so removing them is safe and keeps the ledger clean.
    tx.delete(schema.invoiceDiscounts).where(inArray(schema.invoiceDiscounts.invoiceId, ids)).run();
    tx.delete(schema.invoiceLines).where(inArray(schema.invoiceLines.invoiceId, ids)).run();
    tx.delete(schema.invoices).where(inArray(schema.invoices.id, ids)).run();
    audit(tx, ctx, { action: "invoice.drafts_discarded", entityType: "invoice", summary: `Discarded ${ids.length} draft invoices` });
    return ids.length;
  });
}

export function publishInvoices(ctx: Ctx, invoiceIds: string[], opts: { at?: string; issueDate?: string } = {}) {
  assertCan(ctx, "invoices.publish");
  const school = getSchool(ctx.schoolId);
  const issueDate = opts.issueDate ?? today();
  return db.transaction((tx) => {
    const drafts = tx.select().from(schema.invoices)
      .where(and(eq(schema.invoices.schoolId, ctx.schoolId), inArray(schema.invoices.id, invoiceIds.length ? invoiceIds : ["-"]), eq(schema.invoices.status, "draft")))
      .all();
    let total = 0;
    for (const inv of drafts) {
      const number = seq(school.invoicePrefix, nextNumber(tx, ctx.schoolId, "nextInvoiceNo"));
      const arrears = studentArrears(tx, ctx.schoolId, inv.studentId, inv.termId);
      const credit = householdUnallocated(tx, ctx.schoolId, inv.householdId);
      const snapshot = inv.snapshot ? { ...inv.snapshot, arrearsBroughtForwardKobo: arrears, creditsAvailableKobo: credit } : null;
      tx.update(schema.invoices)
        .set({ number, status: "issued", issueDate, publishedAt: opts.at ?? nowIso(), arrearsBfKobo: arrears, snapshot })
        .where(eq(schema.invoices.id, inv.id)).run();
      recomputeInvoice(tx, inv.id, issueDate);
      timeline(tx, ctx, { studentId: inv.studentId, type: "invoice", title: `Invoice ${number} issued`, detail: naira(inv.totalKobo), refType: "invoice", refId: inv.id, at: opts.at });
      total += inv.totalKobo;
    }
    if (drafts.length) {
      audit(tx, ctx, { action: "invoice.published", entityType: "invoice", entityId: drafts.length === 1 ? drafts[0]!.id : null, summary: `Published ${drafts.length} invoice(s) totalling ${naira(total)}`, at: opts.at });
    }
    return { published: drafts.length, totalKobo: total };
  });
}

// ─────────────────────────── Balances ───────────────────────────

/** Recompute cached line/invoice totals from allocations and adjustments. Single source of truth. */
export function recomputeInvoice(tx: Tx, invoiceId: string, asOf = today()) {
  const lines = tx.select().from(schema.invoiceLines).where(eq(schema.invoiceLines.invoiceId, invoiceId)).all();
  const allocs = tx.select({ lineId: schema.allocations.invoiceLineId, v: sql<number>`sum(${schema.allocations.amountKobo})` })
    .from(schema.allocations)
    .where(and(eq(schema.allocations.invoiceId, invoiceId), eq(schema.allocations.status, "active")))
    .groupBy(schema.allocations.invoiceLineId).all();
  const paidBy = new Map(allocs.map((a) => [a.lineId, a.v]));
  let gross = 0, discount = 0, credit = 0, debitAdj = 0, net = 0, paid = 0;
  for (const l of lines) {
    const lineNet = l.amountKobo - l.discountKobo - l.creditNoteKobo;
    const linePaid = paidBy.get(l.id) ?? 0;
    if (lineNet !== l.netKobo || linePaid !== l.paidKobo) {
      tx.update(schema.invoiceLines).set({ netKobo: lineNet, paidKobo: linePaid }).where(eq(schema.invoiceLines.id, l.id)).run();
    }
    if (l.kind === "adjustment") debitAdj += l.amountKobo; else gross += l.amountKobo;
    discount += l.discountKobo;
    credit += l.creditNoteKobo;
    net += lineNet;
    paid += linePaid;
  }
  const inv = tx.select().from(schema.invoices).where(eq(schema.invoices.id, invoiceId)).get()!;
  const status = deriveInvoiceStatus({ status: inv.status, totalKobo: net, paidKobo: paid, dueDate: inv.dueDate }, asOf);
  tx.update(schema.invoices)
    .set({ grossKobo: gross, discountKobo: discount, adjustmentKobo: debitAdj - credit, totalKobo: net, paidKobo: paid, balanceKobo: net - paid, status })
    .where(eq(schema.invoices.id, invoiceId)).run();
  return { totalKobo: net, paidKobo: paid, balanceKobo: net - paid, status };
}

/** Nightly-style refresh so "overdue" reflects today's date. Cheap enough to run on dashboard load. */
export function refreshOverdue(schoolId: string, asOf = today()) {
  const rows = db.select({ id: schema.invoices.id }).from(schema.invoices)
    .where(and(eq(schema.invoices.schoolId, schoolId), inArray(schema.invoices.status, ["issued", "part_paid"]), sql`${schema.invoices.dueDate} < ${asOf}`, sql`${schema.invoices.balanceKobo} > 0`))
    .all();
  if (!rows.length) return 0;
  db.transaction((tx) => rows.forEach((r) => recomputeInvoice(tx, r.id, asOf)));
  return rows.length;
}

// ─────────────────────────── Adjustments ───────────────────────────

export function addAdjustment(
  ctx: Ctx,
  input: { invoiceId: string; type: "debit" | "credit" | "waiver"; amountKobo: number; reason: string; lineId?: string | null; description?: string; at?: string },
) {
  assertCan(ctx, "invoices.adjust");
  if (!input.reason?.trim()) throw new DomainError("A reason is required for every adjustment.");
  if (!(input.amountKobo > 0)) throw new DomainError("Adjustment amount must be greater than zero.");
  return db.transaction((tx) => {
    const inv = tx.select().from(schema.invoices).where(and(eq(schema.invoices.id, input.invoiceId), eq(schema.invoices.schoolId, ctx.schoolId))).get();
    if (!inv) throw new DomainError("Invoice not found", "not_found");
    if (inv.status === "draft" || inv.status === "cancelled") throw new DomainError("Adjustments apply to published invoices only.");
    const n = nextNumber(tx, ctx.schoolId, "nextAdjustmentNo");
    const number = seq(input.type === "debit" ? "DN" : "CN", n, 4);
    let lineId = input.lineId ?? null;
    if (input.type === "debit") {
      lineId = newId();
      tx.insert(schema.invoiceLines).values({
        id: lineId, schoolId: ctx.schoolId, invoiceId: inv.id, kind: "adjustment", description: input.description?.trim() || `Debit note ${number}: ${input.reason}`,
        quantity: 1, unitKobo: input.amountKobo, amountKobo: input.amountKobo, netKobo: input.amountKobo, priority: 70, sortOrder: 99,
      }).run();
    } else {
      if (!lineId) throw new DomainError("Choose the invoice line to credit or waive.");
      const line = tx.select().from(schema.invoiceLines).where(and(eq(schema.invoiceLines.id, lineId), eq(schema.invoiceLines.invoiceId, inv.id))).get();
      if (!line) throw new DomainError("Invoice line not found");
      const open = line.netKobo - line.paidKobo;
      if (input.amountKobo > open) throw new DomainError(`You can credit at most ${naira(open)} on this line (its unpaid balance). Refund paid amounts instead.`);
      tx.update(schema.invoiceLines).set({ creditNoteKobo: line.creditNoteKobo + input.amountKobo }).where(eq(schema.invoiceLines.id, lineId)).run();
    }
    tx.insert(schema.invoiceAdjustments).values({
      id: newId(), schoolId: ctx.schoolId, number, invoiceId: inv.id, invoiceLineId: lineId, type: input.type, amountKobo: input.amountKobo,
      reason: input.reason.trim(), createdBy: ctx.userId, createdByName: ctx.userName, createdAt: input.at ?? nowIso(),
    }).run();
    const after = recomputeInvoice(tx, inv.id);
    timeline(tx, ctx, { studentId: inv.studentId, type: "adjustment", title: `${input.type === "debit" ? "Debit" : input.type === "waiver" ? "Waiver" : "Credit"} note ${number}`, detail: `${naira(input.amountKobo)} — ${input.reason}`, refType: "invoice", refId: inv.id, at: input.at });
    audit(tx, ctx, { action: `invoice.${input.type}_note`, entityType: "invoice", entityId: inv.id, summary: `${number} on ${inv.number}: ${naira(input.amountKobo)} (${input.reason})`, before: { totalKobo: inv.totalKobo, balanceKobo: inv.balanceKobo }, after, at: input.at });
    return number;
  });
}

export function cancelInvoice(ctx: Ctx, invoiceId: string, reason: string) {
  assertCan(ctx, "invoices.adjust");
  if (!reason.trim()) throw new DomainError("A reason is required.");
  return db.transaction((tx) => {
    const inv = tx.select().from(schema.invoices).where(and(eq(schema.invoices.id, invoiceId), eq(schema.invoices.schoolId, ctx.schoolId))).get();
    if (!inv) throw new DomainError("Invoice not found", "not_found");
    if (inv.paidKobo > 0) throw new DomainError("This invoice has payments allocated. Reverse or re-allocate them before cancelling.");
    tx.update(schema.invoices).set({ status: "cancelled", cancelReason: reason, balanceKobo: 0 }).where(eq(schema.invoices.id, invoiceId)).run();
    audit(tx, ctx, { action: "invoice.cancelled", entityType: "invoice", entityId: invoiceId, summary: `Cancelled ${inv.number ?? "draft invoice"}: ${reason}`, before: { status: inv.status } });
    timeline(tx, ctx, { studentId: inv.studentId, type: "invoice", title: `Invoice ${inv.number} cancelled`, detail: reason, refType: "invoice", refId: inv.id });
  });
}

export function setDispute(ctx: Ctx, invoiceId: string, disputed: boolean, note: string) {
  assertCan(ctx, "invoices.adjust");
  return db.transaction((tx) => {
    const inv = tx.select().from(schema.invoices).where(and(eq(schema.invoices.id, invoiceId), eq(schema.invoices.schoolId, ctx.schoolId))).get();
    if (!inv) throw new DomainError("Invoice not found", "not_found");
    tx.update(schema.invoices).set({ status: disputed ? "disputed" : "issued", disputeNote: disputed ? note : null }).where(eq(schema.invoices.id, invoiceId)).run();
    if (!disputed) recomputeInvoice(tx, invoiceId);
    audit(tx, ctx, { action: disputed ? "invoice.disputed" : "invoice.dispute_resolved", entityType: "invoice", entityId: invoiceId, summary: `${inv.number} ${disputed ? "marked disputed" : "dispute resolved"}${note ? `: ${note}` : ""}` });
  });
}

/** One-off invoice (e.g. uniform purchase, excursion). Inventory lines create a linked stock issue exactly once. */
export function createAdHocInvoice(
  ctx: Ctx,
  input: { studentId: string; termId: string; dueDate: string; lines: { description: string; categoryId?: string | null; quantity: number; unitKobo: number; inventoryItemId?: string | null }[]; publish: boolean; at?: string },
) {
  assertCan(ctx, "invoices.publish");
  if (!input.lines.length) throw new DomainError("Add at least one line.");
  const invoiceId = newId();
  db.transaction((tx) => {
    const st = tx.select().from(schema.students).where(and(eq(schema.students.id, input.studentId), eq(schema.students.schoolId, ctx.schoolId))).get();
    if (!st) throw new DomainError("Student not found", "not_found");
    tx.insert(schema.invoices).values({ id: invoiceId, schoolId: ctx.schoolId, studentId: st.id, householdId: st.householdId, termId: input.termId, kind: "ad_hoc", status: "draft", dueDate: input.dueDate, createdBy: ctx.userId, createdAt: input.at ?? nowIso() }).run();
    input.lines.forEach((l, idx) => {
      if (l.quantity <= 0 || l.unitKobo < 0) throw new DomainError("Invalid quantity or price.");
      const lineId = newId();
      tx.insert(schema.invoiceLines).values({
        id: lineId, schoolId: ctx.schoolId, invoiceId, categoryId: l.categoryId ?? null, kind: l.inventoryItemId ? "item" : "fee", description: l.description,
        quantity: l.quantity, unitKobo: l.unitKobo, amountKobo: l.quantity * l.unitKobo, netKobo: l.quantity * l.unitKobo, priority: 40, inventoryItemId: l.inventoryItemId ?? null, sortOrder: idx,
      }).run();
      if (l.inventoryItemId) {
        const item = tx.select().from(schema.inventoryItems).where(and(eq(schema.inventoryItems.id, l.inventoryItemId), eq(schema.inventoryItems.schoolId, ctx.schoolId))).get();
        if (!item) throw new DomainError("Inventory item not found");
        if (item.quantity < l.quantity) throw new DomainError(`Only ${item.quantity} × ${item.name}${item.size ? ` (${item.size})` : ""} in stock.`);
        // Unique index on invoice_line_id prevents a second deduction for the same line.
        tx.insert(schema.stockMovements).values({ id: newId(), schoolId: ctx.schoolId, itemId: item.id, type: "sale", quantity: -l.quantity, unitCostKobo: item.costKobo, studentId: st.id, invoiceLineId: lineId, note: `Billed to ${fullName(st)}`, actorName: ctx.userName, createdAt: input.at ?? nowIso() }).run();
        tx.update(schema.inventoryItems).set({ quantity: item.quantity - l.quantity }).where(eq(schema.inventoryItems.id, item.id)).run();
      }
    });
    recomputeInvoice(tx, invoiceId);
    audit(tx, ctx, { action: "invoice.ad_hoc_created", entityType: "invoice", entityId: invoiceId, summary: `Created one-off invoice for ${fullName(st)}`, at: input.at });
  });
  if (input.publish) publishInvoices(ctx, [invoiceId], { at: input.at, issueDate: input.at?.slice(0, 10) });
  return invoiceId;
}

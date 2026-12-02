/** Inventory, optional services & rosters, and discount schemes. */
import { and, asc, desc, eq, inArray, ne } from "drizzle-orm";
import { db, schema } from "@/server/db";
import { newId } from "@/lib/ids";
import { nowIso, today } from "@/lib/dates";
import { naira } from "@/lib/money";
import { fullName } from "@/lib/utils";
import { assertCan, audit, can, DomainError, getSchool, notify, timeline, type Ctx } from "./core";
import { classMap, getTerm } from "./academic";

// ─────────────────────────── Inventory ───────────────────────────

export function listInventory(ctx: Ctx) {
  assertCan(ctx, "inventory.view");
  const items = db.select().from(schema.inventoryItems).where(eq(schema.inventoryItems.schoolId, ctx.schoolId)).orderBy(asc(schema.inventoryItems.category), asc(schema.inventoryItems.name), asc(schema.inventoryItems.size)).all();
  return items.map((i) => ({ ...i, low: i.quantity <= i.reorderLevel, stockValueKobo: i.quantity * i.costKobo }));
}

export function stockMovements(ctx: Ctx, itemId?: string, limit = 200) {
  assertCan(ctx, "inventory.view");
  const conds = [eq(schema.stockMovements.schoolId, ctx.schoolId)];
  if (itemId) conds.push(eq(schema.stockMovements.itemId, itemId));
  return db.select({ m: schema.stockMovements, item: schema.inventoryItems, st: schema.students })
    .from(schema.stockMovements)
    .innerJoin(schema.inventoryItems, eq(schema.inventoryItems.id, schema.stockMovements.itemId))
    .leftJoin(schema.students, eq(schema.students.id, schema.stockMovements.studentId))
    .where(and(...conds)).orderBy(desc(schema.stockMovements.createdAt)).limit(limit).all();
}

export function moveStock(ctx: Ctx, input: { itemId: string; type: "receive" | "issue" | "return" | "damage" | "adjust"; quantity: number; unitCostKobo?: number; note?: string; studentId?: string | null; at?: string }) {
  assertCan(ctx, "inventory.manage");
  if (!Number.isInteger(input.quantity) || input.quantity === 0) throw new DomainError("Quantity must be a whole number.");
  return db.transaction((tx) => {
    const item = tx.select().from(schema.inventoryItems).where(and(eq(schema.inventoryItems.id, input.itemId), eq(schema.inventoryItems.schoolId, ctx.schoolId))).get();
    if (!item) throw new DomainError("Item not found", "not_found");
    const signed = input.type === "receive" || input.type === "return" ? Math.abs(input.quantity) : input.type === "adjust" ? input.quantity : -Math.abs(input.quantity);
    if (item.quantity + signed < 0) throw new DomainError(`Only ${item.quantity} in stock.`);
    if (input.type === "adjust" && !input.note?.trim()) throw new DomainError("Explain the stock adjustment.");
    tx.insert(schema.stockMovements).values({ id: newId(), schoolId: ctx.schoolId, itemId: item.id, type: input.type, quantity: signed, unitCostKobo: input.unitCostKobo ?? item.costKobo, studentId: input.studentId ?? null, note: input.note ?? null, actorName: ctx.userName, createdAt: input.at ?? nowIso() }).run();
    const qty = item.quantity + signed;
    tx.update(schema.inventoryItems).set({ quantity: qty, costKobo: input.type === "receive" && input.unitCostKobo ? input.unitCostKobo : item.costKobo }).where(eq(schema.inventoryItems.id, item.id)).run();
    audit(tx, ctx, { action: `stock.${input.type}`, entityType: "inventory_item", entityId: item.id, summary: `${input.type} ${Math.abs(signed)} × ${item.name}${item.size ? ` (${item.size})` : ""}`, at: input.at });
    if (qty <= item.reorderLevel) {
      notify(tx, ctx.schoolId, { roles: ["administrator", "bursar", "proprietor"], type: "inventory", severity: "warning", title: `Low stock: ${item.name}${item.size ? ` (${item.size})` : ""}`, body: `${qty} left (reorder level ${item.reorderLevel}).`, link: "/inventory", dedupeKey: `low:${item.id}:${today()}` });
    }
  });
}

export function saveInventoryItem(ctx: Ctx, input: { name: string; category: "uniform" | "book" | "stationery" | "other"; size?: string; variant?: string; sku: string; priceKobo: number; costKobo: number; reorderLevel: number; replacementMonths?: number | null }, itemId?: string) {
  assertCan(ctx, "inventory.manage");
  if (itemId) {
    db.update(schema.inventoryItems).set(input).where(and(eq(schema.inventoryItems.id, itemId), eq(schema.inventoryItems.schoolId, ctx.schoolId))).run();
    audit(db, ctx, { action: "inventory.updated", entityType: "inventory_item", entityId: itemId, summary: `Updated ${input.name}` });
    return itemId;
  }
  const id = newId();
  db.insert(schema.inventoryItems).values({ id, schoolId: ctx.schoolId, ...input, quantity: 0 }).run();
  audit(db, ctx, { action: "inventory.created", entityType: "inventory_item", entityId: id, summary: `Added catalogue item ${input.name}` });
  return id;
}

/** Uniform replacement reminders — informational, never assumes replacement is compulsory. */
export function uniformReplacementDue(ctx: Ctx) {
  assertCan(ctx, "inventory.view");
  const rows = db.select({ m: schema.stockMovements, item: schema.inventoryItems, st: schema.students })
    .from(schema.stockMovements)
    .innerJoin(schema.inventoryItems, eq(schema.inventoryItems.id, schema.stockMovements.itemId))
    .innerJoin(schema.students, eq(schema.students.id, schema.stockMovements.studentId))
    .where(and(eq(schema.stockMovements.schoolId, ctx.schoolId), eq(schema.inventoryItems.category, "uniform"), eq(schema.students.status, "active"))).all();
  const t = today();
  return rows
    .filter((r) => r.item.replacementMonths && r.m.quantity < 0)
    .map((r) => {
      const d = new Date(r.m.createdAt);
      d.setMonth(d.getMonth() + (r.item.replacementMonths ?? 12));
      return { student: fullName(r.st), studentId: r.st.id, item: `${r.item.name}${r.item.size ? ` (${r.item.size})` : ""}`, purchased: r.m.createdAt.slice(0, 10), dueDate: d.toISOString().slice(0, 10) };
    })
    .filter((r) => r.dueDate <= t)
    .slice(0, 50);
}

// ─────────────────────────── Services & rosters ───────────────────────────

export function listServices(ctx: Ctx, termId: string) {
  assertCan(ctx, "services.view");
  const svcs = db.select().from(schema.services).where(eq(schema.services.schoolId, ctx.schoolId)).orderBy(asc(schema.services.type), asc(schema.services.name)).all();
  const subs = db.select().from(schema.serviceSubscriptions).where(and(eq(schema.serviceSubscriptions.schoolId, ctx.schoolId), eq(schema.serviceSubscriptions.termId, termId), ne(schema.serviceSubscriptions.status, "ended"))).all();
  return svcs.map((s) => {
    const mine = subs.filter((x) => x.serviceId === s.id);
    return { ...s, riders: mine.length, revenueKobo: mine.reduce((a, x) => a + x.priceKobo, 0), utilization: s.capacity ? mine.length / s.capacity : null };
  });
}

/**
 * Roster / manifest. Service enrolment and payment status are shown as separate fields: a rider being
 * on the manifest does not mean the service is paid for.
 */
export function serviceRoster(ctx: Ctx, serviceId: string, termId: string) {
  assertCan(ctx, "services.view");
  const svc = db.select().from(schema.services).where(and(eq(schema.services.id, serviceId), eq(schema.services.schoolId, ctx.schoolId))).get();
  if (!svc) return null;
  const classes = classMap(ctx.schoolId);
  const rows = db.select({ sub: schema.serviceSubscriptions, st: schema.students })
    .from(schema.serviceSubscriptions)
    .innerJoin(schema.students, eq(schema.students.id, schema.serviceSubscriptions.studentId))
    .where(and(eq(schema.serviceSubscriptions.serviceId, serviceId), eq(schema.serviceSubscriptions.termId, termId))).all();
  const lineIds = rows.map((r) => r.sub.id);
  const lines = lineIds.length
    ? db.select({ line: schema.invoiceLines, inv: schema.invoices }).from(schema.invoiceLines)
        .innerJoin(schema.invoices, eq(schema.invoices.id, schema.invoiceLines.invoiceId))
        .where(and(inArray(schema.invoiceLines.serviceSubscriptionId, lineIds), ne(schema.invoices.status, "cancelled"))).all()
    : [];
  const showFinance = can(ctx, "fees.view");
  const scope = ctx.roles.length === 1 && ctx.roles[0] === "teacher" ? new Set(ctx.assignedClassIds) : null;
  const guardians = can(ctx, "students.view_contacts") || ctx.roles.includes("teacher")
    ? db.select().from(schema.guardians).where(and(eq(schema.guardians.schoolId, ctx.schoolId), eq(schema.guardians.isBillingContact, true))).all()
    : [];
  const gBy = new Map(guardians.map((g) => [g.householdId, g]));
  return {
    service: svc,
    riders: rows
      .filter((r) => !scope || (r.st.classId && scope.has(r.st.classId)))
      .map((r) => {
        const l = lines.find((x) => x.line.serviceSubscriptionId === r.sub.id);
        const payment = !l ? "not_invoiced" : l.inv.status === "draft" ? "draft" : l.line.paidKobo >= l.line.netKobo ? "paid" : l.line.paidKobo > 0 ? "part_paid" : "unpaid";
        const g = gBy.get(r.st.householdId);
        return {
          subscriptionId: r.sub.id, studentId: r.st.id, name: fullName(r.st), admissionNo: r.st.admissionNo,
          className: r.st.classId ? classes.get(r.st.classId)?.name ?? "—" : "—", pickupPoint: r.sub.pickupPoint, status: r.sub.status,
          startDate: r.sub.startDate, endDate: r.sub.endDate, paymentStatus: showFinance ? payment : null,
          contact: g ? `${g.firstName} ${g.lastName}` : null, contactPhone: g?.phone ?? null,
        };
      })
      .sort((a, b) => (a.pickupPoint ?? "").localeCompare(b.pickupPoint ?? "") || a.name.localeCompare(b.name)),
  };
}

export function subscribe(ctx: Ctx, input: { studentId: string; serviceId: string; termId: string; pickupPoint?: string | null; startDate?: string; prorateBps?: number; at?: string }) {
  assertCan(ctx, "services.manage");
  return db.transaction((tx) => {
    const svc = tx.select().from(schema.services).where(and(eq(schema.services.id, input.serviceId), eq(schema.services.schoolId, ctx.schoolId))).get();
    const st = tx.select().from(schema.students).where(and(eq(schema.students.id, input.studentId), eq(schema.students.schoolId, ctx.schoolId))).get();
    if (!svc || !st) throw new DomainError("Service or student not found", "not_found");
    const existing = tx.select().from(schema.serviceSubscriptions).where(and(eq(schema.serviceSubscriptions.studentId, st.id), eq(schema.serviceSubscriptions.serviceId, svc.id), eq(schema.serviceSubscriptions.termId, input.termId), ne(schema.serviceSubscriptions.status, "ended"))).get();
    if (existing) throw new DomainError(`${fullName(st)} is already subscribed to ${svc.name}.`);
    const term = getTerm(ctx.schoolId, input.termId, tx);
    const price = input.prorateBps !== undefined ? Math.round((svc.priceKobo * input.prorateBps) / 10000) : svc.priceKobo;
    const id = newId();
    tx.insert(schema.serviceSubscriptions).values({ id, schoolId: ctx.schoolId, studentId: st.id, serviceId: svc.id, termId: input.termId, startDate: input.startDate ?? term.startDate, pickupPoint: input.pickupPoint ?? null, priceKobo: price, createdAt: input.at ?? nowIso() }).run();
    timeline(tx, ctx, { studentId: st.id, type: "service", title: `Joined ${svc.name}`, detail: `${term.label}${input.pickupPoint ? ` · ${input.pickupPoint}` : ""} · ${naira(price)}`, at: input.at });
    audit(tx, ctx, { action: "service.subscribed", entityType: "service_subscription", entityId: id, summary: `${fullName(st)} subscribed to ${svc.name} (${naira(price)})`, at: input.at });
    return id;
  });
}

export function endSubscription(ctx: Ctx, subscriptionId: string, endDate: string) {
  assertCan(ctx, "services.manage");
  db.transaction((tx) => {
    const sub = tx.select().from(schema.serviceSubscriptions).where(and(eq(schema.serviceSubscriptions.id, subscriptionId), eq(schema.serviceSubscriptions.schoolId, ctx.schoolId))).get();
    if (!sub) throw new DomainError("Subscription not found", "not_found");
    tx.update(schema.serviceSubscriptions).set({ status: "ended", endDate }).where(eq(schema.serviceSubscriptions.id, subscriptionId)).run();
    timeline(tx, ctx, { studentId: sub.studentId, type: "service", title: "Service ended", detail: `Effective ${endDate}` });
    audit(tx, ctx, { action: "service.ended", entityType: "service_subscription", entityId: subscriptionId, summary: `Subscription ended effective ${endDate}` });
  });
}

export function saveService(ctx: Ctx, input: { type: "bus" | "club" | "meal" | "aftercare" | "other"; name: string; description?: string; priceKobo: number; capacity?: number | null; schedule?: string; coordinator?: string; stops?: string[]; categoryId?: string | null }, serviceId?: string) {
  assertCan(ctx, "services.manage");
  if (serviceId) {
    db.update(schema.services).set(input).where(and(eq(schema.services.id, serviceId), eq(schema.services.schoolId, ctx.schoolId))).run();
    audit(db, ctx, { action: "service.updated", entityType: "service", entityId: serviceId, summary: `Updated service ${input.name}` });
    return serviceId;
  }
  const id = newId();
  db.insert(schema.services).values({ id, schoolId: ctx.schoolId, ...input, stops: input.stops ?? [] }).run();
  audit(db, ctx, { action: "service.created", entityType: "service", entityId: id, summary: `Created service ${input.name}` });
  return id;
}

// ─────────────────────────── Discounts ───────────────────────────

export function listSchemes(ctx: Ctx) {
  assertCan(ctx, "fees.view");
  const schemes = db.select().from(schema.discountSchemes).where(eq(schema.discountSchemes.schoolId, ctx.schoolId)).orderBy(asc(schema.discountSchemes.priority)).all();
  const counts = db.select().from(schema.studentDiscounts).where(and(eq(schema.studentDiscounts.schoolId, ctx.schoolId), inArray(schema.studentDiscounts.status, ["approved", "pending"]))).all();
  return schemes.map((s) => ({ ...s, beneficiaries: counts.filter((c) => c.schemeId === s.id && c.status === "approved").length, pending: counts.filter((c) => c.schemeId === s.id && c.status === "pending").length }));
}

export function discountRegister(ctx: Ctx, termId?: string) {
  assertCan(ctx, "fees.view");
  const rows = db.select({ d: schema.invoiceDiscounts, inv: schema.invoices, st: schema.students, term: schema.terms })
    .from(schema.invoiceDiscounts)
    .innerJoin(schema.invoices, eq(schema.invoices.id, schema.invoiceDiscounts.invoiceId))
    .innerJoin(schema.students, eq(schema.students.id, schema.invoices.studentId))
    .innerJoin(schema.terms, eq(schema.terms.id, schema.invoices.termId))
    .where(and(eq(schema.invoiceDiscounts.schoolId, ctx.schoolId), ne(schema.invoices.status, "cancelled"), ne(schema.invoices.status, "draft"), termId ? eq(schema.invoices.termId, termId) : undefined)).all();
  const sds = new Map(db.select().from(schema.studentDiscounts).where(eq(schema.studentDiscounts.schoolId, ctx.schoolId)).all().map((x) => [x.id, x]));
  const grouped = new Map<string, { studentId: string; student: string; scheme: string; term: string; amountKobo: number; approvedBy: string | null; reason: string | null; invoice: string }>();
  for (const r of rows) {
    const k = `${r.inv.id}:${r.d.schemeId}`;
    const g = grouped.get(k) ?? { studentId: r.st.id, student: fullName(r.st), scheme: r.d.schemeName, term: r.term.name, amountKobo: 0, approvedBy: r.d.studentDiscountId ? sds.get(r.d.studentDiscountId)?.approvedBy ?? null : null, reason: r.d.studentDiscountId ? sds.get(r.d.studentDiscountId)?.reason ?? null : null, invoice: r.inv.number ?? "" };
    g.amountKobo += r.d.amountKobo;
    grouped.set(k, g);
  }
  return [...grouped.values()].sort((a, b) => b.amountKobo - a.amountKobo);
}

export function assignDiscount(ctx: Ctx, input: { studentId: string; schemeId: string; termId?: string | null; reason: string; at?: string }) {
  assertCan(ctx, "discounts.manage");
  const school = getSchool(ctx.schoolId);
  return db.transaction((tx) => {
    const scheme = tx.select().from(schema.discountSchemes).where(and(eq(schema.discountSchemes.id, input.schemeId), eq(schema.discountSchemes.schoolId, ctx.schoolId))).get();
    const st = tx.select().from(schema.students).where(and(eq(schema.students.id, input.studentId), eq(schema.students.schoolId, ctx.schoolId))).get();
    if (!scheme || !st) throw new DomainError("Scheme or student not found", "not_found");
    const dup = tx.select().from(schema.studentDiscounts).where(and(eq(schema.studentDiscounts.studentId, st.id), eq(schema.studentDiscounts.schemeId, scheme.id), inArray(schema.studentDiscounts.status, ["approved", "pending"]))).get();
    if (dup) throw new DomainError(`${fullName(st)} already has ${scheme.name}.`);
    if (scheme.maxBeneficiaries) {
      const n = tx.select().from(schema.studentDiscounts).where(and(eq(schema.studentDiscounts.schemeId, scheme.id), eq(schema.studentDiscounts.status, "approved"))).all().length;
      if (n >= scheme.maxBeneficiaries) throw new DomainError(`${scheme.name} is full (${scheme.maxBeneficiaries} beneficiaries).`);
    }
    if (!input.reason.trim()) throw new DomainError("A reason is required.");
    // Approval needed when the scheme demands it, or when a fixed discount exceeds the threshold.
    const large = scheme.valueType === "fixed" ? scheme.value > school.settings.discountApprovalThresholdKobo : scheme.value >= 5000;
    const needsApproval = (scheme.requiresApproval || large) && !can(ctx, "discounts.approve");
    const id = newId();
    tx.insert(schema.studentDiscounts).values({
      id, schoolId: ctx.schoolId, studentId: st.id, schemeId: scheme.id, termId: input.termId ?? null, status: needsApproval ? "pending" : "approved",
      reason: input.reason, requestedBy: ctx.userName, approvedBy: needsApproval ? null : ctx.userName, createdAt: input.at ?? nowIso(),
    }).run();
    timeline(tx, ctx, { studentId: st.id, type: "discount", title: `${scheme.name} ${needsApproval ? "requested" : "granted"}`, detail: input.reason, at: input.at });
    audit(tx, ctx, { action: needsApproval ? "discount.requested" : "discount.granted", entityType: "student_discount", entityId: id, summary: `${scheme.name} for ${fullName(st)}: ${input.reason}`, at: input.at });
    if (needsApproval) notify(tx, ctx.schoolId, { roles: ["proprietor"], type: "discount", severity: "warning", title: `Discount approval: ${fullName(st)}`, body: `${scheme.name} requested by ${ctx.userName}`, link: "/discounts" });
    return { id, pending: needsApproval };
  });
}

export function decideDiscount(ctx: Ctx, studentDiscountId: string, decision: "approved" | "rejected" | "revoked", reason?: string) {
  assertCan(ctx, decision === "revoked" ? "discounts.manage" : "discounts.approve");
  db.transaction((tx) => {
    const sd = tx.select().from(schema.studentDiscounts).where(and(eq(schema.studentDiscounts.id, studentDiscountId), eq(schema.studentDiscounts.schoolId, ctx.schoolId))).get();
    if (!sd) throw new DomainError("Not found", "not_found");
    tx.update(schema.studentDiscounts).set({ status: decision, approvedBy: decision === "approved" ? ctx.userName : sd.approvedBy }).where(eq(schema.studentDiscounts.id, sd.id)).run();
    timeline(tx, ctx, { studentId: sd.studentId, type: "discount", title: `Discount ${decision}`, detail: reason });
    audit(tx, ctx, { action: `discount.${decision}`, entityType: "student_discount", entityId: sd.id, summary: `Discount ${decision}${reason ? `: ${reason}` : ""}` });
  });
}

/** Explainable automation: assign the sibling scheme to every 2nd+ active child of a household. Preview first. */
export function siblingCandidates(ctx: Ctx, schemeId: string) {
  assertCan(ctx, "discounts.manage");
  const classes = classMap(ctx.schoolId);
  const students = db.select().from(schema.students).where(and(eq(schema.students.schoolId, ctx.schoolId), eq(schema.students.status, "active"))).all();
  const has = new Set(db.select().from(schema.studentDiscounts).where(and(eq(schema.studentDiscounts.schemeId, schemeId), inArray(schema.studentDiscounts.status, ["approved", "pending"]))).all().map((x) => x.studentId));
  const byHh = new Map<string, typeof students>();
  for (const s of students) (byHh.get(s.householdId) ?? byHh.set(s.householdId, []).get(s.householdId)!).push(s);
  const out: { studentId: string; name: string; className: string; reason: string }[] = [];
  for (const kids of byHh.values()) {
    if (kids.length < 2) continue;
    // Eldest (highest class) pays full fees; younger siblings receive the discount.
    const sorted = [...kids].sort((a, b) => (classes.get(b.classId ?? "")?.levelOrder ?? 0) - (classes.get(a.classId ?? "")?.levelOrder ?? 0));
    sorted.slice(1).forEach((k, i) => {
      if (!has.has(k.id)) out.push({ studentId: k.id, name: fullName(k), className: classes.get(k.classId ?? "")?.name ?? "—", reason: `Sibling #${i + 2} of ${sorted[0]!.firstName} ${sorted[0]!.lastName}` });
    });
  }
  return out;
}

export function saveScheme(ctx: Ctx, input: Omit<typeof schema.discountSchemes.$inferInsert, "id" | "schoolId" | "createdAt">, schemeId?: string) {
  assertCan(ctx, "discounts.manage");
  if (input.valueType === "percent" && (input.value < 0 || input.value > 10000)) throw new DomainError("Percentage must be between 0 and 100.");
  if (schemeId) {
    db.update(schema.discountSchemes).set(input).where(and(eq(schema.discountSchemes.id, schemeId), eq(schema.discountSchemes.schoolId, ctx.schoolId))).run();
    audit(db, ctx, { action: "discount_scheme.updated", entityType: "discount_scheme", entityId: schemeId, summary: `Updated scheme ${input.name}` });
    return schemeId;
  }
  const id = newId();
  db.insert(schema.discountSchemes).values({ id, schoolId: ctx.schoolId, ...input }).run();
  audit(db, ctx, { action: "discount_scheme.created", entityType: "discount_scheme", entityId: id, summary: `Created scheme ${input.name}` });
  return id;
}

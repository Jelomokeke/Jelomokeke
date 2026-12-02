/**
 * Pure, deterministic fee calculation. No I/O — every figure Klas shows about an assessment comes
 * from here, which is what makes it testable (see tests/fee-engine.test.ts).
 *
 * Calculation order (spec §5.3):
 *   current-term fee items → eligible discounts/waivers → approved adjustments
 *   → previous-term arrears → available credit applied → amount payable
 */
import { applyBps, splitProportionally } from "@/lib/money";

export type DraftLine = {
  key: string;
  categoryId: string | null;
  categoryName: string;
  discountable: boolean;
  kind: "fee" | "service" | "item" | "adjustment" | "opening_balance" | "late_fee";
  description: string;
  quantity: number;
  unitKobo: number;
  priority: number;
  serviceSubscriptionId?: string | null;
  inventoryItemId?: string | null;
};

export type SchemeInput = {
  studentDiscountId: string | null;
  schemeId: string;
  name: string;
  valueType: "percent" | "fixed";
  /** percent → basis points; fixed → kobo */
  value: number;
  categoryIds: string[];
  stackable: boolean;
  priority: number;
};

export type AssessedLine = DraftLine & { amountKobo: number; discountKobo: number; netKobo: number };
export type DiscountApplication = { lineKey: string; schemeId: string; studentDiscountId: string | null; name: string; amountKobo: number };

export type Assessment = {
  lines: AssessedLine[];
  applications: DiscountApplication[];
  grossKobo: number;
  discountKobo: number;
  totalKobo: number;
  /** Human-readable explanation of which discount rules were applied and why. */
  notes: string[];
};

function eligible(line: { categoryId: string | null; discountable: boolean; kind: string }, scheme: SchemeInput) {
  if (!line.discountable) return false;
  if (line.kind !== "fee" && line.kind !== "service") return false;
  if (scheme.categoryIds.length === 0) return true;
  return line.categoryId !== null && scheme.categoryIds.includes(line.categoryId);
}

/** Discount one scheme would produce against the given remaining amounts (per line key). */
function schemeEffect(lines: DraftLine[], remaining: Map<string, number>, scheme: SchemeInput): Map<string, number> {
  const out = new Map<string, number>();
  const elig = lines.filter((l) => eligible(l, scheme) && (remaining.get(l.key) ?? 0) > 0);
  if (!elig.length) return out;
  if (scheme.valueType === "percent") {
    const bps = Math.max(0, Math.min(10000, scheme.value));
    for (const l of elig) {
      const r = remaining.get(l.key)!;
      const d = Math.min(r, applyBps(r, bps));
      if (d > 0) out.set(l.key, d);
    }
  } else {
    const pool = elig.reduce((a, l) => a + remaining.get(l.key)!, 0);
    const amount = Math.max(0, Math.min(scheme.value, pool));
    const parts = splitProportionally(amount, elig.map((l) => remaining.get(l.key)!));
    elig.forEach((l, i) => parts[i]! > 0 && out.set(l.key, parts[i]!));
  }
  return out;
}

const total = (m: Map<string, number>) => [...m.values()].reduce((a, b) => a + b, 0);

export function assess(draft: DraftLine[], schemes: SchemeInput[]): Assessment {
  const lines = draft.map((l) => ({ ...l, amountKobo: l.quantity * l.unitKobo }));
  const remaining = new Map(lines.map((l) => [l.key, l.amountKobo]));
  const applications: DiscountApplication[] = [];
  const notes: string[] = [];

  const ordered = [...schemes].sort((a, b) => a.priority - b.priority || a.name.localeCompare(b.name));
  const nonStack = ordered.filter((s) => !s.stackable);
  const stack = ordered.filter((s) => s.stackable);

  // Only the single most valuable non-stackable scheme applies.
  let best: { scheme: SchemeInput; effect: Map<string, number> } | null = null;
  for (const s of nonStack) {
    const effect = schemeEffect(lines, remaining, s);
    if (!best || total(effect) > total(best.effect)) best = { scheme: s, effect };
  }
  const apply = (scheme: SchemeInput, effect: Map<string, number>) => {
    for (const [key, amt] of effect) {
      remaining.set(key, remaining.get(key)! - amt);
      applications.push({ lineKey: key, schemeId: scheme.schemeId, studentDiscountId: scheme.studentDiscountId, name: scheme.name, amountKobo: amt });
    }
  };
  if (best && total(best.effect) > 0) {
    apply(best.scheme, best.effect);
    const skipped = nonStack.filter((s) => s !== best!.scheme).map((s) => s.name);
    if (skipped.length) notes.push(`${best.scheme.name} applied; ${skipped.join(", ")} not applied because non-stackable discounts don't combine (the larger one wins).`);
  }
  // Stackable schemes apply in priority order on what's left.
  for (const s of stack) {
    const effect = schemeEffect(lines, remaining, s);
    if (total(effect) > 0) apply(s, effect);
  }

  const assessed: AssessedLine[] = lines.map((l) => {
    const net = remaining.get(l.key)!;
    return { ...l, discountKobo: l.amountKobo - net, netKobo: net };
  });
  const grossKobo = assessed.reduce((a, l) => a + l.amountKobo, 0);
  const discountKobo = assessed.reduce((a, l) => a + l.discountKobo, 0);
  return { lines: assessed, applications, grossKobo, discountKobo, totalKobo: grossKobo - discountKobo, notes };
}

/** The payable summary printed on an invoice. */
export function payableSummary(p: {
  totalKobo: number; // current-term net after discounts and adjustments
  paidKobo: number;
  arrearsKobo: number; // other unpaid invoices (previous terms)
  creditsKobo: number; // unallocated household credit
  includeArrears: boolean;
}) {
  const current = p.totalKobo - p.paidKobo;
  const arrears = p.includeArrears ? p.arrearsKobo : 0;
  const beforeCredit = current + arrears;
  const creditApplied = Math.min(Math.max(0, beforeCredit), p.creditsKobo);
  return {
    currentOutstandingKobo: current,
    arrearsKobo: arrears,
    creditAppliedKobo: creditApplied,
    payableKobo: Math.max(0, beforeCredit - creditApplied),
  };
}

/** Derive invoice status from balances and dates. Cancelled/disputed/draft are explicit states. */
export function deriveInvoiceStatus(inv: {
  status: string;
  totalKobo: number;
  paidKobo: number;
  dueDate: string;
}, asOf: string): "draft" | "issued" | "part_paid" | "paid" | "overdue" | "cancelled" | "disputed" {
  if (inv.status === "draft" || inv.status === "cancelled" || inv.status === "disputed") return inv.status;
  const balance = inv.totalKobo - inv.paidKobo;
  if (balance <= 0) return "paid";
  if (inv.dueDate < asOf) return "overdue";
  if (inv.paidKobo > 0) return "part_paid";
  return "issued";
}

/**
 * Suggest how to allocate `amount` across open invoice lines: oldest invoice first (by due date),
 * then by line priority. Returns the plan and any remainder (which becomes unallocated credit).
 */
export function planAllocation(
  amount: number,
  lines: { lineId: string; invoiceId: string; dueDate: string; issueOrder: string; priority: number; balanceKobo: number }[],
) {
  const sorted = [...lines]
    .filter((l) => l.balanceKobo > 0)
    .sort((a, b) => a.dueDate.localeCompare(b.dueDate) || a.issueOrder.localeCompare(b.issueOrder) || a.priority - b.priority);
  let left = amount;
  const plan: { lineId: string; invoiceId: string; amountKobo: number }[] = [];
  for (const l of sorted) {
    if (left <= 0) break;
    const take = Math.min(left, l.balanceKobo);
    plan.push({ lineId: l.lineId, invoiceId: l.invoiceId, amountKobo: take });
    left -= take;
  }
  return { plan, remainderKobo: left };
}

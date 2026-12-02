import { describe, expect, it } from "vitest";
import { assess, deriveInvoiceStatus, payableSummary, planAllocation, type DraftLine, type SchemeInput } from "@/server/services/fee-engine";
import { applyBps, parseNaira, splitProportionally, naira } from "@/lib/money";
import { annualPaye, computePayslip } from "@/server/services/payroll";

const line = (key: string, amountNaira: number, o: Partial<DraftLine> = {}): DraftLine => ({
  key, categoryId: o.categoryId ?? key, categoryName: key, discountable: o.discountable ?? true, kind: o.kind ?? "fee",
  description: key, quantity: o.quantity ?? 1, unitKobo: amountNaira * 100, priority: 10,
});
const scheme = (s: Partial<SchemeInput> & Pick<SchemeInput, "schemeId" | "valueType" | "value">): SchemeInput => ({
  studentDiscountId: null, name: s.schemeId, categoryIds: [], stackable: false, priority: 10, ...s,
});

describe("money", () => {
  it("parses Nigerian-style amounts into kobo without floating point", () => {
    expect(parseNaira("₦125,000")).toBe(12_500_000);
    expect(parseNaira("125000.5")).toBe(12_500_050);
    expect(parseNaira("0.1")).toBe(10);
    expect(parseNaira("85k")).toBe(8_500_000);
    expect(parseNaira("(2,500.00)")).toBe(-250_000);
    expect(parseNaira("12.345")).toBeNull();
    expect(parseNaira("abc")).toBeNull();
  });
  it("splits proportionally and always sums exactly", () => {
    for (const total of [1, 99, 100_001, 12_345_67]) {
      const parts = splitProportionally(total, [3, 3, 3]);
      expect(parts.reduce((a, b) => a + b, 0)).toBe(total);
    }
  });
  it("rounds basis points half-up to the kobo", () => {
    expect(applyBps(333, 1000)).toBe(33);
    expect(applyBps(335, 1000)).toBe(34);
  });
  it("formats negatives accounting-style", () => {
    expect(naira(-150_000)).toBe("(₦1,500.00)");
  });
});

describe("fee assessment", () => {
  it("applies a percentage discount only to eligible categories", () => {
    const a = assess([line("tuition", 500_000), line("pta", 5_000, { discountable: false })], [scheme({ schemeId: "sib", valueType: "percent", value: 1000, categoryIds: ["tuition"] })]);
    expect(a.grossKobo).toBe(50_500_000);
    expect(a.discountKobo).toBe(5_000_000);
    expect(a.lines.find((l) => l.key === "pta")!.discountKobo).toBe(0);
    expect(a.totalKobo).toBe(a.grossKobo - a.discountKobo);
  });
  it("lets only the most valuable non-stackable scheme apply", () => {
    const a = assess([line("tuition", 500_000)], [
      scheme({ schemeId: "sibling", valueType: "percent", value: 1000 }),
      scheme({ schemeId: "staff", valueType: "percent", value: 5000 }),
    ]);
    expect(a.discountKobo).toBe(25_000_000);
    expect(new Set(a.applications.map((x) => x.schemeId))).toEqual(new Set(["staff"]));
    expect(a.notes[0]).toMatch(/non-stackable/);
  });
  it("applies stackable schemes on the remaining amount, capped at the line", () => {
    const a = assess([line("tuition", 100_000)], [
      scheme({ schemeId: "scholar", valueType: "percent", value: 9000 }),
      scheme({ schemeId: "hardship", valueType: "fixed", value: 50_000 * 100, stackable: true, priority: 30 }),
    ]);
    expect(a.lines[0]!.discountKobo).toBe(10_000_000); // never more than the line
    expect(a.lines[0]!.netKobo).toBe(0);
  });
  it("spreads fixed discounts across eligible lines exactly", () => {
    const a = assess([line("tuition", 300_000), line("ict", 100_000)], [scheme({ schemeId: "x", valueType: "fixed", value: 1_000_001 })]);
    expect(a.discountKobo).toBe(1_000_001);
  });
  it("never discounts service lines' non-discountable categories", () => {
    const a = assess([line("bus", 95_000, { kind: "service", discountable: false })], [scheme({ schemeId: "s", valueType: "percent", value: 5000 })]);
    expect(a.discountKobo).toBe(0);
  });
});

describe("payable summary & status", () => {
  it("follows the documented order: fees → discounts → adjustments → arrears → credit", () => {
    const s = payableSummary({ totalKobo: 400_000, paidKobo: 100_000, arrearsKobo: 50_000, creditsKobo: 80_000, includeArrears: true });
    expect(s).toEqual({ currentOutstandingKobo: 300_000, arrearsKobo: 50_000, creditAppliedKobo: 80_000, payableKobo: 270_000 });
    expect(payableSummary({ totalKobo: 100, paidKobo: 0, arrearsKobo: 900, creditsKobo: 0, includeArrears: false }).payableKobo).toBe(100);
  });
  it("credit can't make the payable negative", () => {
    expect(payableSummary({ totalKobo: 100, paidKobo: 0, arrearsKobo: 0, creditsKobo: 1_000, includeArrears: true }).creditAppliedKobo).toBe(100);
  });
  it("derives statuses", () => {
    expect(deriveInvoiceStatus({ status: "issued", totalKobo: 100, paidKobo: 100, dueDate: "2026-01-01" }, "2026-02-01")).toBe("paid");
    expect(deriveInvoiceStatus({ status: "issued", totalKobo: 100, paidKobo: 10, dueDate: "2026-03-01" }, "2026-02-01")).toBe("part_paid");
    expect(deriveInvoiceStatus({ status: "issued", totalKobo: 100, paidKobo: 10, dueDate: "2026-01-01" }, "2026-02-01")).toBe("overdue");
    expect(deriveInvoiceStatus({ status: "disputed", totalKobo: 100, paidKobo: 0, dueDate: "2026-01-01" }, "2026-02-01")).toBe("disputed");
  });
});

describe("allocation planning", () => {
  it("pays the oldest invoice first, then by item priority, leaving the remainder as credit", () => {
    const r = planAllocation(700, [
      { lineId: "new-tuition", invoiceId: "b", dueDate: "2026-09-25", issueOrder: "2", priority: 10, balanceKobo: 500 },
      { lineId: "old-levy", invoiceId: "a", dueDate: "2026-05-08", issueOrder: "1", priority: 20, balanceKobo: 300 },
      { lineId: "old-tuition", invoiceId: "a", dueDate: "2026-05-08", issueOrder: "1", priority: 10, balanceKobo: 200 },
    ]);
    expect(r.plan.map((p) => [p.lineId, p.amountKobo])).toEqual([["old-tuition", 200], ["old-levy", 300], ["new-tuition", 200]]);
    expect(r.remainderKobo).toBe(0);
    expect(planAllocation(1_000, [{ lineId: "x", invoiceId: "a", dueDate: "2026", issueOrder: "1", priority: 1, balanceKobo: 400 }]).remainderKobo).toBe(600);
  });
});

describe("payroll calculations", () => {
  it("PAYE is progressive and zero below the first band", () => {
    expect(annualPaye(800_000_00)).toBe(0);
    expect(annualPaye(3_000_000_00)).toBe(330_000_00);
    expect(annualPaye(4_000_000_00)).toBe(330_000_00 + 180_000_00);
  });
  it("builds a payslip with allowances, statutory deductions and loan recovery that never exceeds pay", () => {
    const base = { id: "x", schoolId: "s", staffId: null, recurring: true, period: null, effectiveFrom: null, effectiveTo: null, active: true };
    const slip = computePayslip(200_000_00, [
      { ...base, name: "Housing", type: "allowance", calc: "percent_of_basic", value: 1500, statutory: "none" },
      { ...base, name: "Pension", type: "deduction", calc: "percent_of_basic", value: 800, statutory: "pension" },
      { ...base, name: "PAYE", type: "deduction", calc: "fixed", value: 0, statutory: "paye" },
      { ...base, name: "Xmas", type: "bonus", calc: "fixed", value: 10_000_00, statutory: "none", recurring: false, period: "2025-12" },
    ], [{ id: "l", schoolId: "s", staffId: "x", type: "advance", principalKobo: 60_000_00, monthlyRecoveryKobo: 20_000_00, recoveredKobo: 50_000_00, reason: null, status: "active", startPeriod: "2026-01", createdAt: "" }], "2026-03");
    expect(slip.allowancesKobo).toBe(30_000_00);
    expect(slip.bonusesKobo).toBe(0); // one-off bonus belongs to another period
    expect(slip.grossKobo).toBe(230_000_00);
    expect(slip.loanRecoveryKobo).toBe(10_000_00); // only what's left on the advance
    expect(slip.netKobo).toBe(slip.grossKobo - slip.deductionsKobo - slip.loanRecoveryKobo);
  });
});

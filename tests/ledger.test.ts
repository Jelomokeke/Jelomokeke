/**
 * Financial invariants against a real (in-memory) database — spec §14.1 / §14.2.
 */
import { beforeAll, describe, expect, it } from "vitest";
process.env.KLAS_TODAY = "2026-12-01";

import { and, eq } from "drizzle-orm";
import { db, schema } from "@/server/db";
import { systemCtx, ForbiddenError, type Ctx } from "@/server/services/core";
import { permissionsFor } from "@/lib/permissions";
import { provisionSchool, activateFirstTerm } from "@/server/services/onboarding";
import { listClasses, listTerms } from "@/server/services/academic";
import { addAdjustment, generateDraftInvoices, publishInvoices, saveTemplate } from "@/server/services/billing";
import { allocateFunds, openLinesForHousehold, recordPayment, reversePayment } from "@/server/services/payments";
import { createHousehold, createStudent, listStudents, findDuplicateStudents } from "@/server/services/students";
import { assignDiscount } from "@/server/services/operations";
import { publishRollover, rollbackRollover, saveRolloverDraft, preflight } from "@/server/services/rollover";
import { studentLedger } from "@/server/services/ledger";
import { termMetrics } from "@/server/services/analytics";
import { createBatch, validateBatch, commitBatch } from "@/server/services/imports";
import { createExpense } from "@/server/services/expenses";

let ctx: Ctx;
let termIds: string[];
let hh: string;
let ada: string; // Primary 6 — graduates
let tobi: string; // Primary 2
let invoiceIds: string[];

beforeAll(() => {
  const { schoolId } = provisionSchool({ schoolName: "Test Academy", ownerName: "Owner", email: "owner@test.ng", passwordHash: "x" });
  ctx = { ...systemCtx(schoolId, "Test Owner"), userId: "owner" };
  termIds = listTerms(schoolId).map((t) => t.id);
  activateFirstTerm(ctx, termIds[0]!);
  const levels = db.select().from(schema.classLevels).where(eq(schema.classLevels.schoolId, schoolId)).all();
  const tuition = db.select().from(schema.feeCategories).where(and(eq(schema.feeCategories.schoolId, schoolId), eq(schema.feeCategories.name, "Tuition"))).get()!;
  const pta = db.select().from(schema.feeCategories).where(and(eq(schema.feeCategories.schoolId, schoolId), eq(schema.feeCategories.name, "PTA levy"))).get()!;
  for (const t of termIds.slice(0, 2)) for (const l of levels) {
    saveTemplate(ctx, { termId: t, levelId: l.id, name: l.name, items: [{ categoryId: tuition.id, label: "Tuition", amountKobo: 400_000_00, isOptional: false }, { categoryId: pta.id, label: "PTA", amountKobo: 5_000_00, isOptional: false }] });
  }
  const classes = listClasses(schoolId);
  hh = createHousehold(ctx, { name: "Okafor Family", guardians: [{ firstName: "Ngozi", lastName: "Okafor", relationship: "Mother", phone: "08031234567" }] }).id;
  ada = createStudent(ctx, hh, { firstName: "Ada", lastName: "Okafor", classId: classes.find((c) => c.name === "Primary 6A")!.id, dateOfBirth: "2014-02-02" }).id;
  tobi = createStudent(ctx, hh, { firstName: "Tobi", lastName: "Okafor", classId: classes.find((c) => c.name === "Primary 2A")!.id }).id;
  const sibling = db.select().from(schema.discountSchemes).where(eq(schema.discountSchemes.schoolId, schoolId)).get()!;
  assignDiscount(ctx, { studentId: tobi, schemeId: sibling.id, reason: "Second child" });
  const gen = generateDraftInvoices(ctx, { termId: termIds[0]! });
  invoiceIds = db.select().from(schema.invoices).where(eq(schema.invoices.batchId, gen.batchId)).all().map((i) => i.id);
  publishInvoices(ctx, invoiceIds);
});

const inv = (studentId: string, termId = termIds[0]!) => db.select().from(schema.invoices).where(and(eq(schema.invoices.studentId, studentId), eq(schema.invoices.termId, termId))).get()!;

describe("invoicing", () => {
  it("generates term invoices with discounts and a snapshot", () => {
    const a = inv(ada), t = inv(tobi);
    expect(a.totalKobo).toBe(405_000_00);
    expect(t.discountKobo).toBe(40_000_00); // 10% sibling discount on tuition only
    expect(t.totalKobo).toBe(365_000_00);
    expect(a.number).toMatch(/INV-\d+/);
    expect(a.snapshot?.lines).toHaveLength(2);
  });
  it("never double-bills when generation is re-run", () => {
    const again = generateDraftInvoices(ctx, { termId: termIds[0]! });
    expect(again.created).toBe(0);
    expect(again.skippedAlreadyInvoiced).toBe(2);
  });
  it("credit notes reduce the balance but can't exceed what's unpaid", () => {
    const t = inv(tobi);
    const line = db.select().from(schema.invoiceLines).where(eq(schema.invoiceLines.invoiceId, t.id)).all().find((l) => l.description === "PTA")!;
    expect(() => addAdjustment(ctx, { invoiceId: t.id, type: "credit", amountKobo: 6_000_00, lineId: line.id, reason: "x" })).toThrow(/at most/);
    expect(() => addAdjustment(ctx, { invoiceId: t.id, type: "credit", amountKobo: 1_000_00, lineId: line.id, reason: "" })).toThrow(/reason/);
    addAdjustment(ctx, { invoiceId: t.id, type: "waiver", amountKobo: 1_000_00, lineId: line.id, reason: "PTA waiver" });
    expect(inv(tobi).totalKobo).toBe(364_000_00);
    expect(inv(tobi).snapshot?.lines.find((l) => l.label === "PTA")?.amountKobo).toBe(5_000_00); // snapshot untouched
  });
});

describe("payments & allocation", () => {
  it("splits one transfer across two siblings and invoice items; ledgers reconcile", () => {
    const lines = openLinesForHousehold(ctx.schoolId, hh);
    const adaTuition = lines.find((l) => l.studentId === ada && l.description === "Tuition")!;
    const tobiTuition = lines.find((l) => l.studentId === tobi && l.description === "Tuition")!;
    const r = recordPayment(ctx, { householdId: hh, amountKobo: 500_000_00, method: "bank_transfer", reference: "TRF/1", transactionDate: "2026-09-20", allocations: [{ invoiceLineId: adaTuition.lineId, amountKobo: 300_000_00 }, { invoiceLineId: tobiTuition.lineId, amountKobo: 200_000_00 }] });
    expect(r.unallocatedKobo).toBe(0);
    expect(inv(ada).paidKobo).toBe(300_000_00);
    expect(inv(tobi).paidKobo).toBe(200_000_00);
    // Student ledger closing balance equals the sum of open invoice balances.
    expect(studentLedger(ctx, ada).closingKobo).toBe(inv(ada).balanceKobo);
    expect(studentLedger(ctx, tobi).closingKobo).toBe(inv(tobi).balanceKobo);
  });
  it("rejects allocations above the received amount or an item's balance", () => {
    const l = openLinesForHousehold(ctx.schoolId, hh)[0]!;
    expect(() => recordPayment(ctx, { householdId: hh, amountKobo: 100, method: "cash", transactionDate: "2026-09-21", allocations: [{ invoiceLineId: l.lineId, amountKobo: 200 }] })).toThrow();
    expect(() => recordPayment(ctx, { householdId: hh, amountKobo: l.balanceKobo + 999_00, method: "cash", transactionDate: "2026-09-21", allocations: [{ invoiceLineId: l.lineId, amountKobo: l.balanceKobo + 1 }] })).toThrow(/exceeds/);
  });
  it("is idempotent: a retried submission returns the original receipt", () => {
    const a = recordPayment(ctx, { householdId: hh, amountKobo: 10_000_00, method: "cash", transactionDate: "2026-09-22", idempotencyKey: "abc", allocations: [] });
    const b = recordPayment(ctx, { householdId: hh, amountKobo: 10_000_00, method: "cash", transactionDate: "2026-09-22", idempotencyKey: "abc", allocations: [] });
    expect(b.duplicate).toBe(true);
    expect(b.receiptNo).toBe(a.receiptNo);
    expect(db.select().from(schema.payments).where(eq(schema.payments.idempotencyKey, "abc")).all()).toHaveLength(1);
  });
  it("holds overpayments as credit and applies it later without losing the source", () => {
    const owed = openLinesForHousehold(ctx.schoolId, hh).reduce((a, l) => a + l.balanceKobo, 0);
    const r = recordPayment(ctx, { householdId: hh, amountKobo: owed + 25_000_00, method: "bank_transfer", reference: "TRF/2", transactionDate: "2026-09-25" });
    expect(r.unallocatedKobo).toBe(25_000_00 + 0);
    expect(inv(ada).balanceKobo).toBe(0);
    expect(inv(tobi).balanceKobo).toBe(0);
    const p = db.select().from(schema.payments).where(eq(schema.payments.id, r.paymentId)).get()!;
    expect(p.status).toBe("partially_allocated");
    expect(p.receiptNo).toBe(r.receiptNo);
  });
  it("reverses a posted payment without deleting it, and blocks a second reversal", () => {
    const r = recordPayment(ctx, { householdId: hh, amountKobo: 1_000_00, method: "cheque", reference: "CHQ1", transactionDate: "2026-09-26", allocations: [] });
    expect(() => reversePayment(ctx, r.paymentId, "")).toThrow(/reason/);
    reversePayment(ctx, r.paymentId, "Cheque bounced");
    const p = db.select().from(schema.payments).where(eq(schema.payments.id, r.paymentId)).get()!;
    expect(p.status).toBe("reversed");
    expect(() => reversePayment(ctx, r.paymentId, "again")).toThrow(/already/);
    const audit = db.select().from(schema.auditEvents).where(and(eq(schema.auditEvents.entityId, r.paymentId), eq(schema.auditEvents.action, "payment.reversed"))).all();
    expect(audit).toHaveLength(1);
  });
  it("dashboard collected figure reconciles to allocations", () => {
    const m = termMetrics(ctx.schoolId, termIds[0]!);
    const alloc = db.select().from(schema.allocations).where(eq(schema.allocations.status, "active")).all().reduce((a, x) => a + x.amountKobo, 0);
    expect(m.collectedKobo).toBe(alloc);
    expect(m.expectedKobo).toBe(inv(ada).totalKobo + inv(tobi).totalKobo);
  });
});

describe("term rollover", () => {
  it("carries balances exactly once and blocks re-runs", () => {
    // Leave an arrears balance on Ada's invoice via a debit note, then roll over.
    addAdjustment(ctx, { invoiceId: inv(ada).id, type: "debit", amountKobo: 20_000_00, reason: "Late registration" });
    const id = saveRolloverDraft(ctx, termIds[0]!, termIds[1]!, []);
    const s = publishRollover(ctx, id);
    expect(s.arrearsKobo).toBe(20_000_00);
    expect(s.creditsKobo).toBe(25_000_00 + 10_000_00); // overpayment + the unallocated idempotency-test payment
    const cfs = db.select().from(schema.carryForwards).where(eq(schema.carryForwards.rolloverId, id)).all();
    expect(cfs.filter((c) => c.type === "arrears")).toHaveLength(1);
    expect(preflight(ctx, termIds[0]!, termIds[1]!).find((c) => c.key === "rerun")!.status).toBe("fail");
    expect(() => publishRollover(ctx, saveRolloverDraft(ctx, termIds[0]!, termIds[1]!, []))).toThrow();
    // Arrears stay on the original invoice — not duplicated into the new term.
    expect(inv(ada).balanceKobo).toBe(20_000_00);
  });
  it("rollback is refused once new-term transactions exist", () => {
    const ro = db.select().from(schema.rollovers).where(eq(schema.rollovers.status, "published")).get()!;
    recordPayment(ctx, { householdId: hh, amountKobo: 1_000_00, method: "cash", transactionDate: "2026-12-01", allocations: [] });
    expect(() => rollbackRollover(ctx, ro.id, "oops")).toThrow(/adjustments/);
  });
  it("a graduating student keeps history and leaves the active list", () => {
    // Simulate a session change by graduating Ada through status (history must survive).
    db.update(schema.students).set({ status: "graduated" }).where(eq(schema.students.id, ada)).run();
    expect(studentLedger(ctx, ada).entries.length).toBeGreaterThan(0);
    expect(listStudents(ctx).some((s) => s.id === ada)).toBe(false);
    expect(listStudents(ctx, { status: "graduated" }).some((s) => s.id === ada)).toBe(true);
  });
});

describe("permissions", () => {
  it("teachers only see their assigned classes and can't touch payroll or finance", () => {
    const classes = listClasses(ctx.schoolId);
    const teacher: Ctx = { ...ctx, userId: "t", roles: ["teacher"], permissions: permissionsFor(["teacher"]), assignedClassIds: [classes.find((c) => c.name === "Primary 2A")!.id] };
    const seen = listStudents(teacher);
    expect(seen.map((s) => s.id)).toEqual([tobi]);
    expect(seen[0]!.balanceKobo).toBe(0); // finance hidden (fees.view not granted)
    expect(() => recordPayment(teacher, { householdId: hh, amountKobo: 1, method: "cash", transactionDate: "2026-12-01" })).toThrow(ForbiddenError);
    expect(() => createExpense(teacher, { date: "2026-12-01", payee: "x", categoryId: "x", description: "x", amountKobo: 1, method: "cash" })).toThrow(ForbiddenError);
  });
});

describe("imports", () => {
  it("separates malformed rows, flags duplicates, and test runs persist nothing", async () => {
    const csv = [
      "First name,Surname,Class,Parent,Phone,Opening balance",
      "Ada,Okafor,Pry 6,Ngozi Okafor,08031234567,", // duplicate of an existing student
      "Bola,Ade,Primary 9,Mr Ade,08030000000,", // unsupported class
      "Chika,Eze,Nursery 1,Mrs Eze,12345,", // invalid phone
      "Dayo,Bello,Primary 3,Mrs Bello,08051112222,₦15,000",
      "Efe,Udo,Primary 4,Mr Udo,08061112222,abc",
    ].join("\n");
    const id = await createBatch(ctx, "students", "legacy.csv", Buffer.from(csv));
    const { rows } = validateBatch(ctx, id);
    expect(rows[0]!.duplicateOf).toBeTruthy();
    expect(rows[0]!.action).toBe("skip");
    expect(rows[1]!.errors.join()).toMatch(/Unrecognised class/);
    expect(rows[2]!.errors.join()).toMatch(/Invalid Nigerian phone/);
    expect(rows[3]!.errors).toEqual([]);
    expect(rows[4]!.errors.join()).toMatch(/Invalid amount/);
    const before = db.select().from(schema.students).all().length;
    const test = commitBatch(ctx, id, { testRun: true });
    expect(test.created).toBe(1);
    expect(db.select().from(schema.students).all().length).toBe(before);
    commitBatch(ctx, id, { testRun: false });
    expect(db.select().from(schema.students).all().length).toBe(before + 1);
    expect(findDuplicateStudents(ctx.schoolId, { firstName: "Dayo", lastName: "Bello" }).length).toBe(1);
  });
});

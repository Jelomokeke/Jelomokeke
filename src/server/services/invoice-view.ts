import { and, eq } from "drizzle-orm";
import { db, schema } from "@/server/db";
import { classMap, getTerm } from "./academic";
import { householdUnallocated, studentArrears } from "./billing";
import { payableSummary } from "./fee-engine";
import { getSchool } from "./core";

export function getInvoiceView(schoolId: string, id: string) {
  const inv = db.select().from(schema.invoices).where(and(eq(schema.invoices.id, id), eq(schema.invoices.schoolId, schoolId))).get();
  if (!inv) return null;
  const st = db.select().from(schema.students).where(eq(schema.students.id, inv.studentId)).get()!;
  const hh = db.select().from(schema.households).where(eq(schema.households.id, inv.householdId)).get()!;
  const lines = db.select().from(schema.invoiceLines).where(eq(schema.invoiceLines.invoiceId, id)).orderBy(schema.invoiceLines.sortOrder).all();
  const discounts = db.select().from(schema.invoiceDiscounts).where(eq(schema.invoiceDiscounts.invoiceId, id)).all();
  const adjustments = db.select().from(schema.invoiceAdjustments).where(eq(schema.invoiceAdjustments.invoiceId, id)).all();
  const allocs = db.select({ a: schema.allocations, p: schema.payments }).from(schema.allocations).leftJoin(schema.payments, eq(schema.payments.id, schema.allocations.paymentId)).where(eq(schema.allocations.invoiceId, id)).all();
  const term = getTerm(schoolId, inv.termId);
  const school = getSchool(schoolId);
  const arrears = studentArrears(db, schoolId, inv.studentId, inv.termId);
  const credit = householdUnallocated(db, schoolId, inv.householdId);
  const summary = payableSummary({ totalKobo: inv.totalKobo, paidKobo: inv.paidKobo, arrearsKobo: arrears, creditsKobo: credit, includeArrears: school.settings.arrearsOnInvoice });
  const billing = db.select().from(schema.guardians).where(and(eq(schema.guardians.householdId, hh.id), eq(schema.guardians.isBillingContact, true))).get();
  return { inv, st, hh, lines, discounts, adjustments, allocs, term, school, summary, arrears, credit, billing, className: st.classId ? classMap(schoolId).get(st.classId)?.name ?? "" : "" };
}

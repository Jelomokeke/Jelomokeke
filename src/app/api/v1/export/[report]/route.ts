import { NextResponse, type NextRequest } from "next/server";
import { and, eq, inArray } from "drizzle-orm";
import { getCtx } from "@/server/auth";
import { db, schema } from "@/server/db";
import { toCsv } from "@/lib/csv";
import { fmtDateTime, nowIso, today } from "@/lib/dates";
import type { Permission } from "@/lib/permissions";
import { getSchool } from "@/server/services/core";
import { listStudents } from "@/server/services/students";
import { listPayments } from "@/server/services/payments";
import { agingReport, collectionByClass, monthlyCashflow, termMetrics } from "@/server/services/analytics";
import { listExpenses, budgetVariance } from "@/server/services/expenses";
import { getPayrollRun } from "@/server/services/payroll";
import { serviceRoster, discountRegister } from "@/server/services/operations";
import { getActiveTerm, classMap, getTerm } from "@/server/services/academic";
import { listAudit, logExport } from "@/server/services/admin";

const k = (kobo: number) => (kobo / 100).toFixed(2);

type Out = { title: string; headers: string[]; rows: unknown[][] };
const REPORTS: Record<string, { perm: Permission; sensitive?: boolean; build: (ctx: NonNullable<Awaited<ReturnType<typeof getCtx>>>, q: URLSearchParams) => Out }> = {
  students: { perm: "students.view", build: (ctx, q) => {
    const rows = listStudents(ctx, { q: q.get("q") ?? undefined, classId: q.get("classId") ?? undefined, status: q.get("status") ?? undefined, balance: q.get("balance") ?? undefined, service: q.get("service") ?? undefined });
    const fin = ctx.permissions.has("fees.view");
    return { title: "Student list", headers: ["Admission no", "First name", "Last name", "Class", "Status", "Household", "Household code", ...(fin ? ["Billed this term", "Balance", "Arrears b/f", "Fee status"] : [])],
      rows: rows.map((r) => [r.admissionNo, r.firstName, r.lastName, r.className, r.status, r.householdName, r.householdCode, ...(fin ? [k(r.termBilledKobo), k(r.balanceKobo), k(r.arrearsKobo), r.balanceStatus] : [])]) };
  } },
  payments: { perm: "payments.view", build: (ctx, q) => ({ title: "Payment transaction register", headers: ["Receipt", "Transaction date", "Household", "Method", "Reference", "Payer", "Amount", "Allocated", "Refunded", "Status", "Received by", "Recorded at"],
    rows: listPayments(ctx.schoolId, { q: q.get("q") ?? undefined, method: q.get("method") ?? undefined, status: q.get("status") ?? undefined, from: q.get("from") ?? undefined, to: q.get("to") ?? undefined, limit: 100000 })
      .map(({ p, household }) => [p.receiptNo, p.transactionDate, household, p.method, p.reference, p.payerName, k(p.amountKobo), k(p.allocatedKobo), k(p.refundedKobo), p.status, p.receivedByName, p.receivedAt]) }) },
  invoices: { perm: "fees.view", build: (ctx, q) => {
    const termId = q.get("term") ?? getActiveTerm(ctx.schoolId)!.id;
    const cm = classMap(ctx.schoolId);
    const rows = db.select({ inv: schema.invoices, st: schema.students }).from(schema.invoices).innerJoin(schema.students, eq(schema.students.id, schema.invoices.studentId)).where(and(eq(schema.invoices.schoolId, ctx.schoolId), eq(schema.invoices.termId, termId))).all();
    return { title: `Invoices — ${getTerm(ctx.schoolId, termId).label}`, headers: ["Invoice", "Student", "Admission no", "Class", "Type", "Issued", "Due", "Gross", "Discount", "Adjustments", "Total", "Paid", "Balance", "Status"],
      rows: rows.map(({ inv, st }) => [inv.number ?? "DRAFT", `${st.firstName} ${st.lastName}`, st.admissionNo, st.classId ? cm.get(st.classId)?.name : "", inv.kind, inv.issueDate, inv.dueDate, k(inv.grossKobo), k(inv.discountKobo), k(inv.adjustmentKobo), k(inv.totalKobo), k(inv.paidKobo), k(inv.balanceKobo), inv.status]) };
  } },
  debtors: { perm: "reports.financial", build: (ctx, q) => ({ title: "Debtors / arrears aging", headers: ["Student", "Admission no", "Class", "Household", "Invoice", "Term", "Due date", "Days late", "Aging bucket", "Balance"],
    rows: agingReport(ctx.schoolId, today(), { classId: q.get("classId") ?? undefined }).rows.filter((r) => !q.get("bucket") || r.bucket === q.get("bucket")).map((r) => [r.name, r.admissionNo, r.className, r.household, r.invoiceNumber, r.termLabel, r.dueDate, r.daysLate, r.bucket, k(r.balanceKobo)]) }) },
  collections: { perm: "reports.financial", build: (ctx) => { const t = getActiveTerm(ctx.schoolId)!; return { title: `Collection summary by class — ${t.label}`, headers: ["Class", "Invoices", "Expected", "Collected", "Outstanding", "Collection rate %"], rows: collectionByClass(ctx.schoolId, t.id).map((c) => [c.className, c.invoices, k(c.expectedKobo), k(c.collectedKobo), k(c.outstandingKobo), c.rate.toFixed(1)]) }; } },
  cashflow: { perm: "reports.financial", build: (ctx) => ({ title: "Monthly cash flow", headers: ["Month", "Fees received", "Expenses", "Payroll (net)", "Net cash"], rows: monthlyCashflow(ctx.schoolId, 12).map((m) => [m.month, k(m.incomeKobo), k(m.expensesKobo), k(m.payrollKobo), k(m.netKobo)]) }) },
  "term-summary": { perm: "reports.financial", build: (ctx) => { const t = getActiveTerm(ctx.schoolId)!; const m = termMetrics(ctx.schoolId, t.id); return { title: `Term financial summary — ${t.label}`, headers: ["Measure", "Amount"], rows: [["Gross fees assessed", k(m.grossKobo)], ["Discounts", k(m.discountsKobo)], ["Net collectible", k(m.expectedKobo)], ["Collected (allocated)", k(m.collectedKobo)], ["Cash received", k(m.cashReceivedKobo)], ["Outstanding this term", k(m.outstandingCurrentKobo)], ["Arrears brought forward", k(m.outstandingBfKobo)], ["Credits held", k(m.creditsHeldKobo)], ["Expenses", k(m.expensesKobo)], ["Payroll committed", k(m.payrollCommittedKobo)], ["Net cash movement", k(m.netCashKobo)]] }; } },
  expenses: { perm: "expenses.view", build: (ctx, q) => ({ title: "Expense register", headers: ["Number", "Date", "Payee", "Category", "Description", "Amount", "Method", "Status", "Recorded by", "Approved by", "Attachment"],
    rows: listExpenses(ctx, { status: q.get("status") ?? undefined, categoryId: q.get("categoryId") ?? undefined, q: q.get("q") ?? undefined, from: q.get("from") ?? undefined, to: q.get("to") ?? undefined }).map(({ e, category }) => [e.number, e.date, e.payee, category, e.description, k(e.amountKobo), e.method, e.status, e.recordedByName, e.approvedByName, e.attachmentName ? "Yes" : "No"]) }) },
  budget: { perm: "expenses.view", build: (ctx) => { const t = getActiveTerm(ctx.schoolId)!; return { title: `Budget variance — ${t.label}`, headers: ["Category", "Budget", "Actual", "Committed", "Remaining", "Utilisation %", "Forecast"], rows: budgetVariance(ctx, t.id).rows.map((r) => [r.category, k(r.budgetKobo), k(r.actualKobo), k(r.committedKobo), k(r.remainingKobo), r.utilization?.toFixed(1) ?? "", k(r.forecastKobo)]) }; } },
  discounts: { perm: "fees.view", build: (ctx) => ({ title: "Discount & scholarship register", headers: ["Beneficiary", "Scheme", "Term", "Invoice", "Approved by", "Reason", "Amount"], rows: discountRegister(ctx).map((r) => [r.student, r.scheme, r.term, r.invoice, r.approvedBy, r.reason, k(r.amountKobo)]) }) },
  payroll: { perm: "payroll.view", sensitive: true, build: (ctx, q) => { const d = getPayrollRun(ctx, q.get("runId") ?? ""); if (!d) throw new Error("not found"); return { title: `Payroll register — ${d.run.period}`, headers: ["Staff", "Department", "Basic", "Allowances", "Bonuses", "Gross", "Deductions", "Loan recovery", "Net", "Status"], rows: d.lines.map((l) => [l.staffName, l.department, k(l.basicKobo), k(l.allowancesKobo), k(l.bonusesKobo), k(l.grossKobo), k(l.deductionsKobo), k(l.loanRecoveryKobo), k(l.netKobo), l.disbursementStatus]) }; } },
  "bank-schedule": { perm: "staff.view_bank", sensitive: true, build: (ctx, q) => { const d = getPayrollRun(ctx, q.get("runId") ?? ""); if (!d || !["approved", "disbursed"].includes(d.run.status)) throw new Error("Payroll must be approved"); return { title: `Bank transfer schedule — ${d.run.period}`, headers: ["Beneficiary name", "Bank", "Account number", "Amount", "Narration"], rows: d.lines.map((l) => [l.accountName ?? l.staffName, l.bankName, l.accountNumber, k(l.netKobo), `Salary ${d.run.period}`]) }; } },
  roster: { perm: "services.view", build: (ctx, q) => { const r = serviceRoster(ctx, q.get("serviceId") ?? "", q.get("term") ?? getActiveTerm(ctx.schoolId)!.id); if (!r) throw new Error("not found"); return { title: `${r.service.name} roster`, headers: ["Student", "Admission no", "Class", "Pickup point", "Enrolment", "Payment status"], rows: r.riders.map((x) => [x.name, x.admissionNo, x.className, x.pickupPoint, x.status, x.paymentStatus ?? "restricted"]) }; } },
  audit: { perm: "audit.view", sensitive: true, build: (ctx, q) => ({ title: "Audit activity report", headers: ["When", "Actor", "Action", "Entity", "Summary"], rows: listAudit(ctx, { q: q.get("q") ?? undefined, entityType: q.get("entityType") ?? undefined, limit: 20000 }).map((a) => [a.createdAt, a.actorName, a.action, a.entityType, a.summary]) }) },
};

export async function GET(req: NextRequest, { params }: { params: Promise<{ report: string }> }) {
  const { report } = await params;
  const ctx = await getCtx();
  if (!ctx) return NextResponse.json({ error: "unauthenticated" }, { status: 401 });
  const def = REPORTS[report];
  if (!def) return NextResponse.json({ error: "unknown report" }, { status: 404 });
  if (!ctx.permissions.has(def.perm) || !ctx.permissions.has("reports.export") && !["students", "roster"].includes(report)) return NextResponse.json({ error: "forbidden" }, { status: 403 });
  let out: Out;
  try { out = def.build(ctx, req.nextUrl.searchParams); } catch (e) { return NextResponse.json({ error: (e as Error).message }, { status: 400 }); }
  const school = getSchool(ctx.schoolId);
  const filters = Object.fromEntries(req.nextUrl.searchParams.entries());
  const meta = [`${school.name} — ${out.title}`, `Generated ${fmtDateTime(nowIso())} WAT by ${ctx.userName}`, `Filters: ${Object.entries(filters).map(([a, b]) => `${a}=${b}`).join("; ") || "none"}`, "Amounts in NGN", ...(def.sensitive && school.settings.watermarkSensitiveExports ? ["CONFIDENTIAL — do not share outside authorised staff"] : []), ""];
  logExport(ctx, report, "csv", filters);
  return new NextResponse(toCsv(out.headers, out.rows, meta), {
    headers: { "Content-Type": "text/csv; charset=utf-8", "Content-Disposition": `attachment; filename="klas-${report}-${today()}.csv"`, "Cache-Control": "no-store" },
  });
}

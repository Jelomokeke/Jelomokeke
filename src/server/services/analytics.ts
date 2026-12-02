/**
 * Deterministic metrics. Every dashboard number, report total and Copilot answer is computed here —
 * never by a language model. Each metric documents its definition (spec §6.1).
 */
import { and, eq, gte, inArray, lte, ne, notInArray, sql } from "drizzle-orm";
import { db, schema } from "@/server/db";
import { addDays, agingBucket, daysBetween, fmtDate as fmtShort, today } from "@/lib/dates";
import { naira, nairaCompact, pct } from "@/lib/money";
import { fullName } from "@/lib/utils";
import { classMap, getTerm, listTerms, previousTerm, type TermRow } from "./academic";

const POSTED = ["issued", "part_paid", "paid", "overdue", "disputed"] as const;

export type TermMetrics = ReturnType<typeof termMetrics>;

export function termMetrics(schoolId: string, termId: string, asOf = today()) {
  const term = getTerm(schoolId, termId);
  const windowEnd = asOf < term.endDate ? asOf : term.endDate;
  const inv = db.select({ total: sql<number>`coalesce(sum(${schema.invoices.totalKobo}),0)`, paid: sql<number>`coalesce(sum(${schema.invoices.paidKobo}),0)`, bal: sql<number>`coalesce(sum(case when ${schema.invoices.balanceKobo}>0 then ${schema.invoices.balanceKobo} else 0 end),0)`, gross: sql<number>`coalesce(sum(${schema.invoices.grossKobo}),0)`, disc: sql<number>`coalesce(sum(${schema.invoices.discountKobo}),0)`, n: sql<number>`count(*)`, overdue: sql<number>`coalesce(sum(case when ${schema.invoices.status}='overdue' then ${schema.invoices.balanceKobo} else 0 end),0)` })
    .from(schema.invoices)
    .where(and(eq(schema.invoices.schoolId, schoolId), eq(schema.invoices.termId, termId), inArray(schema.invoices.status, [...POSTED]))).get()!;
  const terms = listTerms(schoolId);
  const earlier = terms.filter((t) => t.startDate < term.startDate).map((t) => t.id);
  const bf = earlier.length
    ? db.select({ v: sql<number>`coalesce(sum(case when ${schema.invoices.balanceKobo}>0 then ${schema.invoices.balanceKobo} else 0 end),0)`, n: sql<number>`count(distinct case when ${schema.invoices.balanceKobo}>0 then ${schema.invoices.studentId} end)` })
        .from(schema.invoices).where(and(eq(schema.invoices.schoolId, schoolId), inArray(schema.invoices.termId, earlier), inArray(schema.invoices.status, [...POSTED]))).get()!
    : { v: 0, n: 0 };
  const cash = db.select({ v: sql<number>`coalesce(sum(${schema.payments.amountKobo}),0)`, n: sql<number>`count(*)` }).from(schema.payments)
    .where(and(eq(schema.payments.schoolId, schoolId), ne(schema.payments.status, "reversed"), ne(schema.payments.status, "failed"), gte(schema.payments.transactionDate, term.startDate), lte(schema.payments.transactionDate, windowEnd))).get()!;
  const refunds = db.select({ v: sql<number>`coalesce(sum(${schema.refunds.amountKobo}),0)` }).from(schema.refunds)
    .where(and(eq(schema.refunds.schoolId, schoolId), gte(schema.refunds.createdAt, term.startDate), lte(schema.refunds.createdAt, windowEnd + "T23:59:59Z"))).get()!;
  const credits = creditsHeld(schoolId);
  const exp = db.select({ status: schema.expenses.status, v: sql<number>`coalesce(sum(${schema.expenses.amountKobo}),0)`, n: sql<number>`count(*)` }).from(schema.expenses)
    .where(and(eq(schema.expenses.schoolId, schoolId), gte(schema.expenses.date, term.startDate), lte(schema.expenses.date, term.endDate))).groupBy(schema.expenses.status).all();
  const expBy = (s: string[]) => exp.filter((e) => s.includes(e.status)).reduce((a, e) => a + e.v, 0);
  const expPaidCash = db.select({ v: sql<number>`coalesce(sum(${schema.expenses.amountKobo}),0)` }).from(schema.expenses)
    .where(and(eq(schema.expenses.schoolId, schoolId), eq(schema.expenses.status, "paid"), gte(schema.expenses.date, term.startDate), lte(schema.expenses.date, windowEnd))).get()!.v;
  const months = monthsInRange(term.startDate, term.endDate);
  const runs = db.select().from(schema.payrollRuns).where(and(eq(schema.payrollRuns.schoolId, schoolId), inArray(schema.payrollRuns.period, months))).all();
  const payrollCommitted = runs.filter((r) => ["approved", "disbursed", "partially_disbursed"].includes(r.status)).reduce((a, r) => a + r.netKobo, 0);
  const payrollDisbursed = runs.filter((r) => r.status === "disbursed").reduce((a, r) => a + r.netKobo, 0);
  const payrollPending = runs.filter((r) => r.status === "draft" || r.status === "reviewed").reduce((a, r) => a + r.netKobo, 0);
  const elapsedDays = Math.max(0, daysBetween(term.startDate, windowEnd));
  const termDays = Math.max(1, daysBetween(term.startDate, term.endDate));
  return {
    term,
    asOf,
    invoiceCount: inv.n,
    grossKobo: inv.gross,
    discountsKobo: inv.disc,
    expectedKobo: inv.total, // published assessments after discounts & adjustments
    collectedKobo: inv.paid, // allocated to this term's invoices
    collectionRate: pct(inv.paid, inv.total),
    outstandingCurrentKobo: inv.bal,
    overdueKobo: inv.overdue,
    outstandingBfKobo: bf.v,
    studentsWithArrears: bf.n,
    cashReceivedKobo: cash.v, // money in during the term window, regardless of which invoice it settled
    paymentsCount: cash.n,
    creditsHeldKobo: credits,
    expensesKobo: expBy(["approved", "paid"]),
    expensesPendingKobo: expBy(["submitted"]),
    payrollCommittedKobo: payrollCommitted,
    payrollDisbursedKobo: payrollDisbursed,
    payrollPendingKobo: payrollPending,
    netCashKobo: cash.v - refunds.v - expPaidCash - payrollDisbursed,
    termProgress: Math.min(1, elapsedDays / termDays),
  };
}

export function creditsHeld(schoolId: string) {
  const p = db.select({ v: sql<number>`coalesce(sum(${schema.payments.amountKobo} - ${schema.payments.allocatedKobo} - ${schema.payments.refundedKobo}),0)` }).from(schema.payments)
    .where(and(eq(schema.payments.schoolId, schoolId), inArray(schema.payments.status, ["confirmed", "partially_allocated"]))).get()!.v;
  const c = db.select({ v: sql<number>`coalesce(sum(${schema.credits.amountKobo} - ${schema.credits.usedKobo}),0)` }).from(schema.credits).where(eq(schema.credits.schoolId, schoolId)).get()!.v;
  return p + c;
}

export function monthsInRange(from: string, to: string): string[] {
  const out: string[] = [];
  let [y, m] = from.slice(0, 7).split("-").map(Number) as [number, number];
  const end = to.slice(0, 7);
  for (let i = 0; i < 60; i++) {
    const p = `${y}-${String(m).padStart(2, "0")}`;
    if (p > end) break;
    out.push(p);
    m++;
    if (m > 12) { m = 1; y++; }
  }
  return out;
}

/** Monthly cash in vs cash out for the trailing `n` months ending at `asOf`. */
export function monthlyCashflow(schoolId: string, n = 12, asOf = today()) {
  const end = asOf.slice(0, 7);
  const [ey, em] = end.split("-").map(Number) as [number, number];
  const start = new Date(Date.UTC(ey, em - n, 1)).toISOString().slice(0, 7);
  const months = monthsInRange(start + "-01", end + "-28");
  const pay = db.select({ m: sql<string>`substr(${schema.payments.transactionDate},1,7)`, v: sql<number>`sum(${schema.payments.amountKobo})` }).from(schema.payments)
    .where(and(eq(schema.payments.schoolId, schoolId), ne(schema.payments.status, "reversed"), gte(schema.payments.transactionDate, start + "-01"))).groupBy(sql`1`).all();
  const exp = db.select({ m: sql<string>`substr(${schema.expenses.date},1,7)`, v: sql<number>`sum(${schema.expenses.amountKobo})` }).from(schema.expenses)
    .where(and(eq(schema.expenses.schoolId, schoolId), inArray(schema.expenses.status, ["approved", "paid"]), gte(schema.expenses.date, start + "-01"))).groupBy(sql`1`).all();
  const pr = db.select().from(schema.payrollRuns).where(and(eq(schema.payrollRuns.schoolId, schoolId), inArray(schema.payrollRuns.status, ["approved", "disbursed"]))).all();
  return months.map((m) => {
    const income = pay.find((p) => p.m === m)?.v ?? 0;
    const expenses = exp.find((e) => e.m === m)?.v ?? 0;
    const payroll = pr.filter((r) => r.period === m).reduce((a, r) => a + r.netKobo, 0);
    return { month: m, incomeKobo: income, expensesKobo: expenses, payrollKobo: payroll, outflowKobo: expenses + payroll, netKobo: income - expenses - payroll };
  });
}

export function collectionByClass(schoolId: string, termId: string) {
  const classes = classMap(schoolId);
  const rows = db.select({ classId: schema.students.classId, total: sql<number>`sum(${schema.invoices.totalKobo})`, paid: sql<number>`sum(${schema.invoices.paidKobo})`, bal: sql<number>`sum(case when ${schema.invoices.balanceKobo}>0 then ${schema.invoices.balanceKobo} else 0 end)`, n: sql<number>`count(*)`, owing: sql<number>`sum(case when ${schema.invoices.balanceKobo}>0 then 1 else 0 end)` })
    .from(schema.invoices).innerJoin(schema.students, eq(schema.students.id, schema.invoices.studentId))
    .where(and(eq(schema.invoices.schoolId, schoolId), eq(schema.invoices.termId, termId), inArray(schema.invoices.status, [...POSTED]))).groupBy(schema.students.classId).all();
  return rows
    .map((r) => {
      const c = r.classId ? classes.get(r.classId) : undefined;
      return { classId: r.classId, className: c?.name ?? "Exited", section: c?.section ?? "", order: c?.levelOrder ?? 99, arm: c?.arm ?? "", expectedKobo: r.total, collectedKobo: r.paid, outstandingKobo: r.bal, invoices: r.n, owingCount: r.owing, rate: pct(r.paid, r.total) };
    })
    .sort((a, b) => a.order - b.order || a.arm.localeCompare(b.arm));
}

export type AgingRow = { studentId: string; name: string; admissionNo: string; className: string; householdId: string; household: string; invoiceId: string; invoiceNumber: string; termLabel: string; dueDate: string; balanceKobo: number; bucket: ReturnType<typeof agingBucket>; daysLate: number };

export function agingReport(schoolId: string, asOf = today(), f: { classId?: string } = {}) {
  const classes = classMap(schoolId);
  const terms = new Map(listTerms(schoolId).map((t) => [t.id, t]));
  const rows = db.select({ inv: schema.invoices, st: schema.students, hh: schema.households })
    .from(schema.invoices)
    .innerJoin(schema.students, eq(schema.students.id, schema.invoices.studentId))
    .innerJoin(schema.households, eq(schema.households.id, schema.invoices.householdId))
    .where(and(eq(schema.invoices.schoolId, schoolId), inArray(schema.invoices.status, [...POSTED]), sql`${schema.invoices.balanceKobo} > 0`)).all();
  const out: AgingRow[] = rows
    .filter((r) => !f.classId || r.st.classId === f.classId)
    .map((r) => ({
      studentId: r.st.id, name: fullName(r.st), admissionNo: r.st.admissionNo, className: r.st.classId ? classes.get(r.st.classId)?.name ?? "—" : r.st.status === "graduated" ? "Alumni" : "—",
      householdId: r.hh.id, household: r.hh.name, invoiceId: r.inv.id, invoiceNumber: r.inv.number ?? "", termLabel: terms.get(r.inv.termId)?.label ?? "",
      dueDate: r.inv.dueDate, balanceKobo: r.inv.balanceKobo, bucket: agingBucket(r.inv.dueDate, asOf), daysLate: Math.max(0, daysBetween(r.inv.dueDate, asOf)),
    }))
    .sort((a, b) => b.daysLate - a.daysLate || b.balanceKobo - a.balanceKobo);
  const buckets = (["not_due", "d1_30", "d31_60", "d60_plus"] as const).map((b) => ({
    bucket: b, kobo: out.filter((r) => r.bucket === b).reduce((a, r) => a + r.balanceKobo, 0), count: out.filter((r) => r.bucket === b).length,
  }));
  return { rows: out, buckets, totalKobo: out.reduce((a, r) => a + r.balanceKobo, 0) };
}

/** Top debtors by household (one transfer typically covers all siblings). */
export function topDebtorHouseholds(schoolId: string, limit = 10) {
  const r = agingReport(schoolId);
  const m = new Map<string, { householdId: string; household: string; kobo: number; students: Set<string>; oldestDays: number }>();
  for (const row of r.rows) {
    const x = m.get(row.householdId) ?? { householdId: row.householdId, household: row.household, kobo: 0, students: new Set(), oldestDays: 0 };
    x.kobo += row.balanceKobo;
    x.students.add(row.name);
    x.oldestDays = Math.max(x.oldestDays, row.daysLate);
    m.set(row.householdId, x);
  }
  return [...m.values()].sort((a, b) => b.kobo - a.kobo).slice(0, limit).map((x) => ({ ...x, students: [...x.students] }));
}

export function dailyCollections(schoolId: string, days = 56, asOf = today()) {
  const from = addDays(asOf, -days + 1);
  const rows = db.select({ d: schema.payments.transactionDate, v: sql<number>`sum(${schema.payments.amountKobo})`, n: sql<number>`count(*)` }).from(schema.payments)
    .where(and(eq(schema.payments.schoolId, schoolId), ne(schema.payments.status, "reversed"), gte(schema.payments.transactionDate, from), lte(schema.payments.transactionDate, asOf))).groupBy(schema.payments.transactionDate).all();
  const by = new Map(rows.map((r) => [r.d, r]));
  return Array.from({ length: days }, (_, i) => {
    const d = addDays(from, i);
    return { date: d, kobo: by.get(d)?.v ?? 0, count: by.get(d)?.n ?? 0 };
  });
}

export function methodMix(schoolId: string, from: string, to: string) {
  return db.select({ method: schema.payments.method, v: sql<number>`sum(${schema.payments.amountKobo})`, n: sql<number>`count(*)` }).from(schema.payments)
    .where(and(eq(schema.payments.schoolId, schoolId), ne(schema.payments.status, "reversed"), gte(schema.payments.transactionDate, from), lte(schema.payments.transactionDate, to))).groupBy(schema.payments.method).all()
    .sort((a, b) => b.v - a.v);
}

export function sectionCollection(schoolId: string, termId: string) {
  const byClass = collectionByClass(schoolId, termId);
  return (["creche", "nursery", "primary"] as const).map((s) => {
    const rows = byClass.filter((r) => r.section === s);
    const exp = rows.reduce((a, r) => a + r.expectedKobo, 0);
    const col = rows.reduce((a, r) => a + r.collectedKobo, 0);
    return { section: s, expectedKobo: exp, collectedKobo: col, rate: pct(col, exp) };
  });
}

// ─────────────────────────── Insights & anomalies ───────────────────────────

export type Insight = {
  id: string;
  severity: "info" | "positive" | "warning" | "critical";
  title: string;
  detail: string;
  evidence: { label: string; value: string }[];
  link?: string;
  recommendation?: string;
};

export function findAnomalies(schoolId: string, asOf = today()) {
  const out: Insight[] = [];
  // Duplicate payments: same household + amount within 2 days, or the same bank reference twice.
  const recent = db.select({ p: schema.payments, hh: schema.households.name }).from(schema.payments)
    .innerJoin(schema.households, eq(schema.households.id, schema.payments.householdId))
    .where(and(eq(schema.payments.schoolId, schoolId), ne(schema.payments.status, "reversed"), gte(schema.payments.transactionDate, addDays(asOf, -90)))).all();
  const seen = new Set<string>();
  for (const a of recent) {
    for (const b of recent) {
      if (a.p.id >= b.p.id || seen.has(a.p.id + b.p.id)) continue;
      const sameRef = a.p.reference && b.p.reference && a.p.reference === b.p.reference;
      const near = a.p.householdId === b.p.householdId && a.p.amountKobo === b.p.amountKobo && Math.abs(daysBetween(a.p.transactionDate, b.p.transactionDate)) <= 2;
      if (sameRef || near) {
        seen.add(a.p.id + b.p.id);
        out.push({
          id: `dup:${a.p.id}:${b.p.id}`, severity: "warning", title: `Possible duplicate payment — ${a.hh}`,
          detail: sameRef ? `Receipts ${a.p.receiptNo} and ${b.p.receiptNo} share bank reference ${a.p.reference}.` : `${a.p.receiptNo} and ${b.p.receiptNo} are both ${naira(a.p.amountKobo)} within two days.`,
          evidence: [{ label: a.p.receiptNo, value: `${naira(a.p.amountKobo)} · ${a.p.transactionDate}` }, { label: b.p.receiptNo, value: `${naira(b.p.amountKobo)} · ${b.p.transactionDate}` }],
          link: `/payments/${b.p.id}`, recommendation: "Check the bank statement; reverse one receipt if it was recorded twice.",
        });
      }
    }
  }
  // Unusually high expenses: > mean + 2.5σ within the category (needs ≥ 6 data points).
  const ex = db.select({ e: schema.expenses, cat: schema.expenseCategories.name }).from(schema.expenses)
    .innerJoin(schema.expenseCategories, eq(schema.expenseCategories.id, schema.expenses.categoryId))
    .where(and(eq(schema.expenses.schoolId, schoolId), inArray(schema.expenses.status, ["submitted", "approved", "paid"]))).all();
  const byCat = new Map<string, typeof ex>();
  for (const r of ex) (byCat.get(r.e.categoryId) ?? byCat.set(r.e.categoryId, []).get(r.e.categoryId)!).push(r);
  for (const list of byCat.values()) {
    if (list.length < 6) continue;
    const vals = list.map((r) => r.e.amountKobo);
    const mean = vals.reduce((a, b) => a + b, 0) / vals.length;
    const sd = Math.sqrt(vals.reduce((a, b) => a + (b - mean) ** 2, 0) / vals.length);
    for (const r of list.filter((x) => x.e.date >= addDays(asOf, -60))) {
      if (sd > 0 && r.e.amountKobo > mean + 2.5 * sd) {
        out.push({
          id: `exp:${r.e.id}`, severity: "warning", title: `Unusually large ${r.cat} expense`,
          detail: `${r.e.number} to ${r.e.payee} is ${naira(r.e.amountKobo)} — about ${(r.e.amountKobo / mean).toFixed(1)}× the typical ${r.cat} expense (${naira(Math.round(mean))}).`,
          evidence: [{ label: "This expense", value: naira(r.e.amountKobo) }, { label: "Category average", value: naira(Math.round(mean)) }, { label: "Records compared", value: String(list.length) }],
          link: `/expenses?q=${r.e.number}`, recommendation: "Confirm the invoice and approval are in order.",
        });
      }
    }
  }
  return out;
}

export function buildInsights(schoolId: string, termId: string, asOf = today()): Insight[] {
  const out: Insight[] = [];
  const m = termMetrics(schoolId, termId, asOf);
  const prev = previousTerm(schoolId, termId);
  // Collection pace vs the previous term at the same point.
  if (prev) {
    const sameDay = addDays(prev.startDate, daysBetween(m.term.startDate, asOf < m.term.endDate ? asOf : m.term.endDate));
    const pm = termMetrics(schoolId, prev.id, sameDay < prev.endDate ? sameDay : prev.endDate);
    const prevAlloc = db.select({ v: sql<number>`coalesce(sum(${schema.allocations.amountKobo}),0)` }).from(schema.allocations)
      .innerJoin(schema.invoices, eq(schema.invoices.id, schema.allocations.invoiceId))
      .where(and(eq(schema.invoices.termId, prev.id), eq(schema.allocations.status, "active"), lte(schema.allocations.createdAt, sameDay + "T23:59:59Z"))).get()!.v;
    const prevRate = pct(prevAlloc, pm.expectedKobo);
    const diff = m.collectionRate - prevRate;
    if (Math.abs(diff) >= 3) {
      out.push({
        id: "pace", severity: diff > 0 ? "positive" : "warning",
        title: diff > 0 ? `Collections are ${diff.toFixed(1)} pts ahead of last term` : `Collections are ${Math.abs(diff).toFixed(1)} pts behind last term`,
        detail: `At this point in ${prev.name}, ${prevRate.toFixed(1)}% of fees had been collected; ${m.term.name} is at ${m.collectionRate.toFixed(1)}%.`,
        evidence: [{ label: `${m.term.name} rate`, value: `${m.collectionRate.toFixed(1)}%` }, { label: `${prev.name} same day`, value: `${prevRate.toFixed(1)}%` }],
        link: "/reports/collections", recommendation: diff < 0 ? "Send staged reminders to households with overdue balances." : undefined,
      });
    }
  }
  // Weakest class.
  const classes = collectionByClass(schoolId, termId).filter((c) => c.expectedKobo > 0);
  if (classes.length) {
    const worst = [...classes].sort((a, b) => a.rate - b.rate)[0]!;
    const avg = pct(classes.reduce((a, c) => a + c.collectedKobo, 0), classes.reduce((a, c) => a + c.expectedKobo, 0));
    if (worst.rate < avg - 10) {
      out.push({
        id: "class", severity: "warning", title: `${worst.className} is lagging on collections`,
        detail: `${worst.className} has collected ${worst.rate.toFixed(0)}% versus a school average of ${avg.toFixed(0)}%. ${worst.owingCount} of ${worst.invoices} families still owe ${naira(worst.outstandingKobo)}.`,
        evidence: [{ label: "Class rate", value: `${worst.rate.toFixed(1)}%` }, { label: "School average", value: `${avg.toFixed(1)}%` }, { label: "Outstanding", value: naira(worst.outstandingKobo) }],
        link: `/debtors?classId=${worst.classId}`, recommendation: `Draft reminders for ${worst.className} families.`,
      });
    }
  }
  // Brought-forward arrears.
  if (m.outstandingBfKobo > 0) {
    out.push({
      id: "arrears", severity: m.outstandingBfKobo > m.expectedKobo * 0.1 ? "critical" : "info",
      title: `${nairaCompact(m.outstandingBfKobo)} in arrears from earlier terms`,
      detail: `${m.studentsWithArrears} student(s) still carry balances from previous terms. These sit on their original invoices and are included in debtor follow-up.`,
      evidence: [{ label: "Brought forward", value: naira(m.outstandingBfKobo) }, { label: "Students", value: String(m.studentsWithArrears) }],
      link: "/debtors?view=arrears",
    });
  }
  // Budget overruns.
  const budgets = db.select({ b: schema.budgets, cat: schema.expenseCategories.name }).from(schema.budgets)
    .innerJoin(schema.expenseCategories, eq(schema.expenseCategories.id, schema.budgets.categoryId))
    .where(and(eq(schema.budgets.schoolId, schoolId), eq(schema.budgets.termId, termId))).all();
  for (const { b, cat } of budgets) {
    const spent = db.select({ v: sql<number>`coalesce(sum(${schema.expenses.amountKobo}),0)` }).from(schema.expenses)
      .where(and(eq(schema.expenses.termId, termId), eq(schema.expenses.categoryId, b.categoryId), inArray(schema.expenses.status, ["approved", "paid"]))).get()!.v;
    const used = pct(spent, b.amountKobo);
    const forecast = m.termProgress > 0.1 ? spent / m.termProgress : spent;
    if (used >= 100 || (forecast > b.amountKobo * 1.05 && used >= 60)) {
      out.push({
        id: `budget:${b.id}`, severity: used >= 100 ? "critical" : "warning",
        title: used >= 100 ? `${cat} is over budget` : `${cat} is on course to overspend`,
        detail: `${naira(spent)} spent of ${naira(b.amountKobo)} (${used.toFixed(0)}%) with ${(m.termProgress * 100).toFixed(0)}% of the term elapsed. Straight-line forecast: ${naira(Math.round(forecast))}.`,
        evidence: [{ label: "Budget", value: naira(b.amountKobo) }, { label: "Spent", value: naira(spent) }, { label: "Forecast", value: naira(Math.round(forecast)) }],
        link: "/budgets", recommendation: "Review upcoming commitments in this category.",
      });
    }
  }
  // Underutilised bus routes.
  const buses = db.select().from(schema.services).where(and(eq(schema.services.schoolId, schoolId), eq(schema.services.type, "bus"), eq(schema.services.active, true))).all();
  for (const bus of buses) {
    if (!bus.capacity) continue;
    const riders = db.select().from(schema.serviceSubscriptions).where(and(eq(schema.serviceSubscriptions.serviceId, bus.id), eq(schema.serviceSubscriptions.termId, termId), eq(schema.serviceSubscriptions.status, "active"))).all().length;
    if (riders / bus.capacity < 0.5) {
      out.push({
        id: `bus:${bus.id}`, severity: "info", title: `${bus.name} is ${Math.round((riders / bus.capacity) * 100)}% full`,
        detail: `${riders} of ${bus.capacity} seats are taken this term. Recommendation only: consider merging stops with another route or reviewing pricing.`,
        evidence: [{ label: "Riders", value: String(riders) }, { label: "Capacity", value: String(bus.capacity) }, { label: "Term revenue", value: naira(riders * bus.priceKobo) }],
        link: `/services/${bus.id}`, recommendation: "Review route viability (recommendation, not an action).",
      });
    }
  }
  // Unallocated money.
  if (m.creditsHeldKobo > 0) {
    out.push({
      id: "credits", severity: "info", title: `${nairaCompact(m.creditsHeldKobo)} held as unallocated credit`,
      detail: "Overpayments and unallocated transfers are waiting to be applied to invoices or refunded.",
      evidence: [{ label: "Credits held", value: naira(m.creditsHeldKobo) }], link: "/payments?status=unallocated",
    });
  }
  out.push(...findAnomalies(schoolId, asOf));
  const order = { critical: 0, warning: 1, positive: 2, info: 3 } as const;
  return out.sort((a, b) => order[a.severity] - order[b.severity]);
}

/**
 * Cash-flow forecast. Inflows: outstanding current-term balances × the share historically collected in
 * the equivalent window, plus a damped share of arrears. Outflows: payroll (last approved run) and the
 * average monthly expense run-rate. Assumptions and data quality are returned alongside the figures.
 */
export function cashflowForecast(schoolId: string, termId: string, horizonDays = 90, asOf = today()) {
  const m = termMetrics(schoolId, termId, asOf);
  const prev = previousTerm(schoolId, termId);
  const assumptions: string[] = [];
  const quality: string[] = [];
  let collectShare = 0.55;
  if (prev) {
    const pm = termMetrics(schoolId, prev.id, prev.endDate);
    const startOffset = daysBetween(m.term.startDate, asOf);
    const prevAt = addDays(prev.startDate, startOffset);
    const prevAlloc = (d: string) => db.select({ v: sql<number>`coalesce(sum(${schema.allocations.amountKobo}),0)` }).from(schema.allocations)
      .innerJoin(schema.invoices, eq(schema.invoices.id, schema.allocations.invoiceId))
      .where(and(eq(schema.invoices.termId, prev.id), eq(schema.allocations.status, "active"), lte(schema.allocations.createdAt, d + "T23:59:59Z"))).get()!.v;
    const outstandingThen = pm.expectedKobo - prevAlloc(prevAt);
    const collectedInWindow = prevAlloc(addDays(prevAt, horizonDays)) - prevAlloc(prevAt);
    if (outstandingThen > 0) collectShare = Math.min(0.95, Math.max(0.1, collectedInWindow / outstandingThen));
    assumptions.push(`Families pay ${(collectShare * 100).toFixed(0)}% of what is outstanding over the next ${horizonDays} days — the share observed in ${prev.label} at the same point.`);
  } else {
    assumptions.push("No prior term to learn from; assumed 55% of outstanding balances are collected in the horizon.");
    quality.push("Only one term of history — forecast confidence is low.");
  }
  const arrearsShare = 0.15;
  assumptions.push(`${(arrearsShare * 100).toFixed(0)}% of brought-forward arrears are recovered (older debts are slower).`);
  const months = Math.max(1, Math.round(horizonDays / 30));
  const lastRun = db.select().from(schema.payrollRuns).where(and(eq(schema.payrollRuns.schoolId, schoolId), notInArray(schema.payrollRuns.status, ["cancelled"]))).all().sort((a, b) => b.period.localeCompare(a.period))[0];
  const payroll = (lastRun?.netKobo ?? 0) * months;
  assumptions.push(lastRun ? `Payroll stays at ${naira(lastRun.netKobo)} per month (${lastRun.period} run) for ${months} month(s).` : "No payroll runs recorded — payroll excluded.");
  if (!lastRun) quality.push("Payroll history missing.");
  const series = monthlyCashflow(schoolId, 6, asOf).slice(0, -1);
  const avgExp = series.length ? series.reduce((a, s) => a + s.expensesKobo, 0) / series.length : 0;
  const expenses = Math.round(avgExp * months);
  assumptions.push(`Operating expenses continue at the ${series.length}-month average of ${naira(Math.round(avgExp))} per month.`);
  // Next term's fees, if it opens inside the horizon: same billing as this term, collected at the
  // pace the current term achieved in its first N days.
  let inflowNext = 0;
  const nxt = listTerms(schoolId).find((t) => t.startDate > m.term.startDate);
  if (nxt) {
    const daysIn = horizonDays - Math.max(0, daysBetween(asOf, nxt.startDate)) + 14; // invoices go out ~2 weeks before resumption
    if (daysIn > 0) {
      const firstInv = db.select({ d: sql<string>`min(${schema.invoices.issueDate})` }).from(schema.invoices).where(and(eq(schema.invoices.schoolId, schoolId), eq(schema.invoices.termId, termId), eq(schema.invoices.kind, "term"))).get()?.d ?? m.term.startDate;
      const early = db.select({ v: sql<number>`coalesce(sum(${schema.allocations.amountKobo}),0)` }).from(schema.allocations)
        .innerJoin(schema.invoices, eq(schema.invoices.id, schema.allocations.invoiceId))
        .where(and(eq(schema.invoices.termId, termId), eq(schema.allocations.status, "active"), lte(schema.allocations.createdAt, addDays(firstInv, daysIn) + "T23:59:59Z"))).get()!.v;
      const share = m.expectedKobo ? early / m.expectedKobo : 0;
      inflowNext = Math.round(m.expectedKobo * share);
      assumptions.push(`${nxt.label} fees (≈ ${naira(m.expectedKobo, { decimals: false })}, same as this term) start arriving ${fmtShort(nxt.startDate)}; ${(share * 100).toFixed(0)}% is collected within ${daysIn} days, matching this term's early pace.`);
    }
  }
  const inflowCurrent = Math.round(m.outstandingCurrentKobo * collectShare);
  const inflowArrears = Math.round(m.outstandingBfKobo * arrearsShare);
  const net = inflowCurrent + inflowArrears + inflowNext - payroll - expenses;
  const confidence = quality.length === 0 ? "medium" : "low";
  return {
    horizonDays, asOf, inflowCurrentKobo: inflowCurrent, inflowArrearsKobo: inflowArrears, inflowNextTermKobo: inflowNext, payrollKobo: payroll, expensesKobo: expenses, netKobo: net,
    assumptions, quality, confidence,
    sources: [`Invoices for ${m.term.label}`, "Payment allocations history", "Payroll runs", `${series.length} months of expenses`],
  };
}

export type { TermRow };

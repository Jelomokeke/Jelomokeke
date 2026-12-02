/**
 * Klas Copilot — an assistant over the current user's authorised school data.
 *
 * Accuracy rules (spec §5.13):
 * - Every figure comes from deterministic services (analytics, ledger, comms). The language model,
 *   when enabled, only chooses which tool to call and phrases the result — it never does arithmetic.
 * - Answers carry citations (drill-down links) and data-quality notes.
 * - Role permissions are checked per tool: Copilot can't reveal what the user couldn't see in the UI.
 * - Write actions (sending reminders) are returned as proposals that require explicit confirmation.
 */
import { and, eq, inArray, ne, sql } from "drizzle-orm";
import { db, schema } from "@/server/db";
import { naira, nairaCompact } from "@/lib/money";
import { AGING_LABELS, fmtDate, today } from "@/lib/dates";
import { fullName } from "@/lib/utils";
import type { Permission } from "@/lib/permissions";
import { can, type Ctx } from "./core";
import { getActiveTerm, listClasses, previousTerm } from "./academic";
import { agingReport, buildInsights, cashflowForecast, collectionByClass, findAnomalies, termMetrics, topDebtorHouseholds } from "./analytics";
import { budgetVariance } from "./expenses";
import { draftFeeReminders, listTemplates } from "./comms";

export type CopilotBlock =
  | { type: "metrics"; items: { label: string; value: string; hint?: string }[] }
  | { type: "table"; columns: string[]; rows: (string | number)[][]; align?: ("left" | "right")[] }
  | { type: "bullets"; items: string[] }
  | { type: "bars"; items: { label: string; value: number; display: string }[] };

export type CopilotAction = {
  kind: "send_reminders";
  label: string;
  summary: string;
  payload: { templateId: string; classId?: string; householdIds: string[] };
  preview: { recipient: string; channel: string; content: string; amount: string }[];
};

export type CopilotAnswer = {
  intent: string;
  title: string;
  text: string;
  blocks: CopilotBlock[];
  citations: { label: string; href: string }[];
  dataNotes: string[];
  actions: CopilotAction[];
  suggestions: string[];
  denied?: boolean;
  engine: "deterministic" | "claude";
};

const base = (intent: string, title: string, text: string): CopilotAnswer => ({
  intent, title, text, blocks: [], citations: [], dataNotes: [], actions: [], suggestions: [], engine: "deterministic",
});

function deny(perm: Permission, what: string): CopilotAnswer {
  return { ...base("denied", "Not available for your role", `I can't share ${what} — your role doesn't include access to it (${perm}). Ask your proprietor if you need it.`), denied: true };
}

function findClass(schoolId: string, q: string) {
  const s = q.toLowerCase();
  const classes = listClasses(schoolId);
  const byName = classes.find((c) => s.includes(c.name.toLowerCase()));
  if (byName) return byName;
  const m = s.match(/\b(creche|pre-?nursery|nursery|nur|primary|pry|p)\s*(\d)?\s*([ab])?\b/);
  if (!m) return null;
  let w = m[1]!;
  if (w === "pry" || w === "p") w = "primary";
  if (w === "nur") w = "nursery";
  if (w.startsWith("pre")) w = "pre-nursery";
  const lvl = m[2] ? `${w} ${m[2]}` : w;
  const cands = classes.filter((c) => c.levelName.toLowerCase() === lvl);
  if (!cands.length) return null;
  return cands.find((c) => c.arm.toLowerCase() === (m[3] ?? "").toLowerCase()) ?? cands[0]!;
}

// ─────────────────────────── Tools (deterministic) ───────────────────────────

export const TOOLS = {
  overview: (ctx: Ctx) => {
    if (!can(ctx, "dashboard.view")) return deny("dashboard.view", "school-wide financial figures");
    const term = getActiveTerm(ctx.schoolId)!;
    const m = termMetrics(ctx.schoolId, term.id);
    const a = base("overview", `${term.label} at a glance`, `${term.name} is ${(m.termProgress * 100).toFixed(0)}% through. You've collected ${naira(m.collectedKobo, { decimals: false })} of ${naira(m.expectedKobo, { decimals: false })} billed — a ${m.collectionRate.toFixed(1)}% collection rate. ${naira(m.outstandingCurrentKobo, { decimals: false })} is still outstanding this term, plus ${naira(m.outstandingBfKobo, { decimals: false })} brought forward from earlier terms.`);
    a.blocks.push({ type: "metrics", items: [
      { label: "Expected fees", value: nairaCompact(m.expectedKobo), hint: `${m.invoiceCount} invoices, after ${nairaCompact(m.discountsKobo)} discounts` },
      { label: "Collected", value: nairaCompact(m.collectedKobo), hint: "allocated to this term's invoices" },
      { label: "Collection rate", value: `${m.collectionRate.toFixed(1)}%`, hint: `÷ ${nairaCompact(m.expectedKobo)} net collectible` },
      { label: "Net cash movement", value: nairaCompact(m.netCashKobo), hint: "cash in − cash out this term (not profit)" },
    ] });
    a.citations.push({ label: "Dashboard", href: "/" }, { label: "Term financial summary", href: "/reports/term-summary" });
    a.suggestions = ["Which classes owe the most?", "Forecast cash flow for the next 90 days", "Any unusual payments or expenses?"];
    return a;
  },

  collection_rate: (ctx: Ctx, q = "") => {
    if (!can(ctx, "reports.financial")) return deny("reports.financial", "collection performance");
    const term = getActiveTerm(ctx.schoolId)!;
    const rows = collectionByClass(ctx.schoolId, term.id);
    const m = termMetrics(ctx.schoolId, term.id);
    const cls = q ? findClass(ctx.schoolId, q) : null;
    if (cls) {
      const r = rows.find((x) => x.classId === cls.id);
      if (!r) return base("collection_rate", cls.name, `No published invoices for ${cls.name} in ${term.label} yet.`);
      const a = base("collection_rate", `${cls.name} collection`, `${cls.name} has collected ${naira(r.collectedKobo, { decimals: false })} of ${naira(r.expectedKobo, { decimals: false })} (${r.rate.toFixed(1)}%). ${r.owingCount} of ${r.invoices} students still owe ${naira(r.outstandingKobo, { decimals: false })}. The school-wide rate is ${m.collectionRate.toFixed(1)}%.`);
      a.citations.push({ label: `${cls.name} debtors`, href: `/debtors?classId=${cls.id}` });
      return a;
    }
    const a = base("collection_rate", "Collection rate by class", `School-wide, ${m.collectionRate.toFixed(1)}% of ${term.label} fees are collected (${naira(m.collectedKobo, { decimals: false })} ÷ ${naira(m.expectedKobo, { decimals: false })} net collectible).`);
    a.blocks.push({ type: "bars", items: rows.map((r) => ({ label: r.className, value: r.rate, display: `${r.rate.toFixed(0)}%` })) });
    const worst = [...rows].sort((x, y) => x.rate - y.rate).slice(0, 3);
    a.blocks.push({ type: "bullets", items: worst.map((w) => `${w.className}: ${w.rate.toFixed(0)}% collected, ${naira(w.outstandingKobo, { decimals: false })} outstanding`) });
    a.citations.push({ label: "Collection summary report", href: "/reports/collections" });
    a.suggestions = [`Draft reminders for ${worst[0]?.className ?? "Primary 1A"} parents`, "Who are the top debtors?"];
    return a;
  },

  debtors: (ctx: Ctx, q = "") => {
    if (!can(ctx, "reports.financial")) return deny("reports.financial", "debtor lists");
    const cls = q ? findClass(ctx.schoolId, q) : null;
    const aging = agingReport(ctx.schoolId, today(), { classId: cls?.id });
    if (!aging.rows.length) return base("debtors", "No debtors", cls ? `Everyone in ${cls.name} is fully paid up.` : "No outstanding balances right now.");
    const a = base("debtors", cls ? `${cls.name} debtors` : "Debtors & arrears aging", `${aging.rows.length} unpaid invoice(s) totalling ${naira(aging.totalKobo, { decimals: false })}${cls ? ` in ${cls.name}` : ""}.`);
    a.blocks.push({ type: "metrics", items: aging.buckets.map((b) => ({ label: AGING_LABELS[b.bucket], value: nairaCompact(b.kobo), hint: `${b.count} invoice(s)` })) });
    if (cls) {
      a.blocks.push({ type: "table", columns: ["Student", "Term", "Days late", "Balance"], align: ["left", "left", "right", "right"], rows: aging.rows.slice(0, 15).map((r) => [r.name, r.termLabel, r.daysLate, naira(r.balanceKobo)]) });
    } else {
      const top = topDebtorHouseholds(ctx.schoolId, 8);
      a.blocks.push({ type: "table", columns: ["Household", "Children", "Oldest", "Owing"], align: ["left", "left", "right", "right"], rows: top.map((t) => [t.household, t.students.join(", "), `${t.oldestDays}d`, naira(t.kobo)]) });
    }
    a.citations.push({ label: "Debtors & aging report", href: cls ? `/debtors?classId=${cls.id}` : "/debtors" });
    a.suggestions = [cls ? `Draft reminders for ${cls.name} parents` : "Draft reminders for families over 30 days late"];
    return a;
  },

  student_balance: (ctx: Ctx, q: string) => {
    if (!can(ctx, "fees.view")) return deny("fees.view", "student balances");
    const words = q.toLowerCase().replace(/[^a-z\s]/g, " ").split(/\s+/).filter((w) => w.length > 2);
    const students = db.select().from(schema.students).where(eq(schema.students.schoolId, ctx.schoolId)).all();
    const scored = students.map((s) => ({ s, score: words.filter((w) => s.firstName.toLowerCase() === w || s.lastName.toLowerCase() === w).length })).filter((x) => x.score > 0).sort((a, b) => b.score - a.score);
    if (!scored.length) return base("student_balance", "Student not found", "I couldn't find a student by that name. Try their full name or admission number.");
    const best = scored.filter((x) => x.score === scored[0]!.score).slice(0, 4);
    if (best.length > 1) {
      const a = base("student_balance", "Which student?", `I found ${best.length} students matching that name:`);
      a.blocks.push({ type: "bullets", items: best.map((b) => `${fullName(b.s)} (${b.s.admissionNo})`) });
      a.citations = best.map((b) => ({ label: fullName(b.s), href: `/students/${b.s.id}` }));
      return a;
    }
    const s = best[0]!.s;
    const inv = db.select({ inv: schema.invoices, term: schema.terms }).from(schema.invoices).innerJoin(schema.terms, eq(schema.terms.id, schema.invoices.termId))
      .where(and(eq(schema.invoices.studentId, s.id), inArray(schema.invoices.status, ["issued", "part_paid", "paid", "overdue", "disputed"]))).all();
    const owing = inv.reduce((x, i) => x + Math.max(0, i.inv.balanceKobo), 0);
    const a = base("student_balance", fullName(s), owing > 0 ? `${fullName(s)} owes ${naira(owing)} across ${inv.filter((i) => i.inv.balanceKobo > 0).length} invoice(s).` : `${fullName(s)} is fully paid up.`);
    a.blocks.push({ type: "table", columns: ["Invoice", "Term", "Billed", "Paid", "Balance"], align: ["left", "left", "right", "right", "right"], rows: inv.map((i) => [i.inv.number ?? "", i.term.name + " " + (i.term.startDate.slice(0, 4)), naira(i.inv.totalKobo), naira(i.inv.paidKobo), naira(i.inv.balanceKobo)]) });
    a.citations.push({ label: "Student profile & ledger", href: `/students/${s.id}` });
    return a;
  },

  payroll: (ctx: Ctx) => {
    if (!can(ctx, "payroll.view")) return deny("payroll.view", "payroll information");
    const runs = db.select().from(schema.payrollRuns).where(and(eq(schema.payrollRuns.schoolId, ctx.schoolId), ne(schema.payrollRuns.status, "cancelled"))).all().sort((a, b) => b.period.localeCompare(a.period)).slice(0, 6);
    if (!runs.length) return base("payroll", "Payroll", "No payroll runs yet.");
    const latest = runs[0]!;
    const a = base("payroll", "Payroll commitments", `The ${latest.period} payroll is ${latest.status}: ${naira(latest.netKobo, { decimals: false })} net for ${latest.headcount} staff (gross ${naira(latest.grossKobo, { decimals: false })}).`);
    a.blocks.push({ type: "table", columns: ["Period", "Status", "Staff", "Gross", "Net"], align: ["left", "left", "right", "right", "right"], rows: runs.map((r) => [r.period, r.status, r.headcount, naira(r.grossKobo), naira(r.netKobo)]) });
    a.citations.push({ label: "Payroll runs", href: "/payroll" });
    a.dataNotes.push("PAYE and pension figures are estimates from configurable rules — validate with a payroll professional before filing.");
    return a;
  },

  expenses: (ctx: Ctx) => {
    if (!can(ctx, "expenses.view")) return deny("expenses.view", "expense data");
    const term = getActiveTerm(ctx.schoolId)!;
    const prev = previousTerm(ctx.schoolId, term.id);
    const cur = budgetVariance(ctx, term.id);
    const old = prev ? budgetVariance(ctx, prev.id) : null;
    const a = base("expenses", "Expense comparison", `${term.name} expenses so far: ${naira(cur.rows.reduce((x, r) => x + r.actualKobo, 0), { decimals: false })}${old ? ` vs ${naira(old.rows.reduce((x, r) => x + r.actualKobo, 0), { decimals: false })} for the whole of ${prev!.label}` : ""}.`);
    a.blocks.push({ type: "table", columns: ["Category", "This term", prev ? prev.name : "—", "Budget", "Used"], align: ["left", "right", "right", "right", "right"], rows: cur.rows.sort((x, y) => y.actualKobo - x.actualKobo).map((r) => [r.category, naira(r.actualKobo), old ? naira(old.rows.find((o) => o.categoryId === r.categoryId)?.actualKobo ?? 0) : "—", r.budgetKobo ? naira(r.budgetKobo) : "—", r.utilization !== null ? `${r.utilization.toFixed(0)}%` : "—"]) });
    const over = cur.rows.filter((r) => r.utilization !== null && (r.utilization >= 100 || r.forecastOverspend));
    if (over.length) a.blocks.push({ type: "bullets", items: over.map((r) => `${r.category}: ${r.utilization!.toFixed(0)}% used; straight-line forecast ${naira(r.forecastKobo, { decimals: false })} vs budget ${naira(r.budgetKobo, { decimals: false })}`) });
    a.dataNotes.push(`${term.name} is ${(cur.elapsed * 100).toFixed(0)}% elapsed, so this term's totals are partial.`);
    a.citations.push({ label: "Budget variance", href: "/budgets" }, { label: "Expense register", href: "/expenses" });
    return a;
  },

  forecast: (ctx: Ctx) => {
    if (!can(ctx, "reports.financial")) return deny("reports.financial", "cash-flow forecasts");
    const term = getActiveTerm(ctx.schoolId)!;
    const f = cashflowForecast(ctx.schoolId, term.id, 90);
    const a = base("forecast", "90-day cash-flow forecast", `Estimated net cash movement over the next ${f.horizonDays} days: ${naira(f.netKobo, { decimals: false })} (confidence: ${f.confidence}). This is an estimate, not an audited figure.`);
    a.blocks.push({ type: "metrics", items: [
      { label: "Fee collections", value: nairaCompact(f.inflowCurrentKobo), hint: "current-term balances" },
      { label: "Arrears recovered", value: nairaCompact(f.inflowArrearsKobo) },
      ...(f.inflowNextTermKobo ? [{ label: "Next term's fees", value: nairaCompact(f.inflowNextTermKobo), hint: "early payments" }] : []),
      { label: "Payroll", value: `−${nairaCompact(f.payrollKobo)}` },
      { label: "Operating expenses", value: `−${nairaCompact(f.expensesKobo)}` },
    ] });
    a.blocks.push({ type: "bullets", items: f.assumptions });
    a.dataNotes.push(...f.quality, `Sources: ${f.sources.join(", ")}.`);
    a.citations.push({ label: "Monthly cash flow", href: "/reports/cashflow" });
    return a;
  },

  anomalies: (ctx: Ctx) => {
    if (!can(ctx, "reports.financial")) return deny("reports.financial", "anomaly checks");
    const list = findAnomalies(ctx.schoolId);
    if (!list.length) return base("anomalies", "No anomalies found", "I checked the last 90 days for duplicate payments (same household and amount within two days, or a reused bank reference) and for expenses far above their category's norm. Nothing stood out.");
    const a = base("anomalies", `${list.length} item(s) worth a look`, "These are flags for review — not conclusions. Each links to the underlying record.");
    a.blocks.push({ type: "bullets", items: list.map((i) => `${i.title}: ${i.detail}`) });
    a.citations = list.filter((i) => i.link).map((i) => ({ label: i.title, href: i.link! }));
    return a;
  },

  services: (ctx: Ctx) => {
    if (!can(ctx, "services.view")) return deny("services.view", "service rosters");
    const term = getActiveTerm(ctx.schoolId)!;
    const rows = db.select({ line: schema.invoiceLines, svc: schema.services, sub: schema.serviceSubscriptions })
      .from(schema.invoiceLines)
      .innerJoin(schema.invoices, eq(schema.invoices.id, schema.invoiceLines.invoiceId))
      .innerJoin(schema.serviceSubscriptions, eq(schema.serviceSubscriptions.id, schema.invoiceLines.serviceSubscriptionId))
      .innerJoin(schema.services, eq(schema.services.id, schema.serviceSubscriptions.serviceId))
      .where(and(eq(schema.invoices.schoolId, ctx.schoolId), eq(schema.invoices.termId, term.id), inArray(schema.invoices.status, ["issued", "part_paid", "overdue", "paid"]))).all();
    const by = new Map<string, { name: string; riders: number; unpaid: number; owed: number }>();
    for (const r of rows) {
      const x = by.get(r.svc.id) ?? { name: r.svc.name, riders: 0, unpaid: 0, owed: 0 };
      x.riders++;
      const bal = r.line.netKobo - r.line.paidKobo;
      if (bal > 0) { x.unpaid++; x.owed += bal; }
      by.set(r.svc.id, x);
    }
    const list = [...by.values()].sort((a, b) => b.owed - a.owed);
    const total = list.reduce((a, x) => a + x.owed, 0);
    const a = base("services", "Unpaid service charges", `${naira(total, { decimals: false })} of this term's optional-service charges is unpaid. Enrolment and payment are tracked separately — a child on a roster may not have paid.`);
    a.blocks.push({ type: "table", columns: ["Service", "Enrolled", "Unpaid", "Owed"], align: ["left", "right", "right", "right"], rows: list.map((x) => [x.name, x.riders, x.unpaid, naira(x.owed)]) });
    a.citations.push({ label: "Services & rosters", href: "/services" });
    return a;
  },

  reminders: (ctx: Ctx, q = "") => {
    if (!can(ctx, "comms.send")) return deny("comms.send", "parent messaging");
    const cls = q ? findClass(ctx.schoolId, q) : null;
    const lateMatch = q.match(/(\d+)\s*(\+|days|day)/);
    const minDaysLate = lateMatch ? Number(lateMatch[1]) : undefined;
    const tpl = listTemplates(ctx.schoolId).find((t) => t.purpose === "fee_reminder");
    if (!tpl) return base("reminders", "No reminder template", "Create a fee-reminder template under Communications first.");
    const drafts = draftFeeReminders(ctx, { templateId: tpl.id, classId: cls?.id, minDaysLate });
    const sendable = drafts.filter((d) => !d.blocked);
    const a = base("reminders", `Draft reminders${cls ? ` · ${cls.name}` : ""}`, `I drafted ${drafts.length} reminder(s) using verified balances and the “${tpl.name}” template. ${sendable.length} can be sent; ${drafts.length - sendable.length} are held back (opt-outs, missing contacts or recently reminded). Nothing is sent until you confirm.`);
    a.blocks.push({ type: "table", columns: ["Parent", "Channel", "Amount", "Status"], align: ["left", "left", "right", "left"], rows: drafts.slice(0, 12).map((d) => [d.recipientName, d.channel, naira(d.amountKobo, { decimals: false }), d.blocked ?? "Ready"]) });
    if (sendable.length) {
      a.actions.push({
        kind: "send_reminders", label: `Send ${sendable.length} reminder(s)`, summary: `${sendable.length} messages totalling ${naira(sendable.reduce((x, d) => x + d.amountKobo, 0), { decimals: false })} in balances`,
        payload: { templateId: tpl.id, classId: cls?.id, householdIds: sendable.map((d) => d.householdId) },
        preview: sendable.slice(0, 3).map((d) => ({ recipient: d.recipientName, channel: d.channel, content: d.content, amount: naira(d.amountKobo, { decimals: false }) })),
      });
    }
    a.citations.push({ label: "Open in Communications", href: `/communications/reminders${cls ? `?classId=${cls.id}` : ""}` });
    return a;
  },

  insights: (ctx: Ctx) => {
    if (!can(ctx, "dashboard.view")) return deny("dashboard.view", "school-wide insights");
    const term = getActiveTerm(ctx.schoolId)!;
    const list = buildInsights(ctx.schoolId, term.id).slice(0, 6);
    const a = base("insights", "What needs your attention", list.length ? "Prioritised observations from your data. Recommendations are suggestions only." : "Nothing unusual right now.");
    a.blocks.push({ type: "bullets", items: list.map((i) => `${i.title} — ${i.detail}`) });
    a.citations = list.filter((i) => i.link).map((i) => ({ label: i.title, href: i.link! }));
    return a;
  },

  credits: (ctx: Ctx) => {
    if (!can(ctx, "payments.view")) return deny("payments.view", "payment data");
    const rows = db.select({ p: schema.payments, hh: schema.households.name }).from(schema.payments)
      .innerJoin(schema.households, eq(schema.households.id, schema.payments.householdId))
      .where(and(eq(schema.payments.schoolId, ctx.schoolId), inArray(schema.payments.status, ["confirmed", "partially_allocated"]), sql`${schema.payments.amountKobo} - ${schema.payments.allocatedKobo} - ${schema.payments.refundedKobo} > 0`)).all();
    const total = rows.reduce((a, r) => a + r.p.amountKobo - r.p.allocatedKobo - r.p.refundedKobo, 0);
    const a = base("credits", "Unallocated credit", `${rows.length} payment(s) hold ${naira(total)} not yet applied to invoices.`);
    a.blocks.push({ type: "table", columns: ["Receipt", "Household", "Date", "Unallocated"], align: ["left", "left", "left", "right"], rows: rows.map((r) => [r.p.receiptNo, r.hh, fmtDate(r.p.transactionDate), naira(r.p.amountKobo - r.p.allocatedKobo - r.p.refundedKobo)]) });
    a.citations.push({ label: "Unallocated payments", href: "/payments?status=unallocated" });
    return a;
  },
} as const;

export type ToolName = keyof typeof TOOLS;

const ROUTES: { tool: ToolName; test: RegExp }[] = [
  { tool: "reminders", test: /\b(remind|draft (a )?message|message (the )?parents|nudge|chase)/ },
  { tool: "forecast", test: /\b(forecast|project|cash ?flow|next \d+ days|runway)/ },
  { tool: "anomalies", test: /\b(anomal|duplicate|unusual|suspicious|odd\b|fraud|weird)/ },
  { tool: "payroll", test: /\b(payroll|salar|wage|payslip|staff cost)/ },
  { tool: "expenses", test: /\b(expense|spend|spent|budget|overspen|cost)/ },
  { tool: "services", test: /\b(bus|route|club|meal|service|after.?care|transport)/ },
  { tool: "credits", test: /\b(credit|unallocated|overpa)/ },
  { tool: "collection_rate", test: /\b(collection rate|collected|collections|how much .* paid|percentage paid|rate by class)/ },
  { tool: "debtors", test: /\b(debtor|owe|owing|outstanding|arrear|unpaid|defaulter|aging|ageing)/ },
  { tool: "insights", test: /\b(attention|insight|worr|priorit|what should i|recommend)/ },
  { tool: "overview", test: /\b(summary|overview|how are we|performance|doing|status|this term|glance)/ },
];

export function routeQuestion(q: string): ToolName | null {
  const s = q.toLowerCase();
  const named = q.replace(/^(what|how|who|does|is|show|give)\b/i, "").match(/\b[A-Z][a-z]+ [A-Z][a-z]+\b/);
  if (/\b(owe|balance|statement|paid)/.test(s) && named && !/\b(primary|nursery|creche|pre-nursery)\b/i.test(named[0])) return "student_balance";
  return ROUTES.find((r) => r.test.test(s))?.tool ?? null;
}

export function askDeterministic(ctx: Ctx, question: string): CopilotAnswer {
  if (!can(ctx, "copilot.use")) return deny("copilot.use", "Copilot");
  const tool = routeQuestion(question);
  if (!tool) {
    const a = base("help", "Here's what I can help with", "I answer from your school's records and always show where the numbers come from. Try one of these:");
    a.blocks.push({ type: "bullets", items: [
      "How are we doing this term?", "What's our collection rate by class?", "Who owes the most in Primary 3?", "What does Chidera Okafor owe?",
      "How much is payroll this month?", "Compare expenses with last term", "Forecast cash flow for the next 90 days", "Any duplicate payments?", "Which bus routes have unpaid charges?", "Draft reminders for parents more than 30 days late",
    ] });
    return a;
  }
  return (TOOLS[tool] as (c: Ctx, q: string) => CopilotAnswer)(ctx, question);
}

export const TOOL_DESCRIPTIONS: Record<ToolName, string> = {
  overview: "Term-to-date headline figures: expected fees, collected, collection rate, outstanding, net cash.",
  collection_rate: "Collection rate overall and by class. Pass the user's question so a class can be detected.",
  debtors: "Debtor list and arrears aging buckets, optionally for one class mentioned in the question.",
  student_balance: "Look up one student's invoices and balance by name mentioned in the question.",
  payroll: "Recent payroll runs and the current payroll commitment.",
  expenses: "This term's expenses by category vs last term and budget.",
  forecast: "90-day cash-flow forecast with assumptions.",
  anomalies: "Possible duplicate payments and unusually large expenses.",
  services: "Unpaid optional-service charges (bus, clubs, meals) this term.",
  reminders: "Draft fee reminders for debtors (optionally a class or 'N days late'). Returns a proposal that the user must confirm; never sends.",
  insights: "Prioritised observations that need the owner's attention.",
  credits: "Payments holding unallocated credit.",
};

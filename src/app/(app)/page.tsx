import Link from "next/link";
import { redirect } from "next/navigation";
import { ArrowUpRight, CircleDollarSign, HandCoins, Plus, Sparkles, TriangleExclamationPoint, Wallet, Receipt, Coins, CircleCheck, Info } from "lucide-react";
import { requireCtx } from "@/server/auth";
import { getActiveTerm, previousTerm } from "@/server/services/academic";
import { agingReport, buildInsights, collectionByClass, dailyCollections, monthlyCashflow, sectionCollection, termMetrics, topDebtorHouseholds } from "@/server/services/analytics";
import { listPayments } from "@/server/services/payments";
import { refreshOverdue } from "@/server/services/billing";
import { getSchool } from "@/server/services/core";
import { readiness } from "@/server/services/onboarding";
import { Readiness } from "@/components/readiness";
import { visibleNav } from "@/components/shell/nav";
import { Card, CardHeader, LinkButton, Money, PageHeader, Progress, SectionLink, Stat, StatusChip, DefinitionHint, EmptyState } from "@/components/ui";
import { BarList, ColumnChart, Gauge, Heatmap, Legend, Rings, SegmentBar } from "@/components/charts";
import { SERIES, AGING_COLORS } from "@/components/charts/palette";
import { CopilotDock } from "@/components/copilot";
import { AGING_LABELS, fmtDate, monthLabel, relativeTime, today } from "@/lib/dates";
import { naira, nairaCompact } from "@/lib/money";
import { cn } from "@/lib/utils";

export const metadata = { title: "Overview" };

function greeting() {
  const h = Number(new Intl.DateTimeFormat("en-GB", { timeZone: "Africa/Lagos", hour: "numeric", hour12: false }).format(new Date()));
  return h < 12 ? "Good morning" : h < 17 ? "Good afternoon" : "Good evening";
}

export default async function Dashboard() {
  const ctx = await requireCtx();
  if (!ctx.permissions.has("dashboard.view")) redirect(visibleNav(ctx.permissions)[0]?.items[0]?.href ?? "/forbidden");
  const term = getActiveTerm(ctx.schoolId);
  if (!term) {
    return <EmptyState title="No academic term yet" body="Set up your session and terms to start billing." action={<LinkButton href="/settings/academic" variant="primary">Set up terms</LinkButton>} />;
  }
  refreshOverdue(ctx.schoolId);
  const m = termMetrics(ctx.schoolId, term.id);
  const prev = previousTerm(ctx.schoolId, term.id);
  const pm = prev ? termMetrics(ctx.schoolId, prev.id, prev.endDate) : null;
  const flow = monthlyCashflow(ctx.schoolId, 12);
  const byClass = collectionByClass(ctx.schoolId, term.id);
  const aging = agingReport(ctx.schoolId);
  const debtors = topDebtorHouseholds(ctx.schoolId, 5);
  const insights = buildInsights(ctx.schoolId, term.id).slice(0, 4);
  const recent = ctx.permissions.has("payments.view") ? listPayments(ctx.schoolId, { limit: 6 }) : [];
  const heat = dailyCollections(ctx.schoolId, 56);
  const sections = sectionCollection(ctx.schoolId, term.id);
  const first = ctx.userName.replace(/^(Mr|Mrs|Ms|Miss|Dr)\.?\s+/, "").split(" ")[0];
  const owingTotal = m.outstandingCurrentKobo + m.outstandingBfKobo;
  const expDelta = pm && pm.expectedKobo ? ((m.expectedKobo - pm.expectedKobo) / pm.expectedKobo) * 100 : null;

  return (
    <div className="mx-auto max-w-[1480px]">
      <PageHeader
        crumbs={[{ label: "Workspace" }, { label: "Overview" }]}
        title={<>Finance command centre</>}
        subtitle={<>{greeting()}, {first}. Here's {term.label} as of {fmtDate(today(), "long")} — {Math.round(m.termProgress * 100)}% of the term has elapsed.</>}
        actions={<>
          {ctx.permissions.has("invoices.publish") && <LinkButton href="/invoices/generate" variant="secondary"><Plus className="size-4" />Generate invoices</LinkButton>}
          {ctx.permissions.has("payments.record") && <LinkButton href="/payments/new" variant="primary"><HandCoins className="size-4" />Record payment</LinkButton>}
        </>}
      />

      {!getSchool(ctx.schoolId).onboardingCompletedAt && <Readiness items={readiness(ctx)} termId={term.id} termLabel={term.label} canActivate={ctx.permissions.has("settings.manage")} />}

      {/* Headline tiles */}
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <Stat tone="cobalt" label="Expected fees" icon={<Receipt className="size-4" />} value={nairaCompact(m.expectedKobo)} href="/invoices"
          delta={expDelta !== null ? { text: `${expDelta >= 0 ? "+" : ""}${expDelta.toFixed(1)}%`, good: expDelta >= 0 } : null}
          sub={<>{m.invoiceCount} published invoices, after {nairaCompact(m.discountsKobo)} in discounts</>} />
        <Stat label="Collected this term" icon={<Coins className="size-4" />} value={nairaCompact(m.collectedKobo)} href="/payments"
          sub={<>Allocated to {term.name} invoices. Cash received in the period: <span className="font-medium text-ink">{nairaCompact(m.cashReceivedKobo)}</span></>} />
        <Stat label="Outstanding" icon={<CircleDollarSign className="size-4" />} value={nairaCompact(owingTotal)} href="/debtors"
          delta={m.overdueKobo ? { text: `${nairaCompact(m.overdueKobo)} overdue`, good: false } : null}
          sub={<>{nairaCompact(m.outstandingCurrentKobo)} this term · {nairaCompact(m.outstandingBfKobo)} brought forward</>} />
        <Stat tone="dark" label="Net cash movement" icon={<Wallet className="size-4" />} value={nairaCompact(m.netCashKobo)} href="/reports/cashflow"
          sub={<>Cash in − cash out this term. Not the same as profit.</>} />
      </div>

      <div className="mt-4 grid grid-cols-1 gap-4 sm:grid-cols-3">
        <MiniStat label="Credits held" value={naira(m.creditsHeldKobo, { decimals: false })} hint="Unallocated overpayments & credits" href="/payments?status=unallocated" />
        <MiniStat label="Expenses" value={naira(m.expensesKobo, { decimals: false })} hint={m.expensesPendingKobo ? `+ ${naira(m.expensesPendingKobo, { decimals: false })} awaiting approval` : "Approved & paid this term"} href="/expenses" warn={m.expensesPendingKobo > 0} />
        <MiniStat label="Payroll commitment" value={naira(m.payrollCommittedKobo, { decimals: false })} hint={`${naira(m.payrollDisbursedKobo, { decimals: false })} disbursed${m.payrollPendingKobo ? ` · ${naira(m.payrollPendingKobo, { decimals: false })} in preparation` : ""}`} href={ctx.permissions.has("payroll.view") ? "/payroll" : undefined} />
      </div>

      {/* Cash flow + collection gauge */}
      <div className="mt-4 grid grid-cols-1 gap-4 xl:grid-cols-[minmax(0,1.75fr)_minmax(0,1fr)]">
        <Card>
          <CardHeader title="Cash in vs cash out" subtitle="Fee receipts against expenses and net payroll, last 12 months" action={<SectionLink href="/reports/cashflow">Report</SectionLink>} />
          <div className="flex flex-wrap items-end justify-between gap-4 px-5 pt-4">
            <div>
              <div className="text-[12px] text-muted">{monthLabel(flow.at(-1)!.month)} net</div>
              <div className={cn("font-display text-[34px] font-semibold leading-none tracking-tight num", flow.at(-1)!.netKobo < 0 && "text-owing-ink")}>{nairaCompact(flow.at(-1)!.netKobo)}</div>
            </div>
            <Legend items={[{ label: "Cash in (fees)", color: SERIES.cobalt }, { label: "Cash out (expenses + payroll)", color: SERIES.slate }]} />
          </div>
          <div className="px-3 pb-4 pt-2">
            <ColumnChart series={[{ name: "Cash in", color: SERIES.cobalt }, { name: "Cash out", color: SERIES.slate }]}
              data={flow.map((f) => ({ label: monthLabel(f.month).slice(0, 3), sub: monthLabel(f.month).slice(4), values: [f.incomeKobo, f.outflowKobo] }))} />
          </div>
        </Card>
        <Card className="flex flex-col">
          <CardHeader title="Collection rate" subtitle={term.label} action={<SectionLink href="/reports/collections">By class</SectionLink>} />
          <div className="flex flex-1 flex-col justify-center px-6 pb-2 pt-4">
            <Gauge value={m.collectionRate} label="of net collectible collected" />
            <div className="mt-5 rounded-2xl bg-line-2/70 p-3 text-center text-[12.5px] text-muted">
              <span className="font-medium text-ink num">{naira(m.collectedKobo, { decimals: false })}</span> collected ÷ <span className="font-medium text-ink num">{naira(m.expectedKobo, { decimals: false })}</span> net collectible
            </div>
            <div className="mt-4">
              <div className="mb-1.5 flex justify-between text-[12px] text-muted"><span>Term elapsed</span><span className="num">{Math.round(m.termProgress * 100)}%</span></div>
              <Progress value={m.termProgress * 100} tone="ink" label="Term elapsed" />
            </div>
          </div>
          <div className="px-6 pb-5 pt-3"><DefinitionHint>Collected = payments allocated to this term's invoices</DefinitionHint></div>
        </Card>
      </div>

      {/* Class performance, aging, insights */}
      <div className="mt-4 grid grid-cols-1 gap-4 lg:grid-cols-2 xl:grid-cols-3">
        <Card>
          <CardHeader title="Collection by class" subtitle="Share of each class's fees collected" action={<SectionLink href="/debtors">Debtors</SectionLink>} />
          <div className="px-5 pb-5 pt-4">
            <BarList threshold={70} items={byClass.map((c) => ({ label: c.className, value: c.rate, hint: `${c.owingCount} owing`, href: `/debtors?classId=${c.classId}` }))} />
            <p className="mt-4 flex items-center gap-1.5 text-[11.5px] text-muted"><span className="size-2 rounded-full" style={{ background: SERIES.orange }} />Below 70% collected</p>
          </div>
        </Card>
        <Card>
          <CardHeader title="Arrears aging" subtitle={`${naira(aging.totalKobo, { decimals: false })} across ${aging.rows.length} unpaid invoices`} action={<SectionLink href="/debtors">All</SectionLink>} />
          <div className="px-5 pt-4">
            <SegmentBar parts={aging.buckets.map((b, i) => ({ label: AGING_LABELS[b.bucket], value: b.kobo, display: nairaCompact(b.kobo), color: AGING_COLORS[i]! }))} />
          </div>
          <div className="mt-4 border-t border-line-2 px-5 pb-4 pt-3">
            <div className="mb-2 text-[12px] font-medium text-muted">Largest household balances</div>
            <ul className="space-y-2">
              {debtors.map((d) => (
                <li key={d.householdId}>
                  <Link href={`/households/${d.householdId}`} className="flex items-center justify-between gap-3 rounded-xl px-1 py-1 text-[13px] hover:bg-line-2">
                    <span className="min-w-0"><span className="block truncate font-medium">{d.household}</span><span className="block truncate text-[11.5px] text-muted">{d.students.join(", ")} · oldest {d.oldestDays}d</span></span>
                    <Money kobo={d.kobo} compact className="font-semibold" />
                  </Link>
                </li>
              ))}
            </ul>
          </div>
        </Card>
        <Card className="relative overflow-hidden lg:col-span-2 xl:col-span-1">
          <div className="pointer-events-none absolute -right-16 -top-20 size-56 rounded-full bg-gradient-to-br from-lime-accent/40 via-orange-200/40 to-cobalt-200/50 blur-2xl" />
          <CardHeader title={<span className="flex items-center gap-2"><Sparkles className="size-4 text-cobalt-600" />Copilot insights</span>} subtitle="Prioritised from your records — recommendations only" action={<SectionLink href="/copilot">Ask</SectionLink>} className="relative" />
          <ul className="relative space-y-2.5 px-5 pb-5 pt-4">
            {insights.length === 0 && <li className="text-[13px] text-muted">Nothing needs your attention right now.</li>}
            {insights.map((i) => {
              const Icon = i.severity === "positive" ? CircleCheck : i.severity === "info" ? Info : TriangleExclamationPoint;
              return (
                <li key={i.id}>
                  <Link href={i.link ?? "/copilot"} className="block rounded-2xl bg-white/80 p-3 ring-1 ring-line transition hover:ring-cobalt-300">
                    <div className="flex items-start gap-2.5">
                      <Icon className={cn("mt-0.5 size-4 shrink-0", i.severity === "critical" ? "text-owing" : i.severity === "warning" ? "text-pending" : i.severity === "positive" ? "text-paid" : "text-cobalt-600")} aria-label={i.severity} />
                      <div className="min-w-0">
                        <div className="text-[13px] font-semibold">{i.title}</div>
                        <div className="mt-0.5 text-[12px] text-muted line-clamp-2">{i.detail}</div>
                      </div>
                    </div>
                  </Link>
                </li>
              );
            })}
          </ul>
        </Card>
      </div>

      {/* Recent payments, daily heatmap, sections */}
      <div className="mt-4 grid grid-cols-1 gap-4 xl:grid-cols-[minmax(0,1.6fr)_minmax(0,1fr)]">
        <Card>
          <CardHeader title="Recent payments" subtitle="Latest receipts issued" action={<SectionLink href="/payments">All payments</SectionLink>} />
          <div className="mt-3 overflow-x-auto px-2 pb-3">
            <table className="w-full text-[13px]">
              <thead><tr className="text-left text-[12px] text-muted"><th className="px-3 py-2 font-medium">Receipt</th><th className="px-3 py-2 font-medium">Household</th><th className="px-3 py-2 font-medium">Method</th><th className="px-3 py-2 font-medium">Date</th><th className="px-3 py-2 text-right font-medium">Amount</th><th className="px-3 py-2 font-medium">Status</th></tr></thead>
              <tbody>
                {recent.map(({ p, household }) => (
                  <tr key={p.id} data-href={`/payments/${p.id}`} className="cursor-pointer border-t border-line-2 hover:bg-cobalt-50/40">
                    <td className="whitespace-nowrap px-3 py-2.5 font-medium">{p.receiptNo}</td>
                    <td className="px-3 py-2.5">{household}</td>
                    <td className="whitespace-nowrap px-3 py-2.5 capitalize text-muted">{p.method.replace("_", " ")}</td>
                    <td className="whitespace-nowrap px-3 py-2.5 text-muted">{relativeTime(p.receivedAt)}</td>
                    <td className="px-3 py-2.5 text-right"><Money kobo={p.amountKobo} className="font-semibold" /></td>
                    <td className="px-3 py-2.5"><StatusChip status={p.status} /></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Card>
        <div className="grid gap-4">
          <Card>
            <CardHeader title="Daily collections" subtitle="Last 8 weeks — darker means more received" />
            <div className="px-5 pb-5 pt-4"><Heatmap days={heat} /></div>
          </Card>
          <Card>
            <CardHeader title="By section" subtitle="Collection rate" />
            <div className="px-5 pb-5 pt-3">
              <Rings center={{ value: `${m.collectionRate.toFixed(0)}%`, label: "school-wide" }}
                items={sections.map((s, i) => ({ label: s.section[0]!.toUpperCase() + s.section.slice(1), pct: s.rate, color: [SERIES.cobalt, SERIES.orange, SERIES.aqua][i]!, detail: nairaCompact(s.collectedKobo) }))} />
            </div>
          </Card>
        </div>
      </div>
      {ctx.permissions.has("copilot.use") && <CopilotDock suggestions={["Who owes the most?", "Forecast the next 90 days", "Any duplicate payments?"]} />}
    </div>
  );
}

function MiniStat({ label, value, hint, href, warn }: { label: string; value: string; hint: string; href?: string; warn?: boolean }) {
  const body = (
    <div className="card flex items-center justify-between gap-4 px-5 py-4 transition hover:-translate-y-0.5">
      <div className="min-w-0">
        <div className="text-[12.5px] text-muted">{label}</div>
        <div className="mt-1 font-display text-[22px] font-semibold leading-none num">{value}</div>
        <div className={cn("mt-1.5 truncate text-[12px]", warn ? "text-pending-ink" : "text-muted")}>{hint}</div>
      </div>
      {href && <ArrowUpRight className="size-4 shrink-0 text-subtle" />}
    </div>
  );
  return href ? <Link href={href}>{body}</Link> : body;
}


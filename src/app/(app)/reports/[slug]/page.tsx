import { notFound } from "next/navigation";
import { Download } from "lucide-react";
import { requireCtx } from "@/server/auth";
import { getActiveTerm } from "@/server/services/academic";
import { collectionByClass, methodMix, monthlyCashflow, termMetrics } from "@/server/services/analytics";
import { Card, CardHeader, LinkButton, Money, PageHeader, Table, Td, Th, Tr } from "@/components/ui";
import { PrintButton } from "@/components/client";
import { ColumnChart, Legend, BarList } from "@/components/charts";
import { SERIES } from "@/components/charts/palette";
import { monthLabel } from "@/lib/dates";
import { pct } from "@/lib/money";

export default async function Report({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  const ctx = await requireCtx("reports.financial");
  const term = getActiveTerm(ctx.schoolId)!;
  const exp = ctx.permissions.has("reports.export") ? <LinkButton href={`/api/v1/export/${slug}`} prefetch={false}><Download className="size-4" />CSV</LinkButton> : null;
  if (slug === "collections") {
    const rows = collectionByClass(ctx.schoolId, term.id);
    const mix = methodMix(ctx.schoolId, term.startDate, term.endDate);
    const tot = rows.reduce((a, r) => ({ e: a.e + r.expectedKobo, c: a.c + r.collectedKobo, o: a.o + r.outstandingKobo }), { e: 0, c: 0, o: 0 });
    return (
      <div className="mx-auto max-w-[1200px]">
        <PageHeader crumbs={[{ label: "Reports", href: "/reports" }, { label: "Collection summary" }]} title="Collection summary" subtitle={term.label} actions={<>{exp}<PrintButton /></>} />
        <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_360px]">
          <Card><Table>
            <thead><tr><Th>Class</Th><Th align="right">Invoices</Th><Th align="right">Expected</Th><Th align="right">Collected</Th><Th align="right">Outstanding</Th><Th align="right">Rate</Th></tr></thead>
            <tbody>{rows.map((r) => <Tr key={r.className} href={`/debtors?classId=${r.classId}`}><Td className="font-medium">{r.className}</Td><Td align="right">{r.invoices}</Td><Td align="right"><Money kobo={r.expectedKobo} /></Td><Td align="right"><Money kobo={r.collectedKobo} /></Td><Td align="right"><Money kobo={r.outstandingKobo} /></Td><Td align="right">{r.rate.toFixed(1)}%</Td></Tr>)}
              <Tr className="font-semibold"><Td>Total</Td><Td align="right">{rows.reduce((a, r) => a + r.invoices, 0)}</Td><Td align="right"><Money kobo={tot.e} /></Td><Td align="right"><Money kobo={tot.c} /></Td><Td align="right"><Money kobo={tot.o} /></Td><Td align="right">{pct(tot.c, tot.e).toFixed(1)}%</Td></Tr>
            </tbody>
          </Table></Card>
          <Card><CardHeader title="By payment channel" subtitle="Cash received during the term" />
            <div className="p-5 pt-3"><BarList items={mix.map((m) => ({ label: m.method.replace("_", " "), value: m.v / 100, hint: `${m.n}` }))} format="naira" /></div></Card>
        </div>
      </div>
    );
  }
  if (slug === "cashflow") {
    const flow = monthlyCashflow(ctx.schoolId, 12);
    return (
      <div className="mx-auto max-w-[1200px]">
        <PageHeader crumbs={[{ label: "Reports", href: "/reports" }, { label: "Cash flow" }]} title="Monthly cash flow" subtitle="Cash movement — not accounting profit." actions={<>{exp}<PrintButton /></>} />
        <Card className="mb-4 p-5"><Legend items={[{ label: "Fees received", color: SERIES.cobalt }, { label: "Expenses + net payroll", color: SERIES.slate }]} className="mb-3" />
          <ColumnChart series={[{ name: "Fees received", color: SERIES.cobalt }, { name: "Cash out", color: SERIES.slate }]} data={flow.map((f) => ({ label: monthLabel(f.month).slice(0, 3), sub: f.month.slice(0, 4), values: [f.incomeKobo, f.outflowKobo] }))} /></Card>
        <Card><Table>
          <thead><tr><Th>Month</Th><Th align="right">Fees received</Th><Th align="right">Expenses</Th><Th align="right">Payroll</Th><Th align="right">Net</Th></tr></thead>
          <tbody>{flow.map((f) => <Tr key={f.month}><Td className="font-medium">{monthLabel(f.month)}</Td><Td align="right"><Money kobo={f.incomeKobo} /></Td><Td align="right"><Money kobo={f.expensesKobo} /></Td><Td align="right"><Money kobo={f.payrollKobo} /></Td><Td align="right"><Money kobo={f.netKobo} className="font-semibold" /></Td></Tr>)}</tbody>
        </Table></Card>
      </div>
    );
  }
  if (slug === "term-summary") {
    const m = termMetrics(ctx.schoolId, term.id);
    const rows: [string, number, string][] = [
      ["Gross fees assessed", m.grossKobo, "Published invoices before discounts"], ["Discounts & scholarships", -m.discountsKobo, ""], ["Net collectible", m.expectedKobo, "Denominator for the collection rate"],
      ["Collected (allocated to this term)", m.collectedKobo, `${m.collectionRate.toFixed(1)}% collection rate`], ["Outstanding this term", m.outstandingCurrentKobo, ""], ["Arrears brought forward", m.outstandingBfKobo, `${m.studentsWithArrears} students`],
      ["Credits held", m.creditsHeldKobo, "Unallocated"], ["Cash received in term", m.cashReceivedKobo, ""], ["Expenses (approved & paid)", -m.expensesKobo, ""], ["Payroll committed", -m.payrollCommittedKobo, ""], ["Net cash movement", m.netCashKobo, "Cash in − cash out (not profit)"],
    ];
    return (
      <div className="mx-auto max-w-[900px]">
        <PageHeader crumbs={[{ label: "Reports", href: "/reports" }, { label: "Term summary" }]} title="Term financial summary" subtitle={term.label} actions={<>{exp}<PrintButton /></>} />
        <Card><Table><tbody>{rows.map(([k, v, h]) => <Tr key={k}><Td className="font-medium">{k}{h && <div className="text-[12px] font-normal text-muted">{h}</div>}</Td><Td align="right"><Money kobo={v} className="font-semibold" /></Td></Tr>)}</tbody></Table></Card>
      </div>
    );
  }
  notFound();
}

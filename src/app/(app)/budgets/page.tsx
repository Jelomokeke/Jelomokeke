import { requireCtx } from "@/server/auth";
import { budgetVariance } from "@/server/services/expenses";
import { getActiveTerm, listTerms } from "@/server/services/academic";
import { Card, Chip, Money, PageHeader, Progress, Table, Td, Th, Tr, Stat } from "@/components/ui";
import { AutoSubmitSelect } from "@/components/client";
import { nairaCompact } from "@/lib/money";
import { BudgetCell } from "./client";

export const metadata = { title: "Budgets" };

export default async function Budgets({ searchParams }: { searchParams: Promise<{ term?: string }> }) {
  const ctx = await requireCtx("expenses.view");
  const sp = await searchParams;
  const terms = listTerms(ctx.schoolId);
  const termId = sp.term ?? getActiveTerm(ctx.schoolId)!.id;
  const v = budgetVariance(ctx, termId);
  const allCats = budgetVariance(ctx, termId);
  const tb = v.rows.reduce((a, r) => a + r.budgetKobo, 0), ta = v.rows.reduce((a, r) => a + r.actualKobo, 0), tc = v.rows.reduce((a, r) => a + r.committedKobo, 0);
  const canEdit = ctx.permissions.has("budgets.manage");
  return (
    <div className="mx-auto max-w-[1300px]">
      <PageHeader crumbs={[{ label: "Operations" }, { label: "Budgets" }]} title="Budgets & variance" subtitle={`Actual, committed and remaining spend by category for ${v.term.label}. Alerts fire at 80%, 100% and on forecast overspend.`}
        actions={<form><AutoSubmitSelect name="term" defaultValue={termId} label="Term">{terms.map((t) => <option key={t.id} value={t.id}>{t.label}</option>)}</AutoSubmitSelect></form>} />
      <div className="mb-4 grid gap-4 sm:grid-cols-4">
        <Stat label="Budget" value={nairaCompact(tb)} tone="cobalt" sub={`${Math.round(v.elapsed * 100)}% of term elapsed`} />
        <Stat label="Actual spend" value={nairaCompact(ta)} sub={`${tb ? Math.round((ta / tb) * 100) : 0}% used`} />
        <Stat label="Committed (awaiting approval)" value={nairaCompact(tc)} />
        <Stat label="Remaining" value={nairaCompact(tb - ta - tc)} tone={tb - ta - tc < 0 ? "dark" : "neutral"} />
      </div>
      <Card>
        <Table>
          <thead><tr><Th>Category</Th><Th align="right">Budget</Th><Th align="right">Actual</Th><Th align="right">Committed</Th><Th align="right">Remaining</Th><Th>Utilisation</Th><Th align="right">Forecast</Th></tr></thead>
          <tbody>
            {allCats.rows.map((r) => {
              const u = r.utilization ?? 0;
              return (
                <Tr key={r.categoryId}>
                  <Td className="font-medium">{r.category}</Td>
                  <Td align="right">{canEdit ? <BudgetCell termId={termId} categoryId={r.categoryId} value={r.budgetKobo} /> : <Money kobo={r.budgetKobo} />}</Td>
                  <Td align="right"><Money kobo={r.actualKobo} /></Td>
                  <Td align="right">{r.committedKobo ? <Money kobo={r.committedKobo} /> : "—"}</Td>
                  <Td align="right"><Money kobo={r.remainingKobo} className={r.remainingKobo < 0 ? "font-semibold" : ""} /></Td>
                  <Td className="w-56"><div className="flex items-center gap-2"><Progress value={u} tone={u >= 100 ? "owing" : u >= 80 ? "pending" : "cobalt"} label={`${r.category} utilisation`} /><span className="w-10 text-right text-[12px] num">{r.utilization !== null ? `${Math.round(u)}%` : "—"}</span></div></Td>
                  <Td align="right">{r.forecastOverspend ? <Chip tone="owing">{nairaCompact(r.forecastKobo)}</Chip> : <span className="text-muted num">{nairaCompact(r.forecastKobo)}</span>}</Td>
                </Tr>
              );
            })}
          </tbody>
        </Table>
      </Card>
      <p className="mt-3 text-[12px] text-muted">Forecast is a straight-line projection of actual spend to the end of the term — an estimate, not a commitment.</p>
    </div>
  );
}

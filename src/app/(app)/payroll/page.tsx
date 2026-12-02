import { requireCtx } from "@/server/auth";
import { listPayrollRuns, PAYE_BANDS } from "@/server/services/payroll";
import { Card, Callout, Money, PageHeader, StatusChip, Table, Td, Th, Tr, Stat } from "@/components/ui";
import { monthLabel, today } from "@/lib/dates";
import { nairaCompact } from "@/lib/money";
import { PrepareRun } from "./client";

export const metadata = { title: "Payroll" };

export default async function Payroll() {
  const ctx = await requireCtx("payroll.view");
  const runs = listPayrollRuns(ctx);
  const latest = runs.find((r) => r.status !== "cancelled");
  const ytd = runs.filter((r) => r.period.startsWith(today().slice(0, 4)) && r.status === "disbursed").reduce((a, r) => a + r.netKobo, 0);
  const pending = runs.filter((r) => ["draft", "reviewed", "approved"].includes(r.status));
  return (
    <div className="mx-auto max-w-[1300px]">
      <PageHeader crumbs={[{ label: "Operations" }, { label: "Payroll" }]} title="Payroll" subtitle="Draft → Reviewed → Approved → Disbursed. Maker-checker keeps preparation and approval with different people."
        actions={ctx.permissions.has("payroll.prepare") ? <PrepareRun /> : undefined} />
      <div className="mb-4 grid gap-4 sm:grid-cols-3">
        <Stat tone="dark" label={latest ? `${monthLabel(latest.period)} net pay` : "Net pay"} value={nairaCompact(latest?.netKobo ?? 0)} sub={latest ? `${latest.headcount} staff · ${latest.status}` : ""} href={latest ? `/payroll/${latest.id}` : undefined} />
        <Stat label="Disbursed this year" value={nairaCompact(ytd)} />
        <Stat label="Runs in progress" value={String(pending.length)} sub={pending.map((p) => `${p.period} (${p.status})`).join(", ") || "None"} />
      </div>
      <Card>
        <Table>
          <thead><tr><Th>Period</Th><Th>Pay date</Th><Th align="right">Staff</Th><Th align="right">Gross</Th><Th align="right">Deductions</Th><Th align="right">Net</Th><Th>Status</Th><Th className="hidden md:table-cell">Prepared / approved</Th></tr></thead>
          <tbody>{runs.map((r) => (
            <Tr key={r.id} href={`/payroll/${r.id}`}>
              <Td className="font-medium">{monthLabel(r.period)}</Td><Td>{r.payDate}</Td><Td align="right">{r.headcount}</Td>
              <Td align="right"><Money kobo={r.grossKobo} /></Td><Td align="right"><Money kobo={r.deductionsKobo} /></Td><Td align="right"><Money kobo={r.netKobo} className="font-semibold" /></Td>
              <Td><StatusChip status={r.status} /></Td><Td className="hidden text-[12px] text-muted md:table-cell">{r.preparedByName}{r.approvedByName ? ` · ✓ ${r.approvedByName}` : ""}</Td>
            </Tr>))}
          </tbody>
        </Table>
      </Card>
      <Callout tone="warning" title="Compliance note" className="mt-4">
        Pension, PAYE and other statutory deductions are calculated from configurable, effective-dated rules (PAYE uses progressive annual bands starting at {PAYE_BANDS[1]!.rateBps / 100}%). These are estimates — validate them with a qualified Nigerian payroll or tax professional before filing. Klas does not claim statutory compliance certification.
      </Callout>
    </div>
  );
}

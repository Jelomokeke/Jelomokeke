import { notFound } from "next/navigation";
import { Download } from "lucide-react";
import { requireCtx } from "@/server/auth";
import { getPayrollRun } from "@/server/services/payroll";
import { Card, CardHeader, LinkButton, Money, PageHeader, StatusChip, Table, Td, Th, Tr, Callout } from "@/components/ui";
import { ConfirmButton } from "@/components/client";
import { advancePayrollAction, preparePayrollAction } from "@/server/actions/ops";
import { BarList } from "@/components/charts";
import { monthLabel, fmtDateTime } from "@/lib/dates";
import { naira } from "@/lib/money";

export default async function PayrollRun({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const ctx = await requireCtx("payroll.view");
  const d = getPayrollRun(ctx, id);
  if (!d) notFound();
  const r = d.run;
  const p = ctx.permissions;
  return (
    <div className="mx-auto max-w-[1300px]">
      <PageHeader crumbs={[{ label: "Payroll", href: "/payroll" }, { label: monthLabel(r.period) }]} title={<>{monthLabel(r.period)} payroll <StatusChip status={r.status} /></>}
        subtitle={`${r.headcount} staff · pay date ${r.payDate} · prepared by ${r.preparedByName}${r.reviewedByName ? ` · reviewed by ${r.reviewedByName}` : ""}${r.approvedByName ? ` · approved by ${r.approvedByName}` : ""}`}
        actions={<>
          {(p.has("staff.view_bank") && ["approved", "disbursed"].includes(r.status)) && <LinkButton href={`/api/v1/export/bank-schedule?runId=${id}`} prefetch={false}><Download className="size-4" />Bank schedule</LinkButton>}
          {r.status === "draft" && p.has("payroll.prepare") && <ConfirmButton label="Refresh" title="Re-prepare draft" body="Recalculates every payslip from current salary components and loans." action={preparePayrollAction} args={[r.period, r.payDate]} />}
          {r.status === "draft" && p.has("payroll.prepare") && <ConfirmButton variant="primary" label="Mark reviewed" title="Mark payroll reviewed" body="Sends it to the approver." action={advancePayrollAction} args={[id, "review"]} />}
          {r.status === "reviewed" && p.has("payroll.approve") && <ConfirmButton variant="primary" label="Approve payroll" title={`Approve ${naira(r.netKobo)} net pay?`} body="Approval is an elevated action and is recorded with your name. The bank schedule becomes available." action={advancePayrollAction} args={[id, "approve"]} />}
          {r.status === "approved" && p.has("payroll.disburse") && <ConfirmButton variant="dark" label="Mark disbursed" title="Record disbursement" requireReason="Bank batch / payment reference" body="Marks every payslip paid and updates loan recoveries." action={advancePayrollAction} args={[id, "disburse"]} />}
          {!["disbursed", "cancelled"].includes(r.status) && p.has("payroll.approve") && <ConfirmButton variant="ghost" danger label="Cancel" title="Cancel payroll run" requireReason body="The run stays on record as cancelled." action={advancePayrollAction} args={[id, "cancel"]} />}
        </>} />
      {r.status === "disbursed" && <Callout tone="success" className="mb-4">Disbursed {fmtDateTime(r.disbursedAt)} · ref {r.paymentReference}</Callout>}
      <div className="mb-4 grid gap-4 lg:grid-cols-[minmax(0,1fr)_380px]">
        <div className="grid gap-4 sm:grid-cols-3">
          <div className="card p-5"><div className="text-[13px] text-muted">Gross pay</div><div className="mt-2 font-display text-[26px] font-semibold num">{naira(r.grossKobo, { decimals: false })}</div></div>
          <div className="card p-5"><div className="text-[13px] text-muted">Deductions & recoveries</div><div className="mt-2 font-display text-[26px] font-semibold num">{naira(r.deductionsKobo, { decimals: false })}</div></div>
          <div className="rounded-[var(--radius-card)] bg-ink p-5 text-white"><div className="text-[13px] text-white/70">Net pay</div><div className="mt-2 font-display text-[26px] font-semibold num">{naira(r.netKobo, { decimals: false })}</div></div>
        </div>
        <Card><CardHeader title="By department" /><div className="p-5 pt-3"><BarList items={d.byDept.map((x) => ({ label: `${x.department} (${x.count})`, value: x.net / 100 }))} format="naira" /></div></Card>
      </div>
      <Card>
        <Table>
          <thead><tr><Th>Staff</Th><Th>Department</Th><Th align="right">Basic</Th><Th align="right">Allowances</Th><Th align="right">Bonus</Th><Th align="right">Gross</Th><Th align="right">Deductions</Th><Th align="right">Loans</Th><Th align="right">Net</Th><Th className="hidden lg:table-cell">Bank</Th></tr></thead>
          <tbody>{d.lines.map((l) => (
            <Tr key={l.id} href={`/payroll/${id}/payslip/${l.id}`}>
              <Td className="font-medium">{l.staffName}</Td><Td>{l.department}</Td>
              <Td align="right"><Money kobo={l.basicKobo} /></Td><Td align="right"><Money kobo={l.allowancesKobo} /></Td><Td align="right">{l.bonusesKobo ? <Money kobo={l.bonusesKobo} /> : "—"}</Td>
              <Td align="right"><Money kobo={l.grossKobo} /></Td><Td align="right"><Money kobo={l.deductionsKobo} /></Td><Td align="right">{l.loanRecoveryKobo ? <Money kobo={l.loanRecoveryKobo} /> : "—"}</Td>
              <Td align="right"><Money kobo={l.netKobo} className="font-semibold" /></Td><Td className="hidden text-[12px] text-muted lg:table-cell">{l.bankName} · {l.accountNumber}</Td>
            </Tr>))}
          </tbody>
        </Table>
      </Card>
    </div>
  );
}

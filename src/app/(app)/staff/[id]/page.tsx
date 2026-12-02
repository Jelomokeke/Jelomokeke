import Link from "next/link";
import { notFound } from "next/navigation";
import { requireCtx } from "@/server/auth";
import { getStaff } from "@/server/services/payroll";
import { Card, CardHeader, KV, Money, PageHeader, StatusChip, Table, Td, Th, Tr, Callout } from "@/components/ui";
import { displayPhone } from "@/lib/utils";
import { fmtDate } from "@/lib/dates";
import { naira } from "@/lib/money";
import { StaffEditor, PayExtras } from "../client";

export default async function StaffPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const ctx = await requireCtx("staff.view");
  const d = getStaff(ctx, id);
  if (!d) notFound();
  const s = d.staff;
  const canManage = ctx.permissions.has("staff.manage");
  return (
    <div className="mx-auto max-w-[1200px]">
      <PageHeader crumbs={[{ label: "Staff", href: "/staff" }, { label: `${s.firstName} ${s.lastName}` }]} title={`${s.firstName} ${s.lastName}`} subtitle={`${s.jobTitle} · ${s.department} · ${s.employeeId}`}
        actions={canManage && ctx.permissions.has("staff.view_bank") ? <StaffEditor staff={{ id: s.id, employeeId: s.employeeId, firstName: s.firstName, lastName: s.lastName, jobTitle: s.jobTitle, department: s.department, startDate: s.startDate, phone: s.phone ?? "", email: s.email ?? "", bankName: s.bankName ?? "", accountNumber: s.accountNumber ?? "", accountName: s.accountName ?? "", basicSalary: s.basicSalaryKobo !== null ? String(s.basicSalaryKobo / 100) : "", pensionPin: s.pensionPin ?? "", taxId: s.taxId ?? "" }} /> : undefined} />
      <div className="grid gap-4 lg:grid-cols-[360px_1fr]">
        <Card className="p-5">
          <KV className="sm:grid-cols-1" items={[
            { k: "Status", v: <StatusChip status={s.status === "exited" ? "withdrawn" : "active"} /> }, { k: "Started", v: fmtDate(s.startDate) }, { k: "Phone", v: displayPhone(s.phone) }, { k: "Email", v: s.email ?? "—" },
            { k: "Bank", v: `${s.bankName ?? "—"} · ${s.accountNumber ?? ""}` }, { k: "Account name", v: s.accountName ?? "—" },
            ...(s.basicSalaryKobo !== null ? [{ k: "Basic salary", v: <span className="num">{naira(s.basicSalaryKobo)} / month</span> }] : []),
          ]} />
        </Card>
        <div className="space-y-4">
          {ctx.permissions.has("payroll.view") ? (
            <>
              <Card>
                <CardHeader title="Pay components" subtitle="School-wide rules plus this person's own" action={canManage ? <PayExtras staffId={id} /> : undefined} />
                <Table className="mt-3"><thead><tr><Th>Component</Th><Th>Type</Th><Th>Rule</Th><Th>Applies</Th></tr></thead>
                  <tbody>{d.components.map((c) => <Tr key={c.id}><Td className="font-medium">{c.name}</Td><Td className="capitalize">{c.type}</Td><Td>{c.statutory === "paye" ? "Progressive table (estimate)" : c.calc === "fixed" ? naira(c.value) : `${c.value / 100}% of basic`}</Td><Td className="text-muted">{c.staffId ? "This person" : "All staff"}{!c.recurring ? ` · ${c.period}` : ""}</Td></Tr>)}</tbody>
                </Table>
              </Card>
              {d.loans.length > 0 && (
                <Card><CardHeader title="Advances & loans" />
                  <Table className="mt-3"><thead><tr><Th>Type</Th><Th>Reason</Th><Th align="right">Amount</Th><Th align="right">Recovered</Th><Th align="right">Monthly</Th><Th>Status</Th></tr></thead>
                    <tbody>{d.loans.map((l) => <Tr key={l.id}><Td className="capitalize">{l.type}</Td><Td>{l.reason}</Td><Td align="right"><Money kobo={l.principalKobo} /></Td><Td align="right"><Money kobo={l.recoveredKobo} /></Td><Td align="right"><Money kobo={l.monthlyRecoveryKobo} /></Td><Td><StatusChip status={l.status === "settled" ? "paid" : "pending"} label={l.status} /></Td></Tr>)}</tbody>
                  </Table>
                </Card>
              )}
              <Card><CardHeader title="Payslips" />
                <Table className="mt-3"><thead><tr><Th>Period</Th><Th align="right">Gross</Th><Th align="right">Deductions</Th><Th align="right">Net</Th><Th>Status</Th></tr></thead>
                  <tbody>{d.slips.map(({ line, run }) => <Tr key={line.id} href={`/payroll/${run.id}/payslip/${line.id}`}><Td className="font-medium">{run.period}</Td><Td align="right"><Money kobo={line.grossKobo} /></Td><Td align="right"><Money kobo={line.deductionsKobo + line.loanRecoveryKobo} /></Td><Td align="right"><Money kobo={line.netKobo} className="font-semibold" /></Td><Td><StatusChip status={run.status} /></Td></Tr>)}</tbody>
                </Table>
              </Card>
            </>
          ) : <Callout tone="info">Pay information is restricted to payroll roles.</Callout>}
        </div>
      </div>
      <p className="mt-4 text-[12px] text-muted"><Link href="/payroll" className="text-cobalt-700">Payroll runs</Link></p>
    </div>
  );
}

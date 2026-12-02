import { and, eq } from "drizzle-orm";
import { notFound } from "next/navigation";
import { requireCtx } from "@/server/auth";
import { db, schema } from "@/server/db";
import { getSchool } from "@/server/services/core";
import { DocumentSheet } from "@/components/document";
import { Money, PageHeader } from "@/components/ui";
import { PrintButton } from "@/components/client";
import { monthLabel } from "@/lib/dates";
import { naira } from "@/lib/money";

export const metadata = { title: "Payslip" };

export default async function Payslip({ params }: { params: Promise<{ id: string; lineId: string }> }) {
  const { id, lineId } = await params;
  const ctx = await requireCtx("payroll.view");
  const run = db.select().from(schema.payrollRuns).where(and(eq(schema.payrollRuns.id, id), eq(schema.payrollRuns.schoolId, ctx.schoolId))).get();
  const l = db.select().from(schema.payrollLines).where(and(eq(schema.payrollLines.id, lineId), eq(schema.payrollLines.runId, id))).get();
  if (!run || !l) notFound();
  const st = db.select().from(schema.staff).where(eq(schema.staff.id, l.staffId)).get()!;
  const school = getSchool(ctx.schoolId);
  const showBank = ctx.permissions.has("staff.view_bank");
  const row = (k: string, v: number) => <tr key={k} className="border-b border-line-2"><td className="py-1.5">{k}</td><td className="py-1.5 text-right"><Money kobo={v} /></td></tr>;
  return (
    <div className="mx-auto max-w-[860px]">
      <div className="no-print"><PageHeader crumbs={[{ label: "Payroll", href: "/payroll" }, { label: monthLabel(run.period), href: `/payroll/${id}` }, { label: l.staffName }]} title="Payslip" actions={<PrintButton label="Print / PDF" />} /></div>
      <DocumentSheet school={school} title="Payslip" number={monthLabel(run.period)} watermark="Confidential"
        meta={[{ k: "Employee", v: `${l.staffName} (${st.employeeId})` }, { k: "Department", v: l.department }, { k: "Pay date", v: run.payDate }]}
        footer={<p>Statutory deductions are calculated from configured rules and may be estimates. Contact HR for queries.</p>}>
        <div className="grid gap-8 sm:grid-cols-2">
          <div><div className="mb-2 text-[12px] font-semibold uppercase tracking-wide text-muted">Earnings</div>
            <table className="w-full text-[13px]"><tbody>{row("Basic salary", l.basicKobo)}{l.breakdown.allowances.map((a) => row(a.name, a.amountKobo))}{l.breakdown.bonuses.map((a) => row(a.name, a.amountKobo))}<tr><td className="py-2 font-semibold">Gross pay</td><td className="py-2 text-right font-semibold"><Money kobo={l.grossKobo} /></td></tr></tbody></table>
          </div>
          <div><div className="mb-2 text-[12px] font-semibold uppercase tracking-wide text-muted">Deductions</div>
            <table className="w-full text-[13px]"><tbody>{l.breakdown.deductions.map((a) => row(a.name, a.amountKobo))}{l.breakdown.loans.map((a) => row(a.label, a.amountKobo))}<tr><td className="py-2 font-semibold">Total deductions</td><td className="py-2 text-right font-semibold"><Money kobo={l.deductionsKobo + l.loanRecoveryKobo} /></td></tr></tbody></table>
          </div>
        </div>
        <div className="mt-6 flex items-end justify-between gap-6">
          <div className="text-[12.5px] text-muted">{showBank ? <>Paid to {l.bankName} · {l.accountNumber} ({l.accountName})</> : "Bank details restricted"}</div>
          <div className="rounded-2xl bg-ink px-6 py-4 text-right text-white"><div className="text-[12px] text-white/70">Net pay</div><div className="font-display text-[26px] font-semibold num">{naira(l.netKobo)}</div></div>
        </div>
      </DocumentSheet>
    </div>
  );
}

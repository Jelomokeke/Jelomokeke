import { notFound } from "next/navigation";
import { requireCtx } from "@/server/auth";
import { getStudentProfile } from "@/server/services/students";
import { studentLedger } from "@/server/services/ledger";
import { getSchool } from "@/server/services/core";
import { DocumentSheet } from "@/components/document";
import { Money, PageHeader } from "@/components/ui";
import { PrintButton } from "@/components/client";
import { fmtDate, today } from "@/lib/dates";
import { naira } from "@/lib/money";

export const metadata = { title: "Fee statement" };

export default async function Statement({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const ctx = await requireCtx("fees.view");
  const p = getStudentProfile(ctx, id);
  if (!p) notFound();
  const l = studentLedger(ctx, id);
  const school = getSchool(ctx.schoolId);
  const billing = p.guardians.find((g) => g.isBillingContact) ?? p.guardians[0];
  return (
    <div className="mx-auto max-w-[860px]">
      <div className="no-print"><PageHeader crumbs={[{ label: "Students", href: "/students" }, { label: `${p.student.firstName} ${p.student.lastName}`, href: `/students/${id}` }, { label: "Statement" }]} title="Fee statement" actions={<PrintButton label="Print / save PDF" />} /></div>
      <DocumentSheet school={school} title="Student fee statement" number={p.student.admissionNo}
        meta={[{ k: "Statement date", v: fmtDate(today()) }, { k: "Class", v: p.className }, { k: "Payment ref", v: p.household.code }]}
        footer={<>{school.bankAccountNumber && <p>Pay to <b>{school.bankName} · {school.bankAccountNumber} ({school.bankAccountName})</b> quoting <b>{p.household.code}</b>.</p>}{school.receiptFooter && <p className="mt-1">{school.receiptFooter}</p>}</>}>
        <div className="mb-6 grid gap-4 sm:grid-cols-2">
          <div><div className="text-[12px] text-muted">Student</div><div className="font-semibold">{p.student.firstName} {p.student.lastName}</div></div>
          {billing && <div><div className="text-[12px] text-muted">Billed to</div><div className="font-semibold">{billing.title} {billing.firstName} {billing.lastName}</div></div>}
        </div>
        <table className="w-full text-[12.5px]">
          <thead><tr className="border-b border-line text-left text-muted"><th className="py-2 font-medium">Date</th><th className="py-2 font-medium">Description</th><th className="py-2 font-medium">Ref</th><th className="py-2 text-right font-medium">Charges</th><th className="py-2 text-right font-medium">Credits</th><th className="py-2 text-right font-medium">Balance</th></tr></thead>
          <tbody>
            {l.entries.map((e, i) => (
              <tr key={i} className="border-b border-line-2">
                <td className="py-1.5 whitespace-nowrap">{fmtDate(e.date)}</td><td className="py-1.5">{e.description}</td><td className="py-1.5 text-muted">{e.reference}</td>
                <td className="py-1.5 text-right">{e.debitKobo ? <Money kobo={e.debitKobo} /> : ""}</td><td className="py-1.5 text-right">{e.creditKobo ? <Money kobo={e.creditKobo} /> : ""}</td><td className="py-1.5 text-right font-medium"><Money kobo={e.balanceKobo} /></td>
              </tr>
            ))}
          </tbody>
        </table>
        <div className="mt-6 flex justify-end"><div className="rounded-2xl bg-ink px-6 py-4 text-white"><div className="text-[12px] text-white/70">{l.closingKobo >= 0 ? "Balance due" : "Credit balance"}</div><div className="font-display text-[24px] font-semibold num">{naira(Math.abs(l.closingKobo))}</div></div></div>
      </DocumentSheet>
    </div>
  );
}

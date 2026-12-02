import { notFound } from "next/navigation";
import { requireCtx } from "@/server/auth";
import { getInvoiceView } from "@/server/services/invoice-view";
import { DocumentSheet } from "@/components/document";
import { Money, PageHeader } from "@/components/ui";
import { PrintButton } from "@/components/client";
import { fmtDate } from "@/lib/dates";
import { naira } from "@/lib/money";

export const metadata = { title: "Invoice" };

export default async function PrintInvoice({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const ctx = await requireCtx("fees.view");
  const v = getInvoiceView(ctx.schoolId, id);
  if (!v) notFound();
  const { inv, st, school, summary, billing } = v;
  return (
    <div className="mx-auto max-w-[860px]">
      <div className="no-print"><PageHeader crumbs={[{ label: "Invoices", href: "/invoices" }, { label: inv.number ?? "", href: `/invoices/${id}` }, { label: "Print" }]} title="Invoice" actions={<PrintButton label="Print / save PDF" />} /></div>
      <DocumentSheet school={school} title="Invoice" number={inv.number ?? "DRAFT"} watermark={inv.status === "paid" ? "Paid" : inv.status === "cancelled" ? "Cancelled" : undefined}
        meta={[{ k: "Issued", v: fmtDate(inv.issueDate) }, { k: "Due", v: fmtDate(inv.dueDate) }, { k: "Term", v: v.term.label }]}
        footer={school.bankAccountNumber ? <p>Pay to <b>{school.bankName} · {school.bankAccountNumber} ({school.bankAccountName})</b>. Use <b>{v.hh.code}</b> as your payment reference.</p> : undefined}>
        <div className="grid gap-4 sm:grid-cols-2">
          <div><div className="text-[12px] text-muted">Student</div><div className="font-semibold">{st.firstName} {st.lastName}</div><div className="text-[12.5px] text-muted">{st.admissionNo} · {v.className}</div></div>
          {billing && <div className="sm:text-right"><div className="text-[12px] text-muted">Bill to</div><div className="font-semibold">{billing.title} {billing.firstName} {billing.lastName}</div><div className="text-[12.5px] text-muted">{v.hh.name}</div></div>}
        </div>
        <table className="mt-6 w-full text-[13px]">
          <thead><tr className="border-b border-line text-left text-[12px] text-muted"><th className="py-2 font-medium">Description</th><th className="py-2 text-right font-medium">Amount</th><th className="py-2 text-right font-medium">Discount</th><th className="py-2 text-right font-medium">Net</th></tr></thead>
          <tbody>{v.lines.map((l) => <tr key={l.id} className="border-b border-line-2"><td className="py-2">{l.description}{l.quantity > 1 ? ` × ${l.quantity}` : ""}</td><td className="py-2 text-right"><Money kobo={l.amountKobo} /></td><td className="py-2 text-right">{l.discountKobo + l.creditNoteKobo ? <Money kobo={-(l.discountKobo + l.creditNoteKobo)} /> : "—"}</td><td className="py-2 text-right"><Money kobo={l.netKobo} /></td></tr>)}</tbody>
        </table>
        <div className="mt-6 ml-auto max-w-xs space-y-1.5 text-[13px]">
          <div className="flex justify-between"><span className="text-muted">This term</span><Money kobo={inv.totalKobo} /></div>
          <div className="flex justify-between"><span className="text-muted">Paid</span><Money kobo={-inv.paidKobo} /></div>
          {summary.arrearsKobo > 0 && <div className="flex justify-between"><span className="text-muted">Previous arrears</span><Money kobo={summary.arrearsKobo} /></div>}
          {summary.creditAppliedKobo > 0 && <div className="flex justify-between"><span className="text-muted">Credit on account</span><Money kobo={-summary.creditAppliedKobo} /></div>}
          <div className="flex justify-between rounded-xl bg-ink px-3 py-2 font-semibold text-white"><span>Amount payable</span><span className="num">{naira(summary.payableKobo)}</span></div>
        </div>
      </DocumentSheet>
    </div>
  );
}

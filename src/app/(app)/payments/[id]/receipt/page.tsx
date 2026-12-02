import { notFound } from "next/navigation";
import { requireCtx } from "@/server/auth";
import { getPaymentDetail } from "@/server/services/payments";
import { getSchool } from "@/server/services/core";
import { paymentConfirmationText } from "@/server/services/comms";
import { DocumentSheet } from "@/components/document";
import { Callout, Money, PageHeader } from "@/components/ui";
import { fmtDate, fmtDateTime } from "@/lib/dates";
import { naira } from "@/lib/money";
import { ReceiptActions } from "./actions";

export const metadata = { title: "Receipt" };

export default async function ReceiptPage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ new?: string }> }) {
  const { id } = await params;
  const { new: isNew } = await searchParams;
  const ctx = await requireCtx("payments.view");
  const d = getPaymentDetail(ctx.schoolId, id);
  if (!d) notFound();
  const school = getSchool(ctx.schoolId);
  const p = d.payment;
  const active = d.allocations.filter((a) => a.a.status === "active" || p.status === "reversed");
  const students = [...new Set(active.map((a) => `${a.st.firstName} ${a.st.lastName}`))];
  const unallocated = p.amountKobo - p.allocatedKobo - p.refundedKobo;
  const g = d.billingContact;
  const text = paymentConfirmationText(school.name, p, g ? `${g.title ?? ""} ${g.lastName}`.trim() : d.household.name, students.length ? students : [d.household.name]);
  const phone = g?.whatsapp ?? g?.phone ?? null;
  return (
    <div className="mx-auto max-w-[860px]">
      <div className="no-print">
        <PageHeader crumbs={[{ label: "Payments", href: "/payments" }, { label: p.receiptNo, href: `/payments/${id}` }, { label: "Receipt" }]} title="Receipt"
          actions={<ReceiptActions paymentId={id} whatsapp={phone ? `https://wa.me/${phone.replace("+", "")}?text=${encodeURIComponent(text)}` : null} email={g?.email ? `mailto:${g.email}?subject=${encodeURIComponent(`Receipt ${p.receiptNo} — ${school.name}`)}&body=${encodeURIComponent(text)}` : null} />} />
        {isNew && <Callout tone="success" title={`Receipt ${p.receiptNo} issued`} className="mb-4">Balances, the household account and collection reports are already updated.</Callout>}
      </div>
      <DocumentSheet school={school} title="Official receipt" number={p.receiptNo} watermark={p.status === "reversed" ? "Reversed" : undefined}
        meta={[{ k: "Date paid", v: fmtDate(p.transactionDate) }, { k: "Issued", v: fmtDateTime(p.receivedAt) }, { k: "Received by", v: p.receivedByName ?? "" }]}
        footer={<>{school.receiptFooter && <p>{school.receiptFooter}</p>}<p className="mt-1">Reprints of this receipt carry the same number. Verify any receipt with the school bursary.</p></>}>
        <div className="grid gap-6 sm:grid-cols-2">
          <div><div className="text-[12px] text-muted">Received from</div><div className="font-semibold">{p.payerName ?? d.household.name}</div><div className="text-[12.5px] text-muted">{d.household.name} · {d.household.code}</div></div>
          <div className="sm:text-right"><div className="text-[12px] text-muted">Payment method</div><div className="font-semibold capitalize">{p.method.replace("_", " ")}</div>{p.reference && <div className="text-[12.5px] text-muted">Ref: {p.reference}</div>}</div>
        </div>
        <table className="mt-6 w-full text-[13px]">
          <thead><tr className="border-b border-line text-left text-[12px] text-muted"><th className="py-2 font-medium">Student</th><th className="py-2 font-medium">Applied to</th><th className="py-2 text-right font-medium">Amount</th></tr></thead>
          <tbody>
            {active.map(({ a, line, inv, st }) => (
              <tr key={a.id} className="border-b border-line-2"><td className="py-2">{st.firstName} {st.lastName}</td><td className="py-2">{line.description} <span className="text-muted">({inv.number})</span></td><td className="py-2 text-right"><Money kobo={a.amountKobo} /></td></tr>
            ))}
            {unallocated > 0 && p.status !== "reversed" && <tr className="border-b border-line-2"><td className="py-2" colSpan={2}>Held as credit on the family account</td><td className="py-2 text-right"><Money kobo={unallocated} /></td></tr>}
          </tbody>
        </table>
        <div className="mt-6 flex items-end justify-between gap-6">
          <div className="text-[12px] text-muted">Amount in words: <span className="font-medium text-ink">{words(p.amountKobo)}</span></div>
          <div className="rounded-2xl bg-ink px-6 py-4 text-right text-white"><div className="text-[12px] text-white/70">Total received</div><div className="font-display text-[26px] font-semibold num">{naira(p.amountKobo)}</div></div>
        </div>
        {p.status === "reversed" && <p className="mt-4 text-[13px] font-semibold text-owing-ink">This receipt was reversed on {fmtDateTime(p.reversedAt)}: {p.reversalReason}</p>}
      </DocumentSheet>
    </div>
  );
}

const ONES = ["", "one", "two", "three", "four", "five", "six", "seven", "eight", "nine", "ten", "eleven", "twelve", "thirteen", "fourteen", "fifteen", "sixteen", "seventeen", "eighteen", "nineteen"];
const TENS = ["", "", "twenty", "thirty", "forty", "fifty", "sixty", "seventy", "eighty", "ninety"];
function chunk(n: number): string {
  const h = Math.floor(n / 100), r = n % 100;
  const rest = r < 20 ? ONES[r] : `${TENS[Math.floor(r / 10)]}${r % 10 ? "-" + ONES[r % 10] : ""}`;
  return [h ? `${ONES[h]} hundred` : "", rest].filter(Boolean).join(" and ");
}
function words(kobo: number) {
  let n = Math.floor(kobo / 100);
  if (n === 0) return "Zero naira";
  const scales = ["", "thousand", "million", "billion"];
  const parts: string[] = [];
  for (let i = 0; n > 0; i++, n = Math.floor(n / 1000)) { const c = n % 1000; if (c) parts.unshift(`${chunk(c)}${scales[i] ? " " + scales[i] : ""}`); }
  const k = kobo % 100;
  const s = parts.join(", ") + " naira" + (k ? ` and ${chunk(k)} kobo` : " only");
  return s[0]!.toUpperCase() + s.slice(1);
}

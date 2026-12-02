import Link from "next/link";
import { notFound } from "next/navigation";
import { Printer, HandCoins } from "lucide-react";
import { requireCtx } from "@/server/auth";
import { getInvoiceView } from "@/server/services/invoice-view";
import { Card, CardHeader, Callout, LinkButton, Money, PageHeader, StatusChip, Table, Td, Th, Tr, KV } from "@/components/ui";
import { ConfirmButton } from "@/components/client";
import { cancelInvoiceAction, disputeAction, publishInvoicesAction } from "@/server/actions/finance";
import { fmtDate, fmtDateTime } from "@/lib/dates";
import { naira } from "@/lib/money";
import { AdjustPanel } from "./adjust";

export default async function InvoicePage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const ctx = await requireCtx("fees.view");
  const v = getInvoiceView(ctx.schoolId, id);
  if (!v) notFound();
  const { inv, st, lines, summary } = v;
  const canAdjust = ctx.permissions.has("invoices.adjust") && !["draft", "cancelled"].includes(inv.status);
  return (
    <div className="mx-auto max-w-[1200px]">
      <PageHeader crumbs={[{ label: "Invoices", href: "/invoices" }, { label: inv.number ?? "Draft" }]}
        title={<>{inv.number ?? "Draft invoice"} <StatusChip status={inv.status} /></>}
        subtitle={<><Link className="text-cobalt-700" href={`/students/${st.id}`}>{st.firstName} {st.lastName}</Link> · {v.className} · {v.term.label} · due {fmtDate(inv.dueDate, "long")}</>}
        actions={<>
          {inv.status !== "draft" && <LinkButton href={`/invoices/${id}/print`}><Printer className="size-4" />Print</LinkButton>}
          {inv.status === "draft" && ctx.permissions.has("invoices.publish") && <ConfirmButton variant="primary" label="Publish" title="Publish this invoice?" body="An invoice number is assigned and the line items are locked as a snapshot." confirmLabel="Publish" action={publishInvoicesAction} args={[[id]]} />}
          {canAdjust && inv.status !== "disputed" && <ConfirmButton label="Mark disputed" title="Mark invoice as disputed" requireReason="What is the parent disputing?" body="Disputed invoices are excluded from automatic reminders until resolved." action={disputeAction} args={[id, true]} />}
          {canAdjust && inv.status === "disputed" && <ConfirmButton label="Resolve dispute" title="Resolve dispute" requireReason="Resolution" body="The invoice returns to its normal status." action={disputeAction} args={[id, false]} />}
          {canAdjust && inv.paidKobo === 0 && <ConfirmButton label="Cancel" danger title="Cancel invoice" requireReason body="The invoice stays on record as cancelled and stops counting toward balances. Only possible while nothing has been paid against it." confirmLabel="Cancel invoice" action={cancelInvoiceAction} args={[id]} />}
          {ctx.permissions.has("payments.record") && inv.balanceKobo > 0 && <LinkButton variant="primary" href={`/payments/new?household=${inv.householdId}`}><HandCoins className="size-4" />Record payment</LinkButton>}
        </>} />
      {inv.status === "disputed" && <Callout tone="warning" title="Disputed" className="mb-4">{inv.disputeNote}</Callout>}
      {inv.status === "cancelled" && <Callout tone="danger" title="Cancelled" className="mb-4">{inv.cancelReason}</Callout>}
      <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_340px]">
        <div className="space-y-4">
          <Card>
            <CardHeader title="Items" subtitle="Calculation order: fees → discounts → adjustments → arrears → credit → payable" />
            <Table className="mt-3">
              <thead><tr><Th>Item</Th><Th align="right">Qty × unit</Th><Th align="right">Amount</Th><Th align="right">Discount</Th><Th align="right">Credit notes</Th><Th align="right">Net</Th><Th align="right">Paid</Th><Th align="right">Due</Th></tr></thead>
              <tbody>
                {lines.map((l) => (
                  <Tr key={l.id}>
                    <Td><span className="font-medium">{l.description}</span>{l.kind !== "fee" && <span className="ml-2 text-[11px] uppercase tracking-wide text-muted">{l.kind.replace("_", " ")}</span>}</Td>
                    <Td align="right" className="text-muted">{l.quantity} × {naira(l.unitKobo, { decimals: false })}</Td>
                    <Td align="right"><Money kobo={l.amountKobo} /></Td>
                    <Td align="right">{l.discountKobo ? <Money kobo={-l.discountKobo} /> : "—"}</Td>
                    <Td align="right">{l.creditNoteKobo ? <Money kobo={-l.creditNoteKobo} /> : "—"}</Td>
                    <Td align="right"><Money kobo={l.netKobo} className="font-medium" /></Td>
                    <Td align="right"><Money kobo={l.paidKobo} className="text-paid-ink" /></Td>
                    <Td align="right"><Money kobo={l.netKobo - l.paidKobo} className="font-semibold" /></Td>
                  </Tr>
                ))}
              </tbody>
            </Table>
            {v.discounts.length > 0 && (
              <div className="border-t border-line-2 p-5 text-[13px]">
                <div className="mb-1.5 font-semibold">Discounts applied</div>
                {[...new Map(v.discounts.map((d) => [d.schemeName, v.discounts.filter((x) => x.schemeName === d.schemeName).reduce((a, x) => a + x.amountKobo, 0)])).entries()].map(([n, a]) => <div key={n} className="flex justify-between"><span>{n}</span><Money kobo={a} /></div>)}
                {inv.snapshot?.discounts.some((d) => d.rule) && <p className="mt-1 text-[12px] text-muted">Rules: {inv.snapshot.discounts.map((d) => `${d.scheme} (${d.rule})`).join("; ")}</p>}
              </div>
            )}
          </Card>
          {v.adjustments.length > 0 && (
            <Card>
              <CardHeader title="Debit & credit notes" />
              <Table className="mt-3"><thead><tr><Th>Note</Th><Th>Type</Th><Th>Reason</Th><Th>By</Th><Th align="right">Amount</Th></tr></thead>
                <tbody>{v.adjustments.map((a) => <Tr key={a.id}><Td className="font-medium">{a.number}</Td><Td className="capitalize">{a.type}</Td><Td>{a.reason}</Td><Td className="text-muted">{a.createdByName} · {fmtDateTime(a.createdAt)}</Td><Td align="right"><Money kobo={a.type === "debit" ? a.amountKobo : -a.amountKobo} /></Td></Tr>)}</tbody>
              </Table>
            </Card>
          )}
          <Card>
            <CardHeader title="Payments applied" />
            <Table className="mt-3"><thead><tr><Th>Receipt</Th><Th>Date</Th><Th>Item</Th><Th align="right">Amount</Th><Th>Status</Th></tr></thead>
              <tbody>
                {v.allocs.map(({ a, p }) => <Tr key={a.id} href={p ? `/payments/${p.id}` : undefined}><Td className="font-medium">{p?.receiptNo ?? "Credit"}</Td><Td>{fmtDate(p?.transactionDate ?? a.createdAt.slice(0, 10))}</Td><Td>{lines.find((l) => l.id === a.invoiceLineId)?.description}</Td><Td align="right"><Money kobo={a.amountKobo} /></Td><Td><StatusChip status={a.status === "active" ? "allocated" : "reversed"} /></Td></Tr>)}
                {!v.allocs.length && <Tr><Td colSpan={5} className="py-6 text-center text-muted">No payments yet.</Td></Tr>}
              </tbody>
            </Table>
          </Card>
          {canAdjust && <AdjustPanel invoiceId={id} lines={lines.filter((l) => l.netKobo - l.paidKobo > 0).map((l) => ({ id: l.id, label: l.description, open: l.netKobo - l.paidKobo }))} />}
        </div>
        <div className="space-y-4">
          <Card className="overflow-hidden">
            <div className="bg-ink p-5 text-white"><div className="text-[12.5px] text-white/65">Amount payable</div><div className="mt-1 font-display text-[30px] font-semibold num">{naira(summary.payableKobo)}</div></div>
            <dl className="space-y-2 p-5 text-[13px]">
              <Row k="Current term fees (gross)" v={inv.grossKobo} />
              <Row k="Discounts & waivers" v={-inv.discountKobo} />
              <Row k="Approved adjustments" v={inv.adjustmentKobo} />
              <Row k="Paid on this invoice" v={-inv.paidKobo} />
              <Row k="Previous arrears" v={summary.arrearsKobo} hint={v.school.settings.arrearsOnInvoice ? undefined : "Not included by school setting"} />
              <Row k="Credit available" v={-summary.creditAppliedKobo} />
              <div className="border-t border-line pt-2"><Row k="Payable now" v={summary.payableKobo} bold /></div>
            </dl>
          </Card>
          <Card className="p-5"><KV className="sm:grid-cols-1" items={[{ k: "Issued", v: fmtDate(inv.issueDate) }, { k: "Due", v: fmtDate(inv.dueDate) }, { k: "Type", v: <span className="capitalize">{inv.kind.replace("_", " ")}</span> }, { k: "Template", v: inv.snapshot?.templateName ? `${inv.snapshot.templateName} (v${inv.snapshot.templateVersion})` : "—" }, { k: "Snapshot taken", v: fmtDateTime(inv.snapshot?.generatedAt) }]} /></Card>
        </div>
      </div>
    </div>
  );
}

function Row({ k, v, bold, hint }: { k: string; v: number; bold?: boolean; hint?: string }) {
  return <div className="flex justify-between gap-3"><dt className={bold ? "font-semibold" : "text-muted"}>{k}{hint && <span className="block text-[11px] text-subtle">{hint}</span>}</dt><dd className={bold ? "font-semibold" : ""}><Money kobo={v} /></dd></div>;
}

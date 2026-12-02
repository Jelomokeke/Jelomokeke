import Link from "next/link";
import { notFound } from "next/navigation";
import { Printer } from "lucide-react";
import { requireCtx } from "@/server/auth";
import { getPaymentDetail, openLinesForHousehold } from "@/server/services/payments";
import { Card, CardHeader, KV, LinkButton, Money, PageHeader, StatusChip, Table, Td, Th, Tr, Callout } from "@/components/ui";
import { ConfirmButton } from "@/components/client";
import { reversePaymentAction, reverseAllocationAction } from "@/server/actions/finance";
import { fmtDate, fmtDateTime } from "@/lib/dates";
import { naira } from "@/lib/money";
import { AllocatePanel, RefundPanel } from "./client";

export default async function PaymentDetail({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const ctx = await requireCtx("payments.view");
  const d = getPaymentDetail(ctx.schoolId, id);
  if (!d) notFound();
  const p = d.payment;
  const unallocated = p.status === "reversed" ? 0 : p.amountKobo - p.allocatedKobo - p.refundedKobo;
  const open = unallocated > 0 && ctx.permissions.has("payments.record") ? openLinesForHousehold(ctx.schoolId, p.householdId) : [];
  return (
    <div className="mx-auto max-w-[1200px]">
      <PageHeader crumbs={[{ label: "Payments", href: "/payments" }, { label: p.receiptNo }]} title={<>{p.receiptNo} <StatusChip status={p.status} /></>}
        subtitle={<>{naira(p.amountKobo)} from <Link className="text-cobalt-700" href={`/households/${d.household.id}`}>{d.household.name}</Link> on {fmtDate(p.transactionDate, "long")}</>}
        actions={<>
          <LinkButton href={`/payments/${id}/receipt`}><Printer className="size-4" />Receipt</LinkButton>
          {p.status !== "reversed" && ctx.permissions.has("payments.reverse") && (
            <ConfirmButton label="Reverse payment" variant="secondary" danger title={`Reverse ${p.receiptNo}?`} confirmLabel="Reverse payment" requireReason="Why is this payment being reversed? (e.g. cheque returned, recorded twice)"
              body={<>All {d.allocations.filter((a) => a.a.status === "active").length} allocation(s) will be reversed and the invoices will show as owing again. The receipt stays on record, marked <b>reversed</b>. This can't be undone.</>}
              action={reversePaymentAction} args={[id]} />
          )}
        </>} />
      {p.status === "reversed" && <Callout tone="danger" title={`Reversed by ${p.reversedBy} on ${fmtDateTime(p.reversedAt)}`} className="mb-4">{p.reversalReason}</Callout>}
      <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_360px]">
        <div className="space-y-4">
          <Card>
            <CardHeader title="Allocations" subtitle="Where this money went, by child and invoice item" />
            <Table className="mt-3">
              <thead><tr><Th>Student</Th><Th>Invoice · item</Th><Th>Term</Th><Th align="right">Amount</Th><Th>Status</Th><Th /></tr></thead>
              <tbody>
                {d.allocations.map(({ a, line, inv, st, term }) => (
                  <Tr key={a.id}>
                    <Td><Link href={`/students/${st.id}`} className="font-medium">{st.firstName} {st.lastName}</Link></Td>
                    <Td><Link href={`/invoices/${inv.id}`} className="text-cobalt-700">{inv.number}</Link> · {line.description}</Td>
                    <Td>{term.name} {term.startDate.slice(0, 4)}</Td>
                    <Td align="right"><Money kobo={a.amountKobo} className={a.status === "reversed" ? "text-muted line-through" : "font-medium"} /></Td>
                    <Td><StatusChip status={a.status === "active" ? "allocated" : "reversed"} /></Td>
                    <Td align="right">{a.status === "active" && p.status !== "reversed" && ctx.permissions.has("payments.reverse") && (
                      <ConfirmButton size="sm" variant="ghost" label="Un-allocate" title="Change a posted allocation" confirmLabel="Un-allocate" requireReason
                        body={<>{naira(a.amountKobo)} returns to this receipt's unallocated credit so it can be re-allocated. The change is recorded in the audit log.</>}
                        action={reverseAllocationAction} args={[a.id]} />
                    )}</Td>
                  </Tr>
                ))}
                {!d.allocations.length && <Tr><Td colSpan={6} className="py-8 text-center text-muted">Not yet allocated.</Td></Tr>}
              </tbody>
            </Table>
          </Card>
          {unallocated > 0 && ctx.permissions.has("payments.record") && <AllocatePanel paymentId={id} available={unallocated} lines={open} />}
          {d.refunds.length > 0 && (
            <Card className="p-5"><div className="mb-2 font-semibold">Refunds</div>{d.refunds.map((r) => <div key={r.id} className="flex justify-between text-[13px]"><span>{fmtDate(r.createdAt.slice(0, 10))} · {r.method} · {r.reason}</span><Money kobo={r.amountKobo} /></div>)}</Card>
          )}
        </div>
        <div className="space-y-4">
          <Card className="p-5">
            <KV className="sm:grid-cols-1" items={[
              { k: "Amount", v: <span className="num">{naira(p.amountKobo)}</span> }, { k: "Allocated", v: <span className="num">{naira(p.allocatedKobo)}</span> },
              { k: "Unallocated credit", v: <span className="num">{naira(unallocated)}</span> }, { k: "Method", v: <span className="capitalize">{p.method.replace("_", " ")}</span> },
              { k: "Reference", v: p.reference ?? "—" }, { k: "Payer", v: p.payerName ?? "—" },
              { k: "Received by", v: `${p.receivedByName} · ${fmtDateTime(p.receivedAt)}` }, { k: "Source", v: <span className="capitalize">{p.source.replace("_", " ")}</span> },
              ...(p.notes ? [{ k: "Note", v: p.notes }] : []),
            ]} />
          </Card>
          {unallocated > 0 && ctx.permissions.has("payments.refund") && <RefundPanel paymentId={id} available={unallocated} />}
          <Card>
            <CardHeader title="Receipt activity" subtitle="Reprints keep the same receipt number" />
            <ul className="space-y-2 p-5 text-[13px]">{d.events.map((e) => <li key={e.id} className="flex justify-between"><span className="capitalize">{e.type.replace("_", " ")} · {e.actorName}</span><span className="text-muted">{fmtDateTime(e.createdAt)}</span></li>)}</ul>
          </Card>
        </div>
      </div>
    </div>
  );
}

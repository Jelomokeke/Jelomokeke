import Link from "next/link";
import { notFound } from "next/navigation";
import { HandCoins, Plus, MessageCircle } from "lucide-react";
import { requireCtx } from "@/server/auth";
import { getHouseholdAccount } from "@/server/services/students";
import { Card, CardHeader, Chip, LinkButton, Money, PageHeader, StatusChip, Table, Td, Th, Tr, Avatar } from "@/components/ui";
import { displayPhone, hashColor } from "@/lib/utils";
import { fmtDate, fmtDateTime } from "@/lib/dates";
import { naira } from "@/lib/money";

export default async function Household({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const ctx = await requireCtx("students.view");
  const a = getHouseholdAccount(ctx, id);
  if (!a) notFound();
  const finance = ctx.permissions.has("fees.view");
  return (
    <div className="mx-auto max-w-[1300px]">
      <PageHeader crumbs={[{ label: "Households", href: "/households" }, { label: a.household.name }]} title={a.household.name}
        subtitle={<>Payment reference <code className="rounded bg-line-2 px-1.5 text-ink">{a.household.code}</code>{a.household.address ? ` · ${a.household.address}` : ""}</>}
        actions={<>
          {ctx.permissions.has("students.manage") && <LinkButton href={`/students/new?household=${id}`}><Plus className="size-4" />Add sibling</LinkButton>}
          {ctx.permissions.has("comms.send") && <LinkButton href={`/communications/reminders?household=${id}`}><MessageCircle className="size-4" />Send reminder</LinkButton>}
          {ctx.permissions.has("payments.record") && <LinkButton href={`/payments/new?household=${id}`} variant="primary"><HandCoins className="size-4" />Record payment</LinkButton>}
        </>} />
      {finance && (
        <div className="mb-4 grid gap-4 sm:grid-cols-3">
          <div className="rounded-[var(--radius-card)] bg-ink p-5 text-white"><div className="text-[13px] text-white/70">Outstanding (all children)</div><div className="mt-3 font-display text-[30px] font-semibold num">{naira(a.outstandingKobo)}</div></div>
          <div className="card p-5"><div className="text-[13px] text-muted">Unallocated credit</div><div className="mt-3 font-display text-[26px] font-semibold num">{naira(a.unallocatedKobo)}</div><div className="mt-1 text-[12px] text-muted">Overpayments waiting to be applied</div></div>
          <div className="card p-5"><div className="text-[13px] text-muted">Net position</div><div className="mt-3 font-display text-[26px] font-semibold num">{naira(a.netPositionKobo)}</div><div className="mt-1 text-[12px] text-muted">Outstanding minus credit</div></div>
        </div>
      )}
      <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_360px]">
        <div className="space-y-4">
          <Card>
            <CardHeader title="Children" />
            <ul className="grid gap-3 p-5 sm:grid-cols-2">
              {a.students.map((s) => (
                <li key={s.id}><Link href={`/students/${s.id}`} className="flex items-center gap-3 rounded-2xl bg-line-2/60 p-3 hover:bg-line-2">
                  <Avatar name={`${s.firstName} ${s.lastName}`} color={hashColor(s.id)} />
                  <div className="min-w-0 flex-1"><div className="font-medium">{s.firstName} {s.lastName}</div><div className="text-[12px] text-muted">{s.admissionNo} · {s.className}</div></div>
                  <div className="text-right">{finance && <Money kobo={s.balanceKobo} className="font-semibold" />}<div><StatusChip status={s.status} /></div></div>
                </Link></li>
              ))}
            </ul>
          </Card>
          {finance && (
            <Card>
              <CardHeader title="Invoices" subtitle="Student-level allocation trail is preserved even when one transfer covers several children" />
              <Table className="mt-3">
                <thead><tr><Th>Invoice</Th><Th>Child</Th><Th>Term</Th><Th align="right">Total</Th><Th align="right">Balance</Th><Th>Status</Th></tr></thead>
                <tbody>
                  {a.invoices.map(({ inv, term }) => (
                    <Tr key={inv.id} href={`/invoices/${inv.id}`}>
                      <Td className="font-medium">{inv.number}</Td><Td>{a.students.find((s) => s.id === inv.studentId)?.firstName}</Td><Td>{term.name} {term.startDate.slice(0, 4)}</Td>
                      <Td align="right"><Money kobo={inv.totalKobo} /></Td><Td align="right"><Money kobo={inv.balanceKobo} className="font-semibold" /></Td><Td><StatusChip status={inv.status} /></Td>
                    </Tr>
                  ))}
                </tbody>
              </Table>
            </Card>
          )}
          {ctx.permissions.has("payments.view") && (
            <Card>
              <CardHeader title="Payments" />
              <Table className="mt-3">
                <thead><tr><Th>Receipt</Th><Th>Date</Th><Th>Method</Th><Th align="right">Amount</Th><Th align="right">Unallocated</Th><Th>Status</Th></tr></thead>
                <tbody>
                  {a.payments.map((p) => (
                    <Tr key={p.id} href={`/payments/${p.id}`}>
                      <Td className="font-medium">{p.receiptNo}</Td><Td>{fmtDate(p.transactionDate)}</Td><Td className="capitalize">{p.method.replace("_", " ")}</Td>
                      <Td align="right"><Money kobo={p.amountKobo} /></Td><Td align="right">{p.status !== "reversed" && p.amountKobo - p.allocatedKobo - p.refundedKobo > 0 ? <Money kobo={p.amountKobo - p.allocatedKobo - p.refundedKobo} /> : "—"}</Td><Td><StatusChip status={p.status} /></Td>
                    </Tr>
                  ))}
                </tbody>
              </Table>
            </Card>
          )}
        </div>
        <div className="space-y-4">
          <Card>
            <CardHeader title="Guardians" />
            <ul className="space-y-3 p-5">
              {a.guardians.map((g) => (
                <li key={g.id} className="rounded-2xl bg-line-2/60 p-3 text-[13px]">
                  <div className="font-medium">{g.title} {g.firstName} {g.lastName} <span className="font-normal text-muted">· {g.relationship}</span></div>
                  <div className="mt-1 text-muted">{g.phone ? displayPhone(g.phone) : "Contact restricted"}{g.email ? ` · ${g.email}` : ""}</div>
                  <div className="mt-2 flex flex-wrap gap-1">{g.isBillingContact && <Chip tone="info" icon={false}>Billing</Chip>}<Chip icon={false}>{g.preferredChannel}</Chip>{g.optOutNonEssential && <Chip tone="pending">Opted out</Chip>}</div>
                </li>
              ))}
            </ul>
          </Card>
          {a.messages.length > 0 && (
            <Card>
              <CardHeader title="Messages" subtitle="Delivery log" />
              <ul className="space-y-3 p-5">
                {a.messages.map((m) => <li key={m.id} className="text-[12.5px]"><div className="flex justify-between"><span className="font-medium capitalize">{m.purpose.replace("_", " ")} · {m.channel}</span><StatusChip status={m.status} /></div><p className="mt-1 text-muted line-clamp-3">{m.content}</p><div className="mt-0.5 text-[11px] text-subtle">{fmtDateTime(m.createdAt)}</div></li>)}
              </ul>
            </Card>
          )}
        </div>
      </div>
    </div>
  );
}

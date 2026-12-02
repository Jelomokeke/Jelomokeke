import Link from "next/link";
import { Download, HandCoins, Receipt } from "lucide-react";
import { requireCtx } from "@/server/auth";
import { listPayments } from "@/server/services/payments";
import { Card, EmptyState, LinkButton, Money, PageHeader, SegTabs, StatusChip, Table, Td, Th, Tr, inputClass } from "@/components/ui";
import { AutoSubmitSelect } from "@/components/client";
import { fmtDate } from "@/lib/dates";
import { naira } from "@/lib/money";
import { cn } from "@/lib/utils";

export const metadata = { title: "Payments" };

export default async function Payments({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const ctx = await requireCtx("payments.view");
  const sp = await searchParams;
  const rows = listPayments(ctx.schoolId, { q: sp.q, method: sp.method, status: sp.status, from: sp.from, to: sp.to });
  const valid = rows.filter((r) => r.p.status !== "reversed");
  const total = valid.reduce((a, r) => a + r.p.amountKobo, 0);
  const unalloc = valid.reduce((a, r) => a + (r.p.amountKobo - r.p.allocatedKobo - r.p.refundedKobo), 0);
  const qs = new URLSearchParams(Object.entries(sp).filter(([, v]) => v) as [string, string][]).toString();
  return (
    <div className="mx-auto max-w-[1400px]">
      <PageHeader crumbs={[{ label: "Fees & Payments" }, { label: "Payments" }]} title="Payments"
        subtitle={`${valid.length} receipts · ${naira(total, { decimals: false })} received${unalloc ? ` · ${naira(unalloc, { decimals: false })} unallocated` : ""}`}
        actions={<>
          {ctx.permissions.has("reports.export") && <LinkButton href={`/api/v1/export/payments?${qs}`} prefetch={false}><Download className="size-4" />Export</LinkButton>}
          {ctx.permissions.has("payments.record") && <LinkButton href="/payments/new" variant="primary"><HandCoins className="size-4" />Record payment</LinkButton>}
        </>} />
      <div className="mb-4"><SegTabs active={sp.status === "unallocated" ? "Unallocated (exception queue)" : sp.status === "reversed" ? "Reversed" : "All"} tabs={[{ label: "All", href: "/payments" }, { label: "Unallocated (exception queue)", href: "/payments?status=unallocated" }, { label: "Reversed", href: "/payments?status=reversed" }]} /></div>
      <Card>
        <form className="flex flex-wrap items-center gap-2 border-b border-line-2 p-4">
          {sp.status && <input type="hidden" name="status" value={sp.status} />}
          <input name="q" defaultValue={sp.q} placeholder="Receipt, bank reference, payer, family…" className={cn(inputClass, "h-9 max-w-xs rounded-full")} aria-label="Search payments" />
          <AutoSubmitSelect name="method" defaultValue={sp.method ?? ""} label="Method"><option value="">All methods</option>{["cash", "bank_transfer", "pos", "cheque", "online"].map((m) => <option key={m} value={m}>{m.replace("_", " ")}</option>)}</AutoSubmitSelect>
          <input type="date" name="from" defaultValue={sp.from} className={cn(inputClass, "h-9 !w-[150px] rounded-full")} aria-label="From date" />
          <input type="date" name="to" defaultValue={sp.to} className={cn(inputClass, "h-9 !w-[150px] rounded-full")} aria-label="To date" />
          <button className="h-9 rounded-full bg-ink px-4 text-[13px] font-medium text-white">Apply</button>
          {qs && <Link href="/payments" className="text-[13px] text-muted">Clear</Link>}
        </form>
        {rows.length === 0 ? <EmptyState icon={<Receipt className="size-5" />} title="No payments found" body="Adjust your filters or record a new payment." /> : (
          <Table>
            <thead><tr><Th>Receipt</Th><Th>Household</Th><Th className="hidden md:table-cell">Method · reference</Th><Th>Date</Th><Th align="right">Amount</Th><Th align="right" className="hidden sm:table-cell">Unallocated</Th><Th>Status</Th><Th className="hidden lg:table-cell">Received by</Th></tr></thead>
            <tbody>
              {rows.map(({ p, household, householdCode }) => {
                const un = p.status === "reversed" ? 0 : p.amountKobo - p.allocatedKobo - p.refundedKobo;
                return (
                  <Tr key={p.id} href={`/payments/${p.id}`}>
                    <Td className="whitespace-nowrap font-medium">{p.receiptNo}</Td>
                    <Td>{household}<div className="text-[11.5px] text-muted">{householdCode}</div></Td>
                    <Td className="hidden md:table-cell"><span className="capitalize">{p.method.replace("_", " ")}</span><div className="max-w-[200px] truncate text-[11.5px] text-muted">{p.reference ?? "—"}</div></Td>
                    <Td className="whitespace-nowrap">{fmtDate(p.transactionDate)}</Td>
                    <Td align="right"><Money kobo={p.amountKobo} className={cn("font-semibold", p.status === "reversed" && "text-muted line-through")} /></Td>
                    <Td align="right" className="hidden sm:table-cell">{un > 0 ? <Money kobo={un} className="text-cobalt-700" /> : <span className="text-subtle">—</span>}</Td>
                    <Td><StatusChip status={p.status} /></Td>
                    <Td className="hidden text-muted lg:table-cell">{p.receivedByName}</Td>
                  </Tr>
                );
              })}
            </tbody>
          </Table>
        )}
      </Card>
    </div>
  );
}

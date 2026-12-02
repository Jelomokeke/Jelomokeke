import Link from "next/link";
import { Download, Paperclip } from "lucide-react";
import { requireCtx } from "@/server/auth";
import { listExpenseCategories, listExpenses } from "@/server/services/expenses";
import { getSchool } from "@/server/services/core";
import { Card, LinkButton, Money, PageHeader, SegTabs, StatusChip, Table, Td, Th, Tr, inputClass, Stat } from "@/components/ui";
import { AutoSubmitSelect, ConfirmButton } from "@/components/client";
import { decideExpenseAction } from "@/server/actions/ops";
import { fmtDate } from "@/lib/dates";
import { naira, nairaCompact } from "@/lib/money";
import { cn } from "@/lib/utils";
import { NewExpense } from "./client";

export const metadata = { title: "Expenses" };

export default async function Expenses({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const ctx = await requireCtx("expenses.view");
  const sp = await searchParams;
  const rows = listExpenses(ctx, { status: sp.status, categoryId: sp.categoryId, q: sp.q, from: sp.from, to: sp.to });
  const all = listExpenses(ctx, {});
  const cats = listExpenseCategories(ctx.schoolId);
  const school = getSchool(ctx.schoolId);
  const sum = (s: string[]) => all.filter((r) => s.includes(r.e.status)).reduce((a, r) => a + r.e.amountKobo, 0);
  const canApprove = ctx.permissions.has("expenses.approve");
  const tabs = [["All", ""], ["Awaiting approval", "submitted"], ["Approved · unpaid", "approved"], ["Paid", "paid"], ["Rejected", "rejected"], ["Drafts", "draft"]] as const;
  const qs = new URLSearchParams(Object.entries(sp).filter(([, v]) => v) as [string, string][]).toString();
  return (
    <div className="mx-auto max-w-[1400px]">
      <PageHeader crumbs={[{ label: "Operations" }, { label: "Expenses" }]} title="Expenses" subtitle={`Expenses above ${naira(school.settings.expenseApprovalThresholdKobo, { decimals: false })} need approval${school.settings.makerChecker ? " by someone other than the person who recorded them" : ""}. Nothing is deleted — reversals keep the history.`}
        actions={<>{ctx.permissions.has("reports.export") && <LinkButton href={`/api/v1/export/expenses?${qs}`} prefetch={false}><Download className="size-4" />Export</LinkButton>}{ctx.permissions.has("expenses.create") && <NewExpense categories={cats.map((c) => ({ id: c.id, name: c.name }))} />}</>} />
      <div className="mb-4 grid gap-4 sm:grid-cols-3">
        <Stat label="Awaiting approval" value={nairaCompact(sum(["submitted"]))} sub={`${all.filter((r) => r.e.status === "submitted").length} claim(s)`} tone={sum(["submitted"]) ? "lime" : "neutral"} href="/expenses?status=submitted" />
        <Stat label="Approved, not yet paid" value={nairaCompact(sum(["approved"]))} sub="Committed spend" href="/expenses?status=approved" />
        <Stat label="Paid (all time)" value={nairaCompact(sum(["paid"]))} sub="Cash out" />
      </div>
      <div className="mb-4"><SegTabs active={tabs.find(([, v]) => v === (sp.status ?? ""))?.[0] ?? "All"} tabs={tabs.map(([l, v]) => ({ label: l, href: `/expenses${v ? `?status=${v}` : ""}`, count: v ? all.filter((r) => r.e.status === v).length : all.length }))} /></div>
      <Card>
        <form className="flex flex-wrap items-center gap-2 border-b border-line-2 p-4">
          {sp.status && <input type="hidden" name="status" value={sp.status} />}
          <input name="q" defaultValue={sp.q} placeholder="Payee, description or number…" className={cn(inputClass, "h-9 max-w-xs rounded-full")} />
          <AutoSubmitSelect name="categoryId" defaultValue={sp.categoryId ?? ""} label="Category"><option value="">All categories</option>{cats.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</AutoSubmitSelect>
          <input type="date" name="from" defaultValue={sp.from} className={cn(inputClass, "h-9 !w-[150px] rounded-full")} aria-label="From" />
          <input type="date" name="to" defaultValue={sp.to} className={cn(inputClass, "h-9 !w-[150px] rounded-full")} aria-label="To" />
          <button className="h-9 rounded-full bg-ink px-4 text-[13px] font-medium text-white">Apply</button>
        </form>
        <Table>
          <thead><tr><Th>Number</Th><Th>Date</Th><Th>Payee · description</Th><Th className="hidden md:table-cell">Category</Th><Th align="right">Amount</Th><Th>Status</Th><Th className="hidden lg:table-cell">Recorded / approved</Th><Th /></tr></thead>
          <tbody>
            {rows.map(({ e, category }) => (
              <Tr key={e.id}>
                <Td className="whitespace-nowrap font-medium">{e.number}{e.attachmentPath && <Link href={`/api/v1/files/expense/${e.id}`} prefetch={false} className="ml-1.5 inline-flex text-muted hover:text-ink" aria-label="Attachment"><Paperclip className="size-3.5" /></Link>}</Td>
                <Td className="whitespace-nowrap">{fmtDate(e.date)}</Td>
                <Td><div className="font-medium">{e.payee}</div><div className="max-w-[340px] truncate text-[12px] text-muted">{e.description}{e.splits ? ` · split ${e.splits.length} ways` : ""}</div>{e.rejectionReason && <div className="text-[12px] text-owing-ink">Rejected: {e.rejectionReason}</div>}</Td>
                <Td className="hidden md:table-cell">{category}</Td>
                <Td align="right"><Money kobo={e.amountKobo} className={cn("font-semibold", e.status === "reversed" && "text-muted line-through")} /></Td>
                <Td><StatusChip status={e.status} /></Td>
                <Td className="hidden text-[12px] text-muted lg:table-cell">{e.recordedByName}{e.approvedByName ? <><br />✓ {e.approvedByName}</> : ""}</Td>
                <Td align="right">
                  <div className="flex justify-end gap-1.5">
                    {e.status === "draft" && ctx.permissions.has("expenses.create") && <ConfirmButton size="sm" label="Submit" title="Submit expense" body="It will be auto-approved if below the threshold, otherwise sent for approval." action={decideExpenseAction} args={[e.id, "submit"]} />}
                    {canApprove && e.status === "submitted" && <>
                      <ConfirmButton size="sm" label="Reject" title={`Reject ${e.number}`} requireReason body="The recorder will see the reason." action={decideExpenseAction} args={[e.id, "reject"]} />
                      <ConfirmButton size="sm" variant="primary" label="Approve" title={`Approve ${e.number}?`} body={<>{naira(e.amountKobo)} to {e.payee}. Approval is recorded with your name.</>} action={decideExpenseAction} args={[e.id, "approve"]} />
                    </>}
                    {canApprove && e.status === "approved" && <ConfirmButton size="sm" variant="dark" label="Mark paid" title="Mark as paid" requireReason="Payment reference (bank transfer, cheque no.)" body="Records the disbursement date and reference." action={decideExpenseAction} args={[e.id, "pay"]} />}
                    {canApprove && e.status === "paid" && <ConfirmButton size="sm" variant="ghost" label="Reverse" danger title="Reverse expense" requireReason body="The expense remains on record, marked reversed, and stops counting toward budgets." action={decideExpenseAction} args={[e.id, "reverse"]} />}
                  </div>
                </Td>
              </Tr>
            ))}
          </tbody>
        </Table>
      </Card>
    </div>
  );
}

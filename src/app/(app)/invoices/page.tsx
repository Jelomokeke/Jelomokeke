import Link from "next/link";
import { and, desc, eq } from "drizzle-orm";
import { Download, FileText, Plus } from "lucide-react";
import { requireCtx } from "@/server/auth";
import { db, schema } from "@/server/db";
import { getActiveTerm, listClasses, listTerms } from "@/server/services/academic";
import { Card, EmptyState, LinkButton, Money, PageHeader, StatusChip, Table, Td, Th, Tr, inputClass, Stat } from "@/components/ui";
import { AutoSubmitSelect } from "@/components/client";
import { fmtDate } from "@/lib/dates";
import { nairaCompact } from "@/lib/money";
import { cn } from "@/lib/utils";

export const metadata = { title: "Invoices" };

export default async function Invoices({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const ctx = await requireCtx("fees.view");
  const sp = await searchParams;
  const terms = listTerms(ctx.schoolId);
  const termId = sp.term ?? getActiveTerm(ctx.schoolId)?.id ?? "";
  const classes = listClasses(ctx.schoolId);
  const conds = [eq(schema.invoices.schoolId, ctx.schoolId), eq(schema.invoices.termId, termId)];
  if (sp.status) conds.push(eq(schema.invoices.status, sp.status as never));
  if (sp.kind) conds.push(eq(schema.invoices.kind, sp.kind as never));
  let rows = db.select({ inv: schema.invoices, st: schema.students }).from(schema.invoices).innerJoin(schema.students, eq(schema.students.id, schema.invoices.studentId))
    .where(and(...conds)).orderBy(desc(schema.invoices.number)).all();
  if (sp.classId) rows = rows.filter((r) => r.st.classId === sp.classId);
  if (sp.q) { const q = sp.q.toLowerCase(); rows = rows.filter((r) => `${r.st.firstName} ${r.st.lastName} ${r.inv.number ?? ""} ${r.st.admissionNo}`.toLowerCase().includes(q)); }
  const cmap = new Map(classes.map((c) => [c.id, c.name]));
  const posted = rows.filter((r) => !["draft", "cancelled"].includes(r.inv.status));
  const sum = (f: (r: (typeof rows)[number]) => number) => posted.reduce((a, r) => a + f(r), 0);
  const drafts = rows.filter((r) => r.inv.status === "draft").length;
  const qs = new URLSearchParams({ ...Object.fromEntries(Object.entries(sp).filter(([, v]) => v) as [string, string][]), term: termId }).toString();
  return (
    <div className="mx-auto max-w-[1400px]">
      <PageHeader crumbs={[{ label: "Fees & Payments" }, { label: "Invoices" }]} title="Invoices" subtitle="Published invoices are immutable snapshots. Corrections are made with debit and credit notes."
        actions={<>
          {ctx.permissions.has("reports.export") && <LinkButton href={`/api/v1/export/invoices?${qs}`} prefetch={false}><Download className="size-4" />Export</LinkButton>}
          {ctx.permissions.has("invoices.publish") && <LinkButton href={`/invoices/generate?term=${termId}`} variant="primary"><Plus className="size-4" />Generate term invoices</LinkButton>}
        </>} />
      <div className="mb-4 grid gap-4 sm:grid-cols-4">
        <Stat label="Gross assessed" value={nairaCompact(sum((r) => r.inv.grossKobo))} sub="Before discounts" />
        <Stat label="Discounts" value={nairaCompact(sum((r) => r.inv.discountKobo))} sub="Sibling, staff, scholarships" />
        <Stat label="Net collectible" value={nairaCompact(sum((r) => r.inv.totalKobo))} sub={`${posted.length} published invoices`} tone="cobalt" />
        <Stat label="Outstanding" value={nairaCompact(sum((r) => Math.max(0, r.inv.balanceKobo)))} sub={drafts ? `${drafts} drafts not yet published` : "On published invoices"} />
      </div>
      <Card>
        <form className="flex flex-wrap items-center gap-2 border-b border-line-2 p-4">
          <AutoSubmitSelect name="term" defaultValue={termId} label="Term">{terms.map((t) => <option key={t.id} value={t.id}>{t.label}</option>)}</AutoSubmitSelect>
          <AutoSubmitSelect name="classId" defaultValue={sp.classId ?? ""} label="Class"><option value="">All classes</option>{classes.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</AutoSubmitSelect>
          <AutoSubmitSelect name="status" defaultValue={sp.status ?? ""} label="Status"><option value="">All statuses</option>{["draft", "issued", "part_paid", "paid", "overdue", "disputed", "cancelled"].map((s) => <option key={s} value={s}>{s.replace("_", " ")}</option>)}</AutoSubmitSelect>
          <AutoSubmitSelect name="kind" defaultValue={sp.kind ?? ""} label="Type"><option value="">All types</option><option value="term">Term fees</option><option value="ad_hoc">One-off</option><option value="opening_balance">Opening balance</option></AutoSubmitSelect>
          <input name="q" defaultValue={sp.q} placeholder="Student or invoice no." className={cn(inputClass, "h-9 max-w-[220px] rounded-full")} />
          <button className="h-9 rounded-full bg-ink px-4 text-[13px] font-medium text-white">Apply</button>
        </form>
        {rows.length === 0 ? <EmptyState icon={<FileText className="size-5" />} title="No invoices for this term yet" body="Generate draft invoices from your fee templates, review them, then publish." action={ctx.permissions.has("invoices.publish") ? <LinkButton href={`/invoices/generate?term=${termId}`} variant="primary">Generate invoices</LinkButton> : undefined} /> : (
          <Table>
            <thead><tr><Th>Invoice</Th><Th>Student</Th><Th className="hidden md:table-cell">Class</Th><Th className="hidden lg:table-cell">Due</Th><Th align="right" className="hidden sm:table-cell">Total</Th><Th align="right" className="hidden md:table-cell">Paid</Th><Th align="right">Balance</Th><Th>Status</Th></tr></thead>
            <tbody>
              {rows.slice(0, 500).map(({ inv, st }) => (
                <Tr key={inv.id} href={`/invoices/${inv.id}`}>
                  <Td className="whitespace-nowrap font-medium">{inv.number ?? "Draft"}<div className="text-[11px] font-normal capitalize text-muted">{inv.kind.replace("_", " ")}</div></Td>
                  <Td><Link href={`/students/${st.id}`}>{st.firstName} {st.lastName}</Link><div className="text-[11.5px] text-muted">{st.admissionNo}</div></Td>
                  <Td className="hidden md:table-cell">{st.classId ? cmap.get(st.classId) : "—"}</Td>
                  <Td className="hidden whitespace-nowrap lg:table-cell">{fmtDate(inv.dueDate)}</Td>
                  <Td align="right" className="hidden sm:table-cell"><Money kobo={inv.totalKobo} /></Td>
                  <Td align="right" className="hidden md:table-cell"><Money kobo={inv.paidKobo} /></Td>
                  <Td align="right"><Money kobo={inv.balanceKobo} className="font-semibold" /></Td>
                  <Td><StatusChip status={inv.status} /></Td>
                </Tr>
              ))}
            </tbody>
          </Table>
        )}
      </Card>
    </div>
  );
}

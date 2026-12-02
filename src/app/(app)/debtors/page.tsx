import Link from "next/link";
import { Download, MessageCircle } from "lucide-react";
import { requireCtx } from "@/server/auth";
import { agingReport, topDebtorHouseholds } from "@/server/services/analytics";
import { getActiveTerm, listClasses } from "@/server/services/academic";
import { Card, Chip, LinkButton, Money, PageHeader, SegTabs, Table, Td, Th, Tr, Stat } from "@/components/ui";
import { AutoSubmitSelect } from "@/components/client";
import { AGING_LABELS, fmtDate } from "@/lib/dates";
import { nairaCompact } from "@/lib/money";

export const metadata = { title: "Debtors" };
const tone = { not_due: "info", d1_30: "pending", d31_60: "owing", d60_plus: "owing" } as const;

export default async function Debtors({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const ctx = await requireCtx("reports.financial");
  const sp = await searchParams;
  const view = sp.view ?? "invoices";
  const aging = agingReport(ctx.schoolId, undefined, { classId: sp.classId });
  let rows = aging.rows;
  if (sp.bucket) rows = rows.filter((r) => r.bucket === sp.bucket);
  const active = getActiveTerm(ctx.schoolId);
  if (view === "arrears") rows = rows.filter((r) => r.termLabel !== active?.label);
  const classes = listClasses(ctx.schoolId);
  const households = topDebtorHouseholds(ctx.schoolId, 500).filter((h) => !sp.classId || aging.rows.some((r) => r.householdId === h.householdId));
  const qs = new URLSearchParams(Object.entries(sp).filter(([, v]) => v) as [string, string][]).toString();
  return (
    <div className="mx-auto max-w-[1400px]">
      <PageHeader crumbs={[{ label: "Fees & Payments" }, { label: "Debtors" }]} title="Debtors & arrears aging" subtitle="Every unpaid balance, how late it is, and who to follow up. Brought-forward arrears stay on their original invoices."
        actions={<>
          {ctx.permissions.has("reports.export") && <LinkButton href={`/api/v1/export/debtors?${qs}`} prefetch={false}><Download className="size-4" />Export</LinkButton>}
          {ctx.permissions.has("comms.send") && <LinkButton href={`/communications/reminders${sp.classId ? `?classId=${sp.classId}` : ""}`} variant="primary"><MessageCircle className="size-4" />Send reminders</LinkButton>}
        </>} />
      <div className="mb-4 grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        {aging.buckets.map((b) => (
          <Link key={b.bucket} href={`/debtors?${new URLSearchParams({ ...(sp.classId ? { classId: sp.classId } : {}), bucket: b.bucket })}`}>
            <Stat label={AGING_LABELS[b.bucket]} value={nairaCompact(b.kobo)} sub={`${b.count} invoice(s)`} tone={sp.bucket === b.bucket ? "dark" : "neutral"} />
          </Link>
        ))}
      </div>
      <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
        <SegTabs active={view === "households" ? "By household" : view === "arrears" ? "Arrears b/f" : "By invoice"} tabs={[{ label: "By invoice", href: `/debtors?${new URLSearchParams({ ...sp, view: "invoices" } as Record<string, string>)}` }, { label: "Arrears b/f", href: `/debtors?${new URLSearchParams({ ...sp, view: "arrears" } as Record<string, string>)}` }, { label: "By household", href: `/debtors?${new URLSearchParams({ ...sp, view: "households" } as Record<string, string>)}` }]} />
        <form className="flex gap-2">
          <input type="hidden" name="view" value={view} />
          <AutoSubmitSelect name="classId" defaultValue={sp.classId ?? ""} label="Class"><option value="">All classes</option>{classes.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</AutoSubmitSelect>
          <AutoSubmitSelect name="bucket" defaultValue={sp.bucket ?? ""} label="Aging"><option value="">All aging</option>{Object.entries(AGING_LABELS).map(([k, l]) => <option key={k} value={k}>{l}</option>)}</AutoSubmitSelect>
        </form>
      </div>
      <Card>
        {view === "households" ? (
          <Table>
            <thead><tr><Th>Household</Th><Th>Children owing</Th><Th align="right">Oldest</Th><Th align="right">Owing</Th></tr></thead>
            <tbody>{households.map((h) => <Tr key={h.householdId} href={`/households/${h.householdId}`}><Td className="font-medium">{h.household}</Td><Td>{h.students.join(", ")}</Td><Td align="right">{h.oldestDays}d</Td><Td align="right"><Money kobo={h.kobo} className="font-semibold" /></Td></Tr>)}</tbody>
          </Table>
        ) : (
          <Table>
            <thead><tr><Th>Student</Th><Th className="hidden md:table-cell">Household</Th><Th>Class</Th><Th className="hidden lg:table-cell">Invoice · term</Th><Th>Due</Th><Th>Aging</Th><Th align="right">Balance</Th></tr></thead>
            <tbody>
              {rows.map((r) => (
                <Tr key={r.invoiceId} href={`/students/${r.studentId}`}>
                  <Td><span className="font-medium">{r.name}</span><div className="text-[11.5px] text-muted">{r.admissionNo}</div></Td>
                  <Td className="hidden md:table-cell"><Link href={`/households/${r.householdId}`}>{r.household}</Link></Td>
                  <Td>{r.className}</Td>
                  <Td className="hidden lg:table-cell"><Link href={`/invoices/${r.invoiceId}`} className="text-cobalt-700">{r.invoiceNumber}</Link><div className="text-[11.5px] text-muted">{r.termLabel}</div></Td>
                  <Td className="whitespace-nowrap">{fmtDate(r.dueDate)}</Td>
                  <Td><Chip tone={tone[r.bucket]}>{r.daysLate ? `${r.daysLate} days` : "Not due"}</Chip></Td>
                  <Td align="right"><Money kobo={r.balanceKobo} className="font-semibold" /></Td>
                </Tr>
              ))}
            </tbody>
          </Table>
        )}
      </Card>
    </div>
  );
}

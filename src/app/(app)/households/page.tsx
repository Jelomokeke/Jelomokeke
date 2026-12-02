import Link from "next/link";
import { requireCtx } from "@/server/auth";
import { listHouseholds } from "@/server/services/students";
import { Card, Money, PageHeader, Table, Td, Th, Tr, inputClass, Chip } from "@/components/ui";
import { displayPhone, cn } from "@/lib/utils";

export const metadata = { title: "Households" };

export default async function Households({ searchParams }: { searchParams: Promise<{ q?: string; owing?: string }> }) {
  const ctx = await requireCtx("students.manage");
  const sp = await searchParams;
  let rows = listHouseholds(ctx, sp.q);
  if (sp.owing) rows = rows.filter((r) => r.balanceKobo > 0);
  rows.sort((a, b) => b.balanceKobo - a.balanceKobo || a.name.localeCompare(b.name));
  return (
    <div className="mx-auto max-w-[1300px]">
      <PageHeader crumbs={[{ label: "Students & Families" }, { label: "Households" }]} title="Households" subtitle="One billing relationship per family. A single transfer can be split across siblings and invoice items." />
      <Card>
        <form className="flex flex-wrap items-center gap-2 border-b border-line-2 p-4">
          <input name="q" defaultValue={sp.q} placeholder="Search family name or code…" className={cn(inputClass, "h-9 max-w-xs rounded-full")} aria-label="Search households" />
          <label className="flex items-center gap-2 text-[13px] text-muted"><input type="checkbox" name="owing" value="1" defaultChecked={!!sp.owing} />Owing only</label>
          <button className="h-9 rounded-full bg-ink px-4 text-[13px] font-medium text-white">Apply</button>
        </form>
        <Table>
          <thead><tr><Th>Household</Th><Th>Children</Th><Th className="hidden md:table-cell">Billing contact</Th><Th align="right">Outstanding</Th></tr></thead>
          <tbody>
            {rows.map((h) => (
              <Tr key={h.id} href={`/households/${h.id}`}>
                <Td><Link href={`/households/${h.id}`} className="font-medium">{h.name}</Link><div className="text-[12px] text-muted">{h.code}</div></Td>
                <Td><div className="flex flex-wrap gap-1">{h.students.map((s) => <Chip key={s.id} icon={false} tone={s.status === "active" ? "neutral" : "info"}>{s.firstName}{s.status !== "active" ? ` (${s.status})` : ""}</Chip>)}</div></Td>
                <Td className="hidden md:table-cell">{h.billingContact ? <>{h.billingContact.firstName} {h.billingContact.lastName}<div className="text-[12px] text-muted">{ctx.permissions.has("students.view_contacts") ? displayPhone(h.billingContact.phone) : "Restricted"}</div></> : "—"}</Td>
                <Td align="right"><Money kobo={h.balanceKobo} className={h.balanceKobo > 0 ? "font-semibold" : "text-muted"} /></Td>
              </Tr>
            ))}
          </tbody>
        </Table>
      </Card>
    </div>
  );
}

import { Download } from "lucide-react";
import { requireCtx } from "@/server/auth";
import { listAudit } from "@/server/services/admin";
import { Card, LinkButton, PageHeader, Table, Td, Th, Tr, inputClass, Chip } from "@/components/ui";
import { AutoSubmitSelect } from "@/components/client";
import { fmtDateTime } from "@/lib/dates";
import { cn } from "@/lib/utils";

export const metadata = { title: "Audit log" };
const ENTITIES = ["payment", "invoice", "student", "expense", "payroll_run", "rollover", "membership", "user", "fee_template", "student_discount", "import_batch", "report", "school", "budget", "staff"];

export default async function Audit({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const ctx = await requireCtx("audit.view");
  const sp = await searchParams;
  const rows = listAudit(ctx, { q: sp.q, entityType: sp.entityType, from: sp.from, to: sp.to });
  const qs = new URLSearchParams(Object.entries(sp).filter(([, v]) => v) as [string, string][]).toString();
  return (
    <div className="mx-auto max-w-[1400px]">
      <PageHeader crumbs={[{ label: "Insight & admin" }, { label: "Audit log" }]} title="Audit log" subtitle="Immutable record of financial, administrative and permission-sensitive actions — who, what, when and before/after."
        actions={ctx.permissions.has("reports.export") ? <LinkButton href={`/api/v1/export/audit?${qs}`} prefetch={false}><Download className="size-4" />Export</LinkButton> : undefined} />
      <Card>
        <form className="flex flex-wrap items-center gap-2 border-b border-line-2 p-4">
          <input name="q" defaultValue={sp.q} placeholder="Search actions and summaries…" className={cn(inputClass, "h-9 max-w-xs rounded-full")} />
          <AutoSubmitSelect name="entityType" defaultValue={sp.entityType ?? ""} label="Entity"><option value="">All entities</option>{ENTITIES.map((e) => <option key={e} value={e}>{e.replace("_", " ")}</option>)}</AutoSubmitSelect>
          <input type="date" name="from" defaultValue={sp.from} className={cn(inputClass, "h-9 !w-[150px] rounded-full")} aria-label="From" />
          <input type="date" name="to" defaultValue={sp.to} className={cn(inputClass, "h-9 !w-[150px] rounded-full")} aria-label="To" />
          <button className="h-9 rounded-full bg-ink px-4 text-[13px] font-medium text-white">Apply</button>
        </form>
        <Table>
          <thead><tr><Th>When</Th><Th>Actor</Th><Th>Action</Th><Th>Summary</Th><Th className="hidden lg:table-cell">Detail</Th></tr></thead>
          <tbody>{rows.map((a) => (
            <Tr key={a.id}>
              <Td className="whitespace-nowrap text-muted">{fmtDateTime(a.createdAt)}</Td>
              <Td className="whitespace-nowrap">{a.actorName}</Td>
              <Td><Chip icon={false} tone={/revers|cancel|reject|rolled_back|failed|refund/.test(a.action) ? "owing" : /approv|publish|disburs/.test(a.action) ? "paid" : "neutral"}>{a.action}</Chip></Td>
              <Td>{a.summary}</Td>
              <Td className="hidden lg:table-cell">{(a.before || a.after) ? <details className="text-[11.5px]"><summary className="cursor-pointer text-cobalt-700">Before / after</summary><pre className="mt-1 max-h-48 max-w-[420px] overflow-auto rounded-lg bg-line-2 p-2">{JSON.stringify({ before: a.before, after: a.after }, null, 1)}</pre></details> : <span className="text-subtle">—</span>}</Td>
            </Tr>))}
          </tbody>
        </Table>
      </Card>
    </div>
  );
}

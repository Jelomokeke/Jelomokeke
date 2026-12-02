import Link from "next/link";
import { ArrowRight, Repeat } from "lucide-react";
import { requireCtx } from "@/server/auth";
import { getActiveTerm, listTerms, nextTerm } from "@/server/services/academic";
import { listRollovers } from "@/server/services/rollover";
import { Card, CardHeader, LinkButton, PageHeader, StatusChip, Table, Td, Th, Tr, EmptyState } from "@/components/ui";
import { fmtDateTime } from "@/lib/dates";
import { naira } from "@/lib/money";

export const metadata = { title: "Term rollover" };

export default async function Rollovers() {
  const ctx = await requireCtx("rollover.prepare");
  const terms = new Map(listTerms(ctx.schoolId).map((t) => [t.id, t]));
  const active = getActiveTerm(ctx.schoolId);
  const next = active ? nextTerm(ctx.schoolId, active.id) : null;
  const list = listRollovers(ctx.schoolId);
  const draft = list.find((r) => r.status === "draft" && r.fromTermId === active?.id);
  return (
    <div className="mx-auto max-w-[1200px]">
      <PageHeader crumbs={[{ label: "Operations" }, { label: "Term rollover" }]} title="Term rollover" subtitle="A guided, preview-first transition: pre-flight checks, promotions and exceptions, carry-forward preview, then a locked, auditable publish." />
      {active && next && (
        <div className="mb-6 overflow-hidden rounded-[28px] bg-ink p-6 text-white sm:p-8">
          <div className="flex flex-col gap-6 md:flex-row md:items-center md:justify-between">
            <div>
              <div className="text-[12px] font-semibold uppercase tracking-[0.16em] text-lime-accent">Next transition</div>
              <div className="mt-3 flex flex-wrap items-center gap-3 font-display text-[24px] font-semibold"><span>{active.label}</span><ArrowRight className="size-5 text-white/50" /><span>{next.label}</span></div>
              <p className="mt-2 max-w-xl text-[13.5px] text-white/65">{active.sessionId !== next.sessionId ? "New session: students are promoted per your promotion map, Primary 6 graduates to Alumni, and balances carry forward exactly once." : "Same session: class placements stay as they are; balances and credits are carried forward."}</p>
            </div>
            <LinkButton href={`/rollover/new?from=${active.id}&to=${next.id}`} variant="lime" size="lg">{draft ? "Continue draft" : "Start rollover"}<ArrowRight className="size-4" /></LinkButton>
          </div>
        </div>
      )}
      <Card>
        <CardHeader title="History" subtitle="Every rollover is locked once published and records who initiated and approved it" />
        {list.length === 0 ? <EmptyState icon={<Repeat className="size-5" />} title="No rollovers yet" /> : (
          <Table className="mt-3">
            <thead><tr><Th>From → to</Th><Th>Status</Th><Th align="right">Promoted</Th><Th align="right">Graduated</Th><Th align="right">Arrears carried</Th><Th>Approved</Th></tr></thead>
            <tbody>{list.map((r) => (
              <Tr key={r.id} href={r.status === "draft" ? `/rollover/new?from=${r.fromTermId}&to=${r.toTermId}` : `/rollover/${r.id}`}>
                <Td className="font-medium">{terms.get(r.fromTermId)?.label} → {terms.get(r.toTermId)?.label}</Td>
                <Td><StatusChip status={r.status} /></Td>
                <Td align="right">{r.summary?.promoted ?? "—"}</Td><Td align="right">{r.summary?.graduated ?? "—"}</Td>
                <Td align="right">{r.summary ? naira(r.summary.arrearsKobo, { decimals: false }) : "—"}</Td>
                <Td className="text-muted">{r.approvedByName ? `${r.approvedByName} · ${fmtDateTime(r.publishedAt)}` : `Started by ${r.initiatedByName}`}</Td>
              </Tr>))}</tbody>
          </Table>
        )}
      </Card>
      <p className="mt-4 text-[12.5px] text-muted">Need to adjust the promotion map or term dates first? <Link className="text-cobalt-700" href="/settings/academic">Academic setup</Link></p>
    </div>
  );
}

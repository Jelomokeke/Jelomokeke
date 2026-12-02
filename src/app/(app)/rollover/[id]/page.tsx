import Link from "next/link";
import { notFound } from "next/navigation";
import { requireCtx } from "@/server/auth";
import { getRollover } from "@/server/services/rollover";
import { Callout, Card, CardHeader, Chip, KV, Money, PageHeader, StatusChip, Table, Td, Th, Tr } from "@/components/ui";
import { ConfirmButton } from "@/components/client";
import { rollbackRolloverAction } from "@/server/actions/ops";
import { fmtDateTime } from "@/lib/dates";
import { naira } from "@/lib/money";

export default async function RolloverDetail({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const ctx = await requireCtx("rollover.prepare");
  const r = getRollover(ctx.schoolId, id);
  if (!r) notFound();
  const s = r.rollover.summary;
  return (
    <div className="mx-auto max-w-[1200px]">
      <PageHeader crumbs={[{ label: "Term rollover", href: "/rollover" }, { label: `${r.from.label} → ${r.to.label}` }]} title={<>{r.from.label} → {r.to.label} <StatusChip status={r.rollover.status} /></>}
        actions={r.rollover.status === "published" && ctx.permissions.has("rollover.publish") ? (
          <ConfirmButton label="Roll back" danger title="Roll back this rollover?" requireReason confirmLabel="Roll back"
            body="Class placements and statuses return to their pre-rollover values and the carry-forward records are marked rolled back. Only allowed if no invoices or payments have been posted in the new term." action={rollbackRolloverAction} args={[id]} />
        ) : undefined} />
      {r.rollover.status === "rolled_back" && <Callout tone="warning" title={`Rolled back ${fmtDateTime(r.rollover.rolledBackAt)}`} className="mb-4">{r.rollover.rollbackReason}</Callout>}
      <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_340px]">
        <div className="space-y-4">
          {s && (
            <div className="grid gap-3 sm:grid-cols-4">
              {[["Promoted", s.promoted], ["Repeating", s.repeated], ["Graduated", s.graduated], ["Withdrawn", s.withdrawn]].map(([l, v]) => <div key={l} className="card p-4"><div className="text-[12.5px] text-muted">{l}</div><div className="mt-1 font-display text-[24px] font-semibold num">{v}</div></div>)}
            </div>
          )}
          <Card>
            <CardHeader title="Carry-forward entries" subtitle="Each references its source invoice or credit; the unique index prevents duplicates" />
            <Table className="mt-3">
              <thead><tr><Th>Student</Th><Th>Type</Th><Th>Source</Th><Th align="right">Amount</Th><Th>Status</Th></tr></thead>
              <tbody>{r.carryForwards.map(({ cf, st }) => (
                <Tr key={cf.id} href={`/students/${st.id}`}><Td className="font-medium">{st.firstName} {st.lastName}</Td><Td><Chip tone={cf.type === "arrears" ? "owing" : "info"}>{cf.type}</Chip></Td>
                  <Td>{cf.sourceInvoiceId ? <Link className="text-cobalt-700" href={`/invoices/${cf.sourceInvoiceId}`}>Source invoice</Link> : "Household credit"}</Td><Td align="right"><Money kobo={cf.amountKobo} /></Td><Td><StatusChip status={cf.status === "active" ? "published" : "rolled_back"} /></Td></Tr>))}
              </tbody>
            </Table>
          </Card>
          {s && s.exceptions.length > 0 && (
            <Card className="p-5"><div className="mb-2 font-semibold">Exceptions flagged at publish</div><ul className="space-y-1 text-[13px]">{s.exceptions.map((e) => <li key={e.studentId}><Link className="text-cobalt-700" href={`/students/${e.studentId}`}>{e.name}</Link> — {e.issue}</li>)}</ul></Card>
          )}
        </div>
        <Card className="p-5">
          <KV className="sm:grid-cols-1" items={[
            { k: "Initiated by", v: r.rollover.initiatedByName ?? "—" }, { k: "Approved & published by", v: r.rollover.approvedByName ?? "—" },
            { k: "Published", v: fmtDateTime(r.rollover.publishedAt) }, { k: "Session change", v: r.rollover.isSessionChange ? "Yes" : "No" },
            { k: "Arrears carried", v: s ? naira(s.arrearsKobo) : "—" }, { k: "Credits carried", v: s ? naira(s.creditsKobo) : "—" },
          ]} />
        </Card>
      </div>
    </div>
  );
}

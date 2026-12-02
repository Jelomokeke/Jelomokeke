import { notFound } from "next/navigation";
import Link from "next/link";
import { Download } from "lucide-react";
import { requireCtx } from "@/server/auth";
import { getActiveTerm, getTerm } from "@/server/services/academic";
import { serviceRoster } from "@/server/services/operations";
import { Card, LinkButton, PageHeader, StatusChip, Table, Td, Th, Tr, Chip } from "@/components/ui";
import { PrintButton } from "@/components/client";
import { displayPhone } from "@/lib/utils";

export default async function Roster({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ term?: string }> }) {
  const { id } = await params;
  const sp = await searchParams;
  const ctx = await requireCtx("services.view");
  const termId = sp.term ?? getActiveTerm(ctx.schoolId)!.id;
  const r = serviceRoster(ctx, id, termId);
  if (!r) notFound();
  const term = getTerm(ctx.schoolId, termId);
  const isBus = r.service.type === "bus";
  const groups = isBus ? [...new Set(r.riders.map((x) => x.pickupPoint ?? "Unassigned"))] : ["All"];
  const active = r.riders.filter((x) => x.status === "active");
  const unpaid = active.filter((x) => x.paymentStatus && x.paymentStatus !== "paid").length;
  return (
    <div className="mx-auto max-w-[1200px]">
      <PageHeader crumbs={[{ label: "Services", href: "/services" }, { label: r.service.name }]} title={isBus ? `${r.service.name} — manifest` : `${r.service.name} — roster`}
        subtitle={`${term.label} · ${active.length} active${r.service.capacity ? ` of ${r.service.capacity}` : ""}${r.service.schedule ? ` · ${r.service.schedule}` : ""}${r.service.coordinator ? ` · ${r.service.coordinator}` : ""}`}
        actions={<>{ctx.permissions.has("reports.export") && <LinkButton href={`/api/v1/export/roster?serviceId=${id}&term=${termId}`} prefetch={false}><Download className="size-4" />Export</LinkButton>}<PrintButton /></>} />
      {unpaid > 0 && <p className="mb-3 text-[13px] text-muted">{unpaid} enrolled student(s) haven't fully paid for this service. They remain on the {isBus ? "manifest" : "roster"} — follow up through <Link className="text-cobalt-700" href="/debtors">Debtors</Link>.</p>}
      {groups.map((g) => (
        <Card key={g} className="mb-4">
          {isBus && <div className="flex items-center justify-between border-b border-line-2 px-5 py-3"><span className="font-semibold">{g}</span><span className="text-[12.5px] text-muted">{active.filter((x) => (x.pickupPoint ?? "Unassigned") === g).length} riders</span></div>}
          <Table>
            <thead><tr><Th>#</Th><Th>Student</Th><Th>Class</Th><Th className="hidden md:table-cell">Parent contact</Th><Th>Enrolment</Th>{ctx.permissions.has("fees.view") && <Th>Payment</Th>}</tr></thead>
            <tbody>
              {r.riders.filter((x) => !isBus || (x.pickupPoint ?? "Unassigned") === g).map((x, i) => (
                <Tr key={x.subscriptionId} href={`/students/${x.studentId}`}>
                  <Td className="text-muted">{i + 1}</Td>
                  <Td className="font-medium">{x.name}<div className="text-[11.5px] font-normal text-muted">{x.admissionNo}</div></Td>
                  <Td>{x.className}</Td>
                  <Td className="hidden md:table-cell">{x.contact ?? "—"}<div className="text-[11.5px] text-muted">{x.contactPhone ? displayPhone(x.contactPhone) : ""}</div></Td>
                  <Td><StatusChip status={x.status} />{x.endDate && <div className="text-[11px] text-muted">until {x.endDate}</div>}</Td>
                  {ctx.permissions.has("fees.view") && <Td>{x.paymentStatus === "not_invoiced" ? <Chip>Not invoiced</Chip> : <StatusChip status={x.paymentStatus ?? "pending"} />}</Td>}
                </Tr>
              ))}
            </tbody>
          </Table>
        </Card>
      ))}
    </div>
  );
}

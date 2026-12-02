import Link from "next/link";
import { and, eq } from "drizzle-orm";
import { requireCtx } from "@/server/auth";
import { db, schema } from "@/server/db";
import { discountRegister, listSchemes, siblingCandidates } from "@/server/services/operations";
import { getActiveTerm } from "@/server/services/academic";
import { listFeeCategories } from "@/server/services/billing";
import { Card, CardHeader, Chip, Money, PageHeader, Table, Td, Th, Tr, Stat } from "@/components/ui";
import { ConfirmButton } from "@/components/client";
import { decideDiscountAction } from "@/server/actions/finance";
import { naira, nairaCompact } from "@/lib/money";
import { SchemeEditor, SiblingAutomation } from "./client";

export const metadata = { title: "Discounts & scholarships" };

export default async function Discounts() {
  const ctx = await requireCtx("fees.view");
  const term = getActiveTerm(ctx.schoolId);
  const schemes = listSchemes(ctx);
  const cats = listFeeCategories(ctx.schoolId);
  const register = discountRegister(ctx, term?.id);
  const pending = db.select({ sd: schema.studentDiscounts, st: schema.students, sc: schema.discountSchemes }).from(schema.studentDiscounts)
    .innerJoin(schema.students, eq(schema.students.id, schema.studentDiscounts.studentId)).innerJoin(schema.discountSchemes, eq(schema.discountSchemes.id, schema.studentDiscounts.schemeId))
    .where(and(eq(schema.studentDiscounts.schoolId, ctx.schoolId), eq(schema.studentDiscounts.status, "pending"))).all();
  const sibling = schemes.find((s) => s.type === "sibling" && s.active);
  const candidates = sibling && ctx.permissions.has("discounts.manage") ? siblingCandidates(ctx, sibling.id) : [];
  const total = register.reduce((a, r) => a + r.amountKobo, 0);
  const canManage = ctx.permissions.has("discounts.manage");
  return (
    <div className="mx-auto max-w-[1300px]">
      <PageHeader crumbs={[{ label: "Fees & Payments" }, { label: "Discounts" }]} title="Discounts & scholarships" subtitle="Named schemes with eligibility, stacking and approval rules. Gross fees, discounts and net collectible are always reported separately."
        actions={canManage ? <SchemeEditor categories={cats.map((c) => ({ id: c.id, name: c.name }))} /> : undefined} />
      <div className="mb-4 grid gap-4 sm:grid-cols-3">
        <Stat tone="cobalt" label={`Discounts granted · ${term?.name ?? ""}`} value={nairaCompact(total)} sub={`${register.length} beneficiary line(s)`} />
        <Stat label="Active schemes" value={String(schemes.filter((s) => s.active).length)} sub={`${schemes.reduce((a, s) => a + s.beneficiaries, 0)} beneficiaries`} />
        <Stat label="Awaiting approval" value={String(pending.length)} sub="Discounts above threshold or by policy" />
      </div>
      {pending.length > 0 && (
        <Card className="mb-4">
          <CardHeader title="Pending approvals" />
          <Table className="mt-3"><tbody>{pending.map(({ sd, st, sc }) => (
            <Tr key={sd.id}><Td className="font-medium"><Link href={`/students/${st.id}`}>{st.firstName} {st.lastName}</Link></Td><Td>{sc.name}</Td><Td className="text-muted">{sd.reason} · requested by {sd.requestedBy}</Td>
              <Td align="right">{ctx.permissions.has("discounts.approve") && <div className="flex justify-end gap-2">
                <ConfirmButton size="sm" label="Reject" title="Reject discount" requireReason body="The requester will see it as rejected." action={decideDiscountAction} args={[sd.id, "rejected"]} />
                <ConfirmButton size="sm" variant="primary" label="Approve" title="Approve discount" body={`${sc.name} will apply to ${st.firstName}'s next invoice.`} action={decideDiscountAction} args={[sd.id, "approved"]} />
              </div>}</Td></Tr>))}</tbody></Table>
        </Card>
      )}
      <div className="grid gap-4 lg:grid-cols-2">
        {schemes.map((s) => (
          <Card key={s.id} className="p-5">
            <div className="flex items-start justify-between gap-3">
              <div><div className="flex items-center gap-2 text-[15px] font-semibold">{s.name}{!s.active && <Chip>Inactive</Chip>}</div><p className="mt-1 text-[13px] text-muted">{s.description}</p></div>
              <div className="text-right font-display text-[22px] font-semibold num">{s.valueType === "percent" ? `${s.value / 100}%` : naira(s.value, { decimals: false })}</div>
            </div>
            <div className="mt-3 flex flex-wrap gap-1.5">
              <Chip icon={false} tone="info">{s.type.replace("_", " ")}</Chip>
              <Chip icon={false}>{s.stackable ? "Stacks with others" : "Doesn't stack (best one wins)"}</Chip>
              <Chip icon={false}>Applies to: {s.categoryIds.length ? s.categoryIds.map((c) => cats.find((x) => x.id === c)?.name).join(", ") : "all discountable"}</Chip>
              {s.requiresApproval && <Chip tone="pending">Needs approval</Chip>}
              {s.maxBeneficiaries && <Chip icon={false}>Max {s.maxBeneficiaries}</Chip>}
              {s.sponsor && <Chip icon={false}>Sponsor: {s.sponsor}</Chip>}
            </div>
            <div className="mt-4 flex items-center justify-between text-[13px] text-muted"><span>{s.beneficiaries} beneficiaries{s.pending ? ` · ${s.pending} pending` : ""}</span>{canManage && <SchemeEditor categories={cats.map((c) => ({ id: c.id, name: c.name }))} scheme={{ ...s, value: s.valueType === "percent" ? String(s.value / 100) : String(s.value / 100) }} />}</div>
          </Card>
        ))}
      </div>
      {sibling && candidates.length > 0 && <SiblingAutomation schemeId={sibling.id} schemeName={sibling.name} candidates={candidates} />}
      <Card className="mt-4">
        <CardHeader title="Discount & scholarship register" subtitle={term?.label} />
        <Table className="mt-3">
          <thead><tr><Th>Beneficiary</Th><Th>Scheme</Th><Th>Invoice</Th><Th>Approved by</Th><Th align="right">Amount</Th></tr></thead>
          <tbody>{register.map((r, i) => <Tr key={i} href={`/students/${r.studentId}`}><Td className="font-medium">{r.student}</Td><Td>{r.scheme}</Td><Td>{r.invoice}</Td><Td className="text-muted">{r.approvedBy ?? "—"}</Td><Td align="right"><Money kobo={r.amountKobo} /></Td></Tr>)}</tbody>
        </Table>
      </Card>
    </div>
  );
}

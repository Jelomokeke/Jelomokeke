import Link from "next/link";
import { notFound } from "next/navigation";
import { FileText, HandCoins, HeartPulse, Phone, Mail, Users, Lock } from "lucide-react";
import { requireCtx } from "@/server/auth";
import { getStudentProfile } from "@/server/services/students";
import { studentLedger } from "@/server/services/ledger";
import { getActiveTerm, listTerms } from "@/server/services/academic";
import { listSchemes } from "@/server/services/operations";
import { db, schema } from "@/server/db";
import { eq } from "drizzle-orm";
import { Avatar, Card, CardHeader, Chip, KV, LinkButton, Money, PageHeader, StatusChip, Table, Td, Th, Tr, Callout } from "@/components/ui";
import { displayPhone, hashColor } from "@/lib/utils";
import { fmtDate, fmtDateTime } from "@/lib/dates";
import { naira } from "@/lib/money";
import { StudentActions, ServiceManager, DiscountAssigner } from "./client";

export default async function StudentPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const ctx = await requireCtx("students.view");
  const p = getStudentProfile(ctx, id);
  if (!p) notFound();
  const s = p.student;
  const name = `${s.firstName}${s.middleName ? ` ${s.middleName}` : ""} ${s.lastName}`;
  const finance = ctx.permissions.has("fees.view") ? studentLedger(ctx, id) : null;
  const term = getActiveTerm(ctx.schoolId);
  const services = ctx.permissions.has("services.manage") ? db.select().from(schema.services).where(eq(schema.services.schoolId, ctx.schoolId)).all() : [];
  const schemes = ctx.permissions.has("discounts.manage") ? listSchemes(ctx).filter((x) => x.active) : [];
  const terms = listTerms(ctx.schoolId).filter((t) => t.status !== "closed" && t.status !== "archived");
  const invoices = finance ? db.select({ inv: schema.invoices, term: schema.terms }).from(schema.invoices).innerJoin(schema.terms, eq(schema.terms.id, schema.invoices.termId)).where(eq(schema.invoices.studentId, id)).all().sort((a, b) => b.term.startDate.localeCompare(a.term.startDate)) : [];
  return (
    <div className="mx-auto max-w-[1400px]">
      <PageHeader crumbs={[{ label: "Students", href: "/students" }, { label: name }]}
        title={<span className="flex items-center gap-4"><Avatar name={name} size={52} color={hashColor(s.id)} /><span>{name}<span className="mt-1 flex flex-wrap items-center gap-2 text-[14px] font-normal text-muted"><span>{s.admissionNo}</span>·<span>{p.className}</span>·<StatusChip status={s.status} />{s.category === "staff_child" && <Chip tone="info" icon={false}>Staff child</Chip>}</span></span></span>}
        actions={<>
          {finance && <LinkButton href={`/students/${id}/statement`}><FileText className="size-4" />Fee statement</LinkButton>}
          {ctx.permissions.has("payments.record") && <LinkButton href={`/payments/new?household=${p.household.id}`} variant="primary"><HandCoins className="size-4" />Record payment</LinkButton>}
          {ctx.permissions.has("students.manage") && <StudentActions studentId={id} status={s.status} />}
        </>} />

      <div className="grid gap-4 xl:grid-cols-[360px_minmax(0,1fr)]">
        <div className="space-y-4">
          <Card className="p-5">
            <KV items={[
              { k: "Date of birth", v: fmtDate(s.dateOfBirth) }, { k: "Gender", v: <span className="capitalize">{s.gender}</span> },
              { k: "Admitted", v: fmtDate(s.admissionDate) }, { k: "Household", v: <Link className="text-cobalt-700" href={`/households/${p.household.id}`}>{p.household.name}</Link> },
              { k: "Payment reference", v: <code className="rounded bg-line-2 px-1.5">{p.household.code}</code> },
              ...(s.exitDate ? [{ k: "Exit", v: `${fmtDate(s.exitDate)} — ${s.exitReason ?? ""}` }] : []),
            ]} />
          </Card>
          <Card>
            <CardHeader title="Parents & guardians" icon={<Users className="size-4" />} />
            <ul className="space-y-3 p-5">
              {p.guardians.map((g) => (
                <li key={g.id} className="rounded-2xl bg-line-2/60 p-3">
                  <div className="flex items-center justify-between"><span className="font-medium">{g.title} {g.firstName} {g.lastName}</span><span className="text-[12px] text-muted">{g.relationship}</span></div>
                  <div className="mt-1.5 flex flex-wrap gap-x-4 gap-y-1 text-[12.5px] text-muted">
                    {g.phone ? <span className="flex items-center gap-1"><Phone className="size-3" />{displayPhone(g.phone)}</span> : <span className="flex items-center gap-1"><Lock className="size-3" />Contact restricted</span>}
                    {g.email && <span className="flex items-center gap-1"><Mail className="size-3" />{g.email}</span>}
                  </div>
                  <div className="mt-2 flex flex-wrap gap-1">
                    {g.isBillingContact && <Chip tone="info" icon={false}>Billing contact</Chip>}
                    {g.canPickup && <Chip icon={false}>Authorised pickup</Chip>}
                    {g.isEmergencyContact && <Chip icon={false}>Emergency</Chip>}
                    <Chip icon={false}>Prefers {g.preferredChannel}</Chip>
                    {g.optOutNonEssential && <Chip tone="pending">Opted out of non-essential</Chip>}
                  </div>
                </li>
              ))}
            </ul>
          </Card>
          {p.siblings.length > 0 && (
            <Card className="p-5">
              <div className="mb-2 text-[13px] font-semibold">Siblings</div>
              <ul className="space-y-2">{p.siblings.map((x) => <li key={x.id}><Link href={`/students/${x.id}`} className="flex items-center justify-between rounded-xl px-1 py-1 text-[13px] hover:bg-line-2"><span>{x.firstName} {x.lastName}</span><span className="text-muted">{x.className} · <StatusChip status={x.status} /></span></Link></li>)}</ul>
            </Card>
          )}
          <Card className="p-5">
            <div className="mb-2 flex items-center gap-2 text-[13px] font-semibold"><HeartPulse className="size-4" />Medical & welfare</div>
            {s.medicalNotes === "Restricted" ? <p className="flex items-center gap-1.5 text-[13px] text-muted"><Lock className="size-3.5" />Restricted to authorised staff.</p> : <p className="text-[13px] text-ink-2">{s.medicalNotes ?? "No notes recorded."}</p>}
          </Card>
          <Card>
            <CardHeader title="Services" subtitle="Enrolment is separate from payment status" />
            <div className="p-5 pt-3">
              <ul className="space-y-2">
                {p.services.slice(0, 8).map(({ sub, svc, term: t }) => (
                  <li key={sub.id} className="flex items-center justify-between gap-2 text-[13px]">
                    <span><span className="font-medium">{svc.name}</span><span className="block text-[11.5px] text-muted">{t.name} {t.startDate.slice(0, 4)}{sub.pickupPoint ? ` · ${sub.pickupPoint}` : ""}</span></span>
                    <span className="text-right"><Money kobo={sub.priceKobo} compact /><span className="block"><StatusChip status={sub.status} /></span></span>
                  </li>
                ))}
                {!p.services.length && <li className="text-[13px] text-muted">No services.</li>}
              </ul>
              {services.length > 0 && term && <ServiceManager studentId={id} terms={terms.map((t) => ({ id: t.id, label: t.label }))} defaultTerm={term.id} services={services.map((x) => ({ id: x.id, name: x.name, type: x.type, price: x.priceKobo, stops: x.stops }))} activeSubs={p.services.filter((x) => x.sub.status === "active").map((x) => ({ id: x.sub.id, label: `${x.svc.name} (${x.term.name})` }))} />}
            </div>
          </Card>
          <Card>
            <CardHeader title="Discounts & scholarships" />
            <div className="p-5 pt-3">
              <ul className="space-y-2">
                {p.discounts.map(({ sd, scheme }) => (
                  <li key={sd.id} className="text-[13px]"><div className="flex items-center justify-between gap-2"><span className="font-medium">{scheme.name}</span><StatusChip status={sd.status} /></div><div className="text-[11.5px] text-muted">{sd.reason}{sd.approvedBy ? ` · approved by ${sd.approvedBy}` : ""}</div></li>
                ))}
                {!p.discounts.length && <li className="text-[13px] text-muted">None.</li>}
              </ul>
              {schemes.length > 0 && <DiscountAssigner studentId={id} schemes={schemes.map((x) => ({ id: x.id, name: x.name }))} terms={terms.map((t) => ({ id: t.id, label: t.label }))} />}
            </div>
          </Card>
        </div>

        <div className="min-w-0 space-y-4">
          {finance && (
            <>
              <div className="grid gap-4 md:grid-cols-3">
                <div className="rounded-[var(--radius-card)] bg-ink p-5 text-white">
                  <div className="text-[13px] text-white/70">Balance</div>
                  <div className="mt-3 font-display text-[30px] font-semibold num">{naira(finance.closingKobo)}</div>
                  <div className="mt-1 text-[12px] text-white/60">{finance.closingKobo > 0 ? "Owing across all terms" : finance.closingKobo < 0 ? "In credit" : "Fully settled"}</div>
                </div>
                {finance.termSummaries.slice(-2).reverse().map((t) => (
                  <div key={t.termId} className="card p-5">
                    <div className="text-[12.5px] text-muted">{t.label}</div>
                    <div className="mt-2 grid grid-cols-2 gap-y-1 text-[12.5px]">
                      <span className="text-muted">Opening</span><Money kobo={t.openingKobo} className="text-right" />
                      <span className="text-muted">Charges</span><Money kobo={t.chargesKobo} className="text-right" />
                      <span className="text-muted">Discounts/credits</span><Money kobo={-t.reductionsKobo} className="text-right" />
                      <span className="text-muted">Payments</span><Money kobo={-t.paymentsKobo} className="text-right" />
                      <span className="font-semibold">Closing</span><Money kobo={t.closingKobo} className="text-right font-semibold" />
                    </div>
                  </div>
                ))}
              </div>
              <Card>
                <CardHeader title="Invoices" subtitle="Published invoices keep their original snapshot; changes appear as notes" />
                <Table className="mt-3">
                  <thead><tr><Th>Invoice</Th><Th>Term</Th><Th align="right">Total</Th><Th align="right">Paid</Th><Th align="right">Balance</Th><Th>Status</Th></tr></thead>
                  <tbody>
                    {invoices.map(({ inv, term: t }) => (
                      <Tr key={inv.id} href={`/invoices/${inv.id}`}>
                        <Td className="font-medium">{inv.number ?? "Draft"}<div className="text-[11.5px] font-normal text-muted capitalize">{inv.kind.replace("_", " ")}</div></Td>
                        <Td>{t.name} {t.startDate.slice(0, 4)}</Td>
                        <Td align="right"><Money kobo={inv.totalKobo} /></Td><Td align="right"><Money kobo={inv.paidKobo} /></Td>
                        <Td align="right"><Money kobo={inv.balanceKobo} className="font-semibold" /></Td><Td><StatusChip status={inv.status} /></Td>
                      </Tr>
                    ))}
                  </tbody>
                </Table>
              </Card>
              <Card>
                <CardHeader title="Ledger" subtitle="Every charge, discount, payment and reversal in order" />
                <Table className="mt-3 max-h-[520px]">
                  <thead><tr><Th>Date</Th><Th>Description</Th><Th>Ref</Th><Th align="right">Charges</Th><Th align="right">Credits</Th><Th align="right">Balance</Th></tr></thead>
                  <tbody>
                    {finance.entries.map((e, i) => (
                      <Tr key={i} href={e.link}>
                        <Td className="whitespace-nowrap text-muted">{fmtDate(e.date)}</Td>
                        <Td>{e.description}</Td>
                        <Td className="whitespace-nowrap text-[12px] text-muted">{e.reference}</Td>
                        <Td align="right">{e.debitKobo ? <Money kobo={e.debitKobo} /> : ""}</Td>
                        <Td align="right">{e.creditKobo ? <Money kobo={e.creditKobo} className="text-paid-ink" /> : ""}</Td>
                        <Td align="right"><Money kobo={e.balanceKobo} className="font-medium" /></Td>
                      </Tr>
                    ))}
                  </tbody>
                </Table>
              </Card>
            </>
          )}
          {!finance && <Callout tone="info">Fee information isn't available for your role.</Callout>}
          <Card>
            <CardHeader title="Timeline" subtitle="Class changes, status, billing, payments, discounts and messages" />
            <ol className="relative space-y-4 p-5 before:absolute before:bottom-6 before:left-[27px] before:top-6 before:w-px before:bg-line">
              {p.timeline.map((t) => (
                <li key={t.id} className="relative flex gap-4 pl-1">
                  <span className="relative z-[1] mt-1 size-3 shrink-0 rounded-full bg-white ring-[3px] ring-cobalt-600" />
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-baseline justify-between gap-2"><span className="text-[13.5px] font-medium">{t.title}</span><span className="text-[11.5px] text-subtle">{fmtDateTime(t.occurredAt)}</span></div>
                    {(t.detail || t.actorName) && <div className="text-[12.5px] text-muted">{t.detail}{t.actorName ? ` · ${t.actorName}` : ""}</div>}
                  </div>
                </li>
              ))}
            </ol>
          </Card>
        </div>
      </div>
    </div>
  );
}

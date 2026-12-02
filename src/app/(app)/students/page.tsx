import Link from "next/link";
import { Download, GraduationCap, Plus, Upload } from "lucide-react";
import { requireCtx } from "@/server/auth";
import { listStudents, BALANCE_LABEL } from "@/server/services/students";
import { listClasses } from "@/server/services/academic";
import { Card, Chip, EmptyState, LinkButton, Money, PageHeader, StatusChip, Table, Td, Th, Tr, Avatar, inputClass } from "@/components/ui";
import { AutoSubmitSelect } from "@/components/client";
import { cn, hashColor } from "@/lib/utils";
import { naira } from "@/lib/money";

export const metadata = { title: "Students" };

const VIEWS = [
  { label: "All active", q: "" },
  { label: "Owing", q: "balance=owing" },
  { label: "Arrears b/f", q: "balance=arrears" },
  { label: "Bus riders", q: "service=bus" },
  { label: "Not invoiced", q: "balance=not_invoiced" },
  { label: "Applicants", q: "status=applicant" },
  { label: "Alumni", q: "status=graduated" },
];

const balanceTone = { paid: "paid", part_paid: "pending", owing: "owing", credit: "info", not_invoiced: "neutral", on_hold: "pending", disputed: "pending" } as const;

export default async function StudentsPage({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const ctx = await requireCtx("students.view");
  const sp = await searchParams;
  const rows = listStudents(ctx, { q: sp.q, classId: sp.classId, status: sp.status, balance: sp.balance, service: sp.service });
  const classes = listClasses(ctx.schoolId).filter((c) => !ctx.roles.includes("teacher") || ctx.roles.length > 1 || ctx.assignedClassIds.includes(c.id));
  const showFinance = ctx.permissions.has("fees.view");
  const current = new URLSearchParams(Object.entries(sp).filter(([, v]) => v) as [string, string][]).toString();
  const activeView = VIEWS.find((v) => v.q === current)?.label ?? (current ? "" : "All active");
  const total = rows.reduce((a, r) => a + r.balanceKobo, 0);
  return (
    <div className="mx-auto max-w-[1480px]">
      <PageHeader crumbs={[{ label: "Students & Families" }, { label: "Students" }]} title="Students"
        subtitle={`${rows.length} student${rows.length === 1 ? "" : "s"}${showFinance && total ? ` · ${naira(total, { decimals: false })} outstanding in this view` : ""}`}
        actions={<>
          {ctx.permissions.has("reports.export") && <LinkButton href={`/api/v1/export/students?${current}`} prefetch={false}><Download className="size-4" />Export CSV</LinkButton>}
          {ctx.permissions.has("imports.run") && <LinkButton href="/import"><Upload className="size-4" />Import</LinkButton>}
          {ctx.permissions.has("students.manage") && <LinkButton href="/students/new" variant="primary"><Plus className="size-4" />Admit student</LinkButton>}
        </>} />
      <div className="mb-4 flex flex-wrap items-center gap-2">
        {VIEWS.map((v) => (
          <Link key={v.label} href={`/students${v.q ? `?${v.q}` : ""}`} className={cn("rounded-full px-3.5 py-1.5 text-[13px] font-medium ring-1 transition", activeView === v.label ? "bg-ink text-white ring-ink" : "bg-white text-ink-2 ring-line hover:ring-ink/30")}>{v.label}</Link>
        ))}
      </div>
      <Card>
        <form className="flex flex-wrap items-center gap-2 border-b border-line-2 p-4" action="/students">
          <input name="q" defaultValue={sp.q} placeholder="Search name, admission no., family…" className={cn(inputClass, "h-9 max-w-xs rounded-full")} aria-label="Search students" />
          <AutoSubmitSelect name="classId" defaultValue={sp.classId ?? ""} label="Class"><option value="">All classes</option>{classes.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</AutoSubmitSelect>
          <AutoSubmitSelect name="status" defaultValue={sp.status ?? ""} label="Status"><option value="">Current students</option><option value="all">All statuses</option>{["active", "applicant", "on_hold", "withdrawn", "transferred", "graduated"].map((s) => <option key={s} value={s}>{s.replace("_", " ")}</option>)}</AutoSubmitSelect>
          {showFinance && <AutoSubmitSelect name="balance" defaultValue={sp.balance ?? ""} label="Balance"><option value="">Any balance</option><option value="owing">Owing</option><option value="arrears">Has arrears b/f</option><option value="paid">Fully paid</option><option value="not_invoiced">Not invoiced</option></AutoSubmitSelect>}
          <button className="h-9 rounded-full bg-ink px-4 text-[13px] font-medium text-white">Apply</button>
          {current && <Link href="/students" className="text-[13px] text-muted hover:text-ink">Clear</Link>}
        </form>
        {rows.length === 0 ? (
          <EmptyState icon={<GraduationCap className="size-5" />} title="No students match" body="Try another filter, or admit a new student." action={ctx.permissions.has("students.manage") ? <LinkButton href="/students/new" variant="primary">Admit student</LinkButton> : undefined} />
        ) : (
          <Table>
            <thead><tr><Th>Student</Th><Th>Class</Th><Th className="hidden md:table-cell">Household</Th><Th className="hidden lg:table-cell">Services</Th>
              {showFinance && <><Th align="right" className="hidden md:table-cell">Billed this term</Th><Th align="right">Balance</Th><Th>Fee status</Th></>}
              <Th className="hidden sm:table-cell">Status</Th></tr></thead>
            <tbody>
              {rows.map((r) => (
                <Tr key={r.id} href={`/students/${r.id}`}>
                  <Td>
                    <div className="flex items-center gap-3">
                      <Avatar name={r.name} size={34} color={hashColor(r.id)} />
                      <div className="whitespace-nowrap"><Link href={`/students/${r.id}`} className="font-medium hover:text-cobalt-700">{r.name}</Link><div className="text-[12px] text-muted">{r.admissionNo}{r.category === "staff_child" && " · Staff child"}</div></div>
                    </div>
                  </Td>
                  <Td className="whitespace-nowrap">{r.className}</Td>
                  <Td className="hidden whitespace-nowrap md:table-cell"><span className="text-ink-2">{r.householdName}</span><div className="text-[12px] text-muted">{r.householdCode}</div></Td>
                  <Td className="hidden lg:table-cell"><div className="flex max-w-[220px] flex-wrap gap-1">{r.services.length ? r.services.map((s) => <Chip key={s} icon={false}>{s.split(" · ")[0]}</Chip>) : <span className="text-subtle">—</span>}</div></Td>
                  {showFinance && <>
                    <Td align="right" className="hidden md:table-cell"><Money kobo={r.termBilledKobo} /></Td>
                    <Td align="right"><Money kobo={r.balanceKobo} className={r.balanceKobo > 0 ? "font-semibold" : "text-muted"} />{r.arrearsKobo > 0 && <div className="text-[11px] text-owing-ink">incl. <Money kobo={r.arrearsKobo} compact /> b/f</div>}</Td>
                    <Td><Chip tone={balanceTone[r.balanceStatus]}>{BALANCE_LABEL[r.balanceStatus]}</Chip></Td>
                  </>}
                  <Td className="hidden sm:table-cell"><StatusChip status={r.status} /></Td>
                </Tr>
              ))}
            </tbody>
          </Table>
        )}
      </Card>
    </div>
  );
}

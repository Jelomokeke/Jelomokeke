import { and, eq } from "drizzle-orm";
import { requireCtx } from "@/server/auth";
import { db, schema } from "@/server/db";
import { getActiveTerm, listClasses, listTerms } from "@/server/services/academic";
import { getTemplates } from "@/server/services/billing";
import { PageHeader } from "@/components/ui";
import { GenerateWizard } from "./wizard";

export const metadata = { title: "Generate invoices" };

export default async function Generate({ searchParams }: { searchParams: Promise<{ term?: string }> }) {
  const ctx = await requireCtx("invoices.publish");
  const sp = await searchParams;
  const terms = listTerms(ctx.schoolId).filter((t) => !["closed", "archived"].includes(t.status));
  const termId = sp.term && terms.some((t) => t.id === sp.term) ? sp.term : (getActiveTerm(ctx.schoolId)?.id ?? terms[0]?.id ?? "");
  const classes = listClasses(ctx.schoolId);
  const tpls = getTemplates(ctx.schoolId, termId);
  const studentsByClass = new Map<string, number>();
  for (const s of db.select().from(schema.students).where(and(eq(schema.students.schoolId, ctx.schoolId), eq(schema.students.status, "active"))).all()) if (s.classId) studentsByClass.set(s.classId, (studentsByClass.get(s.classId) ?? 0) + 1);
  const invoiced = new Set(db.select().from(schema.invoices).where(and(eq(schema.invoices.termId, termId), eq(schema.invoices.kind, "term"))).all().filter((i) => i.status !== "cancelled").map((i) => i.studentId));
  const drafts = db.select({ inv: schema.invoices, st: schema.students }).from(schema.invoices).innerJoin(schema.students, eq(schema.students.id, schema.invoices.studentId))
    .where(and(eq(schema.invoices.schoolId, ctx.schoolId), eq(schema.invoices.termId, termId), eq(schema.invoices.status, "draft"))).all();
  const optional = new Map<string, { id: string; label: string; amount: number; level: string }>();
  for (const t of tpls) for (const i of t.items.filter((x) => x.isOptional)) optional.set(i.id, { id: i.id, label: i.label, amount: i.amountKobo, level: t.name });
  return (
    <div className="mx-auto max-w-[1200px]">
      <PageHeader crumbs={[{ label: "Invoices", href: "/invoices" }, { label: "Generate" }]} title="Generate term invoices" subtitle="Drafts are built from fee templates, optional services and approved discounts. Review totals and exceptions, then publish — a dated snapshot of the rules used is kept on every invoice." />
      <GenerateWizard
        terms={terms.map((t) => ({ id: t.id, label: t.label, status: t.status }))} termId={termId}
        classes={classes.map((c) => ({ id: c.id, name: c.name, students: studentsByClass.get(c.id) ?? 0, hasTemplate: tpls.some((t) => t.levelId === c.levelId) }))}
        alreadyInvoiced={invoiced.size}
        optionalItems={[...optional.values()]}
        drafts={drafts.map(({ inv, st }) => ({ id: inv.id, student: `${st.firstName} ${st.lastName}`, classId: st.classId, gross: inv.grossKobo, discount: inv.discountKobo, total: inv.totalKobo }))}
      />
    </div>
  );
}

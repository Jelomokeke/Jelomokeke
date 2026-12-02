import { and, eq } from "drizzle-orm";
import { redirect } from "next/navigation";
import { requireCtx } from "@/server/auth";
import { db, schema } from "@/server/db";
import { buildPlan, preflight } from "@/server/services/rollover";
import { listClasses } from "@/server/services/academic";
import { PageHeader } from "@/components/ui";
import { RolloverWizard } from "./wizard";

export const metadata = { title: "Rollover wizard" };

export default async function NewRollover({ searchParams }: { searchParams: Promise<{ from?: string; to?: string }> }) {
  const ctx = await requireCtx("rollover.prepare");
  const { from, to } = await searchParams;
  if (!from || !to) redirect("/rollover");
  const draft = db.select().from(schema.rollovers).where(and(eq(schema.rollovers.schoolId, ctx.schoolId), eq(schema.rollovers.fromTermId, from), eq(schema.rollovers.toTermId, to), eq(schema.rollovers.status, "draft"))).get();
  const checks = preflight(ctx, from, to);
  const plan = buildPlan(ctx, from, to, draft?.decisions ?? []);
  const classes = listClasses(ctx.schoolId).map((c) => ({ id: c.id, name: c.name }));
  return (
    <div className="mx-auto max-w-[1300px]">
      <PageHeader crumbs={[{ label: "Term rollover", href: "/rollover" }, { label: "Wizard" }]} title={`${plan.from.label} → ${plan.to.label}`}
        subtitle={plan.sessionChange ? "Session change — promotions, graduations and carry-forwards." : "Within-session term change — carry-forwards only."} />
      <RolloverWizard fromTermId={from} toTermId={to} checks={checks} rows={plan.rows} summary={plan.summary} classes={classes} draftId={draft?.id ?? null}
        overrides={draft?.decisions ?? []} canPublish={ctx.permissions.has("rollover.publish")} sessionChange={plan.sessionChange} />
    </div>
  );
}

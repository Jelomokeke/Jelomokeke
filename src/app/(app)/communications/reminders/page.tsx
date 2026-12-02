import { requireCtx } from "@/server/auth";
import { listTemplates } from "@/server/services/comms";
import { listClasses } from "@/server/services/academic";
import { PageHeader } from "@/components/ui";
import { ReminderComposer } from "./composer";

export const metadata = { title: "Fee reminders" };

export default async function Reminders({ searchParams }: { searchParams: Promise<{ classId?: string; household?: string }> }) {
  const ctx = await requireCtx("comms.send");
  const sp = await searchParams;
  const tpls = listTemplates(ctx.schoolId).filter((t) => t.purpose === "fee_reminder");
  return (
    <div className="mx-auto max-w-[1200px]">
      <PageHeader crumbs={[{ label: "Communications", href: "/communications" }, { label: "Fee reminders" }]} title="Fee reminders" subtitle="Amounts come from verified balances at the moment you preview — and are re-checked when you send." />
      <ReminderComposer templates={tpls.map((t) => ({ id: t.id, name: t.name }))} classes={listClasses(ctx.schoolId).map((c) => ({ id: c.id, name: c.name }))} defaultClass={sp.classId} household={sp.household} />
    </div>
  );
}

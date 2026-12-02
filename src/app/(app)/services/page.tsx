import Link from "next/link";
import { Bus, Puzzle, Soup, Clock } from "lucide-react";
import { requireCtx } from "@/server/auth";
import { getActiveTerm, listTerms } from "@/server/services/academic";
import { listServices } from "@/server/services/operations";
import { Card, PageHeader, Progress, Money, Chip } from "@/components/ui";
import { AutoSubmitSelect } from "@/components/client";
import { ServiceEditor } from "./client";

export const metadata = { title: "Services & rosters" };
const ICON = { bus: Bus, club: Puzzle, meal: Soup, aftercare: Clock, other: Puzzle } as const;
const LABEL = { bus: "School bus routes", club: "Clubs & extra-curricular", meal: "Meal plans", aftercare: "After-school care", other: "Other services" } as const;

export default async function Services({ searchParams }: { searchParams: Promise<{ term?: string }> }) {
  const ctx = await requireCtx("services.view");
  const sp = await searchParams;
  const terms = listTerms(ctx.schoolId);
  const termId = sp.term ?? getActiveTerm(ctx.schoolId)!.id;
  const svcs = listServices(ctx, termId);
  const types = [...new Set(svcs.map((s) => s.type))];
  return (
    <div className="mx-auto max-w-[1300px]">
      <PageHeader crumbs={[{ label: "Students & Families" }, { label: "Services & rosters" }]} title="Services & rosters" subtitle="Bus manifests, club rosters, lunch and after-care lists. Enrolment and payment status are tracked separately."
        actions={<><form><AutoSubmitSelect name="term" defaultValue={termId} label="Term">{terms.map((t) => <option key={t.id} value={t.id}>{t.label}</option>)}</AutoSubmitSelect></form>{ctx.permissions.has("services.manage") && <ServiceEditor />}</>} />
      {types.map((type) => {
        const I = ICON[type];
        return (
          <section key={type} className="mb-6">
            <h2 className="mb-3 flex items-center gap-2 text-[15px] font-semibold"><I className="size-4" />{LABEL[type]}</h2>
            <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
              {svcs.filter((s) => s.type === type).map((s) => (
                <Link key={s.id} href={`/services/${s.id}?term=${termId}`} className="card block p-5 transition hover:-translate-y-0.5">
                  <div className="flex items-start justify-between gap-3"><div className="font-semibold">{s.name}</div><Money kobo={s.priceKobo} compact className="text-[13px] text-muted" /></div>
                  {s.schedule && <div className="mt-1 text-[12.5px] text-muted">{s.schedule}</div>}
                  <div className="mt-4 flex items-end justify-between"><div><div className="font-display text-[26px] font-semibold num">{s.riders}</div><div className="text-[12px] text-muted">{type === "bus" ? "riders" : "enrolled"}{s.capacity ? ` of ${s.capacity}` : ""}</div></div>
                    {ctx.permissions.has("fees.view") && <div className="text-right"><Money kobo={s.revenueKobo} compact className="font-semibold" /><div className="text-[12px] text-muted">billed this term</div></div>}</div>
                  {s.capacity ? <Progress className="mt-3" value={(s.riders / s.capacity) * 100} tone={s.riders / s.capacity < 0.5 ? "pending" : "cobalt"} label="Utilisation" /> : null}
                  {s.capacity && s.riders / s.capacity < 0.5 ? <div className="mt-2"><Chip tone="pending">Under 50% utilised</Chip></div> : null}
                </Link>
              ))}
            </div>
          </section>
        );
      })}
    </div>
  );
}

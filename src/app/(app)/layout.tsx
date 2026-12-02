import { requireCtx, userSchools } from "@/server/auth";
import { AppShell } from "@/components/shell/shell";
import { visibleNav } from "@/components/shell/nav";
import { RowLinks } from "@/components/client";
import { getSchool } from "@/server/services/core";
import { getActiveTerm } from "@/server/services/academic";
import { listNotifications } from "@/server/services/admin";
import { db, schema, DEMO_MODE } from "@/server/db";
import { and, eq } from "drizzle-orm";
import { ROLE_LABELS } from "@/lib/permissions";
import { daysBetween, today } from "@/lib/dates";

export const dynamic = "force-dynamic";

export default async function AppLayout({ children }: { children: React.ReactNode }) {
  const ctx = await requireCtx();
  const school = getSchool(ctx.schoolId);
  const term = getActiveTerm(ctx.schoolId);
  const membership = db.select().from(schema.memberships).where(and(eq(schema.memberships.userId, ctx.userId), eq(schema.memberships.schoolId, ctx.schoolId))).get();
  const progress = term ? Math.min(1, Math.max(0, daysBetween(term.startDate, today()) / Math.max(1, daysBetween(term.startDate, term.endDate)))) : 0;
  return (
    <AppShell
      nav={visibleNav(ctx.permissions)}
      user={{ name: ctx.userName, email: ctx.email, roleLabel: ctx.roles.map((r) => ROLE_LABELS[r]).join(", "), title: membership?.title ?? null }}
      school={{ id: school.id, name: school.name, shortName: school.shortName }}
      schools={userSchools(ctx.userId)}
      term={term ? { label: term.label, progress } : null}
      notifications={listNotifications(ctx, 25).map((n) => ({ id: n.id, title: n.title, body: n.body, link: n.link, severity: n.severity, createdAt: n.createdAt, read: n.read }))}
      canCopilot={ctx.permissions.has("copilot.use")}
      demo={DEMO_MODE}
    >
      <RowLinks />
      {children}
    </AppShell>
  );
}

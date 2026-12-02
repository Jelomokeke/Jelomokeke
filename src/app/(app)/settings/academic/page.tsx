import { requireCtx } from "@/server/auth";
import { db, schema } from "@/server/db";
import { eq } from "drizzle-orm";
import { listClasses, listLevels, listTerms } from "@/server/services/academic";
import { Card, CardHeader, PageHeader, SegTabs, StatusChip, Table, Td, Th, Tr } from "@/components/ui";
import { fmtDate } from "@/lib/dates";
import { SETTINGS_TABS } from "@/components/shell/settings-tabs";
import { PromotionSelect, TermEditor, NewSession, ClassEditor } from "./client";

export const metadata = { title: "Academic setup" };

export default async function Academic() {
  const ctx = await requireCtx("settings.manage");
  const terms = listTerms(ctx.schoolId);
  const sessions = db.select().from(schema.academicSessions).where(eq(schema.academicSessions.schoolId, ctx.schoolId)).all();
  const levels = listLevels(ctx.schoolId);
  const classes = listClasses(ctx.schoolId);
  return (
    <div className="mx-auto max-w-[1100px]">
      <PageHeader crumbs={[{ label: "Settings", href: "/settings" }, { label: "Academic setup" }]} title="Academic setup" subtitle="Sessions, terms (1st/2nd/3rd), classes and arms, and the promotion map used at rollover." actions={<NewSession />} />
      <div className="mb-5"><SegTabs active="Academic setup" tabs={SETTINGS_TABS} /></div>
      <div className="space-y-4">
        {sessions.map((s) => (
          <Card key={s.id}>
            <CardHeader title={`${s.name} session`} subtitle={`${fmtDate(s.startDate)} – ${fmtDate(s.endDate)}`} action={<StatusChip status={s.status} />} />
            <Table className="mt-3"><thead><tr><Th>Term</Th><Th>Starts</Th><Th>Ends</Th><Th>Fees due</Th><Th>Status</Th><Th /></tr></thead>
              <tbody>{terms.filter((t) => t.sessionId === s.id).map((t) => <Tr key={t.id}><Td className="font-medium">{t.name}</Td><Td>{fmtDate(t.startDate)}</Td><Td>{fmtDate(t.endDate)}</Td><Td>{fmtDate(t.feeDueDate)}</Td><Td><StatusChip status={t.status} /></Td><Td align="right">{!["closed", "archived"].includes(t.status) && <TermEditor term={{ id: t.id, sessionId: t.sessionId, number: t.number, name: t.name, startDate: t.startDate, endDate: t.endDate, feeDueDate: t.feeDueDate }} />}</Td></Tr>)}</tbody>
            </Table>
          </Card>
        ))}
        <Card>
          <CardHeader title="Classes, arms & promotion map" subtitle="Students move to the mapped level at a session rollover; the final level graduates to Alumni." action={<ClassEditor levels={levels.map((l) => ({ id: l.id, name: l.name }))} />} />
          <Table className="mt-3"><thead><tr><Th>Level</Th><Th>Section</Th><Th>Classes (arms)</Th><Th>Promotes to</Th></tr></thead>
            <tbody>{levels.map((l) => <Tr key={l.id}><Td className="font-medium">{l.name}</Td><Td className="capitalize">{l.section}</Td>
              <Td>{classes.filter((c) => c.levelId === l.id).map((c) => <span key={c.id} className="mr-2 inline-block rounded-full bg-line-2 px-2.5 py-0.5 text-[12px]">{c.name}{c.teacherName ? ` · ${c.teacherName}` : ""}</span>)}</Td>
              <Td><PromotionSelect levelId={l.id} value={l.nextLevelId} options={levels.filter((x) => x.order > l.order).map((x) => ({ id: x.id, name: x.name }))} /></Td></Tr>)}</tbody>
          </Table>
        </Card>
      </div>
    </div>
  );
}

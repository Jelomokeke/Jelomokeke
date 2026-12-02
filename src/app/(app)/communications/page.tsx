import { requireCtx } from "@/server/auth";
import { deliveryLog, listTemplates, PLACEHOLDERS } from "@/server/services/comms";
import { getSchool } from "@/server/services/core";
import { Card, Chip, LinkButton, PageHeader, SegTabs, StatusChip, Table, Td, Th, Tr } from "@/components/ui";
import { fmtDateTime } from "@/lib/dates";
import { MessageCircle } from "lucide-react";
import { TemplateEditor } from "./client";

export const metadata = { title: "Communications" };

export default async function Comms({ searchParams }: { searchParams: Promise<{ tab?: string }> }) {
  const ctx = await requireCtx("comms.send");
  const { tab = "Templates" } = await searchParams;
  const tpls = listTemplates(ctx.schoolId);
  const log = tab === "Delivery log" ? deliveryLog(ctx) : [];
  const school = getSchool(ctx.schoolId);
  return (
    <div className="mx-auto max-w-[1300px]">
      <PageHeader crumbs={[{ label: "Insight & admin" }, { label: "Communications" }]} title="Communications"
        subtitle={`WhatsApp, SMS and email with preview-before-send, a full delivery log, opt-outs, quiet hours (${school.settings.quietHoursStart}–${school.settings.quietHoursEnd}) and a ${school.settings.reminderMinDays}-day reminder cap.`}
        actions={<><LinkButton href="/communications/reminders" variant="primary"><MessageCircle className="size-4" />Fee reminders</LinkButton>{ctx.permissions.has("comms.templates") && <TemplateEditor />}</>} />
      <div className="mb-4"><SegTabs active={tab} tabs={[{ label: "Templates", href: "/communications" }, { label: "Delivery log", href: "/communications?tab=Delivery%20log" }]} /></div>
      {tab === "Templates" ? (
        <div className="grid gap-4 lg:grid-cols-2">
          {tpls.map((t) => (
            <Card key={t.id} className="p-5">
              <div className="flex items-start justify-between gap-3"><div className="font-semibold">{t.name}</div><div className="flex gap-1.5"><Chip icon={false} tone="info">{t.purpose.replace("_", " ")}</Chip>{!t.essential && <Chip icon={false}>Non-essential</Chip>}</div></div>
              <p className="mt-3 rounded-2xl bg-line-2/60 p-3 text-[13px] leading-relaxed text-ink-2">{t.body}</p>
              {ctx.permissions.has("comms.templates") && <div className="mt-3 flex justify-end"><TemplateEditor template={t} /></div>}
            </Card>
          ))}
          <Card className="p-5 lg:col-span-2"><div className="text-[13px] font-semibold">Available placeholders</div><div className="mt-2 flex flex-wrap gap-1.5">{PLACEHOLDERS.map((p) => <code key={p} className="rounded-lg bg-line-2 px-2 py-0.5 text-[12px]">{p}</code>)}</div></Card>
        </div>
      ) : (
        <Card><Table>
          <thead><tr><Th>When</Th><Th>Recipient</Th><Th>Channel</Th><Th>Purpose</Th><Th>Message</Th><Th>Status</Th><Th>Sent by</Th></tr></thead>
          <tbody>{log.map((m) => <Tr key={m.id} href={m.householdId ? `/households/${m.householdId}` : undefined}><Td className="whitespace-nowrap text-muted">{fmtDateTime(m.createdAt)}</Td><Td>{m.recipientName}<div className="text-[11.5px] text-muted">{m.recipient}</div></Td><Td className="capitalize">{m.channel}</Td><Td className="capitalize">{m.purpose.replace("_", " ")}</Td><Td><div className="max-w-[380px] truncate text-[12.5px] text-muted">{m.content}</div></Td><Td><StatusChip status={m.status} />{m.statusReason && <div className="text-[11px] text-muted">{m.statusReason}</div>}</Td><Td className="text-muted">{m.createdByName}</Td></Tr>)}</tbody>
        </Table></Card>
      )}
    </div>
  );
}

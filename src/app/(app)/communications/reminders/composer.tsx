"use client";

import { useEffect, useState } from "react";
import { LoaderCircle, MessageCircle, Send } from "lucide-react";
import { buttonClass, Card, Chip, Field, Input, Select } from "@/components/ui";
import { Modal, useAction } from "@/components/client";
import { previewRemindersAction, sendRemindersAction } from "@/server/actions/comms";
import type { DraftMessage } from "@/server/services/comms";
import { naira } from "@/lib/money";

export function ReminderComposer({ templates, classes, defaultClass, household }: { templates: { id: string; name: string }[]; classes: { id: string; name: string }[]; defaultClass?: string; household?: string }) {
  const [tpl, setTpl] = useState(templates[0]?.id ?? "");
  const [classId, setClassId] = useState(defaultClass ?? "");
  const [days, setDays] = useState("");
  const [min, setMin] = useState("");
  const [drafts, setDrafts] = useState<DraftMessage[] | null>(null);
  const [excluded, setExcluded] = useState<string[]>([]);
  const [confirm, setConfirm] = useState(false);
  const [preview, previewing] = useAction(previewRemindersAction, { onSuccess: (d) => { setDrafts(d); setExcluded([]); }, refresh: false });
  const [send, sending] = useAction(sendRemindersAction, { onSuccess: () => { setConfirm(false); setDrafts(null); } });
  useEffect(() => { if (household && tpl) preview({ templateId: tpl, householdIds: [household] }); }, []); // eslint-disable-line react-hooks/exhaustive-deps
  const ready = (drafts ?? []).filter((d) => !d.blocked && !excluded.includes(d.householdId));
  return (
    <div className="space-y-4">
      <Card className="p-5">
        <div className="grid gap-4 sm:grid-cols-4">
          <Field label="Template"><Select value={tpl} onChange={(e) => setTpl(e.target.value)}>{templates.map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}</Select></Field>
          <Field label="Class"><Select value={classId} onChange={(e) => setClassId(e.target.value)}><option value="">All classes</option>{classes.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</Select></Field>
          <Field label="At least N days late"><Input type="number" value={days} onChange={(e) => setDays(e.target.value)} placeholder="e.g. 30" /></Field>
          <Field label="Minimum balance (₦)"><Input value={min} onChange={(e) => setMin(e.target.value)} placeholder="e.g. 50,000" /></Field>
        </div>
        <div className="mt-4 flex justify-end"><button disabled={previewing || !tpl} onClick={() => preview({ templateId: tpl, classId, minDaysLate: Number(days) || undefined, minAmount: min, householdIds: household ? [household] : undefined })} className={buttonClass("dark")}>{previewing && <LoaderCircle className="size-4 animate-spin" />}Preview messages</button></div>
      </Card>
      {drafts && (
        <Card>
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-line-2 p-5">
            <div><div className="font-semibold">{drafts.length} family(ies) · {ready.length} ready to send</div><div className="text-[12.5px] text-muted">{naira(ready.reduce((a, d) => a + d.amountKobo, 0), { decimals: false })} in outstanding balances. Blocked messages are shown with the reason.</div></div>
            <button disabled={!ready.length} onClick={() => setConfirm(true)} className={buttonClass("primary")}><Send className="size-4" />Send {ready.length}</button>
          </div>
          <ul className="divide-y divide-line-2">
            {drafts.map((d) => (
              <li key={d.householdId} className="grid gap-3 p-5 md:grid-cols-[220px_1fr_auto]">
                <div><div className="font-medium">{d.recipientName}</div><div className="text-[12px] text-muted capitalize">{d.channel} · {d.recipient || "no contact"}</div><div className="mt-1 text-[13px] font-semibold num">{naira(d.amountKobo)}</div></div>
                <p className="rounded-2xl bg-line-2/60 p-3 text-[13px] leading-relaxed">{d.content}</p>
                <div className="flex flex-col items-end gap-2">
                  {d.blocked ? <Chip tone="pending">{d.blocked}</Chip> : (
                    <label className="flex items-center gap-1.5 text-[12.5px]"><input type="checkbox" checked={!excluded.includes(d.householdId)} onChange={(e) => setExcluded(e.target.checked ? excluded.filter((x) => x !== d.householdId) : [...excluded, d.householdId])} />Include</label>
                  )}
                  {d.waLink && <a href={d.waLink} target="_blank" rel="noreferrer" className={buttonClass("secondary", "sm")}><MessageCircle className="size-3.5" />Open in WhatsApp</a>}
                </div>
              </li>
            ))}
          </ul>
        </Card>
      )}
      <Modal open={confirm} onClose={() => setConfirm(false)} title={`Send ${ready.length} reminder(s)?`}
        footer={<><button className={buttonClass("ghost")} onClick={() => setConfirm(false)}>Cancel</button><button className={buttonClass("primary")} disabled={sending} onClick={() => send({ templateId: tpl, classId, householdIds: ready.map((d) => d.householdId) })}>{sending && <LoaderCircle className="size-4 animate-spin" />}Send now</button></>}>
        Balances are re-checked as they're sent. Messages during quiet hours are queued until morning. Every message is written to the delivery log.
      </Modal>
    </div>
  );
}

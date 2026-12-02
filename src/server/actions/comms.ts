"use server";

import { actionCtx } from "@/server/auth";
import { run } from "./run";
import { draftFeeReminders, saveTemplate, sendMessages } from "@/server/services/comms";
import { parseNaira } from "@/lib/money";

export async function previewRemindersAction(input: { templateId: string; classId?: string; minDaysLate?: number; minAmount?: string; householdIds?: string[] }) {
  return run(async () => draftFeeReminders(await actionCtx("comms.send"), { templateId: input.templateId, classId: input.classId || undefined, minDaysLate: input.minDaysLate || undefined, minAmountKobo: input.minAmount ? parseNaira(input.minAmount) ?? undefined : undefined, householdIds: input.householdIds?.length ? input.householdIds : undefined }));
}

export async function sendRemindersAction(input: { templateId: string; classId?: string; householdIds: string[] }) {
  return run(async () => {
    const ctx = await actionCtx("comms.send");
    const drafts = draftFeeReminders(ctx, { templateId: input.templateId, classId: input.classId || undefined, householdIds: input.householdIds }).filter((d) => !d.blocked);
    return sendMessages(ctx, { purpose: "fee_reminder", templateId: input.templateId, confirmed: true, messages: drafts.map((d) => ({ householdId: d.householdId, guardianId: d.guardianId, channel: d.channel, recipient: d.recipient, recipientName: d.recipientName, content: d.content })) });
  }, (r) => `${r.sent} sent · ${r.queued} queued for after quiet hours${r.failed ? ` · ${r.failed} failed` : ""}`);
}

export async function saveMessageTemplateAction(input: { id?: string; name: string; purpose: "fee_reminder" | "payment_confirmation" | "term_opening" | "notice" | "service_update" | "invoice"; body: string; essential: boolean }) {
  return run(async () => saveTemplate(await actionCtx("comms.templates"), { name: input.name, purpose: input.purpose, body: input.body, essential: input.essential }, input.id), "Template saved.");
}

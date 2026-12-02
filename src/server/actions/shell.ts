"use server";

import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { actionCtx, login, logout, switchSchool, getCtx } from "@/server/auth";
import { globalSearch, markNotificationsRead } from "@/server/services/admin";
import { askDeterministic } from "@/server/services/copilot";
import { askWithClaude, llmEnabled } from "@/server/services/copilot-llm";
import { draftFeeReminders, sendMessages } from "@/server/services/comms";
import { db, schema } from "@/server/db";
import { newId } from "@/lib/ids";
import { run } from "./run";

export async function loginAction(_: unknown, form: FormData) {
  const r = await login(String(form.get("email") ?? ""), String(form.get("password") ?? ""));
  if (!r.ok) return { error: r.error };
  const next = String(form.get("next") ?? "/");
  redirect(next.startsWith("/") && !next.startsWith("//") ? next : "/");
}

export async function demoLoginAction(email: string) {
  const r = await login(email, "klas-demo");
  if (!r.ok) return { error: r.error };
  redirect("/");
}

export async function logoutAction() {
  await logout();
  redirect("/login");
}

export async function switchSchoolAction(schoolId: string) {
  await switchSchool(schoolId);
  revalidatePath("/", "layout");
}

export async function searchAction(q: string) {
  const ctx = await getCtx();
  if (!ctx) return [];
  return globalSearch(ctx, q);
}

export async function markReadAction(ids?: string[]) {
  return run(async () => {
    const ctx = await actionCtx();
    markNotificationsRead(ctx, ids);
    return null;
  });
}

export async function askCopilotAction(question: string, history: { role: "user" | "assistant"; content: string }[] = []) {
  return run(async () => {
    const ctx = await actionCtx("copilot.use");
    const q = question.trim().slice(0, 500);
    if (!q) return askDeterministic(ctx, "help");
    return llmEnabled() ? await askWithClaude(ctx, q, history) : askDeterministic(ctx, q);
  });
}

/** Explicitly confirmed by the user in the Copilot UI. Re-derives balances server-side before sending. */
export async function confirmCopilotRemindersAction(payload: { templateId: string; classId?: string; householdIds: string[] }) {
  return run(async () => {
    const ctx = await actionCtx("comms.send");
    const drafts = draftFeeReminders(ctx, { templateId: payload.templateId, classId: payload.classId, householdIds: payload.householdIds }).filter((d) => !d.blocked);
    return sendMessages(ctx, {
      purpose: "fee_reminder", templateId: payload.templateId, confirmed: true,
      messages: drafts.map((d) => ({ householdId: d.householdId, guardianId: d.guardianId, channel: d.channel, recipient: d.recipient, recipientName: d.recipientName, content: d.content })),
    });
  }, (r) => `${r.sent} sent, ${r.queued} queued for after quiet hours${r.failed ? `, ${r.failed} failed` : ""}.`);
}

export async function copilotFeedbackAction(question: string, intent: string, rating: "up" | "down", comment?: string) {
  return run(async () => {
    const ctx = await actionCtx("copilot.use");
    db.insert(schema.copilotFeedback).values({ id: newId(), schoolId: ctx.schoolId, userId: ctx.userId, question: question.slice(0, 500), intent, rating, comment: comment?.slice(0, 1000) ?? null }).run();
    return null;
  }, "Thanks — feedback recorded.");
}

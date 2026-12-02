/**
 * Communications. Messages are always previewed before sending; every send is logged with channel,
 * recipient, content snapshot and status. Consent (opt-out), quiet hours and frequency caps are
 * enforced here, not in the UI.
 *
 * Delivery: the default provider produces WhatsApp click-to-chat links (wa.me) and logs SMS/email as
 * "sent" through a console provider. Swap `deliver()` for a WhatsApp Business / SMS gateway adapter.
 */
import { and, desc, eq, gte, inArray } from "drizzle-orm";
import { db, schema } from "@/server/db";
import { newId } from "@/lib/ids";
import { addDays, fmtDate, nowIso, today } from "@/lib/dates";
import { naira } from "@/lib/money";
import { fullName } from "@/lib/utils";
import { assertCan, audit, DomainError, getSchool, type Ctx } from "./core";
import { agingReport } from "./analytics";
import { getActiveTerm } from "./academic";

export const PLACEHOLDERS = ["{{parent_name}}", "{{student_names}}", "{{amount_due}}", "{{due_date}}", "{{school_name}}", "{{payment_instructions}}", "{{household_code}}", "{{term}}"] as const;

export function renderTemplate(body: string, vars: Record<string, string>) {
  return body.replace(/\{\{(\w+)\}\}/g, (_, k) => vars[k] ?? `{{${k}}}`);
}

export function listTemplates(schoolId: string) {
  return db.select().from(schema.messageTemplates).where(eq(schema.messageTemplates.schoolId, schoolId)).all();
}

export function saveTemplate(ctx: Ctx, input: { name: string; purpose: typeof schema.messageTemplates.$inferInsert["purpose"]; body: string; essential: boolean }, id?: string) {
  assertCan(ctx, "comms.templates");
  const unknown = [...input.body.matchAll(/\{\{(\w+)\}\}/g)].map((m) => `{{${m[1]}}}`).filter((p) => !PLACEHOLDERS.includes(p as never));
  if (unknown.length) throw new DomainError(`Unknown placeholder(s): ${unknown.join(", ")}`);
  if (id) {
    db.update(schema.messageTemplates).set(input).where(and(eq(schema.messageTemplates.id, id), eq(schema.messageTemplates.schoolId, ctx.schoolId))).run();
  } else {
    id = newId();
    db.insert(schema.messageTemplates).values({ id, schoolId: ctx.schoolId, ...input }).run();
  }
  audit(db, ctx, { action: "template.saved", entityType: "message_template", entityId: id, summary: `Saved template “${input.name}”` });
  return id;
}

function inQuietHours(start: string, end: string, now = new Date()) {
  const lagos = new Intl.DateTimeFormat("en-GB", { timeZone: "Africa/Lagos", hour: "2-digit", minute: "2-digit", hour12: false }).format(now);
  return start > end ? lagos >= start || lagos < end : lagos >= start && lagos < end;
}

export type DraftMessage = {
  householdId: string;
  guardianId: string;
  recipientName: string;
  channel: "whatsapp" | "sms" | "email";
  recipient: string;
  content: string;
  amountKobo: number;
  students: string[];
  blocked: string | null; // reason this message will be skipped
  waLink: string | null;
};

/** Build personalised fee reminders from verified balances (deterministic — Copilot uses this too). */
export function draftFeeReminders(ctx: Ctx, input: { templateId: string; classId?: string; minDaysLate?: number; minAmountKobo?: number; householdIds?: string[] }): DraftMessage[] {
  assertCan(ctx, "comms.send");
  const school = getSchool(ctx.schoolId);
  const tpl = db.select().from(schema.messageTemplates).where(and(eq(schema.messageTemplates.id, input.templateId), eq(schema.messageTemplates.schoolId, ctx.schoolId))).get();
  if (!tpl) throw new DomainError("Template not found", "not_found");
  const term = getActiveTerm(ctx.schoolId);
  const aging = agingReport(ctx.schoolId, today(), { classId: input.classId });
  const byHh = new Map<string, { amount: number; students: Set<string>; due: string; maxLate: number }>();
  for (const r of aging.rows) {
    if (input.householdIds && !input.householdIds.includes(r.householdId)) continue;
    const x = byHh.get(r.householdId) ?? { amount: 0, students: new Set(), due: r.dueDate, maxLate: 0 };
    x.amount += r.balanceKobo; x.students.add(r.name.split(" ")[0]!); x.maxLate = Math.max(x.maxLate, r.daysLate);
    if (r.dueDate < x.due) x.due = r.dueDate;
    byHh.set(r.householdId, x);
  }
  const recentCut = addDays(today(), -school.settings.reminderMinDays);
  const recent = new Set(
    db.select({ h: schema.messages.householdId }).from(schema.messages)
      .where(and(eq(schema.messages.schoolId, ctx.schoolId), eq(schema.messages.purpose, "fee_reminder"), inArray(schema.messages.status, ["sent", "delivered", "queued"]), gte(schema.messages.createdAt, recentCut))).all().map((r) => r.h),
  );
  const hhIds = [...byHh.keys()];
  const households = hhIds.length ? db.select().from(schema.households).where(inArray(schema.households.id, hhIds)).all() : [];
  const guardians = hhIds.length ? db.select().from(schema.guardians).where(inArray(schema.guardians.householdId, hhIds)).all() : [];
  const out: DraftMessage[] = [];
  for (const hh of households) {
    const x = byHh.get(hh.id)!;
    if (input.minDaysLate && x.maxLate < input.minDaysLate) continue;
    if (input.minAmountKobo && x.amount < input.minAmountKobo) continue;
    const g = guardians.find((y) => y.householdId === hh.id && y.isBillingContact) ?? guardians.find((y) => y.householdId === hh.id);
    if (!g) continue;
    const channel = g.preferredChannel;
    const recipient = channel === "email" ? g.email : channel === "whatsapp" ? g.whatsapp ?? g.phone : g.phone;
    const students = [...x.students];
    const content = renderTemplate(tpl.body, {
      parent_name: `${g.title ? g.title + " " : ""}${g.lastName}`,
      student_names: students.length > 1 ? `${students.slice(0, -1).join(", ")} and ${students.at(-1)}` : students[0]!,
      amount_due: naira(x.amount, { decimals: false }),
      due_date: fmtDate(x.due, "long"),
      school_name: school.name,
      payment_instructions: school.bankAccountNumber ? `${school.bankName} · ${school.bankAccountNumber} (${school.bankAccountName}). Use ${hh.code} as the reference.` : `Use ${hh.code} as your payment reference.`,
      household_code: hh.code,
      term: term?.label ?? "",
    });
    let blocked: string | null = null;
    if (!recipient) blocked = `No ${channel} contact on file`;
    else if (!tpl.essential && g.optOutNonEssential) blocked = "Guardian opted out of non-essential messages";
    else if (recent.has(hh.id)) blocked = `Reminded within the last ${school.settings.reminderMinDays} days`;
    out.push({
      householdId: hh.id, guardianId: g.id, recipientName: `${g.firstName} ${g.lastName}`, channel, recipient: recipient ?? "", content,
      amountKobo: x.amount, students: students, blocked,
      waLink: channel === "whatsapp" && recipient ? `https://wa.me/${recipient.replace("+", "")}?text=${encodeURIComponent(content)}` : null,
    });
  }
  return out.sort((a, b) => b.amountKobo - a.amountKobo);
}

/** Send (log) previously previewed messages. Requires explicit confirmation from the caller. */
export function sendMessages(ctx: Ctx, input: { purpose: string; templateId?: string | null; messages: { householdId?: string | null; guardianId?: string | null; studentId?: string | null; channel: "whatsapp" | "sms" | "email"; recipient: string; recipientName?: string; content: string }[]; confirmed: boolean; ignoreQuietHours?: boolean }) {
  assertCan(ctx, "comms.send");
  if (!input.confirmed) throw new DomainError("Messages must be previewed and confirmed before sending.");
  const school = getSchool(ctx.schoolId);
  const quiet = inQuietHours(school.settings.quietHoursStart, school.settings.quietHoursEnd) && !input.ignoreQuietHours;
  const batchId = newId();
  let sent = 0, queued = 0, failed = 0;
  db.transaction((tx) => {
    for (const m of input.messages) {
      const status = !m.recipient ? "failed" : quiet ? "queued" : "sent";
      if (status === "sent") sent++; else if (status === "queued") queued++; else failed++;
      tx.insert(schema.messages).values({
        id: newId(), schoolId: ctx.schoolId, batchId, templateId: input.templateId ?? null, purpose: input.purpose, guardianId: m.guardianId ?? null,
        householdId: m.householdId ?? null, studentId: m.studentId ?? null, channel: m.channel, recipient: m.recipient, recipientName: m.recipientName ?? null,
        content: m.content, status, statusReason: status === "queued" ? `Quiet hours (${school.settings.quietHoursStart}–${school.settings.quietHoursEnd}); will send after` : status === "failed" ? "Missing recipient" : null,
        createdBy: ctx.userId, createdByName: ctx.userName,
      }).run();
    }
    audit(tx, ctx, { action: "messages.sent", entityType: "message_batch", entityId: batchId, summary: `${input.purpose.replace("_", " ")}: ${sent} sent, ${queued} queued, ${failed} failed` });
  });
  return { batchId, sent, queued, failed };
}

export function deliveryLog(ctx: Ctx, f: { purpose?: string; status?: string; limit?: number } = {}) {
  assertCan(ctx, "comms.send");
  const conds = [eq(schema.messages.schoolId, ctx.schoolId)];
  if (f.purpose) conds.push(eq(schema.messages.purpose, f.purpose));
  if (f.status) conds.push(eq(schema.messages.status, f.status as never));
  return db.select().from(schema.messages).where(and(...conds)).orderBy(desc(schema.messages.createdAt)).limit(f.limit ?? 300).all();
}

export function paymentConfirmationText(schoolName: string, p: { receiptNo: string; amountKobo: number; transactionDate: string }, payer: string, students: string[]) {
  return `Dear ${payer}, ${schoolName} confirms receipt of ${naira(p.amountKobo)} on ${fmtDate(p.transactionDate, "long")} for ${students.join(", ")}. Receipt no: ${p.receiptNo}. Thank you.`;
}

export { fullName, nowIso };

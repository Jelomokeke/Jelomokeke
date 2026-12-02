/** New-school provisioning and the readiness checklist shown until the first term is activated. */
import { and, eq, sql } from "drizzle-orm";
import { db, schema } from "@/server/db";
import { newId } from "@/lib/ids";
import { nowIso, today } from "@/lib/dates";
import type { SchoolSettings } from "@/server/db/schema";
import { audit, DomainError, getSchool, type Ctx } from "./core";
import { className } from "./academic";

export const DEFAULT_SETTINGS: SchoolSettings = {
  arrearsOnInvoice: true, autoApplyCredits: false, expenseApprovalThresholdKobo: 100_000_00, discountApprovalThresholdKobo: 50_000_00, makerChecker: false,
  paymentMethods: ["cash", "bank_transfer", "pos", "cheque"], quietHoursStart: "20:00", quietHoursEnd: "07:00", reminderMinDays: 7,
  budgetAlertThresholds: [80, 100], lateFeeEnabled: false, lateFeeKobo: 0, dateFormat: "D MMM YYYY", watermarkSensitiveExports: true,
};

const LEVELS: [string, string, "creche" | "nursery" | "primary"][] = [
  ["Creche", "Creche", "creche"], ["Pre-Nursery", "Pre-Nur", "nursery"], ["Nursery 1", "Nur 1", "nursery"], ["Nursery 2", "Nur 2", "nursery"],
  ["Primary 1", "Pry 1", "primary"], ["Primary 2", "Pry 2", "primary"], ["Primary 3", "Pry 3", "primary"], ["Primary 4", "Pry 4", "primary"], ["Primary 5", "Pry 5", "primary"], ["Primary 6", "Pry 6", "primary"],
];

/** Create a tenant with sensible Nigerian defaults; the owner refines everything during onboarding. */
export function provisionSchool(input: { schoolName: string; ownerName: string; email: string; passwordHash: string; phone?: string; state?: string }) {
  const email = input.email.trim().toLowerCase();
  if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) throw new DomainError("Enter a valid email.");
  if (db.select().from(schema.users).where(eq(schema.users.email, email)).get()) throw new DomainError("An account with this email already exists. Sign in instead.");
  const schoolId = newId(), userId = newId();
  const short = input.schoolName.split(/\s+/).slice(0, 2).join(" ");
  const prefix = input.schoolName.split(/\s+/).map((w) => w[0]).join("").toUpperCase().slice(0, 3) || "SCH";
  db.transaction((tx) => {
    tx.insert(schema.schools).values({ id: schoolId, name: input.schoolName.trim(), shortName: short, state: input.state ?? "Lagos", phone: input.phone ?? null, email, settings: DEFAULT_SETTINGS, receiptPrefix: `${prefix}-RCT`, invoicePrefix: `${prefix}-INV`, expensePrefix: `${prefix}-EXP`, admissionPrefix: prefix }).run();
    tx.insert(schema.users).values({ id: userId, email, name: input.ownerName.trim(), phone: input.phone ?? null, passwordHash: input.passwordHash }).run();
    tx.insert(schema.memberships).values({ id: newId(), userId, schoolId, roles: ["proprietor"], title: "Proprietor" }).run();
    const levelIds = LEVELS.map(() => newId());
    LEVELS.forEach(([name, shortName, section], i) => {
      tx.insert(schema.classLevels).values({ id: levelIds[i]!, schoolId, name, shortName, section, order: i + 1, nextLevelId: levelIds[i + 1] ?? null, isFinal: i === LEVELS.length - 1 }).run();
      tx.insert(schema.classes).values({ id: newId(), schoolId, levelId: levelIds[i]!, arm: "A", name: className(name, "A", 1) }).run();
    });
    // Academic session around today: Sept–July.
    const t = today();
    const y = Number(t.slice(0, 4)) - (Number(t.slice(5, 7)) < 9 ? 1 : 0);
    const sessionId = newId();
    tx.insert(schema.academicSessions).values({ id: sessionId, schoolId, name: `${y}/${y + 1}`, startDate: `${y}-09-08`, endDate: `${y + 1}-07-24`, status: "draft" }).run();
    [["First Term", `${y}-09-08`, `${y}-12-12`, `${y}-09-26`], ["Second Term", `${y + 1}-01-05`, `${y + 1}-04-02`, `${y + 1}-01-23`], ["Third Term", `${y + 1}-04-20`, `${y + 1}-07-24`, `${y + 1}-05-08`]]
      .forEach(([name, s, e, d], i) => tx.insert(schema.terms).values({ id: newId(), schoolId, sessionId, number: i + 1, name: name!, startDate: s!, endDate: e!, feeDueDate: d!, status: "upcoming" }).run());
    const cats: [string, "compulsory" | "optional" | "service" | "quantity", number, boolean][] = [
      ["Tuition", "compulsory", 10, true], ["Development levy", "compulsory", 20, false], ["PTA levy", "compulsory", 30, false], ["Examination", "compulsory", 25, false],
      ["Books & materials", "compulsory", 35, false], ["School bus", "service", 60, false], ["Clubs", "service", 65, false], ["Lunch", "service", 62, false], ["Uniforms", "quantity", 40, false], ["Excursion", "optional", 45, false],
    ];
    for (const [name, kind, priority, discountable] of cats) tx.insert(schema.feeCategories).values({ id: newId(), schoolId, name, kind, priority, discountable }).run();
    for (const name of ["Diesel & generator", "Electricity", "Repairs & maintenance", "Kitchen & food", "Teaching materials", "Cleaning", "Transport", "Admin & stationery", "Internet & software", "Security"]) tx.insert(schema.expenseCategories).values({ id: newId(), schoolId, name }).run();
    tx.insert(schema.discountSchemes).values({ id: newId(), schoolId, name: "Sibling discount (10%)", type: "sibling", valueType: "percent", value: 1000, priority: 20, description: "10% off tuition for second and later children" }).run();
    tx.insert(schema.messageTemplates).values({ id: newId(), schoolId, name: "Gentle fee reminder", purpose: "fee_reminder", essential: true, body: "Dear {{parent_name}}, this is a friendly reminder from {{school_name}} that {{amount_due}} is outstanding for {{student_names}} (due {{due_date}}). {{payment_instructions}} Thank you." }).run();
    audit(tx, { schoolId, userId, userName: input.ownerName }, { action: "school.created", entityType: "school", entityId: schoolId, summary: `School account created for ${input.schoolName}` });
  });
  return { schoolId, userId };
}

export type ReadinessItem = { key: string; label: string; done: boolean; href: string; hint: string };

export function readiness(ctx: Ctx): ReadinessItem[] {
  const s = getSchool(ctx.schoolId);
  const n = (r: { n: number } | undefined) => r?.n ?? 0;
  const c = sql<number>`count(*)`;
  const activeTerms = n(db.select({ n: c }).from(schema.terms).where(and(eq(schema.terms.schoolId, ctx.schoolId), eq(schema.terms.status, "active"))).get());
  const templates = n(db.select({ n: c }).from(schema.feeTemplates).where(eq(schema.feeTemplates.schoolId, ctx.schoolId)).get());
  const members = n(db.select({ n: c }).from(schema.memberships).where(eq(schema.memberships.schoolId, ctx.schoolId)).get());
  const students = n(db.select({ n: c }).from(schema.students).where(eq(schema.students.schoolId, ctx.schoolId)).get());
  return [
    { key: "profile", label: "School profile & bank details", done: !!(s.address && s.bankAccountNumber), href: "/settings", hint: "Shown on receipts and invoices" },
    { key: "terms", label: "Session & term dates confirmed", done: activeTerms > 0 || !!s.onboardingCompletedAt, href: "/settings/academic", hint: "Fee due dates drive aging" },
    { key: "fees", label: "Fee templates for each class", done: templates > 0, href: "/fees", hint: "Tuition, levies and optional items" },
    { key: "users", label: "Invite your bursar & staff", done: members > 1, href: "/settings/users", hint: "Role-based access" },
    { key: "students", label: "Import or add students", done: students > 0, href: "/import", hint: "Spreadsheet import with validation" },
    { key: "activate", label: "Activate the first term", done: !!s.onboardingCompletedAt, href: "/", hint: "Then generate invoices" },
  ];
}

export function activateFirstTerm(ctx: Ctx, termId: string) {
  const t = db.select().from(schema.terms).where(and(eq(schema.terms.id, termId), eq(schema.terms.schoolId, ctx.schoolId))).get();
  if (!t) throw new DomainError("Term not found");
  db.transaction((tx) => {
    tx.update(schema.terms).set({ status: "active" }).where(eq(schema.terms.id, termId)).run();
    tx.update(schema.academicSessions).set({ status: "active" }).where(eq(schema.academicSessions.id, t.sessionId)).run();
    tx.update(schema.schools).set({ onboardingCompletedAt: nowIso() }).where(eq(schema.schools.id, ctx.schoolId)).run();
    audit(tx, ctx, { action: "term.activated", entityType: "term", entityId: termId, summary: `Activated ${t.name}` });
  });
}

/**
 * Demo data: a fictional Lagos school ("Brightfield Academy") with four terms of history.
 * Uses the real service layer so every invariant (allocations, receipts, audit) holds.
 *
 *   npm run setup        # reset database + migrate + seed
 */
import { eq } from "drizzle-orm";
import { db, schema } from "@/server/db";
import { newId } from "@/lib/ids";
import { addDays } from "@/lib/dates";
import { hashPassword } from "@/server/password";
import type { Role, SchoolSettings } from "@/server/db/schema";
import { systemCtx, type Ctx } from "@/server/services/core";
import { PERMISSIONS, type Permission } from "@/lib/permissions";
import { copyTemplates, generateDraftInvoices, publishInvoices, saveTemplate, createAdHocInvoice, addAdjustment, refreshOverdue } from "@/server/services/billing";
import { recordPayment, suggestAllocation, reversePayment } from "@/server/services/payments";
import { createHousehold, createStudent } from "@/server/services/students";
import { assignDiscount, moveStock, subscribe } from "@/server/services/operations";
import { publishRollover, saveRolloverDraft } from "@/server/services/rollover";
import { advancePayroll, preparePayroll } from "@/server/services/payroll";
import { createExpense, decideExpense, saveBudget } from "@/server/services/expenses";
import { sendMessages } from "@/server/services/comms";
import { className } from "@/server/services/academic";

const TODAY = process.env.KLAS_TODAY ?? "2026-12-01";
process.env.KLAS_TODAY = TODAY;

// Deterministic PRNG so the demo is identical on every machine.
let seedState = 20261201;
const rand = () => ((seedState = (seedState * 1664525 + 1013904223) % 4294967296) / 4294967296);
const pick = <T,>(a: readonly T[]) => a[Math.floor(rand() * a.length)]!;
const chance = (p: number) => rand() < p;
const N = (naira: number) => naira * 100;

const SURNAMES = ["Okafor", "Adeyemi", "Bello", "Okonkwo", "Adebayo", "Eze", "Ibrahim", "Nwosu", "Balogun", "Ogunleye", "Chukwu", "Afolabi", "Danjuma", "Oyelaran", "Uche", "Abubakar", "Olawale", "Nnamdi", "Akinola", "Ekwueme", "Lawal", "Obi", "Fashola", "Musa", "Onyekachi", "Ademola", "Okeke", "Salami", "Ojo", "Babatunde", "Igwe", "Williams", "Ogbonna", "Sanni", "Ajayi", "Ezeh", "Yusuf", "Oladipo", "Emenike", "Kalu", "Bassey", "Etim", "Amadi", "Johnson", "Coker", "Oyebanji", "Mohammed", "Ikenna", "Alabi", "Nwachukwu", "Ayodele", "Effiong", "Onu", "Orji", "Shittu", "Okoro", "Adewale", "Garba", "Udoh", "Martins"] as const;
const GIRLS = ["Chidera", "Adaeze", "Fiyinfoluwa", "Amina", "Ifeoma", "Tolulope", "Zainab", "Ebube", "Morenike", "Hauwa", "Oluwaseun", "Chiamaka", "Temiloluwa", "Kamsiyochukwu", "Ayomide", "Nneka", "Simisola", "Fatima", "Ugochi", "Ireoluwa", "Somtochukwu", "Darasimi", "Halima", "Adunni", "Munachi", "Eniola", "Precious", "Deborah", "Kosisochukwu", "Jesutofunmi"] as const;
const BOYS = ["Chinedu", "Tobiloba", "Emeka", "Ayomikun", "Ibrahim", "Oluwatobi", "Kelechi", "Femi", "Uchenna", "Abdullahi", "Ikechukwu", "Damilare", "Somto", "Olamide", "Chukwuemeka", "Tunde", "Musa", "Obinna", "Ayobami", "Nnaemeka", "Daniel", "David", "Joshua", "Kamsi", "Toluwani", "Ebuka", "Sadiq", "Gbolahan", "Zion", "Jedidiah"] as const;
const ADULT_F = ["Ngozi", "Funmilayo", "Aisha", "Chioma", "Yetunde", "Blessing", "Folake", "Kemi", "Nkechi", "Bisola", "Rukayat", "Ijeoma", "Titilayo", "Uju", "Omolara"] as const;
const ADULT_M = ["Chukwudi", "Olumide", "Abdul", "Emmanuel", "Segun", "Ifeanyi", "Babajide", "Garba", "Nnamdi", "Kunle", "Obinna", "Rotimi", "Tochukwu", "Adekunle", "Yakubu"] as const;
const OCCUPATIONS = ["Banker", "Engineer", "Trader", "Doctor", "Civil servant", "Lawyer", "Entrepreneur", "Pharmacist", "Lecturer", "Accountant", "Nurse", "Architect"];
const STOPS_A = ["Lekki Phase 1 Gate", "Admiralty Way", "Chevron Roundabout", "Agungi Bus Stop"];
const STOPS_B = ["Ikate", "Jakande Roundabout", "Ilasan", "Osapa London"];
const STOPS_C = ["Ajah Under Bridge", "Abraham Adesanya", "Sangotedo"];

let phoneCounter = 1000;
const phone = () => `080${pick(["3", "5", "6", "7"])}${String(1000000 + phoneCounter++ * 7919 % 8999999).padStart(7, "0")}`;

function main() {
  if (db.select().from(schema.schools).all().length) {
    console.log("Database already contains data — skipping seed. To reseed, point DATABASE_PATH at a new file (or remove data/klas.db yourself) and run `npm run setup` again.");
    return;
  }
  console.log(`Seeding demo data (today = ${TODAY})…`);
  const schoolId = newId();
  const settings: SchoolSettings = {
    arrearsOnInvoice: true, autoApplyCredits: false, expenseApprovalThresholdKobo: N(150_000), discountApprovalThresholdKobo: N(50_000),
    makerChecker: true, paymentMethods: ["cash", "bank_transfer", "pos", "cheque", "online"], quietHoursStart: "20:00", quietHoursEnd: "07:00",
    reminderMinDays: 7, budgetAlertThresholds: [80, 100], lateFeeEnabled: false, lateFeeKobo: 0, dateFormat: "D MMM YYYY", watermarkSensitiveExports: true,
  };
  db.insert(schema.schools).values({
    id: schoolId, name: "Brightfield Academy", shortName: "Brightfield", motto: "Learning with light", address: "14 Admiralty Road, Lekki Phase 1", city: "Lekki", state: "Lagos",
    phone: "+2348031234567", email: "bursary@brightfield.example", website: "brightfield.example", receiptPrefix: "BFA-RCT", invoicePrefix: "BFA-INV", expensePrefix: "BFA-EXP",
    admissionPrefix: "BFA", bankName: "Zenith Bank", bankAccountName: "Brightfield Academy Ltd", bankAccountNumber: "1012345678",
    receiptFooter: "Thank you for choosing Brightfield. Fees once paid are non-refundable except as stated in the parent handbook.", settings, onboardingCompletedAt: "2025-08-20T09:00:00Z", createdAt: "2025-08-18T09:00:00Z",
  }).run();
  const campusId = newId();
  db.insert(schema.campuses).values({ id: campusId, schoolId, name: "Lekki Campus", address: "14 Admiralty Road" }).run();

  // ── Users (password for all demo accounts: klas-demo) ──
  const pw = hashPassword("klas-demo");
  const people: { name: string; email: string; roles: Role[]; title: string }[] = [
    { name: "Mrs. Adaobi Okonkwo", email: "owner@klas.demo", roles: ["proprietor"], title: "Proprietress" },
    { name: "Mr. Tunde Bakare", email: "bursar@klas.demo", roles: ["bursar"], title: "Bursar" },
    { name: "Mrs. Hadiza Sule", email: "accountant@klas.demo", roles: ["accountant"], title: "Accountant" },
    { name: "Ms. Grace Etim", email: "admin@klas.demo", roles: ["administrator"], title: "School Administrator" },
    { name: "Mr. Chinonso Agu", email: "teacher@klas.demo", roles: ["teacher"], title: "Class Teacher, Primary 3A" },
    { name: "Mrs. Folasade Ige", email: "hr@klas.demo", roles: ["hr"], title: "HR & Payroll Officer" },
    { name: "Mr. Kayode Martins", email: "auditor@klas.demo", roles: ["auditor"], title: "External Auditor" },
  ];
  const userIds: Record<string, string> = {};
  for (const p of people) {
    const id = newId();
    userIds[p.roles[0]!] = id;
    db.insert(schema.users).values({ id, email: p.email, name: p.name, passwordHash: pw, createdAt: "2025-08-18T09:00:00Z" }).run();
    db.insert(schema.memberships).values({ id: newId(), userId: id, schoolId, roles: p.roles, title: p.title, createdAt: "2025-08-18T09:00:00Z" }).run();
  }
  const ALL = new Set(Object.keys(PERMISSIONS) as Permission[]);
  const owner: Ctx = { ...systemCtx(schoolId), userId: userIds.proprietor!, userName: "Mrs. Adaobi Okonkwo", permissions: ALL };
  const bursar: Ctx = { ...systemCtx(schoolId), userId: userIds.bursar!, userName: "Mr. Tunde Bakare", roles: ["bursar"], permissions: ALL };
  const hr: Ctx = { ...systemCtx(schoolId), userId: userIds.hr!, userName: "Mrs. Folasade Ige", roles: ["hr"], permissions: ALL };
  const accountant: Ctx = { ...systemCtx(schoolId), userId: userIds.accountant!, userName: "Mrs. Hadiza Sule", roles: ["accountant"], permissions: ALL };

  // ── Academic structure ──
  const sessions = [
    { id: newId(), name: "2025/2026", start: "2025-09-08", end: "2026-07-24", status: "closed" as const },
    { id: newId(), name: "2026/2027", start: "2026-09-07", end: "2027-07-23", status: "active" as const },
  ];
  for (const s of sessions) db.insert(schema.academicSessions).values({ id: s.id, schoolId, name: s.name, startDate: s.start, endDate: s.end, status: s.status }).run();
  const termDefs = [
    { s: 0, n: 1, name: "First Term", start: "2025-09-08", end: "2025-12-12", due: "2025-09-26" },
    { s: 0, n: 2, name: "Second Term", start: "2026-01-05", end: "2026-04-02", due: "2026-01-23" },
    { s: 0, n: 3, name: "Third Term", start: "2026-04-20", end: "2026-07-24", due: "2026-05-08" },
    { s: 1, n: 1, name: "First Term", start: "2026-09-07", end: "2026-12-11", due: "2026-09-25" },
    { s: 1, n: 2, name: "Second Term", start: "2027-01-04", end: "2027-04-01", due: "2027-01-22" },
  ];
  const termIds = termDefs.map((t, i) => {
    const id = newId();
    db.insert(schema.terms).values({ id, schoolId, sessionId: sessions[t.s]!.id, number: t.n, name: t.name, startDate: t.start, endDate: t.end, feeDueDate: t.due, status: i === 0 ? "active" : "upcoming" }).run();
    return id;
  });

  const levelDefs = [
    { name: "Creche", short: "Creche", section: "creche" as const, arms: ["A"], fee: 420_000 },
    { name: "Pre-Nursery", short: "Pre-Nur", section: "nursery" as const, arms: ["A"], fee: 450_000 },
    { name: "Nursery 1", short: "Nur 1", section: "nursery" as const, arms: ["A"], fee: 480_000 },
    { name: "Nursery 2", short: "Nur 2", section: "nursery" as const, arms: ["A"], fee: 480_000 },
    { name: "Primary 1", short: "Pry 1", section: "primary" as const, arms: ["A", "B"], fee: 540_000 },
    { name: "Primary 2", short: "Pry 2", section: "primary" as const, arms: ["A", "B"], fee: 540_000 },
    { name: "Primary 3", short: "Pry 3", section: "primary" as const, arms: ["A", "B"], fee: 560_000 },
    { name: "Primary 4", short: "Pry 4", section: "primary" as const, arms: ["A"], fee: 560_000 },
    { name: "Primary 5", short: "Pry 5", section: "primary" as const, arms: ["A"], fee: 590_000 },
    { name: "Primary 6", short: "Pry 6", section: "primary" as const, arms: ["A"], fee: 610_000 },
  ];
  const TEACHERS = ["Mrs. Bose Adeleke", "Miss Ruth Okoye", "Mrs. Kehinde Lawal", "Mr. Isaac Eze", "Mrs. Joy Nnaji", "Miss Rita Bassey", "Mr. Chinonso Agu", "Mrs. Tayo Ajibade", "Mr. Paul Odum", "Mrs. Amaka Obi", "Mr. Yemi Sowande", "Mrs. Lola Daramola", "Mr. Aliyu Hassan"];
  const levels = levelDefs.map((l, i) => ({ ...l, id: newId(), order: i + 1 }));
  levels.forEach((l, i) => db.insert(schema.classLevels).values({ id: l.id, schoolId, name: l.name, shortName: l.short, section: l.section, order: l.order, nextLevelId: levels[i + 1]?.id ?? null, isFinal: i === levels.length - 1 }).run());
  const classes: { id: string; levelIdx: number; arm: string; name: string }[] = [];
  let tIdx = 0;
  levels.forEach((l, li) => l.arms.forEach((arm) => {
    const id = newId();
    const name = className(l.name, arm, l.arms.length);
    classes.push({ id, levelIdx: li, arm, name });
    db.insert(schema.classes).values({ id, schoolId, levelId: l.id, arm, name, campusId, teacherName: TEACHERS[tIdx++ % TEACHERS.length], capacity: 22 }).run();
  }));
  const p3a = classes.find((c) => c.name === "Primary 3A")!;
  db.update(schema.memberships).set({ assignedClassIds: [p3a.id] }).where(eq(schema.memberships.userId, userIds.teacher!)).run();

  // ── Fee categories ──
  const cat = (name: string, kind: "compulsory" | "optional" | "one_off" | "service" | "quantity", priority: number, discountable = true) => {
    const id = newId();
    db.insert(schema.feeCategories).values({ id, schoolId, name, kind, priority, discountable }).run();
    return id;
  };
  const C = {
    tuition: cat("Tuition", "compulsory", 10), dev: cat("Development levy", "compulsory", 20, false), pta: cat("PTA levy", "compulsory", 30, false),
    exam: cat("Examination & assessment", "compulsory", 25, false), books: cat("Books & learning materials", "compulsory", 35, false), ict: cat("ICT & digital learning", "compulsory", 28),
    medical: cat("Medical & first aid", "compulsory", 32, false), transport: cat("School bus", "service", 60, false), clubs: cat("Clubs & extra-curricular", "service", 65, false),
    meals: cat("Lunch plan", "service", 62, false), aftercare: cat("After-school care", "service", 64, false), uniform: cat("Uniforms", "quantity", 40, false), excursion: cat("Excursion", "optional", 45, false),
  };

  // ── Fee templates for first term; later terms copied with small uplift ──
  for (const l of levels) {
    const isPrimary = l.section === "primary";
    saveTemplate(owner, {
      termId: termIds[0]!, levelId: l.id, name: `${l.name} fees`, items: [
        { categoryId: C.tuition, label: "Tuition", amountKobo: N(l.fee), isOptional: false },
        { categoryId: C.dev, label: "Development levy", amountKobo: N(isPrimary ? 35_000 : 30_000), isOptional: false },
        { categoryId: C.pta, label: "PTA levy", amountKobo: N(5_000), isOptional: false },
        { categoryId: C.exam, label: "Examination & assessment", amountKobo: N(isPrimary ? 15_000 : 8_000), isOptional: false },
        { categoryId: C.books, label: "Books & learning materials", amountKobo: N(isPrimary ? 45_000 : 30_000), isOptional: false },
        { categoryId: C.ict, label: "ICT & digital learning", amountKobo: N(isPrimary ? 20_000 : 10_000), isOptional: false },
        { categoryId: C.medical, label: "Medical & first aid", amountKobo: N(7_500), isOptional: false },
        { categoryId: C.excursion, label: "Educational excursion", amountKobo: N(15_000), isOptional: true },
      ],
    });
  }
  copyTemplates(owner, termIds[0]!, termIds[1]!, 0);
  copyTemplates(owner, termIds[0]!, termIds[2]!, 0);
  copyTemplates(owner, termIds[0]!, termIds[3]!, 800); // 8% uplift for the new session
  copyTemplates(owner, termIds[0]!, termIds[4]!, 800);
  db.update(schema.feeTemplates).set({ createdAt: "2025-08-25T10:00:00Z" }).run();

  // ── Services ──
  const svc = (type: "bus" | "club" | "meal" | "aftercare", name: string, price: number, extra: Partial<typeof schema.services.$inferInsert> = {}) => {
    const id = newId();
    db.insert(schema.services).values({ id, schoolId, type, name, priceKobo: N(price), categoryId: type === "bus" ? C.transport : type === "club" ? C.clubs : type === "meal" ? C.meals : C.aftercare, ...extra }).run();
    return id;
  };
  const S = {
    busA: svc("bus", "Bus Route A · Lekki Phase 1", 95_000, { capacity: 18, stops: STOPS_A, coordinator: "Mr. Sunday (driver) · 0803 555 0101", schedule: "Mon–Fri, pick-up 6:45am, drop-off 3:30pm" }),
    busB: svc("bus", "Bus Route B · Ikate–Ilasan", 95_000, { capacity: 18, stops: STOPS_B, coordinator: "Mr. Ade (driver) · 0805 555 0202", schedule: "Mon–Fri, pick-up 6:40am, drop-off 3:35pm" }),
    busC: svc("bus", "Bus Route C · Ajah–Sangotedo", 120_000, { capacity: 18, stops: STOPS_C, coordinator: "Mr. Musa (driver) · 0806 555 0303", schedule: "Mon–Fri, pick-up 6:15am, drop-off 4:00pm" }),
    chess: svc("club", "Chess Club", 25_000, { capacity: 20, schedule: "Tuesdays, 2:30pm", coordinator: "Mr. Isaac Eze" }),
    coding: svc("club", "Young Coders (Scratch & Python)", 45_000, { capacity: 16, schedule: "Thursdays, 2:30pm", coordinator: "Mr. Paul Odum" }),
    ballet: svc("club", "Ballet & Dance", 35_000, { capacity: 15, schedule: "Wednesdays, 2:30pm", coordinator: "Miss Rita Bassey" }),
    football: svc("club", "Football Academy", 30_000, { capacity: 24, schedule: "Fridays, 2:30pm", coordinator: "Coach Emeka" }),
    lunch: svc("meal", "Hot Lunch Plan", 110_000, { schedule: "Daily" }),
    aftercare: svc("aftercare", "After-school Care (till 6pm)", 85_000, { capacity: 30, schedule: "Mon–Fri, 3:30–6:00pm" }),
  };

  // ── Discount schemes ──
  const scheme = (v: Omit<typeof schema.discountSchemes.$inferInsert, "id" | "schoolId">) => {
    const id = newId();
    db.insert(schema.discountSchemes).values({ id, schoolId, ...v }).run();
    return id;
  };
  const D = {
    sibling: scheme({ name: "Sibling discount (10%)", type: "sibling", valueType: "percent", value: 1000, categoryIds: [C.tuition], stackable: false, priority: 20, description: "10% off tuition for the second and subsequent children" }),
    staff: scheme({ name: "Staff child concession (50%)", type: "staff_child", valueType: "percent", value: 5000, categoryIds: [C.tuition], stackable: false, priority: 10, requiresApproval: true, description: "Half tuition for children of full-time staff" }),
    scholar: scheme({ name: "Brightfield Merit Scholarship", type: "scholarship", valueType: "percent", value: 10000, categoryIds: [C.tuition, C.ict], stackable: false, priority: 5, maxBeneficiaries: 3, sponsor: "Okonkwo Family Foundation", requiresApproval: true, description: "Full tuition & ICT for outstanding pupils" }),
    hardship: scheme({ name: "Hardship support", type: "hardship", valueType: "fixed", value: N(100_000), categoryIds: [C.tuition], stackable: true, priority: 30, requiresApproval: true, description: "Proprietor-approved support for families in difficulty" }),
    early: scheme({ name: "Early payment (3%)", type: "early_payment", valueType: "percent", value: 300, categoryIds: [C.tuition], stackable: true, priority: 40, active: false, description: "Disabled this session" }),
  };

  // ── Students & households ──
  type Kid = { id: string; hh: string; classIdx: number; payer: "prompt" | "late" | "partial" | "chronic"; admitTerm: number };
  const kids: Kid[] = [];
  const households: { id: string; payer: Kid["payer"]; surname: string }[] = [];
  const usedNames = new Set<string>();
  const startClassIdx = () => Math.floor(rand() * classes.length);
  let hhCount = 0;
  while (kids.length < 160) {
    const surname = pick(SURNAMES);
    const mf = pick(ADULT_F), mm = pick(ADULT_M);
    const payer: Kid["payer"] = rand() < 0.42 ? "prompt" : rand() < 0.5 ? "late" : rand() < 0.7 ? "partial" : "chronic";
    const admitTerm = hhCount < 96 ? 0 : hhCount < 102 ? 1 : hhCount < 105 ? 2 : 3;
    const at = `${termDefs[admitTerm]!.start}T08:00:00Z`;
    const g1Phone = phone();
    const { id: hhId } = createHousehold(owner, {
      name: `${surname} Family`, address: `${Math.floor(rand() * 40) + 1} ${pick(["Admiralty Way", "Fola Osibo Rd", "T.F. Kuboye St", "Durosinmi Etti Dr", "Bisola Durosinmi-Etti Dr", "Kusenla Rd", "Freedom Way"])}, Lekki`,
      guardians: [
        { title: "Mrs.", firstName: mf, lastName: surname, relationship: "Mother", phone: g1Phone, email: `${mf.toLowerCase()}.${surname.toLowerCase()}${hhCount}@example.com`, occupation: pick(OCCUPATIONS), preferredChannel: chance(0.8) ? "whatsapp" : chance(0.5) ? "sms" : "email", isBillingContact: true },
        { title: "Mr.", firstName: mm, lastName: surname, relationship: "Father", phone: phone(), occupation: pick(OCCUPATIONS), preferredChannel: "whatsapp", isEmergencyContact: true },
      ],
    }, db, at);
    if (chance(0.06)) db.update(schema.guardians).set({ optOutNonEssential: true }).where(eq(schema.guardians.householdId, hhId)).run();
    households.push({ id: hhId, payer, surname });
    const nKids = rand() < 0.62 ? 1 : rand() < 0.75 ? 2 : 3;
    let ci = admitTerm === 3 ? Math.floor(rand() * 3) + (hhCount % 2) : startClassIdx();
    for (let k = 0; k < nKids && kids.length < 160; k++) {
      const female = chance(0.5);
      let first = pick(female ? GIRLS : BOYS);
      while (usedNames.has(first + surname)) first = pick(female ? GIRLS : BOYS);
      usedNames.add(first + surname);
      const classIdx = Math.max(0, Math.min(classes.length - 1, ci));
      const lvl = classes[classIdx]!.levelIdx;
      const birthYear = 2025 - (lvl + 1) - (admitTerm >= 3 ? -1 : 0);
      const { id } = createStudent(owner, hhId, {
        firstName: first, lastName: surname, gender: female ? "female" : "male", dateOfBirth: `${birthYear}-${String(1 + Math.floor(rand() * 12)).padStart(2, "0")}-${String(1 + Math.floor(rand() * 27)).padStart(2, "0")}`,
        admissionDate: termDefs[admitTerm]!.start, classId: classes[classIdx]!.id, status: admitTerm === 0 ? "active" : "applicant",
        medicalNotes: chance(0.08) ? pick(["Peanut allergy — EpiPen in sick bay", "Asthmatic — inhaler in bag", "Lactose intolerant", "Sickle cell (AS) — keep hydrated"]) : undefined,
      }, { allowDuplicate: true, at });
      kids.push({ id, hh: hhId, classIdx, payer, admitTerm });
      ci -= 2 + Math.floor(rand() * 3);
    }
    hhCount++;
  }
  // Staff children
  const staffKid = kids.find((k) => k.admitTerm === 0)!;
  db.update(schema.students).set({ category: "staff_child" }).where(eq(schema.students.id, staffKid.id)).run();
  assignDiscount(owner, { studentId: staffKid.id, schemeId: D.staff, reason: "Child of Mrs. Kehinde Lawal (Nursery teacher)", at: "2025-09-01T09:00:00Z" });
  const scholars = kids.filter((k) => k.admitTerm === 0 && classes[k.classIdx]!.levelIdx >= 6).slice(3, 5);
  for (const s of scholars) assignDiscount(owner, { studentId: s.id, schemeId: D.scholar, reason: "Merit scholarship — top of class, 2024/25 assessment", at: "2025-09-01T09:00:00Z" });
  const hardshipKid = kids.find((k) => k.payer === "chronic" && k.admitTerm === 0);
  if (hardshipKid) assignDiscount(owner, { studentId: hardshipKid.id, schemeId: D.hardship, termId: termIds[2]!, reason: "Parent lost job — approved by proprietress for Third Term", at: "2026-04-10T09:00:00Z" });
  // Sibling discounts for younger siblings
  const byHh = new Map<string, Kid[]>();
  for (const k of kids) (byHh.get(k.hh) ?? byHh.set(k.hh, []).get(k.hh)!).push(k);
  for (const ks of byHh.values()) {
    [...ks].sort((a, b) => classes[b.classIdx]!.levelIdx - classes[a.classIdx]!.levelIdx).slice(1)
      .forEach((k) => assignDiscount(owner, { studentId: k.id, schemeId: D.sibling, reason: "Automatic sibling rule (2nd+ child)", at: termDefs[k.admitTerm]!.start + "T08:00:00Z" }));
  }

  // ── Inventory ──
  const items: { id: string; name: string; size: string | null; price: number }[] = [];
  const addItem = (name: string, category: "uniform" | "book" | "stationery", size: string | null, sku: string, price: number, cost: number, reorder: number, qty: number, replacementMonths: number | null = null) => {
    const id = newId();
    db.insert(schema.inventoryItems).values({ id, schoolId, name, category, size, sku, priceKobo: N(price), costKobo: N(cost), reorderLevel: reorder, quantity: 0, replacementMonths, createdAt: "2025-08-20T09:00:00Z" }).run();
    moveStock(owner, { itemId: id, type: "receive", quantity: qty, unitCostKobo: N(cost), note: "Opening stock", at: "2025-08-28T10:00:00Z" });
    items.push({ id, name, size, price });
    return id;
  };
  for (const sz of ["4-5", "6-7", "8-9", "10-11"]) addItem("Day uniform (shirt & shorts/pinafore)", "uniform", sz, `UNI-DAY-${sz}`, 18_500, 11_000, 6, 28, 12);
  for (const sz of ["4-5", "6-7", "8-9", "10-11"]) addItem("Sports kit", "uniform", sz, `UNI-SPT-${sz}`, 12_000, 7_200, 5, 20, 12);
  addItem("School cardigan", "uniform", "One size", "UNI-CRD", 15_000, 9_000, 5, 14, 18);
  addItem("Brightfield backpack", "stationery", null, "STN-BAG", 22_000, 14_000, 4, 9);
  addItem("Primary Mathematics (Bk 3)", "book", null, "BK-MTH-3", 6_500, 4_200, 8, 30);
  addItem("Nursery Phonics Workbook", "book", null, "BK-PHN-N", 5_000, 3_000, 8, 6);
  addItem("Exercise books (pack of 10)", "stationery", null, "STN-EXB-10", 3_500, 2_000, 20, 64);

  // ── Term-by-term simulation ──
  const subsFor = (termIdx: number, active: Kid[]) => {
    for (const k of active) {
      const lvl = classes[k.classIdx]!.levelIdx;
      if (chance(0.32)) {
        const route = pick([S.busA, S.busA, S.busB, S.busB, S.busC]);
        subscribe(owner, { studentId: k.id, serviceId: route, termId: termIds[termIdx]!, pickupPoint: pick(route === S.busA ? STOPS_A : route === S.busB ? STOPS_B : STOPS_C), at: termDefs[termIdx]!.start + "T07:00:00Z" });
      }
      if (lvl >= 4 && chance(0.25)) subscribe(owner, { studentId: k.id, serviceId: pick([S.chess, S.coding, S.ballet, S.football, S.football]), termId: termIds[termIdx]!, at: termDefs[termIdx]!.start + "T07:00:00Z" });
      if (chance(0.4)) subscribe(owner, { studentId: k.id, serviceId: S.lunch, termId: termIds[termIdx]!, at: termDefs[termIdx]!.start + "T07:00:00Z" });
      if (lvl <= 3 && chance(0.18)) subscribe(owner, { studentId: k.id, serviceId: S.aftercare, termId: termIds[termIdx]!, at: termDefs[termIdx]!.start + "T07:00:00Z" });
    }
  };

  const recordPaymentsFor = (termIdx: number, asOf: string) => {
    const t = termDefs[termIdx]!;
    for (const h of households) {
      const open = suggestAllocation(schoolId, h.id, Number.MAX_SAFE_INTEGER).plan;
      const owed = open.reduce((a, p) => a + p.amountKobo, 0);
      if (owed <= 0) continue;
      const plan: { frac: number; day: number }[] =
        h.payer === "prompt" ? [{ frac: 1, day: Math.floor(rand() * 18) }] :
        h.payer === "late" ? [{ frac: 0.6, day: 10 + Math.floor(rand() * 20) }, { frac: 1, day: 40 + Math.floor(rand() * 30) }] :
        h.payer === "partial" ? [{ frac: 0.5, day: 15 + Math.floor(rand() * 25) }, { frac: chance(0.5) ? 0.8 : 0.5, day: 55 + Math.floor(rand() * 25) }] :
        [{ frac: chance(0.5) ? 0.35 : 0, day: 30 + Math.floor(rand() * 40) }];
      let paidSoFar = 0;
      const stretch = termIdx === 3 ? 1.5 : 1; // the current term is still in progress
      for (const [si, step] of plan.entries()) {
        const date = addDays(t.start, Math.round((si > 0 || h.payer === "chronic" ? step.day * stretch : step.day)) - 7);
        if (date > asOf || date > TODAY) continue;
        // Whole payments settle exactly; part-payments are round sums (₦1,000s) as parents actually send.
        let target = step.frac >= 1 ? owed : Math.floor((owed * step.frac) / 100_000) * 100_000;
        if (h.payer === "prompt" && chance(0.08)) target += N(25_000); // occasional overpayment → credit
        const amount = target - paidSoFar;
        if (amount <= 0) continue;
        const method = pick(["bank_transfer", "bank_transfer", "bank_transfer", "pos", "cash", "online"] as const);
        recordPayment(chance(0.85) ? bursar : owner, {
          householdId: h.id, amountKobo: amount, method, transactionDate: date,
          reference: method === "bank_transfer" || method === "online" ? `TRF/${date.replace(/-/g, "")}/${Math.floor(rand() * 900000 + 100000)}` : method === "pos" ? `POS-${Math.floor(rand() * 90000 + 10000)}` : null,
          payerName: `${pick(["Mrs.", "Mr."])} ${h.surname}`, at: `${date}T${String(8 + Math.floor(rand() * 8)).padStart(2, "0")}:${String(Math.floor(rand() * 60)).padStart(2, "0")}:00Z`,
        });
        paidSoFar += amount;
      }
    }
  };

  const runTerm = (termIdx: number) => {
    const t = termDefs[termIdx]!;
    const active = kids.filter((k) => k.admitTerm <= termIdx);
    subsFor(termIdx, active.filter((k) => db.select().from(schema.students).where(eq(schema.students.id, k.id)).get()?.status === "active"));
    const gen = generateDraftInvoices(owner, { termId: termIds[termIdx]!, at: addDays(t.start, -14) + "T10:00:00Z" });
    const drafts = db.select({ id: schema.invoices.id }).from(schema.invoices).where(eq(schema.invoices.batchId, gen.batchId)).all().map((r) => r.id);
    publishInvoices(owner, drafts, { at: addDays(t.start, -12) + "T09:00:00Z", issueDate: addDays(t.start, -12) });
    // Uniform purchases for new pupils.
    for (const k of active.filter((x) => x.admitTerm === termIdx).slice(0, termIdx === 0 ? 22 : 6)) {
      const item = items.find((i) => i.name.startsWith("Day uniform") && i.size === pick(["4-5", "6-7", "8-9", "10-11"]))!;
      try {
        createAdHocInvoice(owner, { studentId: k.id, termId: termIds[termIdx]!, dueDate: t.due, publish: true, at: addDays(t.start, -5) + "T11:00:00Z", lines: [{ description: `${item.name} (${item.size})`, categoryId: C.uniform, quantity: 2, unitKobo: N(item.price), inventoryItemId: item.id }] });
      } catch { /* out of stock — fine for demo */ }
    }
  };

  const doPayroll = (period: string, final: "disbursed" | "approved" | "reviewed" | "draft") => {
    const payDate = `${period}-25`;
    const runId = preparePayroll(hr, period, payDate, { at: `${period}-20T09:00:00Z` });
    if (final === "draft") return;
    advancePayroll(hr, runId, "review", { at: `${period}-21T09:00:00Z` });
    if (final === "reviewed") return;
    advancePayroll(owner, runId, "approve", { at: `${period}-22T10:00:00Z` });
    if (final === "approved") return;
    advancePayroll(hr, runId, "disburse", { reference: `ZEN-SAL-${period.replace("-", "")}`, at: `${period}-25T11:00:00Z` });
  };

  // ── Staff ──
  const staffDefs: [string, string, string, string, number][] = [
    ["Bose", "Adeleke", "Class Teacher", "Teaching", 210_000], ["Ruth", "Okoye", "Class Teacher", "Teaching", 195_000], ["Kehinde", "Lawal", "Class Teacher", "Teaching", 195_000],
    ["Isaac", "Eze", "Class Teacher", "Teaching", 230_000], ["Joy", "Nnaji", "Class Teacher", "Teaching", 230_000], ["Rita", "Bassey", "Class Teacher", "Teaching", 220_000],
    ["Chinonso", "Agu", "Class Teacher", "Teaching", 235_000], ["Tayo", "Ajibade", "Class Teacher", "Teaching", 225_000], ["Paul", "Odum", "Class Teacher & ICT Lead", "Teaching", 260_000],
    ["Amaka", "Obi", "Class Teacher", "Teaching", 230_000], ["Yemi", "Sowande", "Class Teacher", "Teaching", 240_000], ["Lola", "Daramola", "Class Teacher", "Teaching", 245_000],
    ["Aliyu", "Hassan", "Class Teacher", "Teaching", 250_000], ["Ngozi", "Umeh", "Head Teacher", "Administration", 480_000], ["Tunde", "Bakare", "Bursar", "Administration", 350_000],
    ["Hadiza", "Sule", "Accountant", "Administration", 330_000], ["Grace", "Etim", "School Administrator", "Administration", 280_000], ["Folasade", "Ige", "HR & Payroll Officer", "Administration", 290_000],
    ["Mary", "Udo", "Teaching Assistant", "Teaching", 120_000], ["Esther", "Ojo", "Teaching Assistant", "Teaching", 120_000], ["Comfort", "Akpan", "Nanny (Creche)", "Support", 95_000],
    ["Blessing", "Iroko", "Nanny (Creche)", "Support", 95_000], ["Sunday", "Okon", "Bus Driver", "Transport", 110_000], ["Ade", "Salawu", "Bus Driver", "Transport", 110_000],
    ["Musa", "Bello", "Bus Driver", "Transport", 110_000], ["Patience", "Edet", "Cook", "Kitchen", 100_000], ["Victoria", "Nwafor", "Kitchen Assistant", "Kitchen", 80_000],
    ["Ibrahim", "Danladi", "Security", "Support", 90_000], ["John", "Ekpo", "Security", "Support", 90_000], ["Felicia", "Okafor", "Cleaner", "Support", 75_000],
  ];
  const BANKS = ["Access Bank", "GTBank", "Zenith Bank", "First Bank", "UBA", "Moniepoint MFB", "OPay", "Kuda MFB"];
  const staffIds: string[] = [];
  staffDefs.forEach(([f, l, title, dept, sal], i) => {
    const id = newId();
    staffIds.push(id);
    db.insert(schema.staff).values({
      id, schoolId, employeeId: `BFA-${String(i + 1).padStart(3, "0")}`, firstName: f, lastName: l, jobTitle: title, department: dept, costCentre: dept === "Teaching" ? "Academics" : dept,
      startDate: i < 28 ? "2024-09-01" : "2026-09-01", phone: phone(), email: `${f.toLowerCase()}.${l.toLowerCase()}@brightfield.example`, bankName: pick(BANKS),
      accountNumber: String(2000000000 + Math.floor(rand() * 999999999)), accountName: `${f} ${l}`, basicSalaryKobo: N(sal), pensionPin: `PEN${100200300400 + i}`,
    }).run();
  });
  const comp = (v: Omit<typeof schema.salaryComponents.$inferInsert, "id" | "schoolId">) => db.insert(schema.salaryComponents).values({ id: newId(), schoolId, ...v }).run();
  comp({ staffId: null, name: "Housing allowance", type: "allowance", calc: "percent_of_basic", value: 1500 });
  comp({ staffId: null, name: "Transport allowance", type: "allowance", calc: "percent_of_basic", value: 1000 });
  comp({ staffId: null, name: "Pension (employee 8%)", type: "deduction", calc: "percent_of_basic", value: 800, statutory: "pension" });
  comp({ staffId: null, name: "PAYE (estimated)", type: "deduction", calc: "fixed", value: 0, statutory: "paye" });
  comp({ staffId: staffIds[13]!, name: "Head teacher responsibility allowance", type: "allowance", calc: "fixed", value: N(50_000) });
  comp({ staffId: staffIds[8]!, name: "ICT lead allowance", type: "allowance", calc: "fixed", value: N(20_000) });
  comp({ staffId: null, name: "Christmas bonus (13th month, 50%)", type: "bonus", calc: "percent_of_basic", value: 5000, recurring: false, period: "2025-12" });
  db.insert(schema.staffLoans).values({ id: newId(), schoolId, staffId: staffIds[22]!, type: "advance", principalKobo: N(60_000), monthlyRecoveryKobo: N(20_000), reason: "Emergency medical bill", startPeriod: "2026-10", createdAt: "2026-09-28T09:00:00Z" }).run();
  db.insert(schema.staffLoans).values({ id: newId(), schoolId, staffId: staffIds[4]!, type: "loan", principalKobo: N(300_000), monthlyRecoveryKobo: N(25_000), reason: "Rent support loan", startPeriod: "2026-02", createdAt: "2026-01-20T09:00:00Z" }).run();

  // ── Expense categories & recurring patterns ──
  const ecat = (name: string, threshold?: number) => {
    const id = newId();
    db.insert(schema.expenseCategories).values({ id, schoolId, name, approvalThresholdKobo: threshold ? N(threshold) : null }).run();
    return id;
  };
  const E = {
    diesel: ecat("Diesel & generator"), power: ecat("Electricity (IKEDC)"), maint: ecat("Repairs & maintenance"), food: ecat("Kitchen & food supplies"),
    teach: ecat("Teaching materials"), clean: ecat("Cleaning & sanitation"), transport: ecat("Bus fuel & maintenance"), admin: ecat("Admin & stationery"),
    internet: ecat("Internet & software"), events: ecat("Events & excursions"), security: ecat("Security services"),
  };
  const monthlyExpenses = (month: string, upto: string) => {
    const mk = (day: number, payee: string, catId: string, desc: string, amount: number, method = "bank_transfer") => {
      const date = `${month}-${String(day).padStart(2, "0")}`;
      if (date > upto) return;
      const r = createExpense(chance(0.6) ? bursar : accountant, { date, payee, categoryId: catId, description: desc, amountKobo: N(amount), method }, { at: `${date}T12:00:00Z` });
      if (r.status === "submitted") decideExpense(owner, r.id, "approve", { at: `${date}T15:00:00Z` });
      if (date < addDays(TODAY, -10)) decideExpense(owner, r.id, "pay", { reference: `ZEN-${date.replace(/-/g, "")}-${Math.floor(rand() * 9000 + 1000)}`, at: `${date}T16:00:00Z` });
    };
    mk(3, "Total Energies Lekki", E.diesel, "Diesel for 60KVA generator", 280_000 + Math.floor(rand() * 120_000));
    mk(17, "Total Energies Lekki", E.diesel, "Diesel top-up", 140_000 + Math.floor(rand() * 90_000));
    mk(8, "Ikeja Electric (IKEDC)", E.power, "Prepaid electricity units", 160_000 + Math.floor(rand() * 60_000));
    mk(5, "Mama Put Wholesale Foods", E.food, "Rice, beans, oil, proteins for lunch plan", 380_000 + Math.floor(rand() * 140_000));
    mk(19, "Lekki Fresh Market", E.food, "Fresh produce & fruit", 95_000 + Math.floor(rand() * 40_000), "cash");
    mk(10, "Oando Station Ajah", E.transport, "Bus fuel — 3 routes", 190_000 + Math.floor(rand() * 70_000));
    mk(12, "Spectranet", E.internet, "School broadband & Google Workspace", 85_000);
    mk(14, "Sparkle Cleaning Services", E.clean, "Monthly cleaning contract", 120_000);
    mk(1, "Halogen Security", E.security, "Guard services", 180_000);
    if (chance(0.6)) mk(21, pick(["Mr. Biggs Plumbing", "Lekki Electricals", "Femi Carpentry Works"]), E.maint, pick(["Plumbing repairs — toilets block B", "Classroom fan & socket repairs", "Desk & chair repairs"]), 45_000 + Math.floor(rand() * 90_000));
    if (chance(0.5)) mk(15, "CSS Bookshop", E.teach, "Charts, flashcards & lab consumables", 60_000 + Math.floor(rand() * 80_000));
    mk(24, "Jumia Business", E.admin, "Printer toner & paper", 38_000 + Math.floor(rand() * 30_000));
  };

  // Term 1 (2025/26)
  runTerm(0);
  recordPaymentsFor(0, termDefs[0]!.end);
  for (const m of ["2025-09", "2025-10", "2025-11", "2025-12"]) { monthlyExpenses(m, "2025-12-31"); doPayroll(m, "disbursed"); }
  // Term 2
  saveRolloverDraft(owner, termIds[0]!, termIds[1]!, []);
  const ro1 = db.select().from(schema.rollovers).all().at(-1)!;
  publishRollover(owner, ro1.id, { at: "2026-01-02T09:00:00Z" });
  runTerm(1);
  recordPaymentsFor(1, termDefs[1]!.end);
  for (const m of ["2026-01", "2026-02", "2026-03"]) { monthlyExpenses(m, "2026-03-31"); doPayroll(m, "disbursed"); }
  // Term 3
  saveRolloverDraft(owner, termIds[1]!, termIds[2]!, []);
  publishRollover(owner, db.select().from(schema.rollovers).all().at(-1)!.id, { at: "2026-04-15T09:00:00Z" });
  runTerm(2);
  recordPaymentsFor(2, termDefs[2]!.end);
  for (const m of ["2026-04", "2026-05", "2026-06", "2026-07"]) { monthlyExpenses(m, "2026-07-31"); doPayroll(m, "disbursed"); }
  createExpense(bursar, { date: "2026-08-10", payee: "Lekki Builders Ltd", categoryId: E.maint, description: "Summer repainting of classrooms", amountKobo: N(1_850_000), method: "bank_transfer" }, { at: "2026-08-10T10:00:00Z", autoApprove: false });
  for (const m of ["2026-08"]) { monthlyExpenses(m, "2026-08-31"); doPayroll(m, "disbursed"); }
  // Session change rollover: P6 graduates, everyone promoted, one repeater, one withdrawal.
  const repeater = kids.find((k) => k.admitTerm === 0 && classes[k.classIdx]!.levelIdx === 5)!;
  const withdrawn = kids.find((k) => k.admitTerm === 0 && k.payer === "chronic" && classes[k.classIdx]!.levelIdx < 9 && k.id !== repeater.id);
  const overrides = [
    { studentId: repeater.id, action: "repeat" as const, fromClassId: classes[repeater.classIdx]!.id, toClassId: classes[repeater.classIdx]!.id, note: "Repeating on parents' request after assessment" },
    ...(withdrawn ? [{ studentId: withdrawn.id, action: "withdraw" as const, fromClassId: classes[withdrawn.classIdx]!.id, toClassId: null, note: "Relocating to Abuja" }] : []),
  ];
  saveRolloverDraft(owner, termIds[2]!, termIds[3]!, overrides);
  publishRollover(owner, db.select().from(schema.rollovers).all().at(-1)!.id, { at: "2026-08-28T09:00:00Z" });
  // Current term (2026/27 First Term)
  runTerm(3);
  recordPaymentsFor(3, TODAY);
  for (const m of ["2026-09", "2026-10"]) { monthlyExpenses(m, TODAY); doPayroll(m, "disbursed"); }
  monthlyExpenses("2026-11", TODAY);
  doPayroll("2026-11", "approved");
  monthlyExpenses("2026-12", TODAY);

  // Budgets for current term (diesel deliberately tight to trigger alerts).
  const budgets: [string, number][] = [[E.diesel, 1_900_000], [E.power, 750_000], [E.food, 2_100_000], [E.transport, 900_000], [E.internet, 360_000], [E.clean, 480_000], [E.security, 720_000], [E.maint, 400_000], [E.teach, 350_000], [E.admin, 200_000], [E.events, 500_000]];
  for (const [c, a] of budgets) saveBudget(owner, termIds[3]!, c, N(a));
  for (const [c, a] of budgets) saveBudget(owner, termIds[2]!, c, N(a));

  // A few notable live situations for the demo.
  const events = createExpense(bursar, { date: "2026-11-27", payee: "Funtopia Lekki", categoryId: E.events, description: "End-of-year party venue & entertainment deposit", amountKobo: N(650_000), method: "bank_transfer" }, { at: "2026-11-27T10:00:00Z" });
  void events; // left "submitted" for approval
  createExpense(bursar, { date: "2026-11-29", payee: "Lekki Electricals", categoryId: E.maint, description: "Replacement 60KVA generator alternator", amountKobo: N(2_400_000), method: "bank_transfer" }, { at: "2026-11-29T10:00:00Z" });
  // Duplicate-looking payment (same household, same amount, consecutive days) for the anomaly detector.
  const dupHh = households.find((h) => h.payer === "late")!;
  const p1 = recordPayment(bursar, { householdId: dupHh.id, amountKobo: N(150_000), method: "bank_transfer", transactionDate: "2026-11-24", reference: "TRF/20261124/771203", payerName: `Mrs. ${dupHh.surname}`, at: "2026-11-24T10:12:00Z" });
  recordPayment(owner, { householdId: dupHh.id, amountKobo: N(150_000), method: "bank_transfer", transactionDate: "2026-11-25", reference: "TRF/20261125/771288", payerName: `Mrs. ${dupHh.surname}`, at: "2026-11-25T09:40:00Z" });
  void p1;
  // A reversed payment (bounced cheque).
  const chequeHh = households.find((h) => h.payer === "partial")!;
  const bounced = recordPayment(bursar, { householdId: chequeHh.id, amountKobo: N(200_000), method: "cheque", transactionDate: "2026-10-14", reference: "CHQ 00045821", payerName: `Mr. ${chequeHh.surname}`, at: "2026-10-14T11:00:00Z" });
  reversePayment(owner, bounced.paymentId, "Cheque returned unpaid by bank (insufficient funds)");
  // An unallocated transfer waiting in the exception queue.
  const unknown = households.find((h) => h.payer === "prompt")!;
  recordPayment(bursar, { householdId: unknown.id, amountKobo: N(75_000), method: "bank_transfer", transactionDate: "2026-11-28", reference: "TRF/20261128/880021", payerName: "Ref: BFA EXTRA LESSONS", notes: "Parent says it's for extra lessons — confirm before allocating", allocations: [], at: "2026-11-28T09:00:00Z" });
  // A credit note
  const inv = db.select().from(schema.invoices).where(eq(schema.invoices.termId, termIds[3]!)).all().find((i) => i.balanceKobo > N(100_000));
  if (inv) {
    const line = db.select().from(schema.invoiceLines).where(eq(schema.invoiceLines.invoiceId, inv.id)).all().find((l) => l.description.startsWith("Books"));
    if (line) addAdjustment(owner, { invoiceId: inv.id, type: "waiver", amountKobo: N(15_000), lineId: line.id, reason: "Sibling already has the Primary books set — partial waiver", at: "2026-09-30T10:00:00Z" });
  }
  // Low stock: issue phonics workbooks
  const phonics = items.find((i) => i.name.startsWith("Nursery Phonics"))!;
  moveStock(owner, { itemId: phonics.id, type: "issue", quantity: 3, note: "Issued to Nursery 1A", at: "2026-11-20T09:00:00Z" });

  // Message templates and some history
  const tpl = (name: string, purpose: typeof schema.messageTemplates.$inferInsert["purpose"], body: string, essential = true) => {
    const id = newId();
    db.insert(schema.messageTemplates).values({ id, schoolId, name, purpose, body, essential }).run();
    return id;
  };
  const remId = tpl("Gentle fee reminder", "fee_reminder", "Dear {{parent_name}}, this is a friendly reminder from {{school_name}} that {{amount_due}} is outstanding for {{student_names}} (due {{due_date}}). Kindly pay to {{payment_instructions}} Thank you.");
  tpl("Firm reminder (30+ days)", "fee_reminder", "Dear {{parent_name}}, our records show {{amount_due}} outstanding for {{student_names}}, which was due on {{due_date}}. Please settle this week or contact the bursary to agree a plan. {{payment_instructions}}");
  tpl("Payment received", "payment_confirmation", "Dear {{parent_name}}, thank you — {{school_name}} has received your payment for {{student_names}}. Your receipt is attached.");
  tpl("Term opening notice", "term_opening", "Dear {{parent_name}}, {{school_name}} resumes for {{term}}. Fees for {{student_names}} are due by {{due_date}}. {{payment_instructions}}", true);
  tpl("Mid-term break & events", "notice", "Dear {{parent_name}}, please note the upcoming events at {{school_name}} this {{term}}. We look forward to seeing you!", false);
  sendMessages(bursar, {
    purpose: "fee_reminder", templateId: remId, confirmed: true, ignoreQuietHours: true,
    messages: households.slice(0, 14).map((h) => {
      const g = db.select().from(schema.guardians).where(eq(schema.guardians.householdId, h.id)).get()!;
      return { householdId: h.id, guardianId: g.id, channel: "whatsapp" as const, recipient: g.whatsapp ?? g.phone ?? "", recipientName: `${g.firstName} ${g.lastName}`, content: `Dear Mrs. ${h.surname}, this is a friendly reminder from Brightfield Academy about outstanding First Term fees. Thank you.` };
    }),
  });
  db.update(schema.messages).set({ createdAt: "2026-11-27T09:30:00Z", status: "delivered" }).run();

  // An upcoming-term applicant (new intake for Second Term)
  const { id: newHh } = createHousehold(owner, { name: "Adeoye Family", guardians: [{ title: "Dr.", firstName: "Bukola", lastName: "Adeoye", relationship: "Mother", phone: phone(), email: "bukola.adeoye@example.com", isBillingContact: true }] }, db, "2026-11-18T10:00:00Z");
  createStudent(owner, newHh, { firstName: "Oreoluwa", lastName: "Adeoye", gender: "female", dateOfBirth: "2021-03-14", admissionDate: "2027-01-04", classId: classes.find((c) => c.name === "Nursery 1A")!.id, status: "applicant" }, { at: "2026-11-18T10:00:00Z", allowDuplicate: true });

  refreshOverdue(schoolId, TODAY);
  const counts = {
    students: db.select().from(schema.students).all().length, invoices: db.select().from(schema.invoices).all().length,
    payments: db.select().from(schema.payments).all().length, expenses: db.select().from(schema.expenses).all().length,
  };
  console.log("Seed complete:", counts);
  console.log("Sign in at /login with owner@klas.demo / klas-demo (also bursar@, accountant@, admin@, teacher@, hr@, auditor@klas.demo).");
}

main();

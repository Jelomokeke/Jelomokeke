/**
 * Klas database schema.
 *
 * Conventions
 * - Every tenant-owned table carries `schoolId`; all service queries filter on it.
 * - Money is stored as integer kobo (₦1 = 100 kobo). Never floats.
 * - Timestamps are ISO-8601 strings (UTC); calendar dates are `YYYY-MM-DD`.
 * - Posted financial rows are never deleted — they are reversed / adjusted.
 */
import { sqliteTable, text, integer, index, uniqueIndex } from "drizzle-orm/sqlite-core";
import { sql } from "drizzle-orm";

const id = () => text("id").primaryKey();
const schoolId = () => text("school_id").notNull();
const createdAt = () => text("created_at").notNull().default(sql`(strftime('%Y-%m-%dT%H:%M:%fZ','now'))`);
const money = (name: string) => integer(name, { mode: "number" }).notNull().default(0);

// ─────────────────────────────── Tenancy & identity ───────────────────────────────

export type SchoolSettings = {
  arrearsOnInvoice: boolean; // show/include previous arrears in invoice payable total
  autoApplyCredits: boolean; // apply unallocated credit automatically when invoices publish
  expenseApprovalThresholdKobo: number; // expenses above this require approval by approver role
  discountApprovalThresholdKobo: number; // manual discounts above this need approval
  makerChecker: boolean; // preparer cannot approve own payroll / expenses
  paymentMethods: string[];
  quietHoursStart: string; // "20:00"
  quietHoursEnd: string; // "07:00"
  reminderMinDays: number; // minimum days between fee reminders to the same guardian
  budgetAlertThresholds: number[]; // percentages e.g. [80, 100]
  lateFeeEnabled: boolean;
  lateFeeKobo: number;
  dateFormat: "DD/MM/YYYY" | "YYYY-MM-DD" | "D MMM YYYY";
  watermarkSensitiveExports: boolean;
};

export const schools = sqliteTable("schools", {
  id: id(),
  name: text("name").notNull(),
  shortName: text("short_name").notNull(),
  motto: text("motto"),
  address: text("address"),
  city: text("city"),
  state: text("state"),
  phone: text("phone"),
  email: text("email"),
  website: text("website"),
  brandColor: text("brand_color").notNull().default("#2563EB"),
  currency: text("currency").notNull().default("NGN"),
  timezone: text("timezone").notNull().default("Africa/Lagos"),
  receiptPrefix: text("receipt_prefix").notNull().default("RCT"),
  invoicePrefix: text("invoice_prefix").notNull().default("INV"),
  expensePrefix: text("expense_prefix").notNull().default("EXP"),
  nextReceiptNo: integer("next_receipt_no").notNull().default(1),
  nextInvoiceNo: integer("next_invoice_no").notNull().default(1),
  nextExpenseNo: integer("next_expense_no").notNull().default(1),
  nextAdjustmentNo: integer("next_adjustment_no").notNull().default(1),
  nextAdmissionNo: integer("next_admission_no").notNull().default(1),
  admissionPrefix: text("admission_prefix").notNull().default("KLS"),
  bankName: text("bank_name"),
  bankAccountName: text("bank_account_name"),
  bankAccountNumber: text("bank_account_number"),
  receiptFooter: text("receipt_footer"),
  settings: text("settings", { mode: "json" }).$type<SchoolSettings>().notNull(),
  onboardingCompletedAt: text("onboarding_completed_at"),
  createdAt: createdAt(),
});

export const campuses = sqliteTable("campuses", {
  id: id(),
  schoolId: schoolId(),
  name: text("name").notNull(),
  address: text("address"),
  createdAt: createdAt(),
});

export const users = sqliteTable(
  "users",
  {
    id: id(),
    email: text("email").notNull(),
    name: text("name").notNull(),
    phone: text("phone"),
    passwordHash: text("password_hash").notNull(),
    failedLogins: integer("failed_logins").notNull().default(0),
    lockedUntil: text("locked_until"),
    lastLoginAt: text("last_login_at"),
    createdAt: createdAt(),
  },
  (t) => [uniqueIndex("users_email_uq").on(t.email)],
);

export const ROLES = [
  "proprietor",
  "bursar",
  "accountant",
  "administrator",
  "teacher",
  "hr",
  "auditor",
] as const;
export type Role = (typeof ROLES)[number];

export const memberships = sqliteTable(
  "memberships",
  {
    id: id(),
    userId: text("user_id").notNull(),
    schoolId: schoolId(),
    roles: text("roles", { mode: "json" }).$type<Role[]>().notNull(),
    /** Teachers: class ids they may see. Empty = none. */
    assignedClassIds: text("assigned_class_ids", { mode: "json" }).$type<string[]>().notNull().default(sql`'[]'`),
    status: text("status", { enum: ["active", "invited", "suspended"] }).notNull().default("active"),
    title: text("title"),
    createdAt: createdAt(),
  },
  (t) => [uniqueIndex("memberships_user_school_uq").on(t.userId, t.schoolId)],
);

export const authSessions = sqliteTable(
  "auth_sessions",
  {
    id: id(), // sha256 of the cookie token
    userId: text("user_id").notNull(),
    activeSchoolId: text("active_school_id"),
    expiresAt: text("expires_at").notNull(),
    userAgent: text("user_agent"),
    ip: text("ip"),
    createdAt: createdAt(),
  },
  (t) => [index("auth_sessions_user_idx").on(t.userId)],
);

// ─────────────────────────────── Academic structure ───────────────────────────────

export const academicSessions = sqliteTable("academic_sessions", {
  id: id(),
  schoolId: schoolId(),
  name: text("name").notNull(), // "2026/2027"
  startDate: text("start_date").notNull(),
  endDate: text("end_date").notNull(),
  status: text("status", { enum: ["draft", "active", "closed", "archived"] }).notNull().default("draft"),
  createdAt: createdAt(),
});

export const TERM_STATUSES = ["draft", "upcoming", "active", "closing", "closed", "archived"] as const;
export const terms = sqliteTable(
  "terms",
  {
    id: id(),
    schoolId: schoolId(),
    sessionId: text("session_id").notNull(),
    number: integer("number").notNull(), // 1, 2, 3
    name: text("name").notNull(), // "First Term"
    startDate: text("start_date").notNull(),
    endDate: text("end_date").notNull(),
    feeDueDate: text("fee_due_date").notNull(),
    status: text("status", { enum: TERM_STATUSES }).notNull().default("draft"),
    createdAt: createdAt(),
  },
  (t) => [index("terms_school_idx").on(t.schoolId)],
);

export const classLevels = sqliteTable("class_levels", {
  id: id(),
  schoolId: schoolId(),
  name: text("name").notNull(), // "Primary 3"
  shortName: text("short_name").notNull(), // "Pry 3"
  section: text("section", { enum: ["creche", "nursery", "primary"] }).notNull(),
  order: integer("order").notNull(),
  /** Promotion mapping: level a student moves to at the end of a session. null = graduates. */
  nextLevelId: text("next_level_id"),
  isFinal: integer("is_final", { mode: "boolean" }).notNull().default(false),
});

export const classes = sqliteTable(
  "classes",
  {
    id: id(),
    schoolId: schoolId(),
    levelId: text("level_id").notNull(),
    arm: text("arm").notNull().default("A"),
    name: text("name").notNull(), // "Primary 3A"
    campusId: text("campus_id"),
    teacherName: text("teacher_name"),
    capacity: integer("capacity").notNull().default(25),
    active: integer("active", { mode: "boolean" }).notNull().default(true),
  },
  (t) => [index("classes_school_idx").on(t.schoolId)],
);

// ─────────────────────────────── Students & households ───────────────────────────────

export const households = sqliteTable(
  "households",
  {
    id: id(),
    schoolId: schoolId(),
    code: text("code").notNull(), // "HH-0042" — also used as payment reference
    name: text("name").notNull(),
    address: text("address"),
    notes: text("notes"),
    createdAt: createdAt(),
  },
  (t) => [uniqueIndex("households_code_uq").on(t.schoolId, t.code)],
);

export const guardians = sqliteTable(
  "guardians",
  {
    id: id(),
    schoolId: schoolId(),
    householdId: text("household_id").notNull(),
    title: text("title"),
    firstName: text("first_name").notNull(),
    lastName: text("last_name").notNull(),
    relationship: text("relationship").notNull().default("Parent"),
    phone: text("phone"),
    whatsapp: text("whatsapp"),
    email: text("email"),
    occupation: text("occupation"),
    preferredChannel: text("preferred_channel", { enum: ["whatsapp", "sms", "email"] }).notNull().default("whatsapp"),
    isBillingContact: integer("is_billing_contact", { mode: "boolean" }).notNull().default(false),
    canPickup: integer("can_pickup", { mode: "boolean" }).notNull().default(true),
    isEmergencyContact: integer("is_emergency_contact", { mode: "boolean" }).notNull().default(false),
    optOutNonEssential: integer("opt_out_non_essential", { mode: "boolean" }).notNull().default(false),
    createdAt: createdAt(),
  },
  (t) => [index("guardians_household_idx").on(t.householdId)],
);

export const STUDENT_STATUSES = ["applicant", "active", "on_hold", "withdrawn", "transferred", "graduated", "archived"] as const;
export type StudentStatus = (typeof STUDENT_STATUSES)[number];

export const students = sqliteTable(
  "students",
  {
    id: id(),
    schoolId: schoolId(),
    householdId: text("household_id").notNull(),
    admissionNo: text("admission_no").notNull(),
    firstName: text("first_name").notNull(),
    middleName: text("middle_name"),
    lastName: text("last_name").notNull(),
    preferredName: text("preferred_name"),
    dateOfBirth: text("date_of_birth"),
    gender: text("gender", { enum: ["female", "male", "unspecified"] }).notNull().default("unspecified"),
    admissionDate: text("admission_date").notNull(),
    classId: text("class_id"),
    status: text("status", { enum: STUDENT_STATUSES }).notNull().default("active"),
    category: text("category", { enum: ["regular", "staff_child", "scholarship"] }).notNull().default("regular"),
    medicalNotes: text("medical_notes"), // restricted field
    notes: text("notes"),
    exitDate: text("exit_date"),
    exitReason: text("exit_reason"),
    createdAt: createdAt(),
  },
  (t) => [
    uniqueIndex("students_adm_uq").on(t.schoolId, t.admissionNo),
    index("students_household_idx").on(t.householdId),
    index("students_class_idx").on(t.classId),
  ],
);

export const studentTimeline = sqliteTable(
  "student_timeline",
  {
    id: id(),
    schoolId: schoolId(),
    studentId: text("student_id").notNull(),
    type: text("type").notNull(), // class_change | status | invoice | payment | discount | message | service | note
    title: text("title").notNull(),
    detail: text("detail"),
    refType: text("ref_type"),
    refId: text("ref_id"),
    actorName: text("actor_name"),
    occurredAt: text("occurred_at").notNull(),
  },
  (t) => [index("timeline_student_idx").on(t.studentId)],
);

// ─────────────────────────────── Fees, invoices & ledger ───────────────────────────────

export const feeCategories = sqliteTable("fee_categories", {
  id: id(),
  schoolId: schoolId(),
  name: text("name").notNull(),
  kind: text("kind", { enum: ["compulsory", "optional", "one_off", "service", "quantity"] }).notNull(),
  /** Allocation priority when auto-allocating payments (lower = paid first). */
  priority: integer("priority").notNull().default(50),
  discountable: integer("discountable", { mode: "boolean" }).notNull().default(true),
  active: integer("active", { mode: "boolean" }).notNull().default(true),
});

export const feeTemplates = sqliteTable(
  "fee_templates",
  {
    id: id(),
    schoolId: schoolId(),
    termId: text("term_id").notNull(),
    levelId: text("level_id").notNull(),
    name: text("name").notNull(),
    version: integer("version").notNull().default(1),
    updatedAt: text("updated_at"),
    createdAt: createdAt(),
  },
  (t) => [uniqueIndex("fee_templates_term_level_uq").on(t.termId, t.levelId)],
);

export const feeTemplateItems = sqliteTable("fee_template_items", {
  id: id(),
  templateId: text("template_id").notNull(),
  schoolId: schoolId(),
  categoryId: text("category_id").notNull(),
  label: text("label").notNull(),
  amountKobo: money("amount_kobo"),
  isOptional: integer("is_optional", { mode: "boolean" }).notNull().default(false),
  rule: text("rule", { enum: ["fixed", "per_unit"] }).notNull().default("fixed"),
  defaultQuantity: integer("default_quantity").notNull().default(1),
  sortOrder: integer("sort_order").notNull().default(0),
});

export const INVOICE_STATUSES = ["draft", "issued", "part_paid", "paid", "overdue", "cancelled", "disputed"] as const;
export type InvoiceStatus = (typeof INVOICE_STATUSES)[number];

export type InvoiceSnapshot = {
  generatedAt: string;
  templateId: string | null;
  templateVersion: number | null;
  templateName: string | null;
  lines: { label: string; category: string; quantity: number; unitKobo: number; amountKobo: number; discountKobo: number }[];
  discounts: { scheme: string; amountKobo: number; rule: string }[];
  arrearsBroughtForwardKobo: number;
  creditsAvailableKobo: number;
};

export const invoices = sqliteTable(
  "invoices",
  {
    id: id(),
    schoolId: schoolId(),
    number: text("number"), // assigned on publish
    studentId: text("student_id").notNull(),
    householdId: text("household_id").notNull(),
    termId: text("term_id").notNull(),
    kind: text("kind", { enum: ["term", "ad_hoc", "opening_balance"] }).notNull().default("term"),
    status: text("status", { enum: INVOICE_STATUSES }).notNull().default("draft"),
    issueDate: text("issue_date"),
    dueDate: text("due_date").notNull(),
    grossKobo: money("gross_kobo"),
    discountKobo: money("discount_kobo"),
    adjustmentKobo: money("adjustment_kobo"), // net debit(+)/credit(-) notes after publish
    totalKobo: money("total_kobo"), // gross - discount + adjustments
    paidKobo: money("paid_kobo"), // active allocations
    balanceKobo: money("balance_kobo"),
    arrearsBfKobo: money("arrears_bf_kobo"), // informational: prior balances at publish time
    snapshot: text("snapshot", { mode: "json" }).$type<InvoiceSnapshot>(),
    batchId: text("batch_id"),
    disputeNote: text("dispute_note"),
    cancelReason: text("cancel_reason"),
    createdBy: text("created_by"),
    publishedAt: text("published_at"),
    createdAt: createdAt(),
  },
  (t) => [
    uniqueIndex("invoices_number_uq").on(t.schoolId, t.number),
    index("invoices_student_idx").on(t.studentId),
    index("invoices_term_idx").on(t.schoolId, t.termId),
    index("invoices_household_idx").on(t.householdId),
  ],
);

export const invoiceLines = sqliteTable(
  "invoice_lines",
  {
    id: id(),
    schoolId: schoolId(),
    invoiceId: text("invoice_id").notNull(),
    categoryId: text("category_id"),
    kind: text("kind", { enum: ["fee", "service", "item", "adjustment", "opening_balance", "late_fee"] }).notNull().default("fee"),
    description: text("description").notNull(),
    quantity: integer("quantity").notNull().default(1),
    unitKobo: money("unit_kobo"),
    amountKobo: money("amount_kobo"), // quantity * unit
    discountKobo: money("discount_kobo"), // discounts applied at assessment
    creditNoteKobo: money("credit_note_kobo"), // waivers / credit notes after publish
    netKobo: money("net_kobo"), // amount - discount - creditNote
    paidKobo: money("paid_kobo"),
    priority: integer("priority").notNull().default(50),
    serviceSubscriptionId: text("service_subscription_id"),
    inventoryItemId: text("inventory_item_id"),
    sortOrder: integer("sort_order").notNull().default(0),
  },
  (t) => [index("invoice_lines_invoice_idx").on(t.invoiceId)],
);

export const invoiceDiscounts = sqliteTable(
  "invoice_discounts",
  {
    id: id(),
    schoolId: schoolId(),
    invoiceId: text("invoice_id").notNull(),
    invoiceLineId: text("invoice_line_id").notNull(),
    studentDiscountId: text("student_discount_id"),
    schemeId: text("scheme_id"),
    schemeName: text("scheme_name").notNull(),
    amountKobo: money("amount_kobo"),
  },
  (t) => [index("invoice_discounts_invoice_idx").on(t.invoiceId)],
);

export const invoiceAdjustments = sqliteTable(
  "invoice_adjustments",
  {
    id: id(),
    schoolId: schoolId(),
    number: text("number").notNull(), // DN-0001 / CN-0001
    invoiceId: text("invoice_id").notNull(),
    invoiceLineId: text("invoice_line_id"),
    type: text("type", { enum: ["debit", "credit", "waiver"] }).notNull(),
    amountKobo: money("amount_kobo"),
    reason: text("reason").notNull(),
    createdBy: text("created_by").notNull(),
    createdByName: text("created_by_name"),
    createdAt: createdAt(),
  },
  (t) => [index("invoice_adjustments_invoice_idx").on(t.invoiceId)],
);

export const PAYMENT_METHODS = ["cash", "bank_transfer", "pos", "cheque", "online", "other"] as const;
export const PAYMENT_STATUSES = ["pending", "confirmed", "partially_allocated", "allocated", "reversed", "failed"] as const;

export const payments = sqliteTable(
  "payments",
  {
    id: id(),
    schoolId: schoolId(),
    receiptNo: text("receipt_no").notNull(),
    householdId: text("household_id").notNull(),
    amountKobo: money("amount_kobo"),
    currency: text("currency").notNull().default("NGN"),
    method: text("method").notNull(),
    reference: text("reference"),
    payerName: text("payer_name"),
    payerPhone: text("payer_phone"),
    transactionDate: text("transaction_date").notNull(), // date on the bank alert / teller
    receivedAt: text("received_at").notNull(), // when Klas recorded it
    receivedBy: text("received_by"),
    receivedByName: text("received_by_name"),
    campusId: text("campus_id"),
    notes: text("notes"),
    status: text("status", { enum: PAYMENT_STATUSES }).notNull().default("confirmed"),
    allocatedKobo: money("allocated_kobo"),
    refundedKobo: money("refunded_kobo"),
    source: text("source", { enum: ["manual", "gateway", "import", "bank_statement"] }).notNull().default("manual"),
    idempotencyKey: text("idempotency_key"),
    reversedAt: text("reversed_at"),
    reversedBy: text("reversed_by"),
    reversalReason: text("reversal_reason"),
    createdAt: createdAt(),
  },
  (t) => [
    uniqueIndex("payments_receipt_uq").on(t.schoolId, t.receiptNo),
    uniqueIndex("payments_idem_uq").on(t.schoolId, t.idempotencyKey),
    index("payments_household_idx").on(t.householdId),
    index("payments_date_idx").on(t.schoolId, t.transactionDate),
  ],
);

export const allocations = sqliteTable(
  "allocations",
  {
    id: id(),
    schoolId: schoolId(),
    paymentId: text("payment_id"),
    creditId: text("credit_id"),
    invoiceId: text("invoice_id").notNull(),
    invoiceLineId: text("invoice_line_id").notNull(),
    studentId: text("student_id").notNull(),
    amountKobo: money("amount_kobo"),
    status: text("status", { enum: ["active", "reversed"] }).notNull().default("active"),
    createdBy: text("created_by"),
    createdAt: createdAt(),
    reversedAt: text("reversed_at"),
    reversalReason: text("reversal_reason"),
  },
  (t) => [
    index("allocations_payment_idx").on(t.paymentId),
    index("allocations_invoice_idx").on(t.invoiceId),
    index("allocations_student_idx").on(t.studentId),
  ],
);

/** Credits that do not originate from a payment (e.g. approved goodwill credit, refund reversal). */
export const credits = sqliteTable("credits", {
  id: id(),
  schoolId: schoolId(),
  householdId: text("household_id").notNull(),
  studentId: text("student_id"),
  sourceType: text("source_type", { enum: ["adjustment", "carry_forward", "import"] }).notNull(),
  sourceTermId: text("source_term_id"),
  sourceRef: text("source_ref"),
  amountKobo: money("amount_kobo"),
  usedKobo: money("used_kobo"),
  reason: text("reason"),
  createdBy: text("created_by"),
  createdAt: createdAt(),
});

export const refunds = sqliteTable("refunds", {
  id: id(),
  schoolId: schoolId(),
  paymentId: text("payment_id").notNull(),
  householdId: text("household_id").notNull(),
  amountKobo: money("amount_kobo"),
  method: text("method").notNull(),
  reference: text("reference"),
  reason: text("reason").notNull(),
  approvedBy: text("approved_by"),
  createdAt: createdAt(),
});

export const receiptEvents = sqliteTable("receipt_events", {
  id: id(),
  schoolId: schoolId(),
  paymentId: text("payment_id").notNull(),
  type: text("type", { enum: ["issued", "printed", "downloaded", "shared_whatsapp", "emailed"] }).notNull(),
  actorName: text("actor_name"),
  createdAt: createdAt(),
});

// ─────────────────────────────── Discounts & services ───────────────────────────────

export const discountSchemes = sqliteTable("discount_schemes", {
  id: id(),
  schoolId: schoolId(),
  name: text("name").notNull(),
  type: text("type", { enum: ["sibling", "staff_child", "scholarship", "hardship", "early_payment", "waiver", "other"] }).notNull(),
  valueType: text("value_type", { enum: ["percent", "fixed"] }).notNull(),
  /** percent: basis points (1000 = 10%); fixed: kobo */
  value: integer("value").notNull(),
  categoryIds: text("category_ids", { mode: "json" }).$type<string[]>().notNull().default(sql`'[]'`), // empty = all discountable
  stackable: integer("stackable", { mode: "boolean" }).notNull().default(false),
  priority: integer("priority").notNull().default(10),
  maxBeneficiaries: integer("max_beneficiaries"),
  sponsor: text("sponsor"),
  effectiveFrom: text("effective_from"),
  effectiveTo: text("effective_to"),
  requiresApproval: integer("requires_approval", { mode: "boolean" }).notNull().default(false),
  active: integer("active", { mode: "boolean" }).notNull().default(true),
  description: text("description"),
  createdAt: createdAt(),
});

export const studentDiscounts = sqliteTable(
  "student_discounts",
  {
    id: id(),
    schoolId: schoolId(),
    studentId: text("student_id").notNull(),
    schemeId: text("scheme_id").notNull(),
    termId: text("term_id"), // null = all terms within scheme effectiveness
    status: text("status", { enum: ["pending", "approved", "rejected", "revoked"] }).notNull().default("approved"),
    reason: text("reason"),
    requestedBy: text("requested_by"),
    approvedBy: text("approved_by"),
    createdAt: createdAt(),
  },
  (t) => [index("student_discounts_student_idx").on(t.studentId)],
);

export const services = sqliteTable("services", {
  id: id(),
  schoolId: schoolId(),
  type: text("type", { enum: ["bus", "club", "meal", "aftercare", "other"] }).notNull(),
  name: text("name").notNull(),
  description: text("description"),
  priceKobo: money("price_kobo"), // per term
  categoryId: text("category_id"),
  capacity: integer("capacity"),
  schedule: text("schedule"), // "Tue & Thu, 2:30pm"
  coordinator: text("coordinator"),
  stops: text("stops", { mode: "json" }).$type<string[]>().notNull().default(sql`'[]'`),
  active: integer("active", { mode: "boolean" }).notNull().default(true),
  createdAt: createdAt(),
});

export const serviceSubscriptions = sqliteTable(
  "service_subscriptions",
  {
    id: id(),
    schoolId: schoolId(),
    studentId: text("student_id").notNull(),
    serviceId: text("service_id").notNull(),
    termId: text("term_id").notNull(),
    startDate: text("start_date").notNull(),
    endDate: text("end_date"),
    pickupPoint: text("pickup_point"),
    priceKobo: money("price_kobo"),
    status: text("status", { enum: ["active", "ended", "paused"] }).notNull().default("active"),
    createdAt: createdAt(),
  },
  (t) => [index("subs_student_idx").on(t.studentId), index("subs_service_idx").on(t.serviceId, t.termId)],
);

// ─────────────────────────────── Term rollover ───────────────────────────────

export type RolloverDecision = {
  studentId: string;
  action: "promote" | "repeat" | "graduate" | "withdraw" | "hold" | "keep";
  fromClassId: string | null;
  toClassId: string | null;
  note?: string;
};

export type RolloverSummary = {
  promoted: number;
  repeated: number;
  graduated: number;
  withdrawn: number;
  held: number;
  kept: number;
  newIntake: number;
  arrearsCount: number;
  arrearsKobo: number;
  creditsCount: number;
  creditsKobo: number;
  exceptions: { studentId: string; name: string; issue: string }[];
};

export const rollovers = sqliteTable(
  "rollovers",
  {
    id: id(),
    schoolId: schoolId(),
    fromTermId: text("from_term_id").notNull(),
    toTermId: text("to_term_id").notNull(),
    isSessionChange: integer("is_session_change", { mode: "boolean" }).notNull().default(false),
    status: text("status", { enum: ["draft", "published", "rolled_back"] }).notNull().default("draft"),
    decisions: text("decisions", { mode: "json" }).$type<RolloverDecision[]>().notNull().default(sql`'[]'`),
    summary: text("summary", { mode: "json" }).$type<RolloverSummary>(),
    initiatedBy: text("initiated_by"),
    initiatedByName: text("initiated_by_name"),
    approvedBy: text("approved_by"),
    approvedByName: text("approved_by_name"),
    publishedAt: text("published_at"),
    rolledBackAt: text("rolled_back_at"),
    rollbackReason: text("rollback_reason"),
    createdAt: createdAt(),
  },
  (t) => [index("rollovers_terms_idx").on(t.fromTermId, t.toTermId)],
);

export const carryForwards = sqliteTable(
  "carry_forwards",
  {
    id: id(),
    schoolId: schoolId(),
    rolloverId: text("rollover_id").notNull(),
    studentId: text("student_id").notNull(),
    householdId: text("household_id").notNull(),
    fromTermId: text("from_term_id").notNull(),
    toTermId: text("to_term_id").notNull(),
    type: text("type", { enum: ["arrears", "credit"] }).notNull(),
    amountKobo: money("amount_kobo"),
    sourceInvoiceId: text("source_invoice_id"),
    sourcePaymentId: text("source_payment_id"),
    status: text("status", { enum: ["active", "rolled_back"] }).notNull().default("active"),
    createdAt: createdAt(),
  },
  (t) => [uniqueIndex("carry_forwards_uq").on(t.studentId, t.fromTermId, t.toTermId, t.type, t.rolloverId)],
);

// ─────────────────────────────── Inventory ───────────────────────────────

export const inventoryItems = sqliteTable("inventory_items", {
  id: id(),
  schoolId: schoolId(),
  name: text("name").notNull(),
  category: text("category", { enum: ["uniform", "book", "stationery", "other"] }).notNull(),
  variant: text("variant"),
  size: text("size"),
  sku: text("sku").notNull(),
  priceKobo: money("price_kobo"),
  costKobo: money("cost_kobo"),
  reorderLevel: integer("reorder_level").notNull().default(5),
  quantity: integer("quantity").notNull().default(0),
  replacementMonths: integer("replacement_months"),
  active: integer("active", { mode: "boolean" }).notNull().default(true),
  createdAt: createdAt(),
});

export const stockMovements = sqliteTable(
  "stock_movements",
  {
    id: id(),
    schoolId: schoolId(),
    itemId: text("item_id").notNull(),
    type: text("type", { enum: ["receive", "issue", "sale", "return", "damage", "adjust"] }).notNull(),
    quantity: integer("quantity").notNull(), // signed
    unitCostKobo: money("unit_cost_kobo"),
    studentId: text("student_id"),
    invoiceLineId: text("invoice_line_id"),
    note: text("note"),
    actorName: text("actor_name"),
    createdAt: createdAt(),
  },
  (t) => [uniqueIndex("stock_movements_line_uq").on(t.invoiceLineId), index("stock_item_idx").on(t.itemId)],
);

// ─────────────────────────────── Staff & payroll ───────────────────────────────

export const staff = sqliteTable("staff", {
  id: id(),
  schoolId: schoolId(),
  employeeId: text("employee_id").notNull(),
  firstName: text("first_name").notNull(),
  lastName: text("last_name").notNull(),
  jobTitle: text("job_title").notNull(),
  department: text("department").notNull(), // Teaching, Administration, Support, Transport, Kitchen
  costCentre: text("cost_centre"),
  employmentType: text("employment_type", { enum: ["full_time", "part_time", "contract"] }).notNull().default("full_time"),
  status: text("status", { enum: ["active", "on_leave", "exited"] }).notNull().default("active"),
  startDate: text("start_date").notNull(),
  phone: text("phone"),
  email: text("email"),
  bankName: text("bank_name"),
  accountNumber: text("account_number"),
  accountName: text("account_name"),
  basicSalaryKobo: money("basic_salary_kobo"), // monthly
  payCycle: text("pay_cycle", { enum: ["monthly", "weekly"] }).notNull().default("monthly"),
  pensionPin: text("pension_pin"),
  taxId: text("tax_id"),
  createdAt: createdAt(),
});

export const salaryComponents = sqliteTable("salary_components", {
  id: id(),
  schoolId: schoolId(),
  staffId: text("staff_id"), // null = applies to everyone (school-wide rule)
  name: text("name").notNull(),
  type: text("type", { enum: ["allowance", "deduction", "bonus"] }).notNull(),
  calc: text("calc", { enum: ["fixed", "percent_of_basic"] }).notNull(),
  /** fixed: kobo; percent: basis points */
  value: integer("value").notNull(),
  statutory: text("statutory", { enum: ["none", "pension", "paye", "nhf"] }).notNull().default("none"),
  recurring: integer("recurring", { mode: "boolean" }).notNull().default(true),
  period: text("period"), // one-off: "YYYY-MM"
  effectiveFrom: text("effective_from"),
  effectiveTo: text("effective_to"),
  active: integer("active", { mode: "boolean" }).notNull().default(true),
});

export const staffLoans = sqliteTable("staff_loans", {
  id: id(),
  schoolId: schoolId(),
  staffId: text("staff_id").notNull(),
  type: text("type", { enum: ["advance", "loan"] }).notNull(),
  principalKobo: money("principal_kobo"),
  monthlyRecoveryKobo: money("monthly_recovery_kobo"),
  recoveredKobo: money("recovered_kobo"),
  reason: text("reason"),
  status: text("status", { enum: ["active", "settled", "written_off"] }).notNull().default("active"),
  startPeriod: text("start_period").notNull(),
  createdAt: createdAt(),
});

export const PAYROLL_STATUSES = ["draft", "reviewed", "approved", "disbursed", "partially_disbursed", "cancelled"] as const;
export const payrollRuns = sqliteTable(
  "payroll_runs",
  {
    id: id(),
    schoolId: schoolId(),
    period: text("period").notNull(), // YYYY-MM
    payDate: text("pay_date").notNull(),
    status: text("status", { enum: PAYROLL_STATUSES }).notNull().default("draft"),
    grossKobo: money("gross_kobo"),
    deductionsKobo: money("deductions_kobo"),
    netKobo: money("net_kobo"),
    headcount: integer("headcount").notNull().default(0),
    preparedBy: text("prepared_by"),
    preparedByName: text("prepared_by_name"),
    reviewedBy: text("reviewed_by"),
    reviewedByName: text("reviewed_by_name"),
    approvedBy: text("approved_by"),
    approvedByName: text("approved_by_name"),
    disbursedAt: text("disbursed_at"),
    paymentReference: text("payment_reference"),
    notes: text("notes"),
    createdAt: createdAt(),
  },
  (t) => [uniqueIndex("payroll_runs_period_uq").on(t.schoolId, t.period)],
);

export type PayslipBreakdown = {
  allowances: { name: string; amountKobo: number }[];
  bonuses: { name: string; amountKobo: number }[];
  deductions: { name: string; amountKobo: number; statutory: string }[];
  loans: { loanId: string; label: string; amountKobo: number }[];
};

export const payrollLines = sqliteTable(
  "payroll_lines",
  {
    id: id(),
    schoolId: schoolId(),
    runId: text("run_id").notNull(),
    staffId: text("staff_id").notNull(),
    staffName: text("staff_name").notNull(),
    department: text("department").notNull(),
    basicKobo: money("basic_kobo"),
    allowancesKobo: money("allowances_kobo"),
    bonusesKobo: money("bonuses_kobo"),
    grossKobo: money("gross_kobo"),
    deductionsKobo: money("deductions_kobo"),
    loanRecoveryKobo: money("loan_recovery_kobo"),
    netKobo: money("net_kobo"),
    breakdown: text("breakdown", { mode: "json" }).$type<PayslipBreakdown>().notNull(),
    bankName: text("bank_name"),
    accountNumber: text("account_number"),
    accountName: text("account_name"),
    disbursementStatus: text("disbursement_status", { enum: ["pending", "paid", "failed"] }).notNull().default("pending"),
  },
  (t) => [index("payroll_lines_run_idx").on(t.runId)],
);

// ─────────────────────────────── Expenses & budgets ───────────────────────────────

export const expenseCategories = sqliteTable("expense_categories", {
  id: id(),
  schoolId: schoolId(),
  name: text("name").notNull(),
  approvalThresholdKobo: integer("approval_threshold_kobo"), // overrides school setting when set
  active: integer("active", { mode: "boolean" }).notNull().default(true),
});

export const EXPENSE_STATUSES = ["draft", "submitted", "approved", "rejected", "paid", "reversed"] as const;
export type ExpenseSplit = { categoryId: string; amountKobo: number; campusId?: string | null };

export const expenses = sqliteTable(
  "expenses",
  {
    id: id(),
    schoolId: schoolId(),
    number: text("number").notNull(),
    date: text("date").notNull(),
    payee: text("payee").notNull(),
    categoryId: text("category_id").notNull(),
    description: text("description").notNull(),
    amountKobo: money("amount_kobo"),
    method: text("method").notNull().default("bank_transfer"),
    campusId: text("campus_id"),
    termId: text("term_id"),
    status: text("status", { enum: EXPENSE_STATUSES }).notNull().default("submitted"),
    splits: text("splits", { mode: "json" }).$type<ExpenseSplit[]>(),
    recurring: text("recurring", { enum: ["none", "monthly", "termly"] }).notNull().default("none"),
    attachmentName: text("attachment_name"),
    attachmentPath: text("attachment_path"),
    recordedBy: text("recorded_by"),
    recordedByName: text("recorded_by_name"),
    approvedBy: text("approved_by"),
    approvedByName: text("approved_by_name"),
    approvedAt: text("approved_at"),
    paidAt: text("paid_at"),
    paymentReference: text("payment_reference"),
    rejectionReason: text("rejection_reason"),
    reversalReason: text("reversal_reason"),
    createdAt: createdAt(),
  },
  (t) => [uniqueIndex("expenses_number_uq").on(t.schoolId, t.number), index("expenses_date_idx").on(t.schoolId, t.date)],
);

export const budgets = sqliteTable(
  "budgets",
  {
    id: id(),
    schoolId: schoolId(),
    termId: text("term_id").notNull(),
    categoryId: text("category_id").notNull(),
    amountKobo: money("amount_kobo"),
    notes: text("notes"),
    createdAt: createdAt(),
  },
  (t) => [uniqueIndex("budgets_term_cat_uq").on(t.termId, t.categoryId)],
);

// ─────────────────────────────── Imports ───────────────────────────────

export type ImportRow = {
  index: number;
  values: Record<string, string>;
  errors: string[];
  warnings: string[];
  duplicateOf?: string | null;
  action: "create" | "update" | "skip";
};

export const importBatches = sqliteTable("import_batches", {
  id: id(),
  schoolId: schoolId(),
  type: text("type", { enum: ["students", "opening_balances", "payments"] }).notNull(),
  filename: text("filename").notNull(),
  status: text("status", { enum: ["uploaded", "mapping", "validating", "ready", "committed", "partially_committed", "failed"] }).notNull().default("uploaded"),
  headers: text("headers", { mode: "json" }).$type<string[]>().notNull(),
  mapping: text("mapping", { mode: "json" }).$type<Record<string, string>>().notNull().default(sql`'{}'`),
  rows: text("rows", { mode: "json" }).$type<ImportRow[]>().notNull(),
  result: text("result", { mode: "json" }).$type<{ created: number; updated: number; skipped: number; failed: number; testRun?: boolean }>(),
  uploadedBy: text("uploaded_by"),
  uploadedByName: text("uploaded_by_name"),
  committedAt: text("committed_at"),
  createdAt: createdAt(),
});

// ─────────────────────────────── Communications ───────────────────────────────

export const messageTemplates = sqliteTable("message_templates", {
  id: id(),
  schoolId: schoolId(),
  name: text("name").notNull(),
  purpose: text("purpose", { enum: ["fee_reminder", "payment_confirmation", "term_opening", "notice", "service_update", "invoice"] }).notNull(),
  essential: integer("essential", { mode: "boolean" }).notNull().default(true),
  body: text("body").notNull(),
  createdAt: createdAt(),
});

export const messages = sqliteTable(
  "messages",
  {
    id: id(),
    schoolId: schoolId(),
    batchId: text("batch_id"),
    templateId: text("template_id"),
    purpose: text("purpose").notNull(),
    guardianId: text("guardian_id"),
    householdId: text("household_id"),
    studentId: text("student_id"),
    channel: text("channel", { enum: ["whatsapp", "sms", "email"] }).notNull(),
    recipient: text("recipient").notNull(),
    recipientName: text("recipient_name"),
    content: text("content").notNull(),
    status: text("status", { enum: ["queued", "sent", "delivered", "failed", "skipped"] }).notNull().default("queued"),
    statusReason: text("status_reason"),
    createdBy: text("created_by"),
    createdByName: text("created_by_name"),
    createdAt: createdAt(),
  },
  (t) => [index("messages_household_idx").on(t.householdId), index("messages_school_date_idx").on(t.schoolId, t.createdAt)],
);

export const notifications = sqliteTable(
  "notifications",
  {
    id: id(),
    schoolId: schoolId(),
    /** Roles that should see this notification. */
    roles: text("roles", { mode: "json" }).$type<Role[]>().notNull(),
    type: text("type").notNull(), // budget | payroll | inventory | rollover | payment | import | term
    severity: text("severity", { enum: ["info", "success", "warning", "critical"] }).notNull().default("info"),
    title: text("title").notNull(),
    body: text("body"),
    link: text("link"),
    dedupeKey: text("dedupe_key"),
    readBy: text("read_by", { mode: "json" }).$type<string[]>().notNull().default(sql`'[]'`),
    createdAt: createdAt(),
  },
  (t) => [uniqueIndex("notifications_dedupe_uq").on(t.schoolId, t.dedupeKey)],
);

// ─────────────────────────────── Governance ───────────────────────────────

export const auditEvents = sqliteTable(
  "audit_events",
  {
    id: id(),
    schoolId: text("school_id"),
    actorId: text("actor_id"),
    actorName: text("actor_name"),
    action: text("action").notNull(), // payment.recorded, payment.reversed, invoice.published …
    entityType: text("entity_type").notNull(),
    entityId: text("entity_id"),
    summary: text("summary").notNull(),
    before: text("before", { mode: "json" }),
    after: text("after", { mode: "json" }),
    ip: text("ip"),
    createdAt: createdAt(),
  },
  (t) => [index("audit_school_date_idx").on(t.schoolId, t.createdAt), index("audit_entity_idx").on(t.entityType, t.entityId)],
);

export const savedViews = sqliteTable("saved_views", {
  id: id(),
  schoolId: schoolId(),
  userId: text("user_id").notNull(),
  page: text("page").notNull(),
  name: text("name").notNull(),
  query: text("query").notNull(),
  createdAt: createdAt(),
});

export const copilotFeedback = sqliteTable("copilot_feedback", {
  id: id(),
  schoolId: schoolId(),
  userId: text("user_id").notNull(),
  question: text("question").notNull(),
  intent: text("intent"),
  rating: text("rating", { enum: ["up", "down"] }).notNull(),
  comment: text("comment"),
  createdAt: createdAt(),
});

export const webhookEvents = sqliteTable(
  "webhook_events",
  {
    id: id(),
    schoolId: text("school_id"),
    provider: text("provider").notNull(),
    eventKey: text("event_key").notNull(), // provider reference — idempotency
    payload: text("payload", { mode: "json" }),
    outcome: text("outcome").notNull(),
    paymentId: text("payment_id"),
    createdAt: createdAt(),
  },
  (t) => [uniqueIndex("webhook_events_uq").on(t.provider, t.eventKey)],
);

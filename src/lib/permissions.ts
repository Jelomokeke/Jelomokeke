import type { Role } from "@/server/db/schema";

/**
 * Permission catalogue. Access is always evaluated at the permission level; roles are bundles.
 * High-risk actions (void receipt, approve payroll, publish rollover, edit closed period) have
 * their own elevated permissions.
 */
export const PERMISSIONS = {
  "dashboard.view": "View the overview dashboard",
  "students.view": "View student records",
  "students.manage": "Create and edit students and households",
  "students.view_contacts": "View guardian phone numbers and emails",
  "students.view_sensitive": "View medical / welfare notes",
  "fees.view": "View fee templates and invoices",
  "fees.manage": "Manage fee categories and templates",
  "invoices.publish": "Generate and publish invoices",
  "invoices.adjust": "Raise debit/credit notes, waivers and cancellations",
  "payments.view": "View payments and receipts",
  "payments.record": "Record payments and allocate them",
  "payments.reverse": "Reverse a posted payment (elevated)",
  "payments.refund": "Refund unallocated funds (elevated)",
  "discounts.manage": "Manage discount schemes and assign discounts",
  "discounts.approve": "Approve discounts above threshold",
  "services.view": "View service rosters and manifests",
  "services.manage": "Manage services and subscriptions",
  "rollover.prepare": "Prepare a term rollover",
  "rollover.publish": "Publish or roll back a term rollover (elevated)",
  "expenses.view": "View expenses",
  "expenses.create": "Record and submit expenses",
  "expenses.approve": "Approve, reject and mark expenses paid",
  "budgets.manage": "Create and edit budgets",
  "staff.view": "View staff directory",
  "staff.manage": "Manage staff records and salary components",
  "staff.view_bank": "View staff bank details",
  "payroll.view": "View payroll runs and payslips",
  "payroll.prepare": "Prepare and review payroll",
  "payroll.approve": "Approve payroll (elevated)",
  "payroll.disburse": "Mark payroll as disbursed",
  "inventory.view": "View inventory",
  "inventory.manage": "Receive, issue and adjust stock",
  "reports.financial": "View financial reports",
  "reports.operational": "View operational reports (rosters, manifests)",
  "reports.export": "Export reports",
  "comms.send": "Send messages and reminders",
  "comms.templates": "Manage message templates",
  "imports.run": "Run spreadsheet imports",
  "copilot.use": "Use Klas Copilot",
  "settings.manage": "Manage school settings and academic setup",
  "users.manage": "Invite users and manage roles",
  "audit.view": "View the audit log",
} as const;

export type Permission = keyof typeof PERMISSIONS;
const ALL = Object.keys(PERMISSIONS) as Permission[];

export const ROLE_LABELS: Record<Role, string> = {
  proprietor: "Proprietor / Owner",
  bursar: "Bursar / Finance Officer",
  accountant: "Accountant",
  administrator: "School Administrator",
  teacher: "Class Teacher",
  hr: "HR / Payroll Officer",
  auditor: "Auditor (read-only)",
};

export const ROLE_PERMISSIONS: Record<Role, Permission[]> = {
  proprietor: ALL,
  bursar: [
    "dashboard.view", "students.view", "students.manage", "students.view_contacts",
    "fees.view", "fees.manage", "invoices.publish", "invoices.adjust",
    "payments.view", "payments.record", "payments.reverse", "payments.refund",
    "discounts.manage", "services.view", "services.manage", "rollover.prepare",
    "expenses.view", "expenses.create", "budgets.manage", "inventory.view", "inventory.manage",
    "reports.financial", "reports.operational", "reports.export", "comms.send", "comms.templates",
    "imports.run", "copilot.use", "audit.view",
  ],
  accountant: [
    "dashboard.view", "students.view", "fees.view", "payments.view", "invoices.adjust",
    "expenses.view", "expenses.create", "expenses.approve", "budgets.manage",
    "staff.view", "payroll.view", "payroll.prepare", "inventory.view",
    "reports.financial", "reports.operational", "reports.export", "copilot.use", "audit.view",
  ],
  administrator: [
    "dashboard.view", "students.view", "students.manage", "students.view_contacts", "students.view_sensitive",
    "fees.view", "payments.view", "services.view", "services.manage", "rollover.prepare",
    "inventory.view", "inventory.manage", "reports.operational", "comms.send", "imports.run", "copilot.use",
  ],
  teacher: ["students.view", "services.view", "reports.operational"],
  hr: [
    "staff.view", "staff.manage", "staff.view_bank", "payroll.view", "payroll.prepare",
    "payroll.disburse", "expenses.view", "expenses.create", "copilot.use",
  ],
  auditor: [
    "dashboard.view", "students.view", "fees.view", "payments.view", "expenses.view", "staff.view",
    "payroll.view", "inventory.view", "services.view", "reports.financial", "reports.operational",
    "reports.export", "audit.view",
  ],
};

export function permissionsFor(roles: Role[]): Set<Permission> {
  const s = new Set<Permission>();
  for (const r of roles) for (const p of ROLE_PERMISSIONS[r] ?? []) s.add(p);
  return s;
}

export const PERMISSION_GROUPS: { label: string; prefix: string }[] = [
  { label: "Overview", prefix: "dashboard" },
  { label: "Students", prefix: "students" },
  { label: "Fees & invoices", prefix: "fees|invoices|discounts" },
  { label: "Payments", prefix: "payments" },
  { label: "Services", prefix: "services" },
  { label: "Rollover", prefix: "rollover" },
  { label: "Expenses & budgets", prefix: "expenses|budgets" },
  { label: "Staff & payroll", prefix: "staff|payroll" },
  { label: "Inventory", prefix: "inventory" },
  { label: "Reports", prefix: "reports" },
  { label: "Communications", prefix: "comms" },
  { label: "Data & AI", prefix: "imports|copilot" },
  { label: "Administration", prefix: "settings|users|audit" },
];

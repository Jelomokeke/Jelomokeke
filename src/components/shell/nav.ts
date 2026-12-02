import type { Permission } from "@/lib/permissions";

export type NavItem = { label: string; href: string; icon: string; perm?: Permission; anyPerm?: Permission[] };
export type NavGroup = { label: string; items: NavItem[] };

export const NAV: NavGroup[] = [
  { label: "Workspace", items: [
    { label: "Overview", href: "/", icon: "LayoutDashboard", perm: "dashboard.view" },
    { label: "Klas Copilot", href: "/copilot", icon: "Sparkles", perm: "copilot.use" },
  ] },
  { label: "Students & Families", items: [
    { label: "Students", href: "/students", icon: "GraduationCap", perm: "students.view" },
    { label: "Households", href: "/households", icon: "House", perm: "students.manage" },
    { label: "Services & rosters", href: "/services", icon: "Bus", perm: "services.view" },
  ] },
  { label: "Fees & Payments", items: [
    { label: "Record payment", href: "/payments/new", icon: "HandCoins", perm: "payments.record" },
    { label: "Payments", href: "/payments", icon: "Receipt", perm: "payments.view" },
    { label: "Invoices", href: "/invoices", icon: "FileText", perm: "fees.view" },
    { label: "Debtors", href: "/debtors", icon: "CircleDollarSign", perm: "reports.financial" },
    { label: "Fee setup", href: "/fees", icon: "Layers", perm: "fees.view" },
    { label: "Discounts", href: "/discounts", icon: "Percent", perm: "fees.view" },
  ] },
  { label: "Operations", items: [
    { label: "Term rollover", href: "/rollover", icon: "Repeat", perm: "rollover.prepare" },
    { label: "Expenses", href: "/expenses", icon: "Wallet", perm: "expenses.view" },
    { label: "Budgets", href: "/budgets", icon: "PiggyBank", perm: "expenses.view" },
    { label: "Staff", href: "/staff", icon: "Briefcase", perm: "staff.view" },
    { label: "Payroll", href: "/payroll", icon: "Banknote", perm: "payroll.view" },
    { label: "Inventory", href: "/inventory", icon: "Boxes", perm: "inventory.view" },
  ] },
  { label: "Insight & admin", items: [
    { label: "Reports", href: "/reports", icon: "ChartColumn", anyPerm: ["reports.financial", "reports.operational"] },
    { label: "Communications", href: "/communications", icon: "MessageSquare", perm: "comms.send" },
    { label: "Import data", href: "/import", icon: "Upload", perm: "imports.run" },
    { label: "Audit log", href: "/audit", icon: "ShieldCheck", perm: "audit.view" },
    { label: "Settings", href: "/settings", icon: "Settings", anyPerm: ["settings.manage", "users.manage"] },
  ] },
];

export function visibleNav(perms: Set<Permission>): NavGroup[] {
  return NAV.map((g) => ({ ...g, items: g.items.filter((i) => (i.perm ? perms.has(i.perm) : i.anyPerm ? i.anyPerm.some((p) => perms.has(p)) : true)) })).filter((g) => g.items.length);
}

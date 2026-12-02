import Link from "next/link";
import { ArrowUpRight, Download } from "lucide-react";
import { requireCtx } from "@/server/auth";
import { Card, PageHeader, Chip } from "@/components/ui";
import type { Permission } from "@/lib/permissions";

export const metadata = { title: "Reports" };

const CATALOGUE: { group: string; items: { title: string; desc: string; view?: string; csv?: string; perm: Permission }[] }[] = [
  { group: "Fees & collections", items: [
    { title: "Term financial summary", desc: "Assessed, discounts, collections, arrears, credits, expenses and payroll.", view: "/reports/term-summary", csv: "term-summary", perm: "reports.financial" },
    { title: "Collection summary", desc: "By class and payment channel, with rates and denominators.", view: "/reports/collections", csv: "collections", perm: "reports.financial" },
    { title: "Debtors / arrears aging", desc: "Student, household, class, due date and aging bucket.", view: "/debtors", csv: "debtors", perm: "reports.financial" },
    { title: "Payment transaction register", desc: "All receipts, allocations, reversals and references.", view: "/payments", csv: "payments", perm: "payments.view" },
    { title: "Invoice register", desc: "Every invoice for the term with gross, discount and balance.", view: "/invoices", csv: "invoices", perm: "fees.view" },
    { title: "Discount & scholarship register", desc: "Beneficiary, scheme, approval and amount.", view: "/discounts", csv: "discounts", perm: "fees.view" },
    { title: "Student fee statement", desc: "Printable per-student statement — open from any student profile.", view: "/students", perm: "fees.view" },
  ] },
  { group: "Operations", items: [
    { title: "Bus manifests", desc: "Route, pickup point, class, contact and service status.", view: "/services", perm: "services.view" },
    { title: "Club & service rosters", desc: "Participants, class and effective dates.", view: "/services", perm: "services.view" },
    { title: "Student list", desc: "Filterable class lists with optional balances.", view: "/students", csv: "students", perm: "students.view" },
  ] },
  { group: "Spending & payroll", items: [
    { title: "Monthly cash flow", desc: "Fees in vs expenses and payroll out, 12 months.", view: "/reports/cashflow", csv: "cashflow", perm: "reports.financial" },
    { title: "Expense register", desc: "Category, vendor, amount, status, approver, attachment.", view: "/expenses", csv: "expenses", perm: "expenses.view" },
    { title: "Budget variance", desc: "Budget, actual, committed, variance and utilisation.", view: "/budgets", csv: "budget", perm: "expenses.view" },
    { title: "Payroll register", desc: "Gross, allowances, deductions, net and disbursement — per run.", view: "/payroll", perm: "payroll.view" },
  ] },
  { group: "Governance", items: [{ title: "Audit activity report", desc: "Actor, action, entity, timestamp and before/after.", view: "/audit", csv: "audit", perm: "audit.view" }] },
];

export default async function Reports() {
  const ctx = await requireCtx();
  const canExport = ctx.permissions.has("reports.export");
  return (
    <div className="mx-auto max-w-[1300px]">
      <PageHeader crumbs={[{ label: "Insight" }, { label: "Reports" }]} title="Reports" subtitle="Every total reconciles to the transactions behind it. Exports include school identity, filters and generation time, and are logged." />
      {CATALOGUE.map((g) => {
        const items = g.items.filter((i) => ctx.permissions.has(i.perm));
        if (!items.length) return null;
        return (
          <section key={g.group} className="mb-6">
            <h2 className="mb-3 text-[15px] font-semibold">{g.group}</h2>
            <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
              {items.map((i) => (
                <Card key={i.title} className="flex flex-col p-5">
                  <div className="flex-1"><div className="font-semibold">{i.title}</div><p className="mt-1 text-[13px] text-muted">{i.desc}</p></div>
                  <div className="mt-4 flex items-center gap-2">
                    {i.view && <Link href={i.view} className="inline-flex items-center gap-1 rounded-full bg-line-2 px-3 py-1.5 text-[12.5px] font-medium hover:bg-line">Open<ArrowUpRight className="size-3.5" /></Link>}
                    {i.csv && canExport && <a href={`/api/v1/export/${i.csv}`} className="inline-flex items-center gap-1 rounded-full px-3 py-1.5 text-[12.5px] font-medium ring-1 ring-line hover:bg-line-2"><Download className="size-3.5" />CSV / Excel</a>}
                    <Chip icon={false} className="ml-auto">Print → PDF</Chip>
                  </div>
                </Card>
              ))}
            </div>
          </section>
        );
      })}
    </div>
  );
}

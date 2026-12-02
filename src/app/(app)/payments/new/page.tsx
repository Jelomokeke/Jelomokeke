import { requireCtx } from "@/server/auth";
import { listHouseholds } from "@/server/services/students";
import { getSchool } from "@/server/services/core";
import { PageHeader } from "@/components/ui";
import { today } from "@/lib/dates";
import { RecordPaymentForm } from "./form";

export const metadata = { title: "Record payment" };

export default async function RecordPayment({ searchParams }: { searchParams: Promise<{ household?: string }> }) {
  const ctx = await requireCtx("payments.record");
  const { household } = await searchParams;
  const school = getSchool(ctx.schoolId);
  const households = listHouseholds(ctx).map((h) => ({
    id: h.id, name: h.name, code: h.code, balance: h.balanceKobo,
    kids: h.students.filter((s) => s.status !== "archived").map((s) => `${s.firstName} ${s.lastName}`), payer: h.billingContact ? `${h.billingContact.title ?? ""} ${h.billingContact.firstName} ${h.billingContact.lastName}`.trim() : "",
  }));
  return (
    <div className="mx-auto max-w-[1280px]">
      <PageHeader crumbs={[{ label: "Fees & Payments" }, { label: "Payments", href: "/payments" }, { label: "Record payment" }]} title="Record a payment"
        subtitle="Find the family, enter what was received, and choose exactly which invoice items it pays. Anything not allocated is held as credit." />
      <RecordPaymentForm households={households} methods={school.settings.paymentMethods} defaultHousehold={household} today={today()} />
    </div>
  );
}

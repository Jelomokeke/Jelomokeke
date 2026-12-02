import { requireCtx } from "@/server/auth";
import { getSchool } from "@/server/services/core";
import { PageHeader, SegTabs } from "@/components/ui";
import { ProfileForm, PolicyForm } from "./client";
import { llmEnabled } from "@/server/services/copilot-llm";
import { SETTINGS_TABS } from "@/components/shell/settings-tabs";

export const metadata = { title: "Settings" };

export default async function Settings() {
  const ctx = await requireCtx("settings.manage");
  const s = getSchool(ctx.schoolId);
  return (
    <div className="mx-auto max-w-[1100px]">
      <PageHeader crumbs={[{ label: "Settings" }]} title="Settings" subtitle="School identity, numbering, payment instructions, approval thresholds and communication policy." />
      <div className="mb-5"><SegTabs active="School & policies" tabs={SETTINGS_TABS} /></div>
      <div className="grid gap-4 lg:grid-cols-2">
        <ProfileForm school={{ name: s.name, shortName: s.shortName, motto: s.motto ?? "", address: s.address ?? "", city: s.city ?? "", state: s.state ?? "", phone: s.phone ?? "", email: s.email ?? "", website: s.website ?? "", bankName: s.bankName ?? "", bankAccountName: s.bankAccountName ?? "", bankAccountNumber: s.bankAccountNumber ?? "", receiptFooter: s.receiptFooter ?? "", receiptPrefix: s.receiptPrefix, invoicePrefix: s.invoicePrefix, admissionPrefix: s.admissionPrefix, brandColor: s.brandColor }} />
        <PolicyForm settings={{ ...s.settings, expenseThreshold: String(s.settings.expenseApprovalThresholdKobo / 100), discountThreshold: String(s.settings.discountApprovalThresholdKobo / 100) }}
          integrations={{ copilot: llmEnabled(), gateway: Boolean(process.env.PAYSTACK_SECRET_KEY) }} />
      </div>
    </div>
  );
}

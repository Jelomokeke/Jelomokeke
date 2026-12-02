"use client";

import { useState } from "react";
import { buttonClass, Card, CardHeader, Field, Input, Textarea, Chip } from "@/components/ui";
import { useAction } from "@/components/client";
import { saveProfileAction, saveSettingsAction } from "@/server/actions/settings";

type Profile = Record<"name" | "shortName" | "motto" | "address" | "city" | "state" | "phone" | "email" | "website" | "bankName" | "bankAccountName" | "bankAccountNumber" | "receiptFooter" | "receiptPrefix" | "invoicePrefix" | "admissionPrefix" | "brandColor", string>;

export function ProfileForm({ school }: { school: Profile }) {
  const [f, setF] = useState(school);
  const [save, pending] = useAction(saveProfileAction);
  const fld = (k: keyof Profile, label: string, cls = "") => <Field label={label} className={cls}><Input value={f[k]} onChange={(e) => setF({ ...f, [k]: e.target.value })} /></Field>;
  return (
    <Card>
      <CardHeader title="School profile" subtitle="Shown on receipts, invoices, statements and exports" />
      <div className="grid gap-4 p-5 sm:grid-cols-2">
        {fld("name", "School name", "sm:col-span-2")}{fld("shortName", "Short name")}{fld("motto", "Motto")}{fld("address", "Address", "sm:col-span-2")}{fld("city", "City")}{fld("state", "State")}
        {fld("phone", "Phone")}{fld("email", "Email")}{fld("bankName", "Bank")}{fld("bankAccountNumber", "Account number")}{fld("bankAccountName", "Account name", "sm:col-span-2")}
        {fld("receiptPrefix", "Receipt prefix")}{fld("invoicePrefix", "Invoice prefix")}{fld("admissionPrefix", "Admission no. prefix")}
        <Field label="Brand colour"><div className="flex gap-2"><input type="color" value={f.brandColor} onChange={(e) => setF({ ...f, brandColor: e.target.value })} className="h-10 w-14 rounded-xl border border-line" aria-label="Brand colour" /><Input value={f.brandColor} onChange={(e) => setF({ ...f, brandColor: e.target.value })} /></div></Field>
        <Field label="Receipt footer" className="sm:col-span-2"><Textarea value={f.receiptFooter} onChange={(e) => setF({ ...f, receiptFooter: e.target.value })} /></Field>
      </div>
      <div className="flex justify-end px-5 pb-5"><button disabled={pending} onClick={() => save(f)} className={buttonClass("primary")}>Save profile</button></div>
    </Card>
  );
}

type Pol = { arrearsOnInvoice: boolean; autoApplyCredits: boolean; makerChecker: boolean; expenseThreshold: string; discountThreshold: string; quietHoursStart: string; quietHoursEnd: string; reminderMinDays: number; budgetAlertThresholds: number[]; watermarkSensitiveExports: boolean; paymentMethods: string[] };

export function PolicyForm({ settings, integrations }: { settings: Pol; integrations: { copilot: boolean; gateway: boolean } }) {
  const [f, setF] = useState<Pol>(settings);
  const [save, pending] = useAction(saveSettingsAction);
  const toggle = (k: keyof Pol, label: string, hint: string) => (
    <label className="flex items-start gap-3 rounded-2xl bg-line-2/50 p-3"><input type="checkbox" checked={Boolean(f[k])} onChange={(e) => setF({ ...f, [k]: e.target.checked })} className="mt-1" /><span><span className="text-[13.5px] font-medium">{label}</span><span className="block text-[12px] text-muted">{hint}</span></span></label>
  );
  const METHODS = ["cash", "bank_transfer", "pos", "cheque", "online", "other"];
  return (
    <div className="space-y-4">
      <Card>
        <CardHeader title="Financial controls" />
        <div className="space-y-3 p-5">
          {toggle("arrearsOnInvoice", "Show previous arrears on new invoices", "Included in the amount payable; arrears still sit on their original invoices.")}
          {toggle("makerChecker", "Maker-checker approvals", "The person who prepares payroll, expenses or a rollover can't approve it.")}
          {toggle("watermarkSensitiveExports", "Watermark sensitive exports", "Payroll, bank schedules and audit exports are marked confidential.")}
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="Expense approval above (₦)"><Input value={f.expenseThreshold} onChange={(e) => setF({ ...f, expenseThreshold: e.target.value })} /></Field>
            <Field label="Discount approval above (₦)"><Input value={f.discountThreshold} onChange={(e) => setF({ ...f, discountThreshold: e.target.value })} /></Field>
            <Field label="Budget alerts at (%)" hint="Comma-separated"><Input value={f.budgetAlertThresholds.join(", ")} onChange={(e) => setF({ ...f, budgetAlertThresholds: e.target.value.split(",").map((x) => Number(x.trim())).filter((x) => x > 0) })} /></Field>
          </div>
          <div><div className="mb-1.5 text-[13px] font-medium">Payment methods accepted</div><div className="flex flex-wrap gap-2">{METHODS.map((m) => <label key={m} className="flex items-center gap-1.5 rounded-full px-3 py-1 text-[12.5px] ring-1 ring-line"><input type="checkbox" checked={f.paymentMethods.includes(m)} onChange={(e) => setF({ ...f, paymentMethods: e.target.checked ? [...f.paymentMethods, m] : f.paymentMethods.filter((x) => x !== m) })} />{m.replace("_", " ")}</label>)}</div></div>
        </div>
      </Card>
      <Card>
        <CardHeader title="Parent communication" />
        <div className="grid gap-4 p-5 sm:grid-cols-3">
          <Field label="Quiet hours start"><Input type="time" value={f.quietHoursStart} onChange={(e) => setF({ ...f, quietHoursStart: e.target.value })} /></Field>
          <Field label="Quiet hours end"><Input type="time" value={f.quietHoursEnd} onChange={(e) => setF({ ...f, quietHoursEnd: e.target.value })} /></Field>
          <Field label="Min. days between reminders"><Input type="number" value={f.reminderMinDays} onChange={(e) => setF({ ...f, reminderMinDays: Number(e.target.value) })} /></Field>
        </div>
        <div className="flex justify-end px-5 pb-5"><button disabled={pending} onClick={() => save(f)} className={buttonClass("primary")}>Save policies</button></div>
      </Card>
      <Card className="p-5">
        <div className="mb-3 text-[14px] font-semibold">Integrations</div>
        <ul className="space-y-2 text-[13px]">
          <li className="flex justify-between"><span>Klas Copilot natural-language layer (Claude)</span><Chip tone={integrations.copilot ? "paid" : "neutral"}>{integrations.copilot ? "Connected" : "Set ANTHROPIC_API_KEY"}</Chip></li>
          <li className="flex justify-between"><span>Online payments webhook (Paystack-compatible)</span><Chip tone={integrations.gateway ? "paid" : "neutral"}>{integrations.gateway ? "Connected" : "Set PAYSTACK_SECRET_KEY"}</Chip></li>
          <li className="flex justify-between"><span>WhatsApp</span><Chip tone="info">Click-to-chat links</Chip></li>
        </ul>
      </Card>
    </div>
  );
}

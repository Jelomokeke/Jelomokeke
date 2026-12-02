"use client";

import { useState } from "react";
import { Plus, Pencil } from "lucide-react";
import { buttonClass, Field, Input, Select } from "@/components/ui";
import { Drawer, useAction } from "@/components/client";
import { addComponentAction, addLoanAction, saveStaffAction } from "@/server/actions/ops";

type S = { id?: string; employeeId?: string; firstName: string; lastName: string; jobTitle: string; department: string; startDate: string; phone: string; email: string; bankName: string; accountNumber: string; accountName: string; basicSalary: string; pensionPin: string; taxId: string };

export function StaffEditor({ staff }: { staff?: S }) {
  const [open, setOpen] = useState(false);
  const [f, setF] = useState<S>(staff ?? { firstName: "", lastName: "", jobTitle: "", department: "Teaching", startDate: new Date().toISOString().slice(0, 10), phone: "", email: "", bankName: "", accountNumber: "", accountName: "", basicSalary: "", pensionPin: "", taxId: "" });
  const [save, pending] = useAction(saveStaffAction, { onSuccess: () => setOpen(false) });
  const fld = (k: keyof S, label: string, props: Record<string, unknown> = {}) => <Field label={label}><Input value={f[k] ?? ""} onChange={(e) => setF({ ...f, [k]: e.target.value })} {...props} /></Field>;
  return (
    <>
      <button className={buttonClass(staff ? "secondary" : "primary")} onClick={() => setOpen(true)}>{staff ? <><Pencil className="size-4" />Edit</> : <><Plus className="size-4" />Add staff</>}</button>
      <Drawer open={open} onClose={() => setOpen(false)} title={staff ? "Edit staff record" : "Add staff"} width={620}
        footer={<><button className={buttonClass("ghost")} onClick={() => setOpen(false)}>Cancel</button><button className={buttonClass("primary")} disabled={pending} onClick={() => save({ ...f, employmentType: "full_time" })}>Save</button></>}>
        <div className="grid gap-4 sm:grid-cols-2">
          {fld("firstName", "First name")}{fld("lastName", "Last name")}{fld("jobTitle", "Job title")}
          <Field label="Department"><Select value={f.department} onChange={(e) => setF({ ...f, department: e.target.value })}>{["Teaching", "Administration", "Support", "Transport", "Kitchen"].map((d) => <option key={d}>{d}</option>)}</Select></Field>
          {fld("startDate", "Start date", { type: "date" })}{fld("phone", "Phone")}{fld("email", "Email")}
          {fld("basicSalary", "Basic salary / month (₦)")}{fld("bankName", "Bank")}{fld("accountNumber", "Account number (NUBAN)", { inputMode: "numeric", maxLength: 10 })}{fld("accountName", "Account name")}{fld("pensionPin", "Pension PIN")}{fld("taxId", "Tax ID")}
        </div>
      </Drawer>
    </>
  );
}

export function PayExtras({ staffId }: { staffId: string }) {
  const [open, setOpen] = useState<"loan" | "component" | null>(null);
  const [loan, setLoan] = useState({ type: "advance" as "advance" | "loan", principal: "", monthly: "", reason: "", startPeriod: new Date().toISOString().slice(0, 7) });
  const [comp, setComp] = useState({ name: "", type: "allowance" as "allowance" | "deduction" | "bonus", calc: "fixed" as "fixed" | "percent_of_basic", value: "", recurring: true, period: "" });
  const [saveLoan, p1] = useAction(addLoanAction, { onSuccess: () => setOpen(null) });
  const [saveComp, p2] = useAction(addComponentAction, { onSuccess: () => setOpen(null) });
  return (
    <div className="flex flex-wrap gap-2">
      <button className={buttonClass("secondary", "sm")} onClick={() => setOpen("component")}>Add pay component</button>
      <button className={buttonClass("secondary", "sm")} onClick={() => setOpen("loan")}>Record advance / loan</button>
      <Drawer open={open === "loan"} onClose={() => setOpen(null)} title="Salary advance or loan" footer={<button className={buttonClass("primary")} disabled={p1} onClick={() => saveLoan({ staffId, ...loan })}>Save</button>}>
        <div className="grid gap-4">
          <Field label="Type"><Select value={loan.type} onChange={(e) => setLoan({ ...loan, type: e.target.value as "advance" })}><option value="advance">Salary advance</option><option value="loan">Staff loan</option></Select></Field>
          <Field label="Amount (₦)"><Input value={loan.principal} onChange={(e) => setLoan({ ...loan, principal: e.target.value })} /></Field>
          <Field label="Monthly recovery (₦)"><Input value={loan.monthly} onChange={(e) => setLoan({ ...loan, monthly: e.target.value })} /></Field>
          <Field label="First recovery month"><Input type="month" value={loan.startPeriod} onChange={(e) => setLoan({ ...loan, startPeriod: e.target.value })} /></Field>
          <Field label="Reason"><Input value={loan.reason} onChange={(e) => setLoan({ ...loan, reason: e.target.value })} /></Field>
        </div>
      </Drawer>
      <Drawer open={open === "component"} onClose={() => setOpen(null)} title="Pay component" subtitle="Recurring components apply every month; one-offs apply to a single period." footer={<button className={buttonClass("primary")} disabled={p2} onClick={() => saveComp({ staffId, ...comp, period: comp.recurring ? undefined : comp.period })}>Save</button>}>
        <div className="grid gap-4">
          <Field label="Name"><Input value={comp.name} onChange={(e) => setComp({ ...comp, name: e.target.value })} /></Field>
          <Field label="Type"><Select value={comp.type} onChange={(e) => setComp({ ...comp, type: e.target.value as "allowance" })}><option value="allowance">Allowance</option><option value="bonus">Bonus</option><option value="deduction">Deduction</option></Select></Field>
          <Field label="Calculation"><Select value={comp.calc} onChange={(e) => setComp({ ...comp, calc: e.target.value as "fixed" })}><option value="fixed">Fixed amount (₦)</option><option value="percent_of_basic">% of basic</option></Select></Field>
          <Field label="Value"><Input value={comp.value} onChange={(e) => setComp({ ...comp, value: e.target.value })} /></Field>
          <label className="flex items-center gap-2 text-[13px]"><input type="checkbox" checked={comp.recurring} onChange={(e) => setComp({ ...comp, recurring: e.target.checked })} />Recurring</label>
          {!comp.recurring && <Field label="Period"><Input type="month" value={comp.period} onChange={(e) => setComp({ ...comp, period: e.target.value })} /></Field>}
        </div>
      </Drawer>
    </div>
  );
}

"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { Plus } from "lucide-react";
import { buttonClass, Field, Input } from "@/components/ui";
import { Drawer, useAction } from "@/components/client";
import { preparePayrollAction } from "@/server/actions/ops";

export function PrepareRun() {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const now = new Date();
  const [period, setPeriod] = useState(now.toISOString().slice(0, 7));
  const [payDate, setPayDate] = useState(`${now.toISOString().slice(0, 7)}-25`);
  const [go, pending] = useAction(preparePayrollAction, { onSuccess: (id) => router.push(`/payroll/${id}`) });
  return (
    <>
      <button className={buttonClass("primary")} onClick={() => setOpen(true)}><Plus className="size-4" />Prepare payroll</button>
      <Drawer open={open} onClose={() => setOpen(false)} title="Prepare a payroll run" subtitle="Builds payslips from basic salary, allowances, deductions and loan recoveries. Re-preparing a draft refreshes it." footer={<button className={buttonClass("primary")} disabled={pending} onClick={() => go(period, payDate)}>Prepare draft</button>}>
        <div className="grid gap-4">
          <Field label="Period"><Input type="month" value={period} onChange={(e) => { setPeriod(e.target.value); setPayDate(`${e.target.value}-25`); }} /></Field>
          <Field label="Pay date"><Input type="date" value={payDate} onChange={(e) => setPayDate(e.target.value)} /></Field>
        </div>
      </Drawer>
    </>
  );
}

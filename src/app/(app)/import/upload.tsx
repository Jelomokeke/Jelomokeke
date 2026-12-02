"use client";

import { useActionState, useState } from "react";
import { Download, FileSpreadsheet, LoaderCircle } from "lucide-react";
import { buttonClass, Callout, Card } from "@/components/ui";
import { uploadImportAction } from "@/server/actions/imports";
import { cn } from "@/lib/utils";

const TYPES = [
  { v: "students", l: "Students & guardians", d: "Admission details, class, guardian contact and optional opening balance." },
  { v: "opening_balances", l: "Opening balances", d: "Balances carried over from your old records, with a reconciliation check." },
  { v: "payments", l: "Historical payments", d: "Bank-statement style payments, auto-allocated oldest-first." },
];

export function UploadForm() {
  const [state, action, pending] = useActionState(uploadImportAction, null as { error?: string } | null);
  const [type, setType] = useState("students");
  const [name, setName] = useState("");
  return (
    <Card className="p-6">
      <form action={action} className="space-y-5">
        <div className="grid gap-3 md:grid-cols-3">
          {TYPES.map((t) => (
            <label key={t.v} className={cn("cursor-pointer rounded-2xl p-4 ring-1 transition", type === t.v ? "bg-cobalt-50 ring-cobalt-300" : "ring-line hover:ring-ink/20")}>
              <input type="radio" name="type" value={t.v} checked={type === t.v} onChange={() => setType(t.v)} className="sr-only" />
              <div className="font-semibold">{t.l}</div><div className="mt-1 text-[12.5px] text-muted">{t.d}</div>
              <a href={`/api/v1/import-template/${t.v}`} onClick={(e) => e.stopPropagation()} className="mt-3 inline-flex items-center gap-1 text-[12px] font-medium text-cobalt-700"><Download className="size-3" />Template</a>
            </label>
          ))}
        </div>
        <label className="flex cursor-pointer flex-col items-center justify-center gap-2 rounded-3xl border-2 border-dashed border-line p-8 text-center hover:border-cobalt-300 hover:bg-cobalt-50/30">
          <FileSpreadsheet className="size-8 text-cobalt-600" />
          <span className="text-[14px] font-medium">{name || "Choose a .xlsx or .csv file"}</span>
          <span className="text-[12px] text-muted">Up to 5 MB / 5,000 rows. Scanned PDFs need assisted extraction and human verification.</span>
          <input type="file" name="file" accept=".csv,.xlsx,.txt,.pdf" className="sr-only" onChange={(e) => setName(e.target.files?.[0]?.name ?? "")} />
        </label>
        {state?.error && <Callout tone="danger">{state.error}</Callout>}
        <div className="flex justify-end"><button className={buttonClass("primary", "lg")} disabled={pending || !name}>{pending && <LoaderCircle className="size-4 animate-spin" />}Upload & map columns</button></div>
      </form>
    </Card>
  );
}

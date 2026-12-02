"use client";

import { useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import { CircleCheck, CircleX, LoaderCircle, TriangleExclamationPoint, ArrowRight, ArrowLeft } from "lucide-react";
import { buttonClass, Card, Callout, Chip, Money, Select } from "@/components/ui";
import { Modal, useAction } from "@/components/client";
import { publishRolloverAction, saveRolloverAction } from "@/server/actions/ops";
import { naira } from "@/lib/money";
import { cn } from "@/lib/utils";
import type { PlanRow, PreflightCheck } from "@/server/services/rollover";
import type { RolloverDecision, RolloverSummary } from "@/server/db/schema";

const STEPS = ["Pre-flight", "Placement & exceptions", "Carry-forward preview", "Confirm & publish"];
const ACTIONS: { v: RolloverDecision["action"]; l: string }[] = [
  { v: "promote", l: "Promote" }, { v: "repeat", l: "Repeat class" }, { v: "graduate", l: "Graduate" }, { v: "withdraw", l: "Withdraw" }, { v: "hold", l: "Hold for review" }, { v: "keep", l: "Keep class" },
];

export function RolloverWizard({ fromTermId, toTermId, checks, rows, summary, classes, draftId, overrides, canPublish, sessionChange }: {
  fromTermId: string; toTermId: string; checks: PreflightCheck[]; rows: PlanRow[]; summary: RolloverSummary; classes: { id: string; name: string }[];
  draftId: string | null; overrides: RolloverDecision[]; canPublish: boolean; sessionChange: boolean;
}) {
  const router = useRouter();
  const [step, setStep] = useState(0);
  const [edits, setEdits] = useState<Record<string, RolloverDecision>>(() => Object.fromEntries(overrides.map((o) => [o.studentId, o])));
  const [filter, setFilter] = useState<"exceptions" | "all">("exceptions");
  const [confirm, setConfirm] = useState(false);
  const failing = checks.filter((c) => c.status === "fail");
  const [save, saving] = useAction(saveRolloverAction);
  const [publish, publishing] = useAction(publishRolloverAction, { onSuccess: () => router.push("/rollover") });
  const dirty = JSON.stringify(Object.values(edits).sort((a, b) => a.studentId.localeCompare(b.studentId))) !== JSON.stringify([...overrides].sort((a, b) => a.studentId.localeCompare(b.studentId)));
  const shown = useMemo(() => rows.filter((r) => filter === "all" || r.issues.length || edits[r.studentId]), [rows, filter, edits]);
  const setRow = (r: PlanRow, patch: Partial<RolloverDecision>) => {
    const cur = edits[r.studentId] ?? { studentId: r.studentId, action: r.action, fromClassId: r.fromClassId, toClassId: r.toClassId, note: r.note };
    const next = { ...cur, ...patch };
    if (patch.action === "repeat") next.toClassId = r.fromClassId;
    if (patch.action === "graduate" || patch.action === "withdraw") next.toClassId = null;
    setEdits({ ...edits, [r.studentId]: next });
  };
  const saveDraft = async () => { const res = await save(fromTermId, toTermId, Object.values(edits)); if (res.ok) router.refresh(); return res; };

  return (
    <div>
      <ol className="mb-5 flex flex-wrap gap-2">
        {STEPS.map((s, i) => (
          <li key={s}><button onClick={() => setStep(i)} className={cn("flex items-center gap-2 rounded-full px-4 py-2 text-[13px] font-medium ring-1 transition", i === step ? "bg-ink text-white ring-ink" : i < step ? "bg-white text-ink ring-cobalt-200" : "bg-white text-muted ring-line")}>
            <span className={cn("grid size-5 place-items-center rounded-full text-[11px]", i === step ? "bg-lime-accent text-ink" : "bg-line-2")}>{i + 1}</span>{s}
          </button></li>
        ))}
      </ol>

      {step === 0 && (
        <Card className="p-6">
          <h2 className="text-[16px] font-semibold">Pre-flight checklist</h2>
          <ul className="mt-4 space-y-2">
            {checks.map((c) => (
              <li key={c.key} className="flex items-start gap-3 rounded-2xl bg-line-2/50 p-3">
                {c.status === "pass" ? <CircleCheck className="mt-0.5 size-5 text-paid" /> : c.status === "warn" ? <TriangleExclamationPoint className="mt-0.5 size-5 text-pending" /> : <CircleX className="mt-0.5 size-5 text-owing" />}
                <div className="flex-1"><div className="text-[13.5px] font-medium">{c.label} <span className="sr-only">{c.status}</span></div><div className="text-[12.5px] text-muted">{c.detail}</div></div>
                {c.link && <a href={c.link} className="text-[12.5px] font-medium text-cobalt-700">Review</a>}
              </li>
            ))}
          </ul>
          {failing.length > 0 && <Callout tone="danger" className="mt-4">Resolve the failed checks before this rollover can be published. You can still explore the preview.</Callout>}
        </Card>
      )}

      {step === 1 && (
        <Card>
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-line-2 p-5">
            <div>
              <h2 className="text-[16px] font-semibold">Placement & exceptions</h2>
              <p className="text-[13px] text-muted">{sessionChange ? "Students follow your promotion map unless you override them here — nobody is moved silently." : "Students keep their classes; adjust only where needed."}</p>
            </div>
            <div className="flex items-center gap-2">
              <div className="inline-flex rounded-full bg-line-2 p-1 text-[12.5px]">
                <button onClick={() => setFilter("exceptions")} className={cn("rounded-full px-3 py-1", filter === "exceptions" && "bg-white shadow-card")}>Exceptions & edits ({rows.filter((r) => r.issues.length || edits[r.studentId]).length})</button>
                <button onClick={() => setFilter("all")} className={cn("rounded-full px-3 py-1", filter === "all" && "bg-white shadow-card")}>All students ({rows.length})</button>
              </div>
              <button disabled={!dirty || saving} onClick={saveDraft} className={buttonClass("primary", "sm")}>{saving && <LoaderCircle className="size-3.5 animate-spin" />}Save & recalculate</button>
            </div>
          </div>
          <div className="max-h-[560px] overflow-y-auto scrollbar-thin">
            <table className="w-full text-[13px]">
              <thead className="sticky top-0 bg-white"><tr className="text-left text-[12px] text-muted"><th className="px-5 py-2.5 font-medium">Student</th><th className="px-3 py-2.5 font-medium">From</th><th className="px-3 py-2.5 font-medium">Action</th><th className="px-3 py-2.5 font-medium">To</th><th className="px-3 py-2.5 text-right font-medium">Arrears</th><th className="px-5 py-2.5 font-medium">Issues</th></tr></thead>
              <tbody>
                {shown.map((r) => {
                  const e = edits[r.studentId];
                  const action = e?.action ?? r.action;
                  const toId = e ? e.toClassId : r.toClassId;
                  return (
                    <tr key={r.studentId} className={cn("border-t border-line-2", e && "bg-cobalt-50/40")}>
                      <td className="px-5 py-2"><div className="font-medium">{r.name}</div><div className="text-[11.5px] text-muted">{r.admissionNo}{r.note === "New intake" ? " · new intake" : ""}</div></td>
                      <td className="px-3 py-2">{r.fromClassName}</td>
                      <td className="px-3 py-2"><Select value={action} onChange={(ev) => setRow(r, { action: ev.target.value as RolloverDecision["action"] })} className="h-8 w-36 text-[12.5px]" aria-label={`Action for ${r.name}`}>{ACTIONS.map((a) => <option key={a.v} value={a.v}>{a.l}</option>)}</Select></td>
                      <td className="px-3 py-2">{["promote", "repeat", "keep", "hold"].includes(action) ? <Select value={toId ?? ""} onChange={(ev) => setRow(r, { toClassId: ev.target.value || null })} className="h-8 w-36 text-[12.5px]" aria-label={`Destination for ${r.name}`}><option value="">Needs placement</option>{classes.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</Select> : <span className="text-muted">{action === "graduate" ? "Alumni" : "Leaves school"}</span>}</td>
                      <td className="px-3 py-2 text-right">{r.arrearsKobo ? <Money kobo={r.arrearsKobo} /> : "—"}</td>
                      <td className="px-5 py-2">{r.issues.map((i) => <Chip key={i} tone="pending" className="mb-1 whitespace-normal">{i}</Chip>)}</td>
                    </tr>
                  );
                })}
                {!shown.length && <tr><td colSpan={6} className="py-10 text-center text-muted">No exceptions. Switch to “All students” to review every placement.</td></tr>}
              </tbody>
            </table>
          </div>
          {dirty && <div className="border-t border-line-2 p-4 text-[12.5px] text-pending-ink">You have unsaved changes — save to recalculate the preview.</div>}
        </Card>
      )}

      {step === 2 && (
        <div className="space-y-4">
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
            {[["Promoted", summary.promoted], ["Repeating", summary.repeated], ["Graduating", summary.graduated], ["Withdrawn", summary.withdrawn], ["Kept in class", summary.kept], ["New intake", summary.newIntake], ["On hold", summary.held], ["Exceptions", summary.exceptions.length]].map(([l, v]) => (
              <div key={l} className="card p-4"><div className="text-[12.5px] text-muted">{l}</div><div className="mt-1 font-display text-[26px] font-semibold num">{v}</div></div>
            ))}
          </div>
          <div className="grid gap-4 md:grid-cols-2">
            <Card className="p-5"><div className="text-[13px] text-muted">Arrears carried forward</div><div className="mt-1 font-display text-[28px] font-semibold num">{naira(summary.arrearsKobo)}</div><p className="mt-1 text-[12.5px] text-muted">{summary.arrearsCount} students. Each amount stays on its original invoice and gets an identifiable carry-forward entry referencing its source term — never a duplicate charge.</p></Card>
            <Card className="p-5"><div className="text-[13px] text-muted">Credits carried forward</div><div className="mt-1 font-display text-[28px] font-semibold num">{naira(summary.creditsKobo)}</div><p className="mt-1 text-[12.5px] text-muted">{summary.creditsCount} households. Original payment references are preserved.</p></Card>
          </div>
          <Card className="max-h-[420px] overflow-y-auto scrollbar-thin">
            <table className="w-full text-[13px]"><thead className="sticky top-0 bg-white"><tr className="text-left text-[12px] text-muted"><th className="px-5 py-2 font-medium">Student</th><th className="px-5 py-2 font-medium">Destination</th><th className="px-5 py-2 text-right font-medium">Arrears</th><th className="px-5 py-2 text-right font-medium">Credit</th></tr></thead>
              <tbody>{rows.filter((r) => r.arrearsKobo || r.creditKobo).map((r) => <tr key={r.studentId} className="border-t border-line-2"><td className="px-5 py-2">{r.name}</td><td className="px-5 py-2 text-muted">{r.toClassName}</td><td className="px-5 py-2 text-right">{r.arrearsKobo ? <Money kobo={r.arrearsKobo} /> : "—"}</td><td className="px-5 py-2 text-right">{r.creditKobo ? <Money kobo={r.creditKobo} /> : "—"}</td></tr>)}</tbody>
            </table>
          </Card>
        </div>
      )}

      {step === 3 && (
        <Card className="p-6">
          <h2 className="text-[16px] font-semibold">Confirm & publish</h2>
          <ul className="mt-4 space-y-2 text-[13.5px]">
            <li>• {summary.promoted} promoted, {summary.repeated} repeating, {summary.graduated} graduating to Alumni, {summary.withdrawn} withdrawn.</li>
            <li>• {naira(summary.arrearsKobo)} arrears and {naira(summary.creditsKobo)} credits recorded as carry-forwards — exactly once.</li>
            <li>• The source term closes and the destination term becomes active. Historical invoices, payments and statements are untouched.</li>
            <li>• Can be rolled back only until the first new-term invoice or payment is posted. After that, corrections are adjustments.</li>
          </ul>
          {failing.length > 0 && <Callout tone="danger" className="mt-4">Pre-flight has {failing.length} failing check(s).</Callout>}
          {dirty && <Callout tone="warning" className="mt-4">Save your placement changes first (step 2).</Callout>}
          {!canPublish && <Callout tone="info" className="mt-4">Publishing needs a user with rollover approval rights. Save the draft; your proprietor can publish it.</Callout>}
          <div className="mt-6 flex justify-end gap-2">
            <button className={buttonClass("secondary")} onClick={saveDraft} disabled={saving}>Save draft</button>
            {canPublish && <button className={buttonClass("primary")} disabled={!!failing.length || dirty} onClick={async () => { if (!draftId) { const r = await saveDraft(); if (!r.ok) return; } setConfirm(true); }}>Publish rollover</button>}
          </div>
        </Card>
      )}

      <div className="mt-5 flex justify-between">
        <button disabled={step === 0} onClick={() => setStep(step - 1)} className={buttonClass("ghost")}><ArrowLeft className="size-4" />Back</button>
        {step < 3 && <button onClick={() => setStep(step + 1)} className={buttonClass("dark")}>Next<ArrowRight className="size-4" /></button>}
      </div>
      <Modal open={confirm} onClose={() => setConfirm(false)} title="Publish this rollover?"
        footer={<><button className={buttonClass("ghost")} onClick={() => setConfirm(false)}>Cancel</button><button className={buttonClass("primary")} disabled={publishing} onClick={() => { router.refresh(); publish(draftId!); }}>{publishing && <LoaderCircle className="size-4 animate-spin" />}Publish</button></>}>
        The snapshot is locked and recorded with your name. Re-running this rollover later will be blocked to prevent duplicate carry-forwards.
      </Modal>
    </div>
  );
}

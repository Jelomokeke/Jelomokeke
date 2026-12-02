"use client";

import { useState } from "react";
import { Pencil, Plus, Wand } from "lucide-react";
import { buttonClass, Card, CardHeader, Field, Input, Select, Textarea } from "@/components/ui";
import { Drawer, useAction } from "@/components/client";
import { applySiblingAction, saveSchemeAction } from "@/server/actions/finance";

type Scheme = { id: string; name: string; type: string; valueType: "percent" | "fixed"; value: string; categoryIds: string[]; stackable: boolean; priority: number; maxBeneficiaries: number | null; sponsor: string | null; requiresApproval: boolean; active: boolean; description: string | null };

export function SchemeEditor({ categories, scheme }: { categories: { id: string; name: string }[]; scheme?: Scheme }) {
  const [open, setOpen] = useState(false);
  const [s, setS] = useState<Scheme>(scheme ?? { id: "", name: "", type: "other", valueType: "percent", value: "10", categoryIds: [], stackable: false, priority: 50, maxBeneficiaries: null, sponsor: null, requiresApproval: true, active: true, description: "" });
  const [save, pending] = useAction(saveSchemeAction, { onSuccess: () => setOpen(false) });
  return (
    <>
      <button className={buttonClass(scheme ? "ghost" : "primary", scheme ? "sm" : "md")} onClick={() => setOpen(true)}>{scheme ? <><Pencil className="size-3.5" />Edit</> : <><Plus className="size-4" />New scheme</>}</button>
      <Drawer open={open} onClose={() => setOpen(false)} title={scheme ? "Edit scheme" : "New discount scheme"}
        footer={<><button className={buttonClass("ghost")} onClick={() => setOpen(false)}>Cancel</button><button className={buttonClass("primary")} disabled={pending || !s.name} onClick={() => save({ ...s, id: s.id || undefined, type: s.type as never, sponsor: s.sponsor ?? undefined, description: s.description ?? undefined })}>Save</button></>}>
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Name" className="sm:col-span-2"><Input value={s.name} onChange={(e) => setS({ ...s, name: e.target.value })} /></Field>
          <Field label="Type"><Select value={s.type} onChange={(e) => setS({ ...s, type: e.target.value })}>{["sibling", "staff_child", "scholarship", "hardship", "early_payment", "waiver", "other"].map((t) => <option key={t} value={t}>{t.replace("_", " ")}</option>)}</Select></Field>
          <Field label="Value"><div className="flex gap-2"><Select value={s.valueType} onChange={(e) => setS({ ...s, valueType: e.target.value as "percent" | "fixed" })} className="w-28"><option value="percent">%</option><option value="fixed">₦</option></Select><Input value={s.value} onChange={(e) => setS({ ...s, value: e.target.value })} /></div></Field>
          <Field label="Priority" hint="Lower applies first"><Input type="number" value={s.priority} onChange={(e) => setS({ ...s, priority: Number(e.target.value) })} /></Field>
          <Field label="Max beneficiaries"><Input type="number" value={s.maxBeneficiaries ?? ""} onChange={(e) => setS({ ...s, maxBeneficiaries: e.target.value ? Number(e.target.value) : null })} /></Field>
          <Field label="Sponsor / funding source" className="sm:col-span-2"><Input value={s.sponsor ?? ""} onChange={(e) => setS({ ...s, sponsor: e.target.value })} /></Field>
          <div className="sm:col-span-2">
            <div className="mb-1.5 text-[13px] font-medium">Applies to categories <span className="font-normal text-muted">(none = all discountable)</span></div>
            <div className="flex flex-wrap gap-2">{categories.map((c) => <label key={c.id} className="flex items-center gap-1.5 rounded-full px-3 py-1 text-[12.5px] ring-1 ring-line"><input type="checkbox" checked={s.categoryIds.includes(c.id)} onChange={(e) => setS({ ...s, categoryIds: e.target.checked ? [...s.categoryIds, c.id] : s.categoryIds.filter((x) => x !== c.id) })} />{c.name}</label>)}</div>
          </div>
          <label className="flex items-center gap-2 text-[13px]"><input type="checkbox" checked={s.stackable} onChange={(e) => setS({ ...s, stackable: e.target.checked })} />Can stack with other discounts</label>
          <label className="flex items-center gap-2 text-[13px]"><input type="checkbox" checked={s.requiresApproval} onChange={(e) => setS({ ...s, requiresApproval: e.target.checked })} />Requires proprietor approval</label>
          <label className="flex items-center gap-2 text-[13px]"><input type="checkbox" checked={s.active} onChange={(e) => setS({ ...s, active: e.target.checked })} />Active</label>
          <Field label="Description" className="sm:col-span-2"><Textarea value={s.description ?? ""} onChange={(e) => setS({ ...s, description: e.target.value })} /></Field>
        </div>
      </Drawer>
    </>
  );
}

export function SiblingAutomation({ schemeId, schemeName, candidates }: { schemeId: string; schemeName: string; candidates: { studentId: string; name: string; className: string; reason: string }[] }) {
  const [sel, setSel] = useState(candidates.map((c) => c.studentId));
  const [go, pending] = useAction(applySiblingAction);
  return (
    <Card className="mt-4">
      <CardHeader title={<span className="flex items-center gap-2"><Wand className="size-4 text-cobalt-600" />Sibling rule preview</span>} subtitle={`${candidates.length} younger sibling(s) qualify for ${schemeName} but don't have it yet. Review before applying.`}
        action={<button disabled={pending || !sel.length} onClick={() => go(schemeId, sel)} className={buttonClass("primary", "sm")}>Apply to {sel.length}</button>} />
      <ul className="grid gap-2 p-5 sm:grid-cols-2">
        {candidates.map((c) => <li key={c.studentId}><label className="flex items-center gap-3 rounded-xl px-3 py-2 ring-1 ring-line text-[13px]"><input type="checkbox" checked={sel.includes(c.studentId)} onChange={(e) => setSel(e.target.checked ? [...sel, c.studentId] : sel.filter((x) => x !== c.studentId))} /><span className="flex-1"><b>{c.name}</b> · {c.className}<span className="block text-[11.5px] text-muted">{c.reason}</span></span></label></li>)}
      </ul>
    </Card>
  );
}

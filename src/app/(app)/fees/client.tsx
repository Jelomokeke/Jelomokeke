"use client";

import { useState } from "react";
import { Copy, Pencil, Plus, Trash } from "lucide-react";
import { buttonClass, Field, Input, Select } from "@/components/ui";
import { Drawer, useAction } from "@/components/client";
import { copyTemplatesAction, saveTemplateAction } from "@/server/actions/finance";
import { naira, parseNaira } from "@/lib/money";

type Item = { categoryId: string; label: string; amount: string; isOptional: boolean };

export function TemplateEditor({ termId, levelId, levelName, categories, initial }: { termId: string; levelId: string; levelName: string; categories: { id: string; name: string }[]; initial: { name: string; items: Item[] } | null }) {
  const [open, setOpen] = useState(false);
  const [name, setName] = useState(initial?.name ?? `${levelName} fees`);
  const [items, setItems] = useState<Item[]>(initial?.items ?? [{ categoryId: categories[0]?.id ?? "", label: "Tuition", amount: "", isOptional: false }]);
  const [save, pending] = useAction(saveTemplateAction, { onSuccess: () => setOpen(false) });
  const set = (i: number, p: Partial<Item>) => setItems((x) => x.map((it, j) => (j === i ? { ...it, ...p } : it)));
  const total = items.filter((i) => !i.isOptional).reduce((a, i) => a + (parseNaira(i.amount) ?? 0), 0);
  return (
    <>
      <button onClick={() => setOpen(true)} className={buttonClass("secondary", "sm")}><Pencil className="size-3.5" />{initial ? "Edit" : "Create"}</button>
      <Drawer open={open} onClose={() => setOpen(false)} title={`${levelName} fee template`} subtitle="Saving creates a new version. Already-published invoices are unaffected." width={680}
        footer={<><span className="mr-auto text-[13px] text-muted">Compulsory total: <b className="text-ink num">{naira(total)}</b></span><button className={buttonClass("ghost")} onClick={() => setOpen(false)}>Cancel</button><button className={buttonClass("primary")} disabled={pending} onClick={() => save({ termId, levelId, name, items })}>Save template</button></>}>
        <Field label="Template name"><Input value={name} onChange={(e) => setName(e.target.value)} /></Field>
        <div className="mt-5 space-y-2">
          <div className="grid grid-cols-[1.2fr_1fr_130px_80px_32px] gap-2 text-[12px] font-medium text-muted"><span>Item</span><span>Category</span><span>Amount (₦)</span><span>Optional</span><span /></div>
          {items.map((it, i) => (
            <div key={i} className="grid grid-cols-[1.2fr_1fr_130px_80px_32px] items-center gap-2">
              <Input value={it.label} onChange={(e) => set(i, { label: e.target.value })} aria-label="Item label" />
              <Select value={it.categoryId} onChange={(e) => set(i, { categoryId: e.target.value })} aria-label="Category">{categories.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</Select>
              <Input value={it.amount} onChange={(e) => set(i, { amount: e.target.value })} className="text-right num" aria-label="Amount" />
              <label className="flex justify-center"><input type="checkbox" checked={it.isOptional} onChange={(e) => set(i, { isOptional: e.target.checked })} aria-label="Optional" /></label>
              <button onClick={() => setItems((x) => x.filter((_, j) => j !== i))} className="grid size-8 place-items-center rounded-full text-muted hover:bg-line-2" aria-label="Remove"><Trash className="size-4" /></button>
            </div>
          ))}
          <button onClick={() => setItems((x) => [...x, { categoryId: categories[0]?.id ?? "", label: "", amount: "", isOptional: false }])} className={buttonClass("secondary", "sm", "mt-2")}><Plus className="size-4" />Add item</button>
        </div>
      </Drawer>
    </>
  );
}

export function CopyTemplates({ toTermId, terms }: { toTermId: string; terms: { id: string; label: string }[] }) {
  const [open, setOpen] = useState(false);
  const [from, setFrom] = useState(terms.at(-1)?.id ?? "");
  const [uplift, setUplift] = useState("0");
  const [go, pending] = useAction(copyTemplatesAction, { onSuccess: () => setOpen(false) });
  return (
    <>
      <button onClick={() => setOpen(true)} className={buttonClass("secondary")}><Copy className="size-4" />Copy from term</button>
      <Drawer open={open} onClose={() => setOpen(false)} title="Copy templates" subtitle="Bring forward last term's fees, optionally with a percentage increase (rounded to the nearest naira)."
        footer={<><button className={buttonClass("ghost")} onClick={() => setOpen(false)}>Cancel</button><button className={buttonClass("primary")} disabled={pending} onClick={() => go(from, toTermId, Number(uplift) || 0)}>Copy templates</button></>}>
        <div className="space-y-4">
          <Field label="Copy from"><Select value={from} onChange={(e) => setFrom(e.target.value)}>{terms.map((t) => <option key={t.id} value={t.id}>{t.label}</option>)}</Select></Field>
          <Field label="Increase (%)" hint="e.g. 8 for an 8% new-session increase"><Input type="number" value={uplift} onChange={(e) => setUplift(e.target.value)} /></Field>
        </div>
      </Drawer>
    </>
  );
}

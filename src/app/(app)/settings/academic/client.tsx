"use client";

import { useState } from "react";
import { Pencil, Plus } from "lucide-react";
import { buttonClass, Field, Input, Select } from "@/components/ui";
import { Drawer, useAction } from "@/components/client";
import { createSessionAction, saveClassAction, saveTermAction, setPromotionAction } from "@/server/actions/settings";

export function PromotionSelect({ levelId, value, options }: { levelId: string; value: string | null; options: { id: string; name: string }[] }) {
  const [go, pending] = useAction(setPromotionAction);
  return <Select disabled={pending} value={value ?? ""} onChange={(e) => go(levelId, e.target.value || null)} className="h-8 w-48 text-[12.5px]" aria-label="Promotes to"><option value="">Graduates (final level)</option>{options.map((o) => <option key={o.id} value={o.id}>{o.name}</option>)}</Select>;
}

type T = { id?: string; sessionId: string; number: number; name: string; startDate: string; endDate: string; feeDueDate: string };
export function TermEditor({ term }: { term: T }) {
  const [open, setOpen] = useState(false);
  const [t, setT] = useState(term);
  const [save, pending] = useAction(saveTermAction, { onSuccess: () => setOpen(false) });
  return (
    <>
      <button onClick={() => setOpen(true)} className={buttonClass("ghost", "sm")}><Pencil className="size-3.5" />Edit</button>
      <Drawer open={open} onClose={() => setOpen(false)} title={`Edit ${term.name}`} footer={<button className={buttonClass("primary")} disabled={pending} onClick={() => save(t)}>Save</button>}>
        <div className="grid gap-4">
          <Field label="Name"><Input value={t.name} onChange={(e) => setT({ ...t, name: e.target.value })} /></Field>
          <Field label="Start"><Input type="date" value={t.startDate} onChange={(e) => setT({ ...t, startDate: e.target.value })} /></Field>
          <Field label="End"><Input type="date" value={t.endDate} onChange={(e) => setT({ ...t, endDate: e.target.value })} /></Field>
          <Field label="Fees due" hint="Used as the due date on term invoices and for aging"><Input type="date" value={t.feeDueDate} onChange={(e) => setT({ ...t, feeDueDate: e.target.value })} /></Field>
        </div>
      </Drawer>
    </>
  );
}

export function NewSession() {
  const [open, setOpen] = useState(false);
  const y = new Date().getFullYear();
  const [s, setS] = useState({ name: `${y + 1}/${y + 2}`, startDate: `${y + 1}-09-07`, endDate: `${y + 2}-07-23`, terms: [
    { name: "First Term", startDate: `${y + 1}-09-07`, endDate: `${y + 1}-12-11`, feeDueDate: `${y + 1}-09-25` },
    { name: "Second Term", startDate: `${y + 2}-01-04`, endDate: `${y + 2}-04-01`, feeDueDate: `${y + 2}-01-22` },
    { name: "Third Term", startDate: `${y + 2}-04-19`, endDate: `${y + 2}-07-23`, feeDueDate: `${y + 2}-05-07` },
  ] });
  const [save, pending] = useAction(createSessionAction, { onSuccess: () => setOpen(false) });
  return (
    <>
      <button onClick={() => setOpen(true)} className={buttonClass("primary")}><Plus className="size-4" />New session</button>
      <Drawer open={open} onClose={() => setOpen(false)} title="New academic session" width={640} footer={<button className={buttonClass("primary")} disabled={pending} onClick={() => save(s)}>Create session</button>}>
        <div className="grid gap-4 sm:grid-cols-3">
          <Field label="Name"><Input value={s.name} onChange={(e) => setS({ ...s, name: e.target.value })} /></Field>
          <Field label="Starts"><Input type="date" value={s.startDate} onChange={(e) => setS({ ...s, startDate: e.target.value })} /></Field>
          <Field label="Ends"><Input type="date" value={s.endDate} onChange={(e) => setS({ ...s, endDate: e.target.value })} /></Field>
          {s.terms.map((t, i) => (
            <div key={i} className="grid gap-3 rounded-2xl bg-line-2/50 p-3 sm:col-span-3 sm:grid-cols-4">
              <Field label="Term"><Input value={t.name} onChange={(e) => setS({ ...s, terms: s.terms.map((x, j) => (j === i ? { ...x, name: e.target.value } : x)) })} /></Field>
              {(["startDate", "endDate", "feeDueDate"] as const).map((k) => <Field key={k} label={k === "feeDueDate" ? "Fees due" : k === "startDate" ? "Start" : "End"}><Input type="date" value={t[k]} onChange={(e) => setS({ ...s, terms: s.terms.map((x, j) => (j === i ? { ...x, [k]: e.target.value } : x)) })} /></Field>)}
            </div>
          ))}
        </div>
      </Drawer>
    </>
  );
}

export function ClassEditor({ levels }: { levels: { id: string; name: string }[] }) {
  const [open, setOpen] = useState(false);
  const [c, setC] = useState({ levelId: levels[0]?.id ?? "", arm: "B", teacherName: "", capacity: 22 });
  const [save, pending] = useAction(saveClassAction, { onSuccess: () => setOpen(false) });
  return (
    <>
      <button onClick={() => setOpen(true)} className={buttonClass("secondary", "sm")}><Plus className="size-3.5" />Add class / arm</button>
      <Drawer open={open} onClose={() => setOpen(false)} title="Add a class arm" footer={<button className={buttonClass("primary")} disabled={pending} onClick={() => save(c)}>Save</button>}>
        <div className="grid gap-4">
          <Field label="Level"><Select value={c.levelId} onChange={(e) => setC({ ...c, levelId: e.target.value })}>{levels.map((l) => <option key={l.id} value={l.id}>{l.name}</option>)}</Select></Field>
          <Field label="Arm"><Input value={c.arm} onChange={(e) => setC({ ...c, arm: e.target.value.toUpperCase().slice(0, 3) })} /></Field>
          <Field label="Class teacher"><Input value={c.teacherName} onChange={(e) => setC({ ...c, teacherName: e.target.value })} /></Field>
          <Field label="Capacity"><Input type="number" value={c.capacity} onChange={(e) => setC({ ...c, capacity: Number(e.target.value) })} /></Field>
        </div>
      </Drawer>
    </>
  );
}

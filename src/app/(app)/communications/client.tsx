"use client";

import { useState } from "react";
import { Plus, Pencil } from "lucide-react";
import { buttonClass, Field, Input, Select, Textarea } from "@/components/ui";
import { Drawer, useAction } from "@/components/client";
import { saveMessageTemplateAction } from "@/server/actions/comms";

type T = { id?: string; name: string; purpose: "fee_reminder" | "payment_confirmation" | "term_opening" | "notice" | "service_update" | "invoice"; body: string; essential: boolean };

export function TemplateEditor({ template }: { template?: T }) {
  const [open, setOpen] = useState(false);
  const [t, setT] = useState<T>(template ?? { name: "", purpose: "notice", body: "Dear {{parent_name}}, ", essential: false });
  const [save, pending] = useAction(saveMessageTemplateAction, { onSuccess: () => setOpen(false) });
  return (
    <>
      <button onClick={() => setOpen(true)} className={buttonClass(template ? "ghost" : "secondary", template ? "sm" : "md")}>{template ? <><Pencil className="size-3.5" />Edit</> : <><Plus className="size-4" />New template</>}</button>
      <Drawer open={open} onClose={() => setOpen(false)} title={template ? "Edit template" : "New template"} footer={<button className={buttonClass("primary")} disabled={pending || !t.name} onClick={() => save(t)}>Save</button>}>
        <div className="grid gap-4">
          <Field label="Name"><Input value={t.name} onChange={(e) => setT({ ...t, name: e.target.value })} /></Field>
          <Field label="Purpose"><Select value={t.purpose} onChange={(e) => setT({ ...t, purpose: e.target.value as T["purpose"] })}>{["fee_reminder", "payment_confirmation", "term_opening", "notice", "service_update", "invoice"].map((p) => <option key={p} value={p}>{p.replace("_", " ")}</option>)}</Select></Field>
          <Field label="Message" hint="Use placeholders like {{parent_name}}, {{amount_due}}, {{due_date}}"><Textarea value={t.body} onChange={(e) => setT({ ...t, body: e.target.value })} className="min-h-[160px]" /></Field>
          <label className="flex items-center gap-2 text-[13px]"><input type="checkbox" checked={t.essential} onChange={(e) => setT({ ...t, essential: e.target.checked })} />Essential (fee & safety notices still reach parents who opted out of non-essential messages)</label>
        </div>
      </Drawer>
    </>
  );
}

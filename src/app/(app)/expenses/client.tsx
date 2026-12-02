"use client";

import { useRef, useState } from "react";
import { Plus, Trash } from "lucide-react";
import { buttonClass, Field, Input, Select, Textarea } from "@/components/ui";
import { Drawer, useAction } from "@/components/client";
import { createExpenseAction } from "@/server/actions/ops";
import { naira, parseNaira } from "@/lib/money";

export function NewExpense({ categories }: { categories: { id: string; name: string }[] }) {
  const [open, setOpen] = useState(false);
  const [split, setSplit] = useState(false);
  const [amount, setAmount] = useState("");
  const [splits, setSplits] = useState<{ categoryId: string; amount: string }[]>([{ categoryId: categories[0]?.id ?? "", amount: "" }, { categoryId: categories[1]?.id ?? "", amount: "" }]);
  const form = useRef<HTMLFormElement>(null);
  const [save, pending] = useAction(createExpenseAction, { onSuccess: () => { setOpen(false); form.current?.reset(); setAmount(""); } });
  const splitTotal = splits.reduce((a, s) => a + (parseNaira(s.amount) ?? 0), 0);
  const submit = (mode: "submit" | "draft") => {
    if (!form.current) return;
    const fd = new FormData(form.current);
    fd.set("submit", mode);
    if (split) fd.set("splits", JSON.stringify(splits));
    save(fd);
  };
  return (
    <>
      <button className={buttonClass("primary")} onClick={() => setOpen(true)}><Plus className="size-4" />New expense</button>
      <Drawer open={open} onClose={() => setOpen(false)} title="Record an expense" subtitle="Attach the invoice or receipt as evidence. Large amounts go for approval automatically." width={600}
        footer={<><button className={buttonClass("ghost")} onClick={() => submit("draft")} disabled={pending}>Save draft</button><button className={buttonClass("primary")} disabled={pending || (split && splitTotal !== (parseNaira(amount) ?? 0))} onClick={() => submit("submit")}>Submit</button></>}>
        <form ref={form} className="grid gap-4 sm:grid-cols-2" onSubmit={(e) => e.preventDefault()}>
          <Field label="Date" required><Input type="date" name="date" defaultValue={new Date().toISOString().slice(0, 10)} /></Field>
          <Field label="Amount (₦)" required><Input name="amount" value={amount} onChange={(e) => setAmount(e.target.value)} inputMode="decimal" /></Field>
          <Field label="Payee / vendor" required className="sm:col-span-2"><Input name="payee" /></Field>
          <Field label="Category" required><Select name="categoryId">{categories.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</Select></Field>
          <Field label="Payment method"><Select name="method"><option value="bank_transfer">Bank transfer</option><option value="cash">Cash (petty cash)</option><option value="pos">Card / POS</option><option value="cheque">Cheque</option></Select></Field>
          <Field label="Description" required className="sm:col-span-2"><Textarea name="description" /></Field>
          <Field label="Recurring"><Select name="recurring"><option value="none">One-off</option><option value="monthly">Monthly</option><option value="termly">Every term</option></Select></Field>
          <Field label="Evidence (PDF or image, ≤5 MB)"><input type="file" name="attachment" accept="application/pdf,image/*" className="text-[13px]" /></Field>
          <label className="flex items-center gap-2 text-[13px] sm:col-span-2"><input type="checkbox" checked={split} onChange={(e) => setSplit(e.target.checked)} />Split across several categories</label>
          {split && (
            <div className="space-y-2 sm:col-span-2">
              {splits.map((s, i) => (
                <div key={i} className="grid grid-cols-[minmax(0,1fr)_140px_32px] gap-2">
                  <Select value={s.categoryId} onChange={(e) => setSplits(splits.map((x, j) => (j === i ? { ...x, categoryId: e.target.value } : x)))} aria-label="Split category">{categories.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</Select>
                  <Input value={s.amount} onChange={(e) => setSplits(splits.map((x, j) => (j === i ? { ...x, amount: e.target.value } : x)))} aria-label="Split amount" className="text-right" />
                  <button type="button" onClick={() => setSplits(splits.filter((_, j) => j !== i))} className="grid size-9 place-items-center rounded-full text-muted hover:bg-line-2" aria-label="Remove split"><Trash className="size-4" /></button>
                </div>
              ))}
              <div className="flex items-center justify-between text-[12.5px]"><button type="button" onClick={() => setSplits([...splits, { categoryId: categories[0]?.id ?? "", amount: "" }])} className="text-cobalt-700">+ Add split</button><span className={splitTotal !== (parseNaira(amount) ?? 0) ? "text-owing-ink" : "text-muted"}>{naira(splitTotal)} of {naira(parseNaira(amount) ?? 0)}</span></div>
            </div>
          )}
        </form>
      </Drawer>
    </>
  );
}

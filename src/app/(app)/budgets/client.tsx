"use client";

import { useState } from "react";
import { useAction } from "@/components/client";
import { saveBudgetAction } from "@/server/actions/ops";
import { naira } from "@/lib/money";

export function BudgetCell({ termId, categoryId, value }: { termId: string; categoryId: string; value: number }) {
  const [edit, setEdit] = useState(false);
  const [v, setV] = useState((value / 100).toFixed(0));
  const [save, pending] = useAction(saveBudgetAction, { onSuccess: () => setEdit(false) });
  if (!edit) return <button onClick={() => setEdit(true)} className="rounded-lg px-2 py-1 num hover:bg-line-2" title="Edit budget">{value ? naira(value) : <span className="text-cobalt-700">Set budget</span>}</button>;
  return (
    <form onSubmit={(e) => { e.preventDefault(); save(termId, categoryId, v); }} className="flex justify-end gap-1">
      <input autoFocus value={v} onChange={(e) => setV(e.target.value)} className="h-8 w-28 rounded-lg border border-line px-2 text-right num" aria-label="Budget amount" />
      <button disabled={pending} className="rounded-lg bg-ink px-2 text-[12px] text-white">Save</button>
    </form>
  );
}

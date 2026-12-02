"use client";

import { useState } from "react";
import { buttonClass, Card, CardHeader, Field, Input, Select, Textarea } from "@/components/ui";
import { useAction } from "@/components/client";
import { adjustmentAction } from "@/server/actions/finance";
import { naira } from "@/lib/money";

export function AdjustPanel({ invoiceId, lines }: { invoiceId: string; lines: { id: string; label: string; open: number }[] }) {
  const [type, setType] = useState<"credit" | "waiver" | "debit">("credit");
  const [lineId, setLineId] = useState(lines[0]?.id ?? "");
  const [amount, setAmount] = useState("");
  const [reason, setReason] = useState("");
  const [description, setDescription] = useState("");
  const [go, pending] = useAction(adjustmentAction, { onSuccess: () => { setAmount(""); setReason(""); setDescription(""); } });
  return (
    <Card>
      <CardHeader title="Raise an adjustment" subtitle="Never edits the original invoice — creates a numbered debit or credit note with a reason" />
      <div className="grid gap-4 p-5 sm:grid-cols-2">
        <Field label="Type"><Select value={type} onChange={(e) => setType(e.target.value as typeof type)}><option value="credit">Credit note (reduce)</option><option value="waiver">Waiver (reduce)</option><option value="debit">Debit note (add a charge)</option></Select></Field>
        {type === "debit" ? <Field label="Charge description"><Input value={description} onChange={(e) => setDescription(e.target.value)} placeholder="e.g. Replacement ID card" /></Field>
          : <Field label="Line"><Select value={lineId} onChange={(e) => setLineId(e.target.value)}>{lines.map((l) => <option key={l.id} value={l.id}>{l.label} — {naira(l.open)} open</option>)}</Select></Field>}
        <Field label="Amount (₦)"><Input value={amount} onChange={(e) => setAmount(e.target.value)} inputMode="decimal" /></Field>
        <Field label="Reason" required><Textarea value={reason} onChange={(e) => setReason(e.target.value)} className="min-h-[40px]" /></Field>
      </div>
      <div className="flex justify-end px-5 pb-5"><button disabled={pending || !amount || reason.trim().length < 3} onClick={() => go({ invoiceId, type, amount, reason, lineId: type === "debit" ? undefined : lineId, description })} className={buttonClass("primary", "sm")}>Record {type === "debit" ? "debit note" : type}</button></div>
    </Card>
  );
}

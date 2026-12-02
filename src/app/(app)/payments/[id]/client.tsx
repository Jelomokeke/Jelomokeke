"use client";

import { useState } from "react";
import { buttonClass, Card, CardHeader, Field, Input, Select, Textarea } from "@/components/ui";
import { useAction } from "@/components/client";
import { allocateFundsAction, refundAction } from "@/server/actions/finance";
import { naira, parseNaira } from "@/lib/money";
import type { OpenLine } from "@/server/services/payments";

export function AllocatePanel({ paymentId, available, lines }: { paymentId: string; available: number; lines: OpenLine[] }) {
  const [alloc, setAlloc] = useState<Record<string, string>>({});
  const [go, pending] = useAction(allocateFundsAction, { onSuccess: () => setAlloc({}) });
  const total = Object.values(alloc).reduce((a, v) => a + (parseNaira(v) ?? 0), 0);
  return (
    <Card>
      <CardHeader title="Allocate remaining credit" subtitle={`${naira(available)} available from this receipt`} />
      {lines.length === 0 ? <p className="p-5 text-[13px] text-muted">This family has no unpaid items. Keep the credit for next term or refund it.</p> : (
        <div className="p-5 pt-3">
          <ul className="space-y-2">
            {lines.map((l) => (
              <li key={l.lineId} className="grid grid-cols-[minmax(0,1fr)_auto_120px] items-center gap-3 text-[13px]">
                <span className="truncate">{l.studentName} · {l.description} <span className="text-muted">({l.invoiceNumber})</span></span>
                <span className="text-[12px] text-muted num">{naira(l.balanceKobo)}</span>
                <input value={alloc[l.lineId] ?? ""} onChange={(e) => setAlloc({ ...alloc, [l.lineId]: e.target.value })} placeholder="0.00" aria-label={`Allocate to ${l.description}`} className="h-8 rounded-lg border border-line px-2 text-right num" />
              </li>
            ))}
          </ul>
          <div className="mt-4 flex items-center justify-between">
            <span className={total > available ? "text-[13px] text-owing-ink" : "text-[13px] text-muted"}>Allocating {naira(total)} of {naira(available)}</span>
            <button disabled={pending || total <= 0 || total > available} onClick={() => go({ paymentId, allocations: Object.entries(alloc).map(([invoiceLineId, amount]) => ({ invoiceLineId, amount })) })} className={buttonClass("primary", "sm")}>Allocate</button>
          </div>
        </div>
      )}
    </Card>
  );
}

export function RefundPanel({ paymentId, available }: { paymentId: string; available: number }) {
  const [amount, setAmount] = useState("");
  const [method, setMethod] = useState("bank_transfer");
  const [reference, setReference] = useState("");
  const [reason, setReason] = useState("");
  const [go, pending] = useAction(refundAction);
  return (
    <Card className="p-5">
      <div className="text-[14px] font-semibold">Refund unallocated funds</div>
      <p className="mt-0.5 text-[12px] text-muted">Up to {naira(available)}. Requires refund permission.</p>
      <div className="mt-3 space-y-3">
        <Field label="Amount"><Input value={amount} onChange={(e) => setAmount(e.target.value)} /></Field>
        <Field label="Method"><Select value={method} onChange={(e) => setMethod(e.target.value)}><option value="bank_transfer">Bank transfer</option><option value="cash">Cash</option><option value="cheque">Cheque</option></Select></Field>
        <Field label="Reference"><Input value={reference} onChange={(e) => setReference(e.target.value)} /></Field>
        <Field label="Reason"><Textarea value={reason} onChange={(e) => setReason(e.target.value)} /></Field>
        <button disabled={pending || !amount || reason.length < 3} onClick={() => go({ paymentId, amount, method, reference, reason })} className={buttonClass("secondary", "sm")}>Record refund</button>
      </div>
    </Card>
  );
}

"use client";

import { useEffect, useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import { CircleCheck, LoaderCircle, Search, TriangleExclamationPoint, Wand, X } from "lucide-react";
import { buttonClass, Card, Field, Input, Select, Textarea, Callout, Avatar } from "@/components/ui";
import { Modal, useAction, useDebounced } from "@/components/client";
import { duplicateCheckAction, previewAllocationAction, recordPaymentAction } from "@/server/actions/finance";
import { naira, parseNaira } from "@/lib/money";
import { cn, hashColor } from "@/lib/utils";
import type { OpenLine } from "@/server/services/payments";

type HH = { id: string; name: string; code: string; balance: number; kids: string[]; payer: string };
const METHOD_LABEL: Record<string, string> = { cash: "Cash", bank_transfer: "Bank transfer", pos: "POS", cheque: "Cheque", online: "Online / gateway", other: "Other" };

export function RecordPaymentForm({ households, methods, defaultHousehold, today }: { households: HH[]; methods: string[]; defaultHousehold?: string; today: string }) {
  const router = useRouter();
  const [hhId, setHhId] = useState(defaultHousehold ?? "");
  const [query, setQuery] = useState("");
  const [amount, setAmount] = useState("");
  const [method, setMethod] = useState(methods.includes("bank_transfer") ? "bank_transfer" : methods[0] ?? "cash");
  const [date, setDate] = useState(today);
  const [reference, setReference] = useState("");
  const [payer, setPayer] = useState("");
  const [notes, setNotes] = useState("");
  const [lines, setLines] = useState<OpenLine[]>([]);
  const [alloc, setAlloc] = useState<Record<string, string>>({});
  const [loading, setLoading] = useState(false);
  const [dups, setDups] = useState<{ id: string; receiptNo: string; amountKobo: number; transactionDate: string; reference: string | null }[]>([]);
  const [confirm, setConfirm] = useState(false);
  const [idem] = useState(() => (typeof crypto !== "undefined" && "randomUUID" in crypto ? crypto.randomUUID() : String(Date.now())));
  const hh = households.find((h) => h.id === hhId);
  const amountKobo = parseNaira(amount) ?? 0;
  const dAmount = useDebounced(amount, 350);

  useEffect(() => { if (hh) setPayer(hh.payer); }, [hhId]); // eslint-disable-line react-hooks/exhaustive-deps
  const autoAllocate = async () => {
    if (!hhId) return;
    setLoading(true);
    const r = await previewAllocationAction(hhId, dAmount || "0");
    setLoading(false);
    if (r.ok) {
      setLines(r.data.lines);
      const m: Record<string, string> = {};
      for (const p of r.data.plan.plan) m[p.lineId] = (p.amountKobo / 100).toFixed(2);
      setAlloc(m);
    }
  };
  useEffect(() => { autoAllocate(); }, [hhId, dAmount]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    if (!hhId || !amountKobo) { setDups([]); return; }
    duplicateCheckAction({ householdId: hhId, amount: dAmount, transactionDate: date, reference: reference || undefined }).then(setDups);
  }, [hhId, dAmount, date, reference]); // eslint-disable-line react-hooks/exhaustive-deps

  const allocated = Object.values(alloc).reduce((a, v) => a + (parseNaira(v) ?? 0), 0);
  const over = allocated > amountKobo;
  const lineErrors = lines.filter((l) => (parseNaira(alloc[l.lineId] ?? "") ?? 0) > l.balanceKobo).map((l) => l.lineId);
  const unallocated = amountKobo - allocated;
  const grouped = useMemo(() => {
    const g = new Map<string, { student: string; invoices: Map<string, { number: string; term: string; lines: OpenLine[] }> }>();
    for (const l of lines) {
      const s = g.get(l.studentId) ?? { student: l.studentName, invoices: new Map() };
      const inv = s.invoices.get(l.invoiceId) ?? { number: l.invoiceNumber, term: l.termLabel, lines: [] };
      inv.lines.push(l); s.invoices.set(l.invoiceId, inv); g.set(l.studentId, s);
    }
    return [...g.values()];
  }, [lines]);
  const [save, pending] = useAction(recordPaymentAction, { onSuccess: (r) => router.push(`/payments/${r.paymentId}/receipt?new=1`) });
  const filtered = households.filter((h) => !query || `${h.name} ${h.code} ${h.kids.join(" ")}`.toLowerCase().includes(query.toLowerCase())).sort((a, b) => (query ? 0 : b.balance - a.balance)).slice(0, 8);
  const canSubmit = hh && amountKobo > 0 && !over && !lineErrors.length && method && date && (method === "cash" || reference.trim().length > 0 || method === "other");

  return (
    <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_380px]">
      <div className="space-y-4">
        <Card className="p-6">
          <h2 className="text-[15px] font-semibold">1 · Who paid?</h2>
          {hh ? (
            <div className="mt-4 flex items-center gap-3 rounded-2xl bg-cobalt-50 p-3">
              <Avatar name={hh.name} color={hashColor(hh.id)} />
              <div className="min-w-0 flex-1"><div className="font-semibold">{hh.name} <span className="font-normal text-muted">· {hh.code}</span></div><div className="truncate text-[12.5px] text-muted">{hh.kids.join(", ")}</div></div>
              <div className="text-right"><div className="text-[11.5px] text-muted">Owing</div><div className="font-semibold num">{naira(hh.balance)}</div></div>
              <button className="grid size-8 place-items-center rounded-full hover:bg-white" onClick={() => { setHhId(""); setLines([]); setAlloc({}); }} aria-label="Change family"><X className="size-4" /></button>
            </div>
          ) : (
            <div className="mt-4">
              <div className="relative"><Search className="absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted" /><Input autoFocus value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Type a family name, child's name or payment reference (HH-0042)…" className="pl-9" aria-label="Find family" /></div>
              <ul className="mt-2 divide-y divide-line-2 rounded-2xl ring-1 ring-line">
                {filtered.map((h) => (
                  <li key={h.id}><button onClick={() => setHhId(h.id)} className="flex w-full items-center gap-3 px-3 py-2.5 text-left hover:bg-line-2/60">
                    <Avatar name={h.name} size={30} color={hashColor(h.id)} /><span className="min-w-0 flex-1"><span className="block text-[13.5px] font-medium">{h.name} <span className="text-muted">· {h.code}</span></span><span className="block truncate text-[12px] text-muted">{h.kids.join(", ")}</span></span>
                    <span className={cn("text-[13px] num", h.balance > 0 ? "font-semibold" : "text-muted")}>{naira(h.balance, { decimals: false })}</span>
                  </button></li>
                ))}
              </ul>
            </div>
          )}
        </Card>
        <Card className="p-6">
          <h2 className="text-[15px] font-semibold">2 · What was received?</h2>
          <div className="mt-4 grid gap-4 sm:grid-cols-3">
            <Field label="Amount (₦)" required><Input value={amount} onChange={(e) => setAmount(e.target.value)} inputMode="decimal" placeholder="e.g. 250,000" className="text-[16px] font-semibold num" /></Field>
            <Field label="Method" required><Select value={method} onChange={(e) => setMethod(e.target.value)}>{methods.map((m) => <option key={m} value={m}>{METHOD_LABEL[m] ?? m}</option>)}</Select></Field>
            <Field label="Transaction date" required hint="Date on the bank alert or teller"><Input type="date" max={today} value={date} onChange={(e) => setDate(e.target.value)} /></Field>
            <Field label={method === "cheque" ? "Cheque number" : "Reference"} required={method !== "cash" && method !== "other"} hint={method === "cash" ? "Optional for cash" : "Bank/POS reference — used to spot duplicates"}><Input value={reference} onChange={(e) => setReference(e.target.value)} /></Field>
            <Field label="Payer name"><Input value={payer} onChange={(e) => setPayer(e.target.value)} /></Field>
            <Field label="Note"><Input value={notes} onChange={(e) => setNotes(e.target.value)} /></Field>
          </div>
          {dups.length > 0 && (
            <Callout tone="warning" title="This looks like a payment that's already recorded" className="mt-4">
              {dups.map((d) => <div key={d.id}>{d.receiptNo}: {naira(d.amountKobo)} on {d.transactionDate}{d.reference ? ` (ref ${d.reference})` : ""}</div>)}
              <div className="mt-1">Check the bank statement before recording it again.</div>
            </Callout>
          )}
        </Card>
        {hh && (
          <Card className="p-6">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div><h2 className="text-[15px] font-semibold">3 · Allocate to invoice items</h2><p className="text-[12.5px] text-muted">Suggested oldest-first. Split across siblings and items as the parent instructed.</p></div>
              <div className="flex gap-2">
                <button onClick={autoAllocate} className={buttonClass("secondary", "sm")}>{loading ? <LoaderCircle className="size-3.5 animate-spin" /> : <Wand className="size-3.5" />}Oldest first</button>
                <button onClick={() => setAlloc({})} className={buttonClass("ghost", "sm")}>Clear</button>
              </div>
            </div>
            {lines.length === 0 ? <p className="mt-6 text-center text-[13px] text-muted">{loading ? "Loading open items…" : "No unpaid invoice items. The full amount will be held as credit."}</p> : (
              <div className="mt-4 space-y-4">
                {grouped.map((g) => (
                  <div key={g.student} className="rounded-2xl ring-1 ring-line">
                    <div className="flex items-center justify-between rounded-t-2xl bg-line-2/60 px-4 py-2.5 text-[13.5px] font-semibold">{g.student}</div>
                    {[...g.invoices.entries()].map(([invId, inv]) => (
                      <div key={invId} className="px-4 py-3">
                        <div className="mb-2 text-[12px] text-muted">{inv.number} · {inv.term}</div>
                        <ul className="space-y-1.5">
                          {inv.lines.map((l) => (
                            <li key={l.lineId} className="grid grid-cols-[minmax(0,1fr)_auto_130px] items-center gap-3 text-[13px]">
                              <span className="truncate">{l.description}</span>
                              <span className="text-[12px] text-muted num">{naira(l.balanceKobo)} due</span>
                              <input aria-label={`Allocate to ${l.description}`} value={alloc[l.lineId] ?? ""} onChange={(e) => setAlloc({ ...alloc, [l.lineId]: e.target.value })} placeholder="0.00"
                                className={cn("h-8 rounded-lg border px-2 text-right text-[13px] num focus:outline-none focus:ring-4 focus:ring-cobalt-100", lineErrors.includes(l.lineId) ? "border-owing" : "border-line")} />
                            </li>
                          ))}
                        </ul>
                      </div>
                    ))}
                  </div>
                ))}
              </div>
            )}
          </Card>
        )}
      </div>
      <div className="lg:sticky lg:top-24 lg:self-start">
        <Card className="overflow-hidden">
          <div className="bg-ink p-5 text-white">
            <div className="text-[12.5px] text-white/65">Amount received</div>
            <div className="mt-1 font-display text-[32px] font-semibold num">{naira(amountKobo)}</div>
          </div>
          <dl className="space-y-2.5 p-5 text-[13.5px]">
            <div className="flex justify-between"><dt className="text-muted">Allocated to invoices</dt><dd className="font-medium num">{naira(allocated)}</dd></div>
            <div className="flex justify-between"><dt className="text-muted">Held as credit</dt><dd className={cn("font-medium num", unallocated > 0 && "text-cobalt-700")}>{naira(Math.max(0, unallocated))}</dd></div>
            {over && <Callout tone="danger">Allocations exceed the amount received by {naira(allocated - amountKobo)}.</Callout>}
            {lineErrors.length > 0 && <Callout tone="danger">An allocation is larger than that item's balance.</Callout>}
            {unallocated > 0 && !over && amountKobo > 0 && <p className="text-[12px] text-muted">Unallocated money stays on this receipt as household credit and can be applied later — nothing is lost.</p>}
          </dl>
          <div className="border-t border-line-2 p-5">
            <button disabled={!canSubmit || pending} onClick={() => setConfirm(true)} className={buttonClass("primary", "lg", "w-full")}>Review & issue receipt</button>
            {!canSubmit && hh && amountKobo > 0 && method !== "cash" && !reference && <p className="mt-2 text-center text-[12px] text-muted">Add the bank or POS reference to continue.</p>}
          </div>
        </Card>
      </div>
      <Modal open={confirm} onClose={() => setConfirm(false)} title="Confirm payment" width={520}
        footer={<><button className={buttonClass("ghost")} onClick={() => setConfirm(false)}>Back</button>
          <button className={buttonClass("primary")} disabled={pending} onClick={() => save({ householdId: hhId, amount, method, reference, payerName: payer, transactionDate: date, notes, idempotencyKey: idem, allocations: Object.entries(alloc).map(([invoiceLineId, a]) => ({ invoiceLineId, amount: a })) })}>
            {pending ? <LoaderCircle className="size-4 animate-spin" /> : <CircleCheck className="size-4" />}Issue receipt
          </button></>}>
        <ul className="space-y-1.5 text-[13.5px]">
          <li className="flex justify-between"><span className="text-muted">Family</span><b>{hh?.name}</b></li>
          <li className="flex justify-between"><span className="text-muted">Amount</span><b className="num">{naira(amountKobo)}</b></li>
          <li className="flex justify-between"><span className="text-muted">Method / ref</span><b>{METHOD_LABEL[method]} {reference && `· ${reference}`}</b></li>
          <li className="flex justify-between"><span className="text-muted">Allocated</span><b className="num">{naira(allocated)}</b></li>
          {unallocated > 0 && <li className="flex justify-between"><span className="text-muted">Held as credit</span><b className="num">{naira(unallocated)}</b></li>}
        </ul>
        {dups.length > 0 && <div className="mt-3 flex gap-2 rounded-xl bg-pending-soft p-3 text-[12.5px] text-pending-ink"><TriangleExclamationPoint className="size-4 shrink-0" />A similar payment ({dups[0]!.receiptNo}) already exists. Only continue if this is a separate transfer.</div>}
        <p className="mt-3 text-[12px] text-muted">Posted payments can't be deleted — only reversed with a reason by an authorised user.</p>
      </Modal>
    </div>
  );
}

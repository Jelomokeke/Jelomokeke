"use client";

import { useState } from "react";
import { ChevronDown } from "lucide-react";
import { buttonClass, Field, Select, Input, Textarea } from "@/components/ui";
import { Drawer, useAction, ConfirmButton } from "@/components/client";
import { changeStatusAction, subscribeAction, endSubscriptionAction } from "@/server/actions/people";
import { assignDiscountAction } from "@/server/actions/finance";
import { naira } from "@/lib/money";
import type { StudentStatus } from "@/server/db/schema";

export function StudentActions({ studentId, status }: { studentId: string; status: string }) {
  const [next, setNext] = useState<StudentStatus>("withdrawn");
  const options: { v: StudentStatus; l: string }[] = [
    { v: "active", l: "Active" }, { v: "on_hold", l: "On hold" }, { v: "withdrawn", l: "Withdrawn" }, { v: "transferred", l: "Transferred" }, { v: "archived", l: "Archived" },
  ];
  return (
    <ConfirmButton label={<>Change status<ChevronDown className="size-4" /></>} title="Change student status" confirmLabel="Update status"
      requireReason="Reason"
      body={<div className="space-y-3">
        <p>Current status: <b className="text-ink">{status.replace("_", " ")}</b>. Withdrawing or transferring ends active services but never deletes invoices, payments or statements.</p>
        <Select value={next} onChange={(e) => setNext(e.target.value as StudentStatus)} aria-label="New status">{options.filter((o) => o.v !== status).map((o) => <option key={o.v} value={o.v}>{o.l}</option>)}</Select>
      </div>}
      action={(reason) => changeStatusAction(studentId, next, reason)} />
  );
}

export function ServiceManager({ studentId, services, terms, defaultTerm, activeSubs }: { studentId: string; services: { id: string; name: string; type: string; price: number; stops: string[] }[]; terms: { id: string; label: string }[]; defaultTerm: string; activeSubs: { id: string; label: string }[] }) {
  const [open, setOpen] = useState(false);
  const [svc, setSvc] = useState(services[0]?.id ?? "");
  const [term, setTerm] = useState(defaultTerm);
  const [stop, setStop] = useState("");
  const [prorate, setProrate] = useState("100");
  const [end, setEnd] = useState("");
  const [save, pending] = useAction(subscribeAction, { onSuccess: () => setOpen(false) });
  const [stopSub] = useAction(endSubscriptionAction);
  const chosen = services.find((s) => s.id === svc);
  return (
    <>
      <button className={buttonClass("secondary", "sm", "mt-4")} onClick={() => setOpen(true)}>Manage services</button>
      <Drawer open={open} onClose={() => setOpen(false)} title="Manage services" subtitle="Mid-term changes can be prorated"
        footer={<><button className={buttonClass("ghost")} onClick={() => setOpen(false)}>Close</button><button className={buttonClass("primary")} disabled={pending} onClick={() => save({ studentId, serviceId: svc, termId: term, pickupPoint: stop || undefined, prorate: Number(prorate) })}>Add service</button></>}>
        <div className="space-y-4">
          <Field label="Service"><Select value={svc} onChange={(e) => { setSvc(e.target.value); setStop(""); }}>{services.map((s) => <option key={s.id} value={s.id}>{s.name} — {naira(s.price, { decimals: false })}/term</option>)}</Select></Field>
          <Field label="Term"><Select value={term} onChange={(e) => setTerm(e.target.value)}>{terms.map((t) => <option key={t.id} value={t.id}>{t.label}</option>)}</Select></Field>
          {chosen?.stops.length ? <Field label="Pickup point"><Select value={stop} onChange={(e) => setStop(e.target.value)}><option value="">Choose…</option>{chosen.stops.map((s) => <option key={s}>{s}</option>)}</Select></Field> : null}
          <Field label="Charge (% of termly price)" hint="Use less than 100% to prorate a mid-term start."><Input type="number" min={0} max={100} value={prorate} onChange={(e) => setProrate(e.target.value)} /></Field>
          {activeSubs.length > 0 && (
            <div className="rounded-2xl bg-line-2/60 p-4">
              <div className="mb-2 text-[13px] font-semibold">End an active service</div>
              <Input type="date" value={end} onChange={(e) => setEnd(e.target.value)} aria-label="Effective end date" />
              <ul className="mt-3 space-y-2">{activeSubs.map((s) => <li key={s.id} className="flex items-center justify-between text-[13px]"><span>{s.label}</span><button disabled={!end} className={buttonClass("secondary", "sm")} onClick={() => stopSub(s.id, end)}>End</button></li>)}</ul>
            </div>
          )}
        </div>
      </Drawer>
    </>
  );
}

export function DiscountAssigner({ studentId, schemes, terms }: { studentId: string; schemes: { id: string; name: string }[]; terms: { id: string; label: string }[] }) {
  const [open, setOpen] = useState(false);
  const [scheme, setScheme] = useState(schemes[0]?.id ?? "");
  const [term, setTerm] = useState("");
  const [reason, setReason] = useState("");
  const [save, pending] = useAction(assignDiscountAction, { onSuccess: () => setOpen(false) });
  return (
    <>
      <button className={buttonClass("secondary", "sm", "mt-4")} onClick={() => setOpen(true)}>Add discount</button>
      <Drawer open={open} onClose={() => setOpen(false)} title="Grant a discount" subtitle="Applies when the next invoice is generated; published invoices change only via credit notes."
        footer={<><button className={buttonClass("ghost")} onClick={() => setOpen(false)}>Cancel</button><button className={buttonClass("primary")} disabled={pending || reason.trim().length < 3} onClick={() => save({ studentId, schemeId: scheme, termId: term || null, reason })}>Grant discount</button></>}>
        <div className="space-y-4">
          <Field label="Scheme"><Select value={scheme} onChange={(e) => setScheme(e.target.value)}>{schemes.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}</Select></Field>
          <Field label="Applies to"><Select value={term} onChange={(e) => setTerm(e.target.value)}><option value="">All terms (while the scheme is active)</option>{terms.map((t) => <option key={t.id} value={t.id}>{t.label} only</option>)}</Select></Field>
          <Field label="Reason" hint="Recorded on the discount register and the audit log." required><Textarea value={reason} onChange={(e) => setReason(e.target.value)} /></Field>
        </div>
      </Drawer>
    </>
  );
}

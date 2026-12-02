"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import { CircleCheck, LoaderCircle, TriangleExclamationPoint } from "lucide-react";
import { buttonClass, Card, Callout, Money, Select, Chip } from "@/components/ui";
import { useAction, ConfirmButton } from "@/components/client";
import { discardDraftsAction, generateDraftsAction, publishInvoicesAction } from "@/server/actions/finance";
import { naira } from "@/lib/money";
import { cn } from "@/lib/utils";
import type { GenerationSummary } from "@/server/services/billing";

export function GenerateWizard({ terms, termId, classes, alreadyInvoiced, optionalItems, drafts }: {
  terms: { id: string; label: string; status: string }[]; termId: string; classes: { id: string; name: string; students: number; hasTemplate: boolean }[];
  alreadyInvoiced: number; optionalItems: { id: string; label: string; amount: number; level: string }[];
  drafts: { id: string; student: string; classId: string | null; gross: number; discount: number; total: number }[];
}) {
  const router = useRouter();
  const [selected, setSelected] = useState<string[]>(classes.filter((c) => c.hasTemplate).map((c) => c.id));
  const [opts, setOpts] = useState<string[]>([]);
  const [summary, setSummary] = useState<GenerationSummary | null>(null);
  const [gen, generating] = useAction(generateDraftsAction, { onSuccess: setSummary });
  const toggle = (id: string) => setSelected((s) => (s.includes(id) ? s.filter((x) => x !== id) : [...s, id]));
  const total = drafts.reduce((a, d) => a + d.total, 0);
  const cname = new Map(classes.map((c) => [c.id, c.name]));
  return (
    <div className="space-y-4">
      <Card className="p-6">
        <div className="flex flex-wrap items-end gap-4">
          <div className="w-72"><label className="text-[13px] font-medium" htmlFor="term">Term</label>
            <Select id="term" value={termId} onChange={(e) => router.push(`/invoices/generate?term=${e.target.value}`)} className="mt-1.5">{terms.map((t) => <option key={t.id} value={t.id}>{t.label} ({t.status})</option>)}</Select></div>
          <p className="text-[13px] text-muted">{alreadyInvoiced} students already have a term invoice here — they're skipped automatically, so running this twice never double-bills.</p>
        </div>
        <div className="mt-6">
          <div className="mb-2 flex items-center justify-between"><span className="text-[13px] font-semibold">Classes</span><button className="text-[12.5px] text-cobalt-700" onClick={() => setSelected(selected.length ? [] : classes.filter((c) => c.hasTemplate).map((c) => c.id))}>{selected.length ? "Select none" : "Select all"}</button></div>
          <div className="grid gap-2 sm:grid-cols-3 lg:grid-cols-4">
            {classes.map((c) => (
              <label key={c.id} className={cn("flex cursor-pointer items-center gap-3 rounded-2xl px-3 py-2.5 ring-1 transition", selected.includes(c.id) ? "bg-cobalt-50 ring-cobalt-300" : "ring-line hover:ring-ink/20", !c.hasTemplate && "opacity-60")}>
                <input type="checkbox" checked={selected.includes(c.id)} onChange={() => toggle(c.id)} disabled={!c.hasTemplate} />
                <span className="flex-1 text-[13px] font-medium">{c.name}</span>
                <span className="text-[12px] text-muted">{c.hasTemplate ? `${c.students}` : "no template"}</span>
              </label>
            ))}
          </div>
        </div>
        {optionalItems.length > 0 && (
          <div className="mt-6">
            <div className="mb-2 text-[13px] font-semibold">Optional template items to include</div>
            <div className="flex flex-wrap gap-2">
              {[...new Map(optionalItems.map((o) => [o.label, o])).values()].map((o) => {
                const ids = optionalItems.filter((x) => x.label === o.label).map((x) => x.id);
                const on = ids.every((id) => opts.includes(id));
                return <button key={o.label} onClick={() => setOpts(on ? opts.filter((x) => !ids.includes(x)) : [...opts, ...ids])} className={cn("rounded-full px-3 py-1.5 text-[13px] ring-1", on ? "bg-ink text-white ring-ink" : "ring-line")}>{o.label} · {naira(o.amount, { decimals: false })}</button>;
              })}
            </div>
            <p className="mt-2 text-[12px] text-muted">Optional services (bus, clubs, lunch, after-care) are added automatically from each student's subscriptions.</p>
          </div>
        )}
        <div className="mt-6 flex justify-end">
          <button disabled={generating || !selected.length} onClick={() => gen({ termId, classIds: selected, includeOptionalItemIds: opts })} className={buttonClass("primary", "lg")}>{generating && <LoaderCircle className="size-4 animate-spin" />}Generate drafts</button>
        </div>
      </Card>
      {summary && (
        <Card className="p-6">
          <div className="flex items-center gap-2 text-[15px] font-semibold"><CircleCheck className="size-5 text-paid" />{summary.created} drafts created</div>
          <div className="mt-3 grid gap-3 sm:grid-cols-4 text-[13px]">
            <div><div className="text-muted">Gross</div><div className="font-semibold num">{naira(summary.grossKobo)}</div></div>
            <div><div className="text-muted">Discounts</div><div className="font-semibold num">{naira(summary.discountKobo)}</div></div>
            <div><div className="text-muted">Net</div><div className="font-semibold num">{naira(summary.totalKobo)}</div></div>
            <div><div className="text-muted">Skipped (already invoiced)</div><div className="font-semibold num">{summary.skippedAlreadyInvoiced}</div></div>
          </div>
          {summary.exceptions.length > 0 && (
            <Callout tone="warning" title={`${summary.exceptions.length} exception(s) to review`} className="mt-4">
              <ul className="mt-1 space-y-0.5">{summary.exceptions.slice(0, 12).map((e) => <li key={e.studentId}><Link className="underline" href={`/students/${e.studentId}`}>{e.name}</Link> ({e.className}): {e.issue}</li>)}</ul>
            </Callout>
          )}
        </Card>
      )}
      <Card>
        <div className="flex flex-wrap items-center justify-between gap-3 p-5">
          <div><div className="text-[15px] font-semibold">Drafts awaiting publication</div><div className="text-[13px] text-muted">{drafts.length} invoices · {naira(total)} net</div></div>
          {drafts.length > 0 && (
            <div className="flex gap-2">
              <ConfirmButton label="Discard drafts" title="Discard all drafts?" body="Drafts were never sent or posted, so discarding them leaves no trace on balances. You can regenerate at any time." confirmLabel="Discard" danger action={() => discardDraftsAction(drafts.map((d) => d.id))} />
              <ConfirmButton label="Publish all" variant="primary" title={`Publish ${drafts.length} invoices?`} confirmLabel="Publish invoices"
                body={<>This issues invoice numbers and locks each invoice's line items as a snapshot totalling <b className="text-ink">{naira(total)}</b>. Later changes must be made with debit/credit notes. Families' balances update immediately.</>}
                action={() => publishInvoicesAction(drafts.map((d) => d.id))} onDone={() => router.push("/invoices")} />
            </div>
          )}
        </div>
        {drafts.length > 0 && (
          <div className="max-h-[480px] overflow-y-auto border-t border-line-2 scrollbar-thin">
            <table className="w-full text-[13px]">
              <thead><tr className="text-left text-[12px] text-muted"><th className="px-5 py-2 font-medium">Student</th><th className="px-5 py-2 font-medium">Class</th><th className="px-5 py-2 text-right font-medium">Gross</th><th className="px-5 py-2 text-right font-medium">Discount</th><th className="px-5 py-2 text-right font-medium">Net</th></tr></thead>
              <tbody>{drafts.map((d) => (
                <tr key={d.id} data-href={`/invoices/${d.id}`} className="cursor-pointer border-t border-line-2 hover:bg-cobalt-50/40">
                  <td className="px-5 py-2">{d.student}</td><td className="px-5 py-2">{d.classId ? cname.get(d.classId) : "—"}</td>
                  <td className="px-5 py-2 text-right"><Money kobo={d.gross} /></td><td className="px-5 py-2 text-right">{d.discount ? <Chip tone="info" icon={false}>−{naira(d.discount, { decimals: false })}</Chip> : "—"}</td><td className="px-5 py-2 text-right font-semibold"><Money kobo={d.total} /></td>
                </tr>))}
              </tbody>
            </table>
          </div>
        )}
      </Card>
      {drafts.some((d) => d.total === 0) && <Callout tone="warning"><TriangleExclamationPoint className="hidden" />Some drafts total ₦0 — confirm full scholarships are intended.</Callout>}
    </div>
  );
}

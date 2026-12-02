import type { ReactNode } from "react";
import { KlasMark } from "./shell/logo";
import { fmtDateTime, nowIso } from "@/lib/dates";
import type { schema } from "@/server/db";

type School = typeof schema.schools.$inferSelect;

/** Printable, mobile-readable document frame for receipts, invoices, statements and payslips. */
export function DocumentSheet({ school, title, number, meta, children, footer, watermark }: { school: School; title: string; number?: string; meta?: { k: string; v: ReactNode }[]; children: ReactNode; footer?: ReactNode; watermark?: string }) {
  return (
    <article className="print-sheet relative mx-auto max-w-[820px] overflow-hidden rounded-[28px] bg-white p-6 shadow-card ring-1 ring-line sm:p-10">
      {watermark && <div className="pointer-events-none absolute inset-0 grid place-items-center"><span className="-rotate-12 text-[64px] font-black uppercase tracking-widest text-ink/[0.04]">{watermark}</span></div>}
      <header className="flex flex-col gap-6 border-b border-line pb-6 sm:flex-row sm:items-start sm:justify-between">
        <div className="flex items-start gap-3">
          <span className="grid size-12 place-items-center rounded-2xl text-[15px] font-bold text-white" style={{ background: school.brandColor }}>{school.shortName.slice(0, 2).toUpperCase()}</span>
          <div>
            <div className="font-display text-[19px] font-semibold">{school.name}</div>
            {school.motto && <div className="text-[12px] italic text-muted">{school.motto}</div>}
            <div className="mt-1 text-[12px] text-muted">{[school.address, school.city, school.state].filter(Boolean).join(", ")}</div>
            <div className="text-[12px] text-muted">{[school.phone, school.email].filter(Boolean).join(" · ")}</div>
          </div>
        </div>
        <div className="sm:text-right">
          <div className="text-[12px] font-semibold uppercase tracking-[0.14em] text-cobalt-700">{title}</div>
          {number && <div className="mt-1 font-display text-[22px] font-semibold num">{number}</div>}
          {meta && <dl className="mt-2 space-y-0.5 text-[12.5px]">{meta.map((m) => <div key={m.k} className="flex gap-2 sm:justify-end"><dt className="text-muted">{m.k}:</dt><dd className="font-medium">{m.v}</dd></div>)}</dl>}
        </div>
      </header>
      <div className="py-6">{children}</div>
      <footer className="border-t border-line pt-4 text-[11.5px] text-muted">
        {footer}
        <div className="mt-3 flex items-center justify-between gap-4">
          <span>Generated {fmtDateTime(nowIso())} (WAT)</span>
          <span className="flex items-center gap-1.5">Powered by <KlasMark size={14} /> <b className="text-ink">klas</b></span>
        </div>
      </footer>
    </article>
  );
}

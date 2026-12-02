import Link from "next/link";
import type { ComponentProps, ReactNode } from "react";
import { cn, initials } from "@/lib/utils";
import { CircleCheck, CircleExclamationPoint, Clock, Info, TriangleExclamationPoint, Minus, Ban, Scale, ArrowRight } from "lucide-react";

// ─────────────────────────── Buttons ───────────────────────────

type Variant = "primary" | "dark" | "secondary" | "ghost" | "danger" | "lime";
const variants: Record<Variant, string> = {
  primary: "bg-cobalt-600 text-white hover:bg-cobalt-700 shadow-[0_1px_2px_rgb(37_99_235/0.3),inset_0_1px_0_rgb(255_255_255/0.15)]",
  dark: "bg-ink text-white hover:bg-ink-2",
  secondary: "bg-white text-ink border border-line hover:bg-line-2",
  ghost: "text-ink-2 hover:bg-line-2",
  danger: "bg-owing text-white hover:bg-owing-ink",
  lime: "bg-lime-accent text-ink hover:brightness-95",
};
const sizes = { sm: "h-8 px-3 text-[13px] gap-1.5", md: "h-10 px-4 text-sm gap-2", lg: "h-12 px-5 text-[15px] gap-2" };

export function buttonClass(variant: Variant = "secondary", size: keyof typeof sizes = "md", extra?: string) {
  return cn("inline-flex items-center justify-center rounded-full font-medium transition disabled:opacity-50 disabled:pointer-events-none whitespace-nowrap", variants[variant], sizes[size], extra);
}

export function Button({ variant = "secondary", size = "md", className, ...p }: ComponentProps<"button"> & { variant?: Variant; size?: keyof typeof sizes }) {
  return <button className={buttonClass(variant, size, className)} {...p} />;
}

export function LinkButton({ variant = "secondary", size = "md", className, ...p }: ComponentProps<typeof Link> & { variant?: Variant; size?: keyof typeof sizes }) {
  return <Link className={buttonClass(variant, size, className)} {...p} />;
}

// ─────────────────────────── Surfaces ───────────────────────────

export function Card({ className, children, ...p }: ComponentProps<"div">) {
  return <div className={cn("card", className)} {...p}>{children}</div>;
}

export function CardHeader({ title, subtitle, action, icon, className }: { title: ReactNode; subtitle?: ReactNode; action?: ReactNode; icon?: ReactNode; className?: string }) {
  return (
    <div className={cn("flex items-start justify-between gap-3 px-5 pt-5", className)}>
      <div className="flex items-start gap-3 min-w-0">
        {icon && <div className="mt-0.5 grid size-9 shrink-0 place-items-center rounded-xl bg-line-2 text-ink-2">{icon}</div>}
        <div className="min-w-0">
          <h3 className="text-[15px] font-semibold text-ink">{title}</h3>
          {subtitle && <p className="mt-0.5 text-[13px] text-muted">{subtitle}</p>}
        </div>
      </div>
      {action && <div className="shrink-0">{action}</div>}
    </div>
  );
}

export function PageHeader({ title, subtitle, crumbs, actions }: { title: ReactNode; subtitle?: ReactNode; crumbs?: { label: string; href?: string }[]; actions?: ReactNode }) {
  return (
    <div className="mb-6 flex flex-col gap-4 md:flex-row md:items-end md:justify-between animate-fade-up">
      <div className="min-w-0">
        {crumbs && (
          <nav aria-label="Breadcrumb" className="mb-2 flex items-center gap-1.5 text-[13px] text-muted">
            {crumbs.map((c, i) => (
              <span key={i} className="flex items-center gap-1.5">
                {i > 0 && <span className="text-subtle">/</span>}
                {c.href ? <Link href={c.href} className="hover:text-ink">{c.label}</Link> : <span className="text-ink-2">{c.label}</span>}
              </span>
            ))}
          </nav>
        )}
        <h1 className="text-[28px] md:text-[34px] font-semibold leading-tight text-ink">{title}</h1>
        {subtitle && <p className="mt-1.5 text-[14px] text-muted max-w-2xl">{subtitle}</p>}
      </div>
      {actions && <div className="flex flex-wrap items-center gap-2 no-print">{actions}</div>}
    </div>
  );
}

// ─────────────────────────── Stat tiles ───────────────────────────

export function Stat({ label, value, sub, delta, tone = "neutral", icon, href, className }: {
  label: string; value: ReactNode; sub?: ReactNode; delta?: { text: string; good: boolean } | null; tone?: "neutral" | "cobalt" | "dark" | "lime"; icon?: ReactNode; href?: string; className?: string;
}) {
  const tones = {
    neutral: "card",
    cobalt: "rounded-[var(--radius-card)] bg-gradient-to-br from-cobalt-600 to-cobalt-800 text-white shadow-[0_18px_40px_-18px_rgb(37_99_235/0.6)]",
    dark: "rounded-[var(--radius-card)] bg-ink text-white shadow-float",
    lime: "rounded-[var(--radius-card)] bg-lime-accent text-ink",
  };
  const onDark = tone === "cobalt" || tone === "dark";
  const body = (
    <div className={cn(tones[tone], "relative h-full p-5 transition", href && "hover:-translate-y-0.5", className)}>
      <div className="flex items-start justify-between gap-2">
        <div className="flex items-center gap-2.5">
          {icon && <div className={cn("grid size-9 place-items-center rounded-xl", onDark ? "bg-white/15" : tone === "lime" ? "bg-ink/10" : "bg-line-2 text-ink-2")}>{icon}</div>}
          <span className={cn("text-[13px] font-medium", onDark ? "text-white/80" : "text-muted")}>{label}</span>
        </div>
        {delta && (
          <span className={cn("rounded-full px-2 py-0.5 text-[11px] font-semibold num",
            onDark ? "bg-white/15 text-white" : delta.good ? "bg-paid-soft text-paid-ink" : "bg-owing-soft text-owing-ink")}>{delta.text}</span>
        )}
      </div>
      <div className={cn("mt-4 font-display text-[28px] font-semibold leading-none tracking-tight num", onDark ? "text-white" : "text-ink")}>{value}</div>
      {sub && <div className={cn("mt-2 text-[12.5px] leading-snug", onDark ? "text-white/75" : "text-muted")}>{sub}</div>}
      {href && <ArrowRight className={cn("absolute bottom-5 right-5 size-4", onDark ? "text-white/60" : "text-subtle")} aria-hidden />}
    </div>
  );
  return href ? <Link href={href} className="block h-full rounded-[var(--radius-card)]">{body}</Link> : body;
}

// ─────────────────────────── Status chips (icon + label, never colour alone) ───────────────────────────

type ChipTone = "paid" | "pending" | "owing" | "info" | "neutral" | "dark" | "lime";
const chipTones: Record<ChipTone, string> = {
  paid: "bg-paid-soft text-paid-ink ring-paid/20",
  pending: "bg-pending-soft text-pending-ink ring-pending/25",
  owing: "bg-owing-soft text-owing-ink ring-owing/20",
  info: "bg-cobalt-50 text-cobalt-700 ring-cobalt-600/15",
  neutral: "bg-line-2 text-ink-2 ring-ink/5",
  dark: "bg-ink text-white ring-ink",
  lime: "bg-lime-soft text-ink ring-lime-accent",
};
const chipIcons: Record<ChipTone, typeof Info> = { paid: CircleCheck, pending: Clock, owing: CircleExclamationPoint, info: Info, neutral: Minus, dark: Info, lime: CircleCheck };

export function Chip({ tone = "neutral", children, icon = true, className }: { tone?: ChipTone; children: ReactNode; icon?: boolean; className?: string }) {
  const Icon = chipIcons[tone];
  return (
    <span className={cn("inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[12px] font-medium ring-1 ring-inset whitespace-nowrap", chipTones[tone], className)}>
      {icon && <Icon className="size-3.5" aria-hidden />}
      {children}
    </span>
  );
}

const STATUS_MAP: Record<string, { tone: ChipTone; label: string }> = {
  // invoices / balances
  paid: { tone: "paid", label: "Paid" }, part_paid: { tone: "pending", label: "Part-paid" }, issued: { tone: "info", label: "Issued" },
  overdue: { tone: "owing", label: "Overdue" }, owing: { tone: "owing", label: "Owing" }, draft: { tone: "neutral", label: "Draft" },
  cancelled: { tone: "neutral", label: "Cancelled" }, disputed: { tone: "pending", label: "Disputed" }, credit: { tone: "info", label: "Credit" },
  not_invoiced: { tone: "neutral", label: "Not invoiced" }, on_hold: { tone: "pending", label: "On hold" }, unpaid: { tone: "owing", label: "Unpaid" },
  // payments
  confirmed: { tone: "pending", label: "Unallocated" }, partially_allocated: { tone: "pending", label: "Part-allocated" }, allocated: { tone: "paid", label: "Allocated" },
  reversed: { tone: "neutral", label: "Reversed" }, failed: { tone: "owing", label: "Failed" }, pending: { tone: "pending", label: "Pending" },
  // students
  active: { tone: "paid", label: "Active" }, applicant: { tone: "info", label: "Applicant" }, withdrawn: { tone: "neutral", label: "Withdrawn" },
  transferred: { tone: "neutral", label: "Transferred" }, graduated: { tone: "lime", label: "Alumni" }, archived: { tone: "neutral", label: "Archived" },
  // expenses / payroll
  submitted: { tone: "pending", label: "Awaiting approval" }, approved: { tone: "info", label: "Approved" }, rejected: { tone: "owing", label: "Rejected" },
  reviewed: { tone: "pending", label: "Reviewed" }, disbursed: { tone: "paid", label: "Disbursed" }, partially_disbursed: { tone: "pending", label: "Part-disbursed" },
  // terms / rollover / misc
  upcoming: { tone: "info", label: "Upcoming" }, closing: { tone: "pending", label: "Closing" }, closed: { tone: "neutral", label: "Closed" },
  published: { tone: "paid", label: "Published" }, rolled_back: { tone: "neutral", label: "Rolled back" },
  sent: { tone: "paid", label: "Sent" }, delivered: { tone: "paid", label: "Delivered" }, queued: { tone: "pending", label: "Queued" }, skipped: { tone: "neutral", label: "Skipped" },
  ready: { tone: "info", label: "Ready" }, mapping: { tone: "pending", label: "Mapping" }, committed: { tone: "paid", label: "Committed" }, partially_committed: { tone: "pending", label: "Partly committed" },
  revoked: { tone: "neutral", label: "Revoked" }, ended: { tone: "neutral", label: "Ended" },
};

export function StatusChip({ status, label }: { status: string; label?: string }) {
  const s = STATUS_MAP[status] ?? { tone: "neutral" as ChipTone, label: status.replace(/_/g, " ") };
  return <Chip tone={s.tone}>{label ?? s.label}</Chip>;
}

// ─────────────────────────── Forms ───────────────────────────

export const inputClass = "h-10 w-full rounded-xl border border-line bg-white px-3 text-sm text-ink placeholder:text-subtle shadow-[0_1px_2px_rgb(16_24_40/0.04)] focus:border-cobalt-400 focus:outline-none focus:ring-4 focus:ring-cobalt-100 disabled:bg-line-2";

export function Field({ label, hint, error, children, className, htmlFor, required }: { label: string; hint?: ReactNode; error?: string | null; children: ReactNode; className?: string; htmlFor?: string; required?: boolean }) {
  const text = <span className="text-[13px] font-medium text-ink-2">{label}{required && <span className="text-owing" aria-hidden> *</span>}</span>;
  const foot = error ? <span className="text-[12px] text-owing-ink" role="alert">{error}</span> : hint ? <span className="text-[12px] font-normal text-muted">{hint}</span> : null;
  // Without an explicit id, wrap the control in the <label> so it is programmatically associated.
  if (htmlFor) {
    return (
      <div className={cn("flex flex-col gap-1.5", className)}>
        <label htmlFor={htmlFor}>{text}</label>
        {children}
        {foot}
      </div>
    );
  }
  return <label className={cn("flex flex-col gap-1.5", className)}>{text}{children}{foot}</label>;
}

export function Input({ className, ...p }: ComponentProps<"input">) {
  return <input className={cn(inputClass, className)} {...p} />;
}

export function Select({ className, children, ...p }: ComponentProps<"select">) {
  return <select className={cn(inputClass, "appearance-none bg-[url('data:image/svg+xml;utf8,<svg xmlns=%22http://www.w3.org/2000/svg%22 width=%2216%22 height=%2216%22 viewBox=%220 0 24 24%22 fill=%22none%22 stroke=%22%23667085%22 stroke-width=%222%22><path d=%22m6 9 6 6 6-6%22/></svg>')] bg-[right_0.7rem_center] bg-no-repeat pr-9", className)} {...p}>{children}</select>;
}

export function Textarea({ className, ...p }: ComponentProps<"textarea">) {
  return <textarea className={cn(inputClass, "h-auto min-h-[88px] py-2.5", className)} {...p} />;
}

// ─────────────────────────── Tables ───────────────────────────

export function Table({ children, className }: { children: ReactNode; className?: string }) {
  return (
    <div className={cn("overflow-x-auto scrollbar-thin", className)}>
      <table className="w-full border-separate border-spacing-0 text-[13.5px]">{children}</table>
    </div>
  );
}

export function Th({ children, align = "left", className }: { children?: ReactNode; align?: "left" | "right" | "center"; className?: string }) {
  return <th scope="col" className={cn("sticky top-0 z-[1] whitespace-nowrap border-b border-line bg-white/95 px-4 py-3 text-[12px] font-medium text-muted backdrop-blur", align === "right" ? "text-right" : align === "center" ? "text-center" : "text-left", className)}>{children}</th>;
}

export function Td({ children, align = "left", className, colSpan }: { children?: ReactNode; align?: "left" | "right" | "center"; className?: string; colSpan?: number }) {
  return <td colSpan={colSpan} className={cn("border-b border-line-2 px-4 py-3 align-middle", align === "right" ? "text-right num" : align === "center" ? "text-center" : "text-left", className)}>{children}</td>;
}

export function Tr({ children, className, href }: { children: ReactNode; className?: string; href?: string }) {
  return <tr className={cn("group transition-colors hover:bg-cobalt-50/40", href && "cursor-pointer", className)} data-href={href}>{children}</tr>;
}

// ─────────────────────────── Misc ───────────────────────────

export function Avatar({ name, size = 36, className, color }: { name: string; size?: number; className?: string; color?: string }) {
  return (
    <span className={cn("inline-grid shrink-0 place-items-center rounded-full font-semibold text-white", className)} style={{ width: size, height: size, fontSize: size * 0.36, background: color ?? "linear-gradient(135deg,#2563eb,#0c1222)" }} aria-hidden>
      {initials(name)}
    </span>
  );
}

export function EmptyState({ icon, title, body, action }: { icon?: ReactNode; title: string; body?: ReactNode; action?: ReactNode }) {
  return (
    <div className="flex flex-col items-center justify-center px-6 py-14 text-center">
      {icon && <div className="mb-4 grid size-12 place-items-center rounded-2xl bg-line-2 text-ink-2">{icon}</div>}
      <h3 className="text-[15px] font-semibold">{title}</h3>
      {body && <p className="mt-1 max-w-sm text-[13px] text-muted">{body}</p>}
      {action && <div className="mt-5">{action}</div>}
    </div>
  );
}

export function Callout({ tone = "info", title, children, className }: { tone?: "info" | "warning" | "danger" | "success"; title?: ReactNode; children?: ReactNode; className?: string }) {
  const map = {
    info: { c: "bg-cobalt-50 text-cobalt-800 border-cobalt-100", I: Info },
    warning: { c: "bg-pending-soft text-pending-ink border-pending/20", I: TriangleExclamationPoint },
    danger: { c: "bg-owing-soft text-owing-ink border-owing/20", I: Ban },
    success: { c: "bg-paid-soft text-paid-ink border-paid/20", I: CircleCheck },
  }[tone];
  return (
    <div className={cn("flex gap-3 rounded-2xl border px-4 py-3 text-[13px]", map.c, className)} role={tone === "danger" ? "alert" : undefined}>
      <map.I className="mt-0.5 size-4 shrink-0" aria-hidden />
      <div>{title && <div className="font-semibold">{title}</div>}{children && <div className={cn(title && "mt-0.5", "opacity-90")}>{children}</div>}</div>
    </div>
  );
}

export function Progress({ value, tone = "cobalt", className, label }: { value: number; tone?: "cobalt" | "paid" | "pending" | "owing" | "lime" | "ink"; className?: string; label?: string }) {
  const v = Math.max(0, Math.min(100, value));
  const fill = { cobalt: "bg-cobalt-600", paid: "bg-paid", pending: "bg-pending", owing: "bg-owing", lime: "bg-lime-accent", ink: "bg-ink" }[tone];
  const track = { cobalt: "bg-cobalt-100", paid: "bg-paid-soft", pending: "bg-pending-soft", owing: "bg-owing-soft", lime: "bg-lime-soft", ink: "bg-line" }[tone];
  return (
    <div className={cn("h-2 w-full overflow-hidden rounded-full", track, className)} role="progressbar" aria-valuenow={Math.round(v)} aria-valuemin={0} aria-valuemax={100} aria-label={label}>
      <div className={cn("h-full rounded-full transition-[width] duration-700", fill)} style={{ width: `${v}%` }} />
    </div>
  );
}

export function SegTabs({ tabs, active }: { tabs: { label: string; href: string; count?: number }[]; active: string }) {
  return (
    <div className="inline-flex flex-wrap gap-1 rounded-full bg-white p-1 shadow-[0_1px_2px_rgb(16_24_40/0.05)] ring-1 ring-line no-print">
      {tabs.map((t) => (
        <Link key={t.href} href={t.href} className={cn("rounded-full px-3.5 py-1.5 text-[13px] font-medium transition", t.label === active ? "bg-ink text-white" : "text-muted hover:text-ink")}>
          {t.label}{t.count !== undefined && <span className={cn("ml-1.5 num", t.label === active ? "text-white/60" : "text-subtle")}>{t.count}</span>}
        </Link>
      ))}
    </div>
  );
}

export function KV({ items, className }: { items: { k: ReactNode; v: ReactNode }[]; className?: string }) {
  return (
    <dl className={cn("grid grid-cols-1 gap-x-6 gap-y-3 sm:grid-cols-2", className)}>
      {items.map((it, i) => (
        <div key={i} className="min-w-0">
          <dt className="text-[12px] text-muted">{it.k}</dt>
          <dd className="mt-0.5 truncate text-[14px] font-medium text-ink">{it.v}</dd>
        </div>
      ))}
    </dl>
  );
}

export function Money({ kobo, className, compact }: { kobo: number; className?: string; compact?: boolean }) {
  // Accounting-style negatives keep columns aligned.
  const neg = kobo < 0;
  const abs = Math.abs(kobo);
  const s = compact ? `₦${Math.round(abs / 100).toLocaleString("en-NG")}` : `₦${Math.floor(abs / 100).toLocaleString("en-NG")}.${String(abs % 100).padStart(2, "0")}`;
  return <span className={cn("num whitespace-nowrap", neg && "text-owing-ink", className)}>{neg ? `(${s})` : s}</span>;
}

export function DefinitionHint({ children }: { children: ReactNode }) {
  return <span className="inline-flex items-center gap-1 text-[11.5px] text-subtle"><Scale className="size-3" aria-hidden />{children}</span>;
}

export function SectionLink({ href, children }: { href: string; children: ReactNode }) {
  return <Link href={href} className="inline-flex items-center gap-1 text-[13px] font-medium text-cobalt-700 hover:text-cobalt-800">{children}<ArrowRight className="size-3.5" aria-hidden /></Link>;
}

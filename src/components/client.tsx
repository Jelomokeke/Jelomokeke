"use client";

import { createContext, useCallback, useContext, useEffect, useRef, useState, useTransition, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { useRouter } from "next/navigation";
import { CircleCheck, CircleExclamationPoint, Copy, LoaderCircle, Printer, WifiOff, X } from "lucide-react";
import { cn } from "@/lib/utils";
import { buttonClass } from "./ui";
import type { ActionResult } from "@/server/actions/run";

// ─────────────────────────── Toasts ───────────────────────────

type Toast = { id: number; tone: "success" | "error" | "info"; text: string };
const ToastCtx = createContext<(t: Omit<Toast, "id">) => void>(() => {});

export function ToastProvider({ children }: { children: ReactNode }) {
  const [toasts, setToasts] = useState<Toast[]>([]);
  const push = useCallback((t: Omit<Toast, "id">) => {
    const id = Date.now() + Math.random();
    setToasts((x) => [...x, { ...t, id }]);
    setTimeout(() => setToasts((x) => x.filter((y) => y.id !== id)), t.tone === "error" ? 7000 : 4200);
  }, []);
  return (
    <ToastCtx.Provider value={push}>
      {children}
      <div className="pointer-events-none fixed bottom-6 right-6 z-[100] flex w-[360px] max-w-[calc(100vw-3rem)] flex-col gap-2" aria-live="polite">
        {toasts.map((t) => (
          <div key={t.id} className={cn("pointer-events-auto flex items-start gap-3 rounded-2xl px-4 py-3 text-[13.5px] shadow-float animate-slide-in", t.tone === "error" ? "bg-owing text-white" : "bg-ink text-white")}>
            {t.tone === "error" ? <CircleExclamationPoint className="mt-0.5 size-4 shrink-0" /> : <CircleCheck className="mt-0.5 size-4 shrink-0 text-lime-accent" />}
            <span className="flex-1">{t.text}</span>
          </div>
        ))}
      </div>
    </ToastCtx.Provider>
  );
}

export const useToast = () => useContext(ToastCtx);

/** Call a server action, toast the outcome, refresh server components on success. */
export function useAction<A extends unknown[], T>(action: (...a: A) => Promise<ActionResult<T>>, opts: { onSuccess?: (data: T) => void; refresh?: boolean; successText?: string } = {}) {
  const [pending, start] = useTransition();
  const toast = useToast();
  const router = useRouter();
  const runIt = useCallback(
    (...args: A) =>
      new Promise<ActionResult<T>>((resolve) => {
        start(async () => {
          const r = await action(...args);
          if (r.ok) {
            if (r.message || opts.successText) toast({ tone: "success", text: r.message ?? opts.successText! });
            opts.onSuccess?.(r.data);
            if (opts.refresh !== false) router.refresh();
          } else toast({ tone: "error", text: r.error });
          resolve(r);
        });
      }),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [action],
  );
  return [runIt, pending] as const;
}

// ─────────────────────────── Overlays ───────────────────────────

function useEsc(open: boolean, onClose: () => void) {
  useEffect(() => {
    if (!open) return;
    const h = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", h);
    return () => window.removeEventListener("keydown", h);
  }, [open, onClose]);
}

export function Drawer({ open, onClose, title, subtitle, children, footer, width = 520 }: { open: boolean; onClose: () => void; title: ReactNode; subtitle?: ReactNode; children: ReactNode; footer?: ReactNode; width?: number }) {
  useEsc(open, onClose);
  if (!open || typeof document === "undefined") return null;
  return createPortal(
    <div className="fixed inset-0 z-[80]" role="dialog" aria-modal="true">
      <div className="absolute inset-0 bg-ink/25 backdrop-blur-[2px]" onClick={onClose} />
      <div className="absolute right-3 top-3 bottom-3 flex flex-col rounded-[28px] bg-white shadow-float animate-slide-in" style={{ width: `min(${width}px, calc(100vw - 1.5rem))` }}>
        <div className="flex items-start justify-between gap-3 border-b border-line-2 px-6 py-5">
          <div><h2 className="text-lg font-semibold">{title}</h2>{subtitle && <p className="mt-0.5 text-[13px] text-muted">{subtitle}</p>}</div>
          <button onClick={onClose} className="grid size-9 place-items-center rounded-full hover:bg-line-2" aria-label="Close"><X className="size-4" /></button>
        </div>
        <div className="flex-1 overflow-y-auto px-6 py-5 scrollbar-thin">{children}</div>
        {footer && <div className="flex items-center justify-end gap-2 border-t border-line-2 px-6 py-4">{footer}</div>}
      </div>
    </div>,
    document.body,
  );
}

export function Modal({ open, onClose, title, children, footer, width = 480 }: { open: boolean; onClose: () => void; title: ReactNode; children: ReactNode; footer?: ReactNode; width?: number }) {
  useEsc(open, onClose);
  if (!open || typeof document === "undefined") return null;
  return createPortal(
    <div className="fixed inset-0 z-[90] grid place-items-center p-4" role="dialog" aria-modal="true">
      <div className="absolute inset-0 bg-ink/30 backdrop-blur-[2px]" onClick={onClose} />
      <div className="relative w-full rounded-[28px] bg-white shadow-float animate-fade-up" style={{ maxWidth: width }}>
        <div className="flex items-start justify-between px-6 pt-6"><h2 className="text-lg font-semibold">{title}</h2>
          <button onClick={onClose} className="grid size-8 place-items-center rounded-full hover:bg-line-2" aria-label="Close"><X className="size-4" /></button></div>
        <div className="px-6 py-4 text-[14px]">{children}</div>
        {footer && <div className="flex items-center justify-end gap-2 px-6 pb-6">{footer}</div>}
      </div>
    </div>,
    document.body,
  );
}

/**
 * Confirmation for high-impact actions. Explains the consequence in plain language and, when
 * `requireReason` is set, collects the mandatory reason that goes into the audit trail.
 */
/** `action` may be a server action reference (pass bound values via `args`); the reason is appended last. */
export function ConfirmButton<T>({ label, title, body, confirmLabel = "Confirm", variant = "secondary", danger, requireReason, action, args, size = "md", className, onDone }: {
  label: ReactNode; title: string; body: ReactNode; confirmLabel?: string; variant?: Parameters<typeof buttonClass>[0]; danger?: boolean; requireReason?: string | boolean;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  action: (...a: any[]) => Promise<ActionResult<T>>; args?: unknown[]; size?: "sm" | "md" | "lg"; className?: string; onDone?: (d: T) => void;
}) {
  const [open, setOpen] = useState(false);
  const [reason, setReason] = useState("");
  const bound = useCallback((r: string) => action(...(args ?? []), r), [action, args]); // eslint-disable-line react-hooks/exhaustive-deps
  const [go, pending] = useAction(bound, { onSuccess: (d) => { setOpen(false); setReason(""); onDone?.(d); } });
  return (
    <>
      <button type="button" className={buttonClass(variant, size, className)} onClick={() => setOpen(true)}>{label}</button>
      <Modal open={open} onClose={() => setOpen(false)} title={title}
        footer={<>
          <button className={buttonClass("ghost")} onClick={() => setOpen(false)}>Cancel</button>
          <button className={buttonClass(danger ? "danger" : "primary")} disabled={pending || (!!requireReason && reason.trim().length < 3)} onClick={() => go(reason)}>
            {pending && <LoaderCircle className="size-4 animate-spin" />}{confirmLabel}
          </button>
        </>}>
        <div className="text-muted">{body}</div>
        {requireReason && (
          <div className="mt-4">
            <label className="text-[13px] font-medium text-ink-2" htmlFor="confirm-reason">{typeof requireReason === "string" ? requireReason : "Reason (recorded in the audit log)"}</label>
            <textarea id="confirm-reason" value={reason} onChange={(e) => setReason(e.target.value)} autoFocus className="mt-1.5 min-h-[80px] w-full rounded-xl border border-line px-3 py-2 text-sm focus:border-cobalt-400 focus:outline-none focus:ring-4 focus:ring-cobalt-100" />
          </div>
        )}
      </Modal>
    </>
  );
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
export function ActionButton<T>({ action, args, children, variant = "secondary", size = "md", className, onDone, disabled }: { action: (...a: any[]) => Promise<ActionResult<T>>; args?: unknown[]; children: ReactNode; variant?: Parameters<typeof buttonClass>[0]; size?: "sm" | "md" | "lg"; className?: string; onDone?: (d: T) => void; disabled?: boolean }) {
  const bound = useCallback(() => action(...(args ?? [])), [action, args]); // eslint-disable-line react-hooks/exhaustive-deps
  const [go, pending] = useAction(bound, { onSuccess: onDone });
  return (
    <button type="button" className={buttonClass(variant, size, className)} disabled={pending || disabled} onClick={() => go()}>
      {pending && <LoaderCircle className="size-4 animate-spin" />}{children}
    </button>
  );
}

// ─────────────────────────── Small utilities ───────────────────────────

export function RowLinks() {
  // Makes <tr data-href> rows clickable without nesting anchors inside table cells.
  const router = useRouter();
  useEffect(() => {
    const h = (e: MouseEvent) => {
      const t = e.target as HTMLElement;
      if (t.closest("a,button,input,select,textarea,label")) return;
      const tr = t.closest("tr[data-href]") as HTMLElement | null;
      if (tr?.dataset.href) router.push(tr.dataset.href);
    };
    document.addEventListener("click", h);
    return () => document.removeEventListener("click", h);
  }, [router]);
  return null;
}

export function PrintButton({ label = "Print", onPrint, className }: { label?: string; onPrint?: () => void; className?: string }) {
  return <button type="button" className={buttonClass("secondary", "md", className)} onClick={() => { onPrint?.(); window.print(); }}><Printer className="size-4" />{label}</button>;
}

export function CopyButton({ text, label = "Copy" }: { text: string; label?: string }) {
  const toast = useToast();
  return <button type="button" className={buttonClass("secondary", "sm")} onClick={async () => { await navigator.clipboard.writeText(text); toast({ tone: "success", text: "Copied" }); }}><Copy className="size-3.5" />{label}</button>;
}

export function OfflineBanner() {
  const [offline, setOffline] = useState(false);
  useEffect(() => {
    const on = () => setOffline(false), off = () => setOffline(true);
    setOffline(!navigator.onLine);
    window.addEventListener("online", on); window.addEventListener("offline", off);
    return () => { window.removeEventListener("online", on); window.removeEventListener("offline", off); };
  }, []);
  if (!offline) return null;
  return (
    <div className="fixed left-1/2 top-3 z-[120] flex -translate-x-1/2 items-center gap-2 rounded-full bg-pending px-4 py-2 text-[13px] font-medium text-ink shadow-float" role="status">
      <WifiOff className="size-4" /> You're offline. Viewing cached data — payments and approvals are paused until you reconnect.
    </div>
  );
}

export function useDebounced<T>(value: T, ms = 250) {
  const [v, setV] = useState(value);
  const t = useRef<ReturnType<typeof setTimeout>>(undefined);
  useEffect(() => { clearTimeout(t.current); t.current = setTimeout(() => setV(value), ms); return () => clearTimeout(t.current); }, [value, ms]);
  return v;
}

export function AutoSubmitSelect({ name, defaultValue, children, className, label }: { name: string; defaultValue?: string; children: ReactNode; className?: string; label: string }) {
  return (
    <select aria-label={label} name={name} defaultValue={defaultValue} onChange={(e) => e.currentTarget.form?.requestSubmit()} className={cn("h-9 rounded-full border border-line bg-white px-3 pr-8 text-[13px] text-ink-2 focus:outline-none focus:ring-4 focus:ring-cobalt-100", className)}>
      {children}
    </select>
  );
}

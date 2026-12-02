"use client";

import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useEffect, useRef, useState, useTransition, type ReactNode } from "react";
import { Bell, ChevronDown, Command, LogOut, Menu, Search, Sparkles, X, LoaderCircle, ArrowRight, Circle, LayoutDashboard, GraduationCap, House, Bus, HandCoins, Receipt, FileText, CircleDollarSign, Layers, Percent, Repeat, Wallet, PiggyBank, Briefcase, Banknote, Boxes, ChartColumn, MessageSquare, Upload, ShieldCheck, Settings, type LucideIcon } from "lucide-react";

const ICONS: Record<string, LucideIcon> = { LayoutDashboard, Sparkles, GraduationCap, House, Bus, HandCoins, Receipt, FileText, CircleDollarSign, Layers, Percent, Repeat, Wallet, PiggyBank, Briefcase, Banknote, Boxes, ChartColumn, MessageSquare, Upload, ShieldCheck, Settings };
import { cn, initials } from "@/lib/utils";
import { relativeTime } from "@/lib/dates";
import type { NavGroup } from "./nav";
import { KlasLogo } from "./logo";
import { logoutAction, markReadAction, searchAction, switchSchoolAction } from "@/server/actions/shell";
import type { SearchHit } from "@/server/services/admin";
import { useDebounced } from "../client";

type Notification = { id: string; title: string; body: string | null; link: string | null; severity: string; createdAt: string; read: boolean };

export type ShellProps = {
  nav: NavGroup[];
  user: { name: string; email: string; roleLabel: string; title: string | null };
  school: { id: string; name: string; shortName: string };
  schools: { id: string; name: string; shortName: string }[];
  term: { label: string; progress: number } | null;
  notifications: Notification[];
  canCopilot: boolean;
  demo?: boolean;
  children: ReactNode;
};

function NavIcon({ name, className }: { name: string; className?: string }) {
  const I = ICONS[name] ?? Circle;
  return <I className={className} aria-hidden />;
}

export function AppShell(p: ShellProps) {
  const pathname = usePathname();
  const [mobile, setMobile] = useState(false);
  const [paletteOpen, setPaletteOpen] = useState(false);
  useEffect(() => setMobile(false), [pathname]);
  useEffect(() => {
    const h = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k") { e.preventDefault(); setPaletteOpen((o) => !o); }
      if (e.key === "/" && !(e.target as HTMLElement).closest("input,textarea,select")) { e.preventDefault(); setPaletteOpen(true); }
    };
    window.addEventListener("keydown", h);
    return () => window.removeEventListener("keydown", h);
  }, []);

  const isActive = (href: string) => (href === "/" ? pathname === "/" : pathname === href || (pathname.startsWith(href + "/") && !(href === "/payments" && pathname === "/payments/new")));

  const sidebar = (
    <aside className="flex h-full flex-col rounded-[28px] bg-white/85 glass shadow-card ring-1 ring-line/70">
      <div className="flex items-center justify-between px-5 pb-3 pt-5">
        <Link href="/" aria-label="Klas home"><KlasLogo /></Link>
        <button className="grid size-8 place-items-center rounded-full hover:bg-line-2 lg:hidden" onClick={() => setMobile(false)} aria-label="Close menu"><X className="size-4" /></button>
      </div>
      <SchoolSwitcher school={p.school} schools={p.schools} term={p.term} />
      <nav className="mt-2 flex-1 overflow-y-auto px-3 pb-3 scrollbar-thin" aria-label="Main">
        {p.nav.map((g) => (
          <div key={g.label} className="mt-3">
            <div className="px-3 pb-1.5 text-[11px] font-semibold uppercase tracking-[0.08em] text-subtle">{g.label}</div>
            <ul className="space-y-0.5">
              {g.items.map((i) => {
                const active = isActive(i.href);
                return (
                  <li key={i.href}>
                    <Link href={i.href} aria-current={active ? "page" : undefined}
                      className={cn("group flex items-center gap-3 rounded-full px-3 py-2 text-[13.5px] font-medium transition",
                        active ? "bg-cobalt-600 text-white shadow-[0_8px_20px_-10px_rgb(37_99_235/0.8)]" : "text-ink-2 hover:bg-line-2")}>
                      <NavIcon name={i.icon} className={cn("size-[17px]", active ? "text-white" : "text-muted group-hover:text-ink")} />
                      {i.label}
                      {i.href === "/copilot" && !active && <span className="ml-auto rounded-full bg-lime-accent px-1.5 text-[10px] font-bold text-ink">AI</span>}
                    </Link>
                  </li>
                );
              })}
            </ul>
          </div>
        ))}
      </nav>
      <div className="border-t border-line-2 p-3">
        <div className="flex items-center gap-3 rounded-2xl px-2 py-2">
          <span className="grid size-9 shrink-0 place-items-center rounded-full bg-gradient-to-br from-cobalt-500 to-ink text-[12px] font-semibold text-white">{initials(p.user.name)}</span>
          <div className="min-w-0 flex-1">
            <div className="truncate text-[13px] font-semibold">{p.user.name}</div>
            <div className="truncate text-[11.5px] text-muted">{p.user.title ?? p.user.roleLabel}</div>
          </div>
          <form action={logoutAction}><button className="grid size-8 place-items-center rounded-full text-muted hover:bg-line-2 hover:text-ink" aria-label="Sign out" title="Sign out"><LogOut className="size-4" /></button></form>
        </div>
      </div>
    </aside>
  );

  return (
    <div className="canvas-wash min-h-screen">
      <div className="no-print fixed inset-y-3 left-3 z-40 hidden w-[256px] lg:block">{sidebar}</div>
      {mobile && (
        <div className="fixed inset-0 z-50 lg:hidden">
          <div className="absolute inset-0 bg-ink/30" onClick={() => setMobile(false)} />
          <div className="absolute inset-y-3 left-3 w-[272px] animate-slide-in">{sidebar}</div>
        </div>
      )}
      <div className="lg:pl-[272px] print:!pl-0">
        <header className="sticky top-0 z-30 px-4 pt-3 lg:px-6 no-print">
          <div className="flex h-14 items-center gap-3 rounded-full bg-white/70 glass px-3 ring-1 ring-line/70 shadow-[0_1px_2px_rgb(16_24_40/0.04)]">
            <button className="grid size-9 place-items-center rounded-full hover:bg-line-2 lg:hidden" onClick={() => setMobile(true)} aria-label="Open menu"><Menu className="size-5" /></button>
            <button onClick={() => setPaletteOpen(true)} className="flex h-10 flex-1 items-center gap-2.5 rounded-full bg-line-2/80 px-4 text-left text-[13.5px] text-subtle transition hover:bg-line-2 md:max-w-[440px]">
              <Search className="size-4" /><span className="flex-1 truncate">Search students, parents, receipts, references…</span>
              <kbd className="hidden items-center gap-0.5 rounded-md bg-white px-1.5 py-0.5 text-[11px] font-medium text-muted ring-1 ring-line sm:flex"><Command className="size-3" />K</kbd>
            </button>
            <div className="ml-auto flex items-center gap-1.5">
              {p.term && (
                <div className="hidden items-center gap-2 rounded-full bg-white px-3 py-1.5 text-[12.5px] ring-1 ring-line md:flex" title="Active term">
                  <span className="size-2 rounded-full bg-paid" aria-hidden /><span className="font-medium">{p.term.label}</span>
                  <span className="text-muted num">{Math.round(p.term.progress * 100)}% through</span>
                </div>
              )}
              {p.canCopilot && (
                <Link href="/copilot" className="hidden h-10 items-center gap-1.5 rounded-full bg-ink px-4 text-[13px] font-medium text-white hover:bg-ink-2 sm:flex">
                  <Sparkles className="size-4 text-lime-accent" />Ask Copilot
                </Link>
              )}
              <Notifications items={p.notifications} />
            </div>
          </div>
        </header>
        {p.demo && (
          <div className="mx-4 mt-3 rounded-2xl bg-lime-soft px-4 py-2 text-[12.5px] text-ink ring-1 ring-lime-accent lg:mx-6 no-print" role="status">
            <b>Demo environment.</b> You're exploring a fictional school. Changes work but reset periodically — don't enter real student or payment data.
          </div>
        )}
        <main className="px-4 pb-24 pt-6 lg:px-6">{p.children}</main>
      </div>
      {paletteOpen && <CommandPalette nav={p.nav} onClose={() => setPaletteOpen(false)} />}
    </div>
  );
}

function SchoolSwitcher({ school, schools, term }: { school: ShellProps["school"]; schools: ShellProps["schools"]; term: ShellProps["term"] }) {
  const [open, setOpen] = useState(false);
  const [pending, start] = useTransition();
  const router = useRouter();
  return (
    <div className="relative px-3">
      <button onClick={() => schools.length > 1 && setOpen((o) => !o)} className="flex w-full items-center gap-3 rounded-2xl bg-line-2/70 px-3 py-2.5 text-left hover:bg-line-2">
        <span className="grid size-8 place-items-center rounded-xl bg-white text-[12px] font-bold text-cobalt-700 ring-1 ring-line">{initials(school.shortName)}</span>
        <span className="min-w-0 flex-1">
          <span className="block truncate text-[13px] font-semibold">{school.name}</span>
          <span className="block truncate text-[11.5px] text-muted">{term?.label ?? "No active term"}</span>
        </span>
        {schools.length > 1 && (pending ? <LoaderCircle className="size-4 animate-spin text-muted" /> : <ChevronDown className="size-4 text-muted" />)}
      </button>
      {open && (
        <div className="absolute left-3 right-3 top-full z-10 mt-1 rounded-2xl bg-white p-1.5 shadow-float ring-1 ring-line">
          <div className="px-2.5 py-1.5 text-[11px] font-semibold uppercase tracking-wide text-subtle">Switch school</div>
          {schools.map((s) => (
            <button key={s.id} className={cn("flex w-full items-center gap-2 rounded-xl px-2.5 py-2 text-left text-[13px] hover:bg-line-2", s.id === school.id && "font-semibold")}
              onClick={() => { setOpen(false); start(async () => { await switchSchoolAction(s.id); router.refresh(); }); }}>
              {s.name}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

function Notifications({ items }: { items: Notification[] }) {
  const [open, setOpen] = useState(false);
  const [list, setList] = useState(items);
  useEffect(() => setList(items), [items]);
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const h = (e: MouseEvent) => !ref.current?.contains(e.target as Node) && setOpen(false);
    document.addEventListener("mousedown", h);
    return () => document.removeEventListener("mousedown", h);
  }, []);
  const unread = list.filter((n) => !n.read).length;
  const dot = { critical: "bg-owing", warning: "bg-pending", success: "bg-paid", info: "bg-cobalt-600" } as Record<string, string>;
  return (
    <div className="relative" ref={ref}>
      <button onClick={() => setOpen((o) => !o)} className="relative grid size-10 place-items-center rounded-full bg-white ring-1 ring-line hover:bg-line-2" aria-label={`Notifications${unread ? `, ${unread} unread` : ""}`}>
        <Bell className="size-[18px]" />
        {unread > 0 && <span className="absolute right-2 top-2 size-2 rounded-full bg-owing ring-2 ring-white" />}
      </button>
      {open && (
        <div className="absolute right-0 top-12 z-50 w-[380px] max-w-[calc(100vw-2rem)] rounded-3xl bg-white p-2 shadow-float ring-1 ring-line animate-fade-up">
          <div className="flex items-center justify-between px-3 py-2">
            <span className="text-[14px] font-semibold">Notifications</span>
            {unread > 0 && <button className="text-[12.5px] font-medium text-cobalt-700" onClick={async () => { setList((l) => l.map((n) => ({ ...n, read: true }))); await markReadAction(); }}>Mark all read</button>}
          </div>
          <ul className="max-h-[420px] overflow-y-auto scrollbar-thin">
            {list.length === 0 && <li className="px-3 py-8 text-center text-[13px] text-muted">You're all caught up.</li>}
            {list.map((n) => (
              <li key={n.id}>
                <Link href={n.link ?? "#"} onClick={() => { setOpen(false); if (!n.read) markReadAction([n.id]); }} className={cn("flex gap-3 rounded-2xl px-3 py-2.5 hover:bg-line-2", !n.read && "bg-cobalt-50/50")}>
                  <span className={cn("mt-1.5 size-2 shrink-0 rounded-full", dot[n.severity] ?? "bg-subtle")} aria-label={n.severity} />
                  <span className="min-w-0 flex-1">
                    <span className="block text-[13px] font-medium">{n.title}</span>
                    {n.body && <span className="mt-0.5 block text-[12px] text-muted line-clamp-2">{n.body}</span>}
                    <span className="mt-1 block text-[11px] text-subtle" suppressHydrationWarning>{relativeTime(n.createdAt)}</span>
                  </span>
                </Link>
              </li>
            ))}
          </ul>
        </div>
      )}
    </div>
  );
}

function CommandPalette({ nav, onClose }: { nav: NavGroup[]; onClose: () => void }) {
  const [q, setQ] = useState("");
  const [hits, setHits] = useState<SearchHit[]>([]);
  const [loading, setLoading] = useState(false);
  const [cursor, setCursor] = useState(0);
  const router = useRouter();
  const dq = useDebounced(q, 180);
  useEffect(() => {
    if (dq.trim().length < 2) { setHits([]); return; }
    let live = true;
    setLoading(true);
    searchAction(dq).then((r) => { if (live) { setHits(r); setLoading(false); setCursor(0); } });
    return () => { live = false; };
  }, [dq]);
  const pages = nav.flatMap((g) => g.items).filter((i) => !q || i.label.toLowerCase().includes(q.toLowerCase())).slice(0, q ? 5 : 8);
  const all = [...hits.map((h) => ({ key: h.type + h.id, href: h.href, title: h.title, subtitle: h.subtitle, tag: h.type })), ...pages.map((p) => ({ key: p.href, href: p.href, title: p.label, subtitle: "Go to page", tag: "page" }))];
  if (q.length > 3) all.push({ key: "ask", href: `/copilot?q=${encodeURIComponent(q)}`, title: `Ask Copilot: “${q}”`, subtitle: "Answers from your school's records", tag: "copilot" });
  const go = (href: string) => { onClose(); router.push(href); };
  return (
    <div className="fixed inset-0 z-[95] flex items-start justify-center p-4 pt-[12vh]" role="dialog" aria-modal="true" aria-label="Search">
      <div className="absolute inset-0 bg-ink/30 backdrop-blur-[2px]" onClick={onClose} />
      <div className="relative w-full max-w-[620px] overflow-hidden rounded-[28px] bg-white shadow-float ring-1 ring-line animate-fade-up">
        <div className="flex items-center gap-3 border-b border-line-2 px-5">
          <Search className="size-5 text-muted" />
          <input autoFocus value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search students, admission no., parents, receipts, bank refs…" className="h-14 flex-1 bg-transparent text-[15px] outline-none placeholder:text-subtle"
            onKeyDown={(e) => {
              if (e.key === "Escape") onClose();
              if (e.key === "ArrowDown") { e.preventDefault(); setCursor((c) => Math.min(all.length - 1, c + 1)); }
              if (e.key === "ArrowUp") { e.preventDefault(); setCursor((c) => Math.max(0, c - 1)); }
              if (e.key === "Enter" && all[cursor]) go(all[cursor]!.href);
            }} />
          {loading && <LoaderCircle className="size-4 animate-spin text-muted" />}
        </div>
        <ul className="max-h-[52vh] overflow-y-auto p-2 scrollbar-thin" role="listbox">
          {all.length === 0 && <li className="px-4 py-10 text-center text-[13px] text-muted">No matches. Try a surname, admission number (e.g. BFA-0012) or receipt number.</li>}
          {all.map((h, i) => (
            <li key={h.key} role="option" aria-selected={i === cursor}>
              <button onMouseEnter={() => setCursor(i)} onClick={() => go(h.href)} className={cn("flex w-full items-center gap-3 rounded-2xl px-3 py-2.5 text-left", i === cursor && "bg-line-2")}>
                <span className={cn("rounded-full px-2 py-0.5 text-[10.5px] font-semibold uppercase tracking-wide", h.tag === "copilot" ? "bg-lime-accent text-ink" : h.tag === "page" ? "bg-line-2 text-muted" : "bg-cobalt-50 text-cobalt-700")}>{h.tag}</span>
                <span className="min-w-0 flex-1"><span className="block truncate text-[13.5px] font-medium">{h.title}</span><span className="block truncate text-[12px] text-muted">{h.subtitle}</span></span>
                {i === cursor && <ArrowRight className="size-4 text-muted" />}
              </button>
            </li>
          ))}
        </ul>
        <div className="flex items-center gap-4 border-t border-line-2 px-5 py-2.5 text-[11.5px] text-subtle"><span>↑↓ navigate</span><span>↵ open</span><span>esc close</span></div>
      </div>
    </div>
  );
}

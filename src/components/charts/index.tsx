"use client";
/**
 * Klas charts — hand-built SVG following the house chart rules:
 * thin marks (≤24px columns, 4px rounded data-ends, square at baseline), hairline solid gridlines,
 * one y-axis only, legends for ≥2 series, text in text tokens (never series colours),
 * hover tooltips on every mark, and a table/label fallback so identity is never colour-alone.
 */
import { useMemo, useState, type ReactNode } from "react";
import { cn } from "@/lib/utils";

import { SERIES, BLUE_RAMP } from "./palette";

function compact(kobo: number) {
  const n = kobo / 100;
  if (Math.abs(n) >= 1e6) return `₦${(n / 1e6).toFixed(n >= 1e7 ? 0 : 1).replace(/\.0$/, "")}M`;
  if (Math.abs(n) >= 1e3) return `₦${Math.round(n / 1e3)}K`;
  return `₦${Math.round(n)}`;
}
const full = (kobo: number) => `₦${Math.round(kobo / 100).toLocaleString("en-NG")}`;

function niceMax(v: number) {
  if (v <= 0) return 1;
  const p = Math.pow(10, Math.floor(Math.log10(v)));
  const m = v / p;
  return (m <= 1 ? 1 : m <= 2 ? 2 : m <= 2.5 ? 2.5 : m <= 5 ? 5 : 10) * p;
}

export function Legend({ items, className }: { items: { label: string; color: string; value?: string }[]; className?: string }) {
  return (
    <ul className={cn("flex flex-wrap items-center gap-x-4 gap-y-1.5 text-[12px] text-muted", className)}>
      {items.map((i) => (
        <li key={i.label} className="flex items-center gap-1.5">
          <span className="size-2.5 rounded-full" style={{ background: i.color }} aria-hidden />
          <span>{i.label}</span>{i.value && <span className="font-medium text-ink num">{i.value}</span>}
        </li>
      ))}
    </ul>
  );
}

// ─────────────────────────── Grouped columns (e.g. cash in vs cash out by month) ───────────────────────────

export function ColumnChart({ data, series, height = 240, highlightLast = true }: {
  data: { label: string; values: number[]; sub?: string }[];
  series: { name: string; color: string }[];
  height?: number;
  highlightLast?: boolean;
}) {
  const [hover, setHover] = useState<number | null>(null);
  const W = 720, H = height, padL = 52, padR = 8, padT = 12, padB = 28;
  const max = niceMax(Math.max(1, ...data.flatMap((d) => d.values)));
  const ticks = [0, 0.25, 0.5, 0.75, 1].map((t) => t * max);
  const band = (W - padL - padR) / data.length;
  const barW = Math.min(18, (band - 10) / series.length - 2);
  const y = (v: number) => padT + (H - padT - padB) * (1 - v / max);
  return (
    <div className="relative">
      <svg viewBox={`0 0 ${W} ${H}`} className="w-full" role="img" aria-label={`${series.map((s) => s.name).join(" and ")} by month`}>
        {ticks.map((t) => (
          <g key={t}>
            <line x1={padL} x2={W - padR} y1={y(t)} y2={y(t)} stroke="#eef0f3" strokeWidth={1} />
            <text x={padL - 8} y={y(t)} textAnchor="end" dominantBaseline="middle" className="fill-[#98a2b3] text-[11px] num">{compact(t)}</text>
          </g>
        ))}
        {data.map((d, i) => {
          const cx = padL + band * i + band / 2;
          const groupW = series.length * barW + (series.length - 1) * 2;
          const active = hover === i || (hover === null && highlightLast && i === data.length - 1);
          return (
            <g key={d.label} onMouseEnter={() => setHover(i)} onMouseLeave={() => setHover(null)}>
              <rect x={padL + band * i} y={padT} width={band} height={H - padT - padB} fill={hover === i ? "#f5f8ff" : "transparent"} rx={10} />
              {d.values.map((v, si) => {
                const x = cx - groupW / 2 + si * (barW + 2);
                const top = y(v), h = Math.max(0, H - padB - top);
                const r = Math.min(4, h);
                const path = h <= 0 ? "" : `M${x},${H - padB} V${top + r} Q${x},${top} ${x + r},${top} H${x + barW - r} Q${x + barW},${top} ${x + barW},${top + r} V${H - padB} Z`;
                return <path key={si} d={path} fill={series[si]!.color} opacity={active || hover === null ? 1 : 0.55} />;
              })}
              <text x={cx} y={H - 8} textAnchor="middle" className={cn("text-[11px]", active ? "fill-[#0c1222] font-semibold" : "fill-[#98a2b3]")}>{d.label}</text>
            </g>
          );
        })}
      </svg>
      {hover !== null && data[hover] && (
        <div className="pointer-events-none absolute top-2 z-10 rounded-2xl bg-ink px-3.5 py-2.5 text-[12px] text-white shadow-float"
          style={{ left: `${((padL + band * (hover + 0.5)) / W) * 100}%`, transform: hover > data.length * 0.6 ? "translateX(calc(-100% - 14px))" : "translateX(14px)" }}>
          <div className="mb-1.5 font-semibold">{data[hover].label}{data[hover].sub ? ` · ${data[hover].sub}` : ""}</div>
          {series.map((s, si) => (
            <div key={s.name} className="flex items-center justify-between gap-5 py-0.5">
              <span className="flex items-center gap-1.5 text-white/75"><span className="size-2 rounded-full" style={{ background: s.color }} />{s.name}</span>
              <span className="num font-medium">{full(data[hover]!.values[si]!)}</span>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

// ─────────────────────────── Semi-circular gauge (single headline value) ───────────────────────────

export function Gauge({ value, label, sub, size = 240 }: { value: number; label: string; sub?: ReactNode; size?: number }) {
  const v = Math.max(0, Math.min(100, value));
  const r = 92, cx = 110, cy = 108, sw = 14;
  const arc = (from: number, to: number) => {
    const a0 = Math.PI * (1 - from / 100), a1 = Math.PI * (1 - to / 100);
    const p = (a: number) => `${cx + r * Math.cos(a)},${cy - r * Math.sin(a)}`;
    return `M${p(a0)} A${r},${r} 0 ${to - from > 50 ? 1 : 0} 1 ${p(a1)}`;
  };
  const end = Math.PI * (1 - v / 100);
  return (
    <div className="relative mx-auto" style={{ maxWidth: size }}>
      <svg viewBox="0 0 220 124" className="w-full" role="img" aria-label={`${label}: ${v.toFixed(1)}%`}>
        <path d={arc(0, 100)} stroke="#e7ecf7" strokeWidth={sw} fill="none" strokeLinecap="round" />
        <path d={arc(0, Math.max(0.5, v))} stroke="url(#gaugeGrad)" strokeWidth={sw} fill="none" strokeLinecap="round" />
        <defs><linearGradient id="gaugeGrad" x1="0" x2="1"><stop offset="0" stopColor="#93b4fd" /><stop offset="1" stopColor="#2563eb" /></linearGradient></defs>
        <circle cx={cx + r * Math.cos(end)} cy={cy - r * Math.sin(end)} r={9} fill="#fff" stroke="#2563eb" strokeWidth={3} />
      </svg>
      <div className="absolute inset-x-0 bottom-0 text-center">
        <div className="font-display text-[40px] font-semibold leading-none tracking-tight num">{v.toFixed(1)}<span className="text-[20px] text-muted">%</span></div>
        <div className="mt-1 text-[12px] text-muted">{label}</div>
      </div>
      {sub && <div className="mt-3 text-center text-[12px] text-muted">{sub}</div>}
    </div>
  );
}

// ─────────────────────────── Concentric rings (≤3 series, each a share of its own whole) ───────────────────────────

export function Rings({ items, center }: { items: { label: string; pct: number; color: string; detail: string }[]; center: { value: string; label: string } }) {
  const [hover, setHover] = useState<number | null>(null);
  const size = 200, c = size / 2;
  return (
    <div className="flex flex-col items-center gap-4 sm:flex-row">
      <div className="relative shrink-0" style={{ width: size, height: size }}>
        <svg viewBox={`0 0 ${size} ${size}`} className="size-full -rotate-90" role="img" aria-label="Collection rate by section">
          {items.map((it, i) => {
            const r = 88 - i * 20;
            const circ = 2 * Math.PI * r;
            const len = (Math.max(0, Math.min(100, it.pct)) / 100) * circ * 0.75;
            return (
              <g key={it.label} onMouseEnter={() => setHover(i)} onMouseLeave={() => setHover(null)}>
                <circle cx={c} cy={c} r={r} fill="none" stroke="#eef0f3" strokeWidth={11} strokeDasharray={`${circ * 0.75} ${circ}`} strokeLinecap="round" />
                <circle cx={c} cy={c} r={r} fill="none" stroke={it.color} strokeWidth={11} strokeDasharray={`${len} ${circ}`} strokeLinecap="round" opacity={hover === null || hover === i ? 1 : 0.35} />
                <circle cx={c} cy={c} r={r} fill="none" stroke="transparent" strokeWidth={18} strokeDasharray={`${circ * 0.75} ${circ}`} />
              </g>
            );
          })}
        </svg>
        <div className="pointer-events-none absolute inset-0 grid place-items-center text-center">
          <div>
            <div className="font-display text-[24px] font-semibold leading-none num">{hover !== null ? `${items[hover]!.pct.toFixed(0)}%` : center.value}</div>
            <div className="mt-1 text-[11px] text-muted">{hover !== null ? items[hover]!.label : center.label}</div>
          </div>
        </div>
      </div>
      <ul className="w-full space-y-2.5">
        {items.map((it, i) => (
          <li key={it.label} className={cn("flex items-center justify-between gap-3 rounded-xl px-2 py-1 text-[13px]", hover === i && "bg-line-2")} onMouseEnter={() => setHover(i)} onMouseLeave={() => setHover(null)}>
            <span className="flex items-center gap-2"><span className="size-2.5 rounded-full" style={{ background: it.color }} aria-hidden /><span className="text-ink-2">{it.label}</span></span>
            <span className="text-right"><span className="font-semibold num">{it.pct.toFixed(0)}%</span><span className="ml-2 text-[11.5px] text-muted num">{it.detail}</span></span>
          </li>
        ))}
      </ul>
    </div>
  );
}

// ─────────────────────────── Calendar heatmap (sequential, one hue) ───────────────────────────

export function Heatmap({ days }: { days: { date: string; kobo: number; count: number }[] }) {
  const [hover, setHover] = useState<number | null>(null);
  const max = Math.max(1, ...days.map((d) => d.kobo));
  const step = (k: number) => (k <= 0 ? 0 : Math.min(BLUE_RAMP.length - 1, 1 + Math.floor((k / max) * (BLUE_RAMP.length - 2) + 0.0001)));
  const weeks: (typeof days)[] = [];
  const firstDow = (new Date(days[0]!.date + "T12:00:00Z").getUTCDay() + 6) % 7;
  const padded = [...Array(firstDow).fill(null), ...days];
  for (let i = 0; i < padded.length; i += 7) weeks.push(padded.slice(i, i + 7));
  const h = hover !== null ? days[hover] : null;
  return (
    <div>
      <div className="flex gap-[3px]" role="img" aria-label="Daily collections over the last 8 weeks">
        {weeks.map((w, wi) => (
          <div key={wi} className="flex flex-col gap-[3px]">
            {Array.from({ length: 7 }).map((_, di) => {
              const d = w[di] as (typeof days)[number] | null | undefined;
              if (!d) return <span key={di} className="size-[15px]" />;
              const idx = days.indexOf(d);
              return <span key={di} onMouseEnter={() => setHover(idx)} onMouseLeave={() => setHover(null)} className={cn("size-[15px] rounded-[4px] transition", hover === idx && "ring-2 ring-ink ring-offset-1")} style={{ background: BLUE_RAMP[step(d.kobo)] }} />;
            })}
          </div>
        ))}
      </div>
      <div className="mt-2 flex h-5 items-center justify-between text-[11.5px] text-muted">
        <span>{h ? <><span className="font-medium text-ink">{new Date(h.date + "T12:00:00Z").toLocaleDateString("en-GB", { weekday: "short", day: "numeric", month: "short" })}</span> · {full(h.kobo)} · {h.count} payment{h.count === 1 ? "" : "s"}</> : "Hover a day for details"}</span>
        <span className="flex items-center gap-1">Less{BLUE_RAMP.slice(1).map((c) => <span key={c} className="size-2.5 rounded-[3px]" style={{ background: c }} />)}More</span>
      </div>
    </div>
  );
}

// ─────────────────────────── Horizontal bars with labels (single series) ───────────────────────────

export function BarList({ items, format: fmt = "pct", max: maxIn, color = SERIES.cobalt, threshold }: { items: { label: string; value: number; hint?: string; href?: string }[]; format?: "pct" | "naira"; max?: number; color?: string; threshold?: number }) {
  const format = (v: number) => (fmt === "naira" ? `₦${Math.round(v).toLocaleString("en-NG")}` : `${v.toFixed(0)}%`);
  const max = maxIn ?? Math.max(1, ...items.map((i) => i.value));
  return (
    <ul className="space-y-2.5">
      {items.map((it) => {
        const low = threshold !== undefined && it.value < threshold;
        const inner = (
          <div className="group">
            <div className="mb-1 flex items-baseline justify-between gap-3 text-[13px]">
              <span className="truncate text-ink-2">{it.label}</span>
              <span className="shrink-0 font-medium num">{format(it.value)}{it.hint && <span className="ml-2 text-[11.5px] font-normal text-muted">{it.hint}</span>}</span>
            </div>
            <div className="h-2 rounded-full bg-[#eef0f3]">
              <div className="h-2 rounded-full transition-[width] duration-700 group-hover:brightness-110" style={{ width: `${Math.max(1.5, (it.value / max) * 100)}%`, background: low ? SERIES.orange : color }} />
            </div>
          </div>
        );
        return <li key={it.label}>{it.href ? <a href={it.href} className="block rounded-lg">{inner}</a> : inner}</li>;
      })}
    </ul>
  );
}

// ─────────────────────────── Segmented bar (one whole, split into ordered parts) ───────────────────────────

export function SegmentBar({ parts }: { parts: { label: string; value: number; color: string; display: string }[] }) {
  const [hover, setHover] = useState<number | null>(null);
  const total = parts.reduce((a, p) => a + p.value, 0) || 1;
  return (
    <div>
      <div className="flex h-3 w-full gap-[2px] overflow-hidden rounded-full">
        {parts.map((p, i) => p.value > 0 && (
          <div key={p.label} onMouseEnter={() => setHover(i)} onMouseLeave={() => setHover(null)} className="h-full transition-opacity first:rounded-l-full last:rounded-r-full" style={{ width: `${(p.value / total) * 100}%`, background: p.color, opacity: hover === null || hover === i ? 1 : 0.4 }} title={`${p.label}: ${p.display}`} />
        ))}
      </div>
      <ul className="mt-3 grid grid-cols-2 gap-x-4 gap-y-2 text-[12.5px]">
        {parts.map((p, i) => (
          <li key={p.label} className={cn("flex items-center justify-between gap-2 rounded-lg px-1", hover === i && "bg-line-2")} onMouseEnter={() => setHover(i)} onMouseLeave={() => setHover(null)}>
            <span className="flex items-center gap-1.5 text-muted"><span className="size-2 rounded-full" style={{ background: p.color }} />{p.label}</span>
            <span className="font-medium num">{p.display}</span>
          </li>
        ))}
      </ul>
    </div>
  );
}

// ─────────────────────────── Sparkline ───────────────────────────

export function Sparkline({ values, color = SERIES.cobalt, height = 36 }: { values: number[]; color?: string; height?: number }) {
  const pts = useMemo(() => {
    const max = Math.max(1, ...values), min = Math.min(0, ...values);
    return values.map((v, i) => `${(i / Math.max(1, values.length - 1)) * 100},${height - 2 - ((v - min) / (max - min || 1)) * (height - 4)}`).join(" ");
  }, [values, height]);
  return (
    <svg viewBox={`0 0 100 ${height}`} preserveAspectRatio="none" className="w-full" style={{ height }} aria-hidden>
      <polyline points={pts} fill="none" stroke={color} strokeWidth={2} vectorEffect="non-scaling-stroke" strokeLinejoin="round" strokeLinecap="round" />
    </svg>
  );
}

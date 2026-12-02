/** Money helpers. All amounts are integer kobo (₦1 = 100 kobo). Never use floats for stored values. */

export const KOBO = 100;

export function naira(kobo: number, opts: { decimals?: boolean; sign?: boolean } = {}): string {
  const decimals = opts.decimals ?? true;
  const neg = kobo < 0;
  const abs = Math.abs(Math.round(kobo));
  const whole = Math.floor(abs / 100);
  const frac = abs % 100;
  const body = whole.toLocaleString("en-NG") + (decimals ? "." + String(frac).padStart(2, "0") : "");
  if (neg) return `(₦${body})`; // accounting style negatives
  return `${opts.sign && kobo > 0 ? "+" : ""}₦${body}`;
}

/** Compact naira for KPI tiles: ₦12.4M, ₦850K, ₦9,500 */
export function nairaCompact(kobo: number): string {
  const n = kobo / 100;
  const abs = Math.abs(n);
  const s = n < 0 ? "-" : "";
  if (abs >= 1_000_000_000) return `${s}₦${trim(abs / 1_000_000_000)}B`;
  if (abs >= 1_000_000) return `${s}₦${trim(abs / 1_000_000)}M`;
  if (abs >= 10_000) return `${s}₦${trim(abs / 1_000)}K`;
  return `${s}₦${Math.round(abs).toLocaleString("en-NG")}`;
}

function trim(v: number): string {
  return (v >= 100 ? v.toFixed(0) : v >= 10 ? v.toFixed(1) : v.toFixed(2)).replace(/\.?0+$/, "");
}

/** Parse user input like "125,000", "₦125000.50", "125k" into kobo. Returns null when invalid. */
export function parseNaira(input: string | number | null | undefined): number | null {
  if (input === null || input === undefined) return null;
  if (typeof input === "number") return Number.isFinite(input) ? Math.round(input * 100) : null;
  let s = String(input).trim().toLowerCase().replace(/[₦,\s]|ngn|naira/g, "");
  if (!s) return null;
  let mult = 1;
  if (s.endsWith("k")) { mult = 1_000; s = s.slice(0, -1); }
  else if (s.endsWith("m")) { mult = 1_000_000; s = s.slice(0, -1); }
  let neg = false;
  if (/^\(.*\)$/.test(s)) { neg = true; s = s.slice(1, -1); }
  if (s.startsWith("-")) { neg = true; s = s.slice(1); }
  if (!/^\d+(\.\d{0,2})?$/.test(s) && !(mult > 1 && /^\d+(\.\d+)?$/.test(s))) return null;
  const [w, f = ""] = s.split(".");
  let kobo: number;
  if (mult === 1) {
    kobo = Number(w) * 100 + Number((f + "00").slice(0, 2));
  } else {
    kobo = Math.round(Number(s) * mult * 100);
  }
  if (!Number.isSafeInteger(kobo)) return null;
  return neg ? -kobo : kobo;
}

/** Apply basis points (10000 = 100%) to an amount, rounding half-up to the nearest kobo. */
export function applyBps(kobo: number, bps: number): number {
  return Math.floor((kobo * bps + 5000) / 10000);
}

/**
 * Split `total` across `weights` proportionally using the largest-remainder method so the parts
 * always sum exactly to `total`.
 */
export function splitProportionally(total: number, weights: number[]): number[] {
  const sum = weights.reduce((a, b) => a + b, 0);
  if (sum <= 0 || total === 0) return weights.map(() => 0);
  const raw = weights.map((w) => (total * w) / sum);
  const parts = raw.map((r) => Math.floor(r));
  let rem = total - parts.reduce((a, b) => a + b, 0);
  const order = raw.map((r, i) => ({ i, frac: r - Math.floor(r) })).sort((a, b) => b.frac - a.frac);
  for (let k = 0; rem > 0 && k < order.length; k++, rem--) parts[order[k].i] += 1;
  return parts;
}

export function pct(numerator: number, denominator: number): number {
  if (!denominator) return 0;
  return (numerator / denominator) * 100;
}

export function formatPct(v: number, digits = 1): string {
  return `${v.toFixed(digits)}%`;
}

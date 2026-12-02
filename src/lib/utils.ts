import { clsx, type ClassValue } from "clsx";

export function cn(...inputs: ClassValue[]) {
  return clsx(inputs);
}

export function fullName(p: { firstName: string; lastName: string; middleName?: string | null; preferredName?: string | null }) {
  return `${p.firstName} ${p.lastName}`;
}

export function initials(name: string) {
  return name.split(/\s+/).filter(Boolean).slice(0, 2).map((s) => s[0]!.toUpperCase()).join("");
}

export function titleCase(s: string) {
  return s.replace(/_/g, " ").replace(/\b\w/g, (c) => c.toUpperCase());
}

/** Normalise Nigerian phone numbers to E.164 (+234…). Returns null if not a valid NG mobile. */
export function normalizeNgPhone(input: string | null | undefined): string | null {
  if (!input) return null;
  let d = input.replace(/[^\d+]/g, "");
  if (d.startsWith("+234")) d = d.slice(4);
  else if (d.startsWith("234")) d = d.slice(3);
  else if (d.startsWith("0")) d = d.slice(1);
  if (!/^[789][01]\d{8}$/.test(d)) return null;
  return `+234${d}`;
}

export function displayPhone(e164: string | null | undefined) {
  if (!e164) return "—";
  const n = normalizeNgPhone(e164);
  if (!n) return e164;
  const local = "0" + n.slice(4);
  return `${local.slice(0, 4)} ${local.slice(4, 7)} ${local.slice(7)}`;
}

export function hashColor(seed: string): string {
  const palette = ["#2563EB", "#0EA5E9", "#10B981", "#F59E0B", "#8B5CF6", "#EC4899", "#14B8A6", "#F97316"];
  let h = 0;
  for (let i = 0; i < seed.length; i++) h = (h * 31 + seed.charCodeAt(i)) >>> 0;
  return palette[h % palette.length]!;
}

export function sum<T>(arr: T[], fn: (t: T) => number): number {
  let s = 0;
  for (const x of arr) s += fn(x);
  return s;
}

export function groupBy<T, K extends string | number>(arr: T[], fn: (t: T) => K): Record<K, T[]> {
  const out = {} as Record<K, T[]>;
  for (const x of arr) (out[fn(x)] ??= []).push(x);
  return out;
}

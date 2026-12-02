export const TZ = "Africa/Lagos";

/** Today's date in Lagos as YYYY-MM-DD. `KLAS_TODAY` lets demos/tests pin the clock. */
export function today(): string {
  if (process.env.KLAS_TODAY) return process.env.KLAS_TODAY;
  return new Intl.DateTimeFormat("en-CA", { timeZone: TZ, year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date());
}

export function nowIso(): string {
  return new Date().toISOString();
}

export function addDays(date: string, days: number): string {
  const d = new Date(date + "T12:00:00Z");
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

export function daysBetween(a: string, b: string): number {
  return Math.round((Date.parse(b + "T12:00:00Z") - Date.parse(a + "T12:00:00Z")) / 86_400_000);
}

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

export function fmtDate(date: string | null | undefined, style: "short" | "long" | "num" = "short"): string {
  if (!date) return "—";
  const d = date.slice(0, 10);
  const [y, m, day] = d.split("-").map(Number);
  if (!y || !m || !day) return date;
  if (style === "num") return `${String(day).padStart(2, "0")}/${String(m).padStart(2, "0")}/${y}`;
  if (style === "long") return `${day} ${["January","February","March","April","May","June","July","August","September","October","November","December"][m - 1]} ${y}`;
  return `${day} ${MONTHS[m - 1]} ${y}`;
}

export function fmtDateTime(iso: string | null | undefined): string {
  if (!iso) return "—";
  const d = new Date(iso);
  const parts = new Intl.DateTimeFormat("en-GB", {
    timeZone: TZ, day: "numeric", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit", hour12: false,
  }).format(d);
  return parts;
}

export function monthLabel(period: string): string {
  const [y, m] = period.split("-").map(Number);
  return `${MONTHS[m - 1]} ${y}`;
}

export function relativeTime(iso: string): string {
  const diff = Date.now() - Date.parse(iso);
  const mins = Math.round(diff / 60000);
  if (mins < 1) return "just now";
  if (mins < 60) return `${mins}m ago`;
  const hrs = Math.round(mins / 60);
  if (hrs < 24) return `${hrs}h ago`;
  const days = Math.round(hrs / 24);
  if (days < 30) return `${days}d ago`;
  return fmtDate(iso.slice(0, 10));
}

/** Aging bucket relative to `asOf`. */
export function agingBucket(dueDate: string, asOf: string): "not_due" | "d1_30" | "d31_60" | "d60_plus" {
  const late = daysBetween(dueDate, asOf);
  if (late <= 0) return "not_due";
  if (late <= 30) return "d1_30";
  if (late <= 60) return "d31_60";
  return "d60_plus";
}

export const AGING_LABELS = {
  not_due: "Not yet due",
  d1_30: "1–30 days",
  d31_60: "31–60 days",
  d60_plus: "Over 60 days",
} as const;

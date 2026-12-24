/** Date helpers. Business dates are YYYY-MM-DD strings; instants are UTC timestamps. */

export const MONTH_NAMES = [
  "Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec",
];

const pad = (n: number) => String(n).padStart(2, "0");

/** Current calendar date in the tenant's IANA timezone. */
export function todayInTz(timeZone: string, now: Date = new Date()): string {
  try {
    return new Intl.DateTimeFormat("en-CA", {
      timeZone,
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
    }).format(now);
  } catch {
    return new Intl.DateTimeFormat("en-CA", { timeZone: "UTC" }).format(now);
  }
}

export function isValidDateString(value: string): boolean {
  return /^\d{4}-\d{2}-\d{2}$/.test(value) && !Number.isNaN(Date.parse(`${value}T00:00:00Z`));
}

export function addDays(date: string, days: number): string {
  const d = new Date(`${date}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

export function daysBetween(from: string, to: string): number {
  const a = Date.parse(`${from}T00:00:00Z`);
  const b = Date.parse(`${to}T00:00:00Z`);
  return Math.round((b - a) / 86_400_000);
}

export function formatDate(date: string | null | undefined): string {
  if (!date) return "—";
  const [y, m, d] = date.slice(0, 10).split("-").map(Number);
  if (!y || !m || !d) return date;
  return `${pad(d)} ${MONTH_NAMES[m - 1]} ${y}`;
}

export function formatDateTime(value: Date | string | null | undefined, timeZone = "Asia/Kolkata"): string {
  if (!value) return "—";
  const d = typeof value === "string" ? new Date(value) : value;
  try {
    return new Intl.DateTimeFormat("en-IN", {
      timeZone,
      day: "2-digit",
      month: "short",
      year: "numeric",
      hour: "2-digit",
      minute: "2-digit",
      hour12: false,
    }).format(d);
  } catch {
    return d.toISOString();
  }
}

export function startOfMonth(date: string): string {
  return `${date.slice(0, 7)}-01`;
}

export function endOfMonth(date: string): string {
  const [y, m] = date.split("-").map(Number);
  const last = new Date(Date.UTC(y, m, 0)).getUTCDate();
  return `${y}-${pad(m)}-${pad(last)}`;
}

export function firstDayOfMonth(year: number, monthIndex: number): string {
  return `${year}-${pad(monthIndex + 1)}-01`;
}

export function lastDayOfMonth(year: number, monthIndex: number): string {
  const last = new Date(Date.UTC(year, monthIndex + 1, 0)).getUTCDate();
  return `${year}-${pad(monthIndex + 1)}-${pad(last)}`;
}

export type FiscalYearInfo = { label: string; start: string; end: string; startYear: number };

/** Indian fiscal year (Apr–Mar) by default; calendar year if startMonth = 1. */
export function fiscalYearFor(date: string, startMonth = 4): FiscalYearInfo {
  const [y, m] = date.split("-").map(Number);
  const startYear = m >= startMonth ? y : y - 1;
  const endMonthTotal = startMonth - 1 + 11;
  const endYear = startYear + Math.floor(endMonthTotal / 12);
  const endMonthIndex = endMonthTotal % 12;
  return {
    label: startMonth === 1 ? String(startYear) : `${startYear}-${pad((startYear + 1) % 100)}`,
    start: `${startYear}-${pad(startMonth)}-01`,
    end: lastDayOfMonth(endYear, endMonthIndex),
    startYear,
  };
}

/** Twelve monthly periods that exactly cover the fiscal year of `date`. */
export function monthlyPeriods(date: string, startMonth = 4): { name: string; start: string; end: string }[] {
  const [y, m] = date.split("-").map(Number);
  const startYear = m >= startMonth ? y : y - 1;
  const periods: { name: string; start: string; end: string }[] = [];
  for (let i = 0; i < 12; i += 1) {
    const monthIndex = (startMonth - 1 + i) % 12;
    const year = startYear + Math.floor((startMonth - 1 + i) / 12);
    const start = firstDayOfMonth(year, monthIndex);
    const end = lastDayOfMonth(year, monthIndex);
    periods.push({
      name: `${MONTH_NAMES[monthIndex]} ${year}`,
      start,
      end,
    });
  }
  return periods;
}

export function shortHash(value: string): string {
  let h = 0;
  for (let i = 0; i < value.length; i += 1) h = (h * 31 + value.charCodeAt(i)) | 0;
  return Math.abs(h).toString(36).slice(0, 4).toUpperCase().padStart(4, "0");
}

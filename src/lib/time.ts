/**
 * Time helpers. The database stores UTC; everything shown on screen is Asia/Manila.
 * The Philippines has no daylight saving time, so Manila is always UTC+08:00.
 */

export const MANILA_TZ = "Asia/Manila";
const MANILA_OFFSET = "+08:00";

const dateTimeFmt = new Intl.DateTimeFormat("en-PH", {
  timeZone: MANILA_TZ,
  year: "numeric",
  month: "short",
  day: "2-digit",
  hour: "2-digit",
  minute: "2-digit",
  hour12: false,
});

/** "Nov 30, 2026, 14:05" in Manila time. */
export function formatManila(value: string | Date | null | undefined): string {
  if (!value) return "—";
  return dateTimeFmt.format(new Date(value));
}

/** Value for an <input type="datetime-local"> showing Manila time, e.g. "2026-11-30T14:05". */
export function toManilaInputValue(value: string | Date): string {
  const shifted = new Date(new Date(value).getTime() + 8 * 60 * 60 * 1000);
  return shifted.toISOString().slice(0, 16);
}

/**
 * Converts a datetime-local value typed in Manila time ("2026-11-30T14:05") to a UTC ISO string.
 * Returns null if the value is empty or not a valid date.
 */
export function manilaInputToUtcIso(value: string | null | undefined): string | null {
  if (!value) return null;
  if (!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(:\d{2})?$/.test(value)) return null;
  const withSeconds = value.length === 16 ? `${value}:00` : value;
  const date = new Date(`${withSeconds}${MANILA_OFFSET}`);
  return Number.isNaN(date.getTime()) ? null : date.toISOString();
}

/** Whole minutes between two instants (never negative). */
export function minutesBetween(start: string | Date, end: string | Date): number {
  const ms = new Date(end).getTime() - new Date(start).getTime();
  return Math.max(0, Math.floor(ms / 60000));
}

/** 1985 minutes -> "1d 9h 05m"; 95 -> "1h 35m"; 7 -> "7m". */
export function formatDuration(totalMinutes: number): string {
  const m = Math.max(0, Math.floor(totalMinutes));
  const days = Math.floor(m / 1440);
  const hours = Math.floor((m % 1440) / 60);
  const mins = m % 60;
  if (days > 0) return `${days}d ${hours}h ${String(mins).padStart(2, "0")}m`;
  if (hours > 0) return `${hours}h ${String(mins).padStart(2, "0")}m`;
  return `${mins}m`;
}

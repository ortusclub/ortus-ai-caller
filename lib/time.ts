// Calling window, same rule as the Apps Script engine: Mon–Fri, 8:00–21:00 in the
// campaign's chosen timezone.
export const CALLING_WINDOW = { startHour: 8, endHour: 21, days: [1, 2, 3, 4, 5] };
export const CALLING_WINDOW_LABEL = "Mon–Fri 8 AM – 9 PM";

export function localParts(tz: string, at: Date = new Date()) {
  const hour = Number(
    new Intl.DateTimeFormat("en-GB", { timeZone: tz, hour: "2-digit", hourCycle: "h23" }).format(at),
  );
  const weekday = new Intl.DateTimeFormat("en-US", { timeZone: tz, weekday: "short" }).format(at);
  const time = new Intl.DateTimeFormat("en-US", {
    timeZone: tz,
    hour: "numeric",
    minute: "2-digit",
    hour12: true,
  }).format(at);
  const isoDay = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"].indexOf(weekday) + 1;
  return { hour, weekday, isoDay, time };
}

export function isWithinCallingWindow(tz: string, at: Date = new Date()): boolean {
  const { hour, isoDay } = localParts(tz, at);
  return (
    CALLING_WINDOW.days.includes(isoDay) &&
    hour >= CALLING_WINDOW.startHour &&
    hour < CALLING_WINDOW.endHour
  );
}

export function isValidTimezone(tz: string): boolean {
  try {
    new Intl.DateTimeFormat("en-US", { timeZone: tz });
    return true;
  } catch {
    return false;
  }
}

/** "2026-09-18" -> "September 18, 2026" (what the assistant reads out). */
export function spokenDate(isoDate: string): string {
  const [y, m, d] = isoDate.split("-").map(Number);
  if (!y || !m || !d) return isoDate;
  const month = new Date(Date.UTC(y, m - 1, d)).toLocaleString("en-US", {
    month: "long",
    timeZone: "UTC",
  });
  return `${month} ${d}, ${y}`;
}

/** Start of "today" in the given timezone, as a UTC Date. */
export function startOfDayIn(tz: string, at: Date = new Date()): Date {
  const p = Object.fromEntries(
    new Intl.DateTimeFormat("en-US", {
      timeZone: tz,
      hourCycle: "h23",
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
      hour: "2-digit",
      minute: "2-digit",
      second: "2-digit",
    })
      .formatToParts(at)
      .map((x) => [x.type, Number(x.value)]),
  );
  // tz offset at `at` = (wall clock in tz, read as UTC) - actual instant
  const wallAsUtc = Date.UTC(p.year, p.month - 1, p.day, p.hour, p.minute, p.second);
  const offsetMs = wallAsUtc - Math.floor(at.getTime() / 1000) * 1000;
  return new Date(Date.UTC(p.year, p.month - 1, p.day) - offsetMs);
}

/** "18:00" -> "6:00 PM" (what the assistant reads out; same format as the sheet engine). */
export function spokenTime(hhmm: string): string {
  const m = /^(\d{1,2}):(\d{2})$/.exec(hhmm.trim());
  if (!m) return hhmm;
  const h = Number(m[1]);
  return `${h % 12 || 12}:${m[2]} ${h >= 12 ? "PM" : "AM"}`;
}

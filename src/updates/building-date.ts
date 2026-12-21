/**
 * The calendar date in an IANA time zone as YYYY-MM-DD. Stays are dates on
 * the building's calendar, so "today" has to be read there, not on the
 * machine that happens to run the service. The en-CA locale formats dates
 * as year-month-day.
 */
export function todayIn(timeZone: string, now: Date = new Date()): string {
  return new Intl.DateTimeFormat("en-CA", { timeZone, year: "numeric", month: "2-digit", day: "2-digit" }).format(now);
}

export function isTimeZone(value: string): boolean {
  try {
    new Intl.DateTimeFormat("en-CA", { timeZone: value });
    return true;
  } catch {
    return false;
  }
}

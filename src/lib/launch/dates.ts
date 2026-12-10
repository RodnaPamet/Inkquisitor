/**
 * Calendar dates for the launch checklist (UTC, `YYYY-MM-DD`). Pure: "today" is always passed in, never read from a
 * clock here, so every rule that compares a date is tested against a date the test chose.
 */

export const ISO_DATE_PATTERN = /^\d{4}-\d{2}-\d{2}$/;

/** Whether `s` is a real calendar date written `YYYY-MM-DD` (2026-02-30 is not). */
export function isIsoDate(s: string): boolean {
    if (!ISO_DATE_PATTERN.test(s)) return false;
    const ms = Date.parse(`${s}T00:00:00Z`);
    return Number.isFinite(ms) && new Date(ms).toISOString().slice(0, 10) === s;
}

/** Whole days from `from` to `to` (negative when `to` is earlier). Both must be ISO dates. */
export function daysBetween(from: string, to: string): number {
    return Math.round((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / 86_400_000);
}

/** Today in UTC as `YYYY-MM-DD`, for the script's one call. */
export function utcToday(now: Date = new Date()): string {
    return now.toISOString().slice(0, 10);
}

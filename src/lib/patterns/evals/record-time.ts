/**
 * A PATTERN RECORD'S TIME, IN WHOLE SECONDS (Phase 8.1; D72, the owner's decision of 2026-12-28, and the critique's
 * problem 15): every pattern evaluation record, and the gold answers, carry their time without fractional seconds.
 *
 * The D53 guard reads every string of the pattern JSON and refuses a bare `number.number` that may be a book and a line
 * of the Odyssey. A time written with milliseconds (`…T10:15:30.123Z`) holds `30.123`, which the guard refuses for any
 * second from 00 to 34. D72 exempts the record files from that rule; the time is written in whole seconds all the same,
 * so the exemption is never what keeps a record valid.
 *
 * Client-safe: Zod and a date.
 */
import { z } from 'zod';

/** An ISO 8601 time in whole seconds, as a record writes it: `2026-12-28T10:15:30Z`. */
export function writtenAt(d: Date): string {
    const iso = d.toISOString();
    return `${iso.slice(0, iso.indexOf('.'))}Z`;
}

/** A record's time as its schema reads it: ISO 8601, whole seconds, UTC. */
export const RecordTimeSchema = z.iso.datetime({ precision: 0 });

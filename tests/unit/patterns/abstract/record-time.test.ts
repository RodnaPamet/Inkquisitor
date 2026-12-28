/**
 * A pattern record's time is written in whole seconds (D72): the record schema refuses fractional seconds, and
 * `writtenAt` never writes them, so no time in a record holds the `seconds.milliseconds` shape the D53 guard refuses.
 */
import { RecordTimeSchema, writtenAt } from '@/lib/patterns/evals/record-time';

describe('a record time', () => {
    it('drops the fractional seconds, and the schema reads what it writes', () => {
        const at = writtenAt(new Date(Date.UTC(2026, 11, 28, 10, 15, 30, 123)));
        expect(at).toBe('2026-12-28T10:15:30Z');
        expect(RecordTimeSchema.safeParse(at).success).toBe(true);
        expect(/\d+\.\d+/.test(at)).toBe(false);
    });

    it('refuses a time with fractional seconds or an offset', () => {
        expect(RecordTimeSchema.safeParse('2026-12-28T10:15:30.123Z').success).toBe(false);
        expect(RecordTimeSchema.safeParse('2026-12-28T10:15:30+02:00').success).toBe(false);
        expect(RecordTimeSchema.safeParse('2026-12-28').success).toBe(false);
    });
});

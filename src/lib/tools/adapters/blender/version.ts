/**
 * WHICH BLENDER (Phase 14.2). One series is supported, 5.2 with its long-term support, and 5.2.6 is the one we ran. A
 * newer one is looked at and never written to; an older one is refused by name. Client-safe: the Tools page says the same.
 */
import type { Installation } from '../../contract';

export const BLENDER_SERIES = '5.2';
const [MAJOR, MINOR] = BLENDER_SERIES.split('.').map(Number);

export function blenderSupport(version: string): Installation['supported'] {
    const m = /^(\d{1,4})\.(\d{1,4})(?:\.\d{1,4})?$/.exec(version);
    if (!m) return 'NO'; // a version nobody could read
    const [major, minor] = [Number(m[1]), Number(m[2])];
    if (major === MAJOR && minor === MINOR) return 'YES';
    return major > MAJOR || (major === MAJOR && minor > MINOR) ? 'UNTESTED' : 'NO';
}
/** Whether what ran is what was found: `5.2` was found and 5.2.6 answered, or the very same. */
export const isThatVersion = (found: string, ran: string): boolean => ran === found || ran.startsWith(`${found}.`);

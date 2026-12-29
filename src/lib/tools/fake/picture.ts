/**
 * A small PNG for the fake tool's cameras (Phase 13.1): the size asked for and never one flat colour, so what checks a
 * picture has something true to check.
 */
import { encodePng } from '@/lib/png';

/** A slope from dark to light; `turn` moves it, so two cameras do not see the same. */
export function fakePicture(width: number, height: number, turn: number): Buffer {
    return encodePng(width, height, 1, (x) => [(Math.floor((x * 200) / width) + turn * 31) % 256]);
}

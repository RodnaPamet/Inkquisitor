/**
 * A LAYOUT AS IT IS KEPT AND READ BACK (Phase 14.3). Node. The body of a `GameDocument` is the file's own text, the bytes a
 * tool is handed, so its hash names both.
 */
import { serialiseSorted } from '@/lib/game/spec/build';
import { layoutProblems } from './check';
import { levelLayoutSchema, type LevelLayout } from './schema';

export const layoutText = (layout: LevelLayout): string => serialiseSorted(layout);

/** Null for one this version cannot read: a later release wrote it, or it is damaged. Never half of one. */
export function readLayout(body: string): LevelLayout | null {
    let json: unknown;
    try {
        json = JSON.parse(body);
    } catch {
        return null;
    }
    const read = levelLayoutSchema.safeParse(json);
    return read.success && layoutProblems(read.data).length === 0 ? read.data : null;
}

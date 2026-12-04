/**
 * THE EDIT RULE (Phase 6.3, D40): how an author's edit becomes the next version of a material, sentence by
 * sentence, by STABLE SENTENCE IDS. Pure and client-safe (the page previews it with the same function).
 *
 * The request names the version it was made from (`baseVersion`) and lists the items as the author now has
 * them, in order: `{ id?, text, para }`. Each is read against the base:
 *
 *   KEPT      `id` names a base item and its text is THE SAME — equal once both are sanitised (`plainLine`) and
 *             their whitespace collapsed — so it keeps its id, its sources and whose it is.
 *   CHANGED   `id` names a base item but the text differs: it keeps its id, DROPS its citation (`sources: []`)
 *             and becomes the author's own (`author: true`). A change of only the paragraph break is not a change.
 *   ADDED     no `id`: a new author item, given the next free id (`s<n>`, one above every id the base holds or
 *             this edit has given).
 *   REMOVED   a base item the request does not list.
 *
 * Refused (400, `details.reason`): an `id` the base does not hold (ITEM_UNKNOWN), one listed twice
 * (ITEM_DUPLICATE), an item empty after sanitising or past `MATERIAL_ITEM_MAX_CHARS` (ITEM_INVALID), more items
 * than the material takes (TOO_MANY_ITEMS), or no item at all (EDIT_EMPTY: a version with nothing in it is not
 * a draft). An edit that changes nothing (same ids, texts and breaks, in the same order) writes no version.
 * An item the author wrote stays theirs; within a version an id names one sentence, and a version diffs against the version it was made from by those ids.
 */
import { plainLine } from '@/lib/bible/text';
import { MATERIAL_ITEM_MAX_CHARS, MATERIAL_ITEMS_MAX, type MaterialItem, type MaterialKind } from './vocabulary';

export interface EditItemInput {
    id?: string;
    text: string;
    para?: boolean;
}

export type EditRefusal = 'ITEM_UNKNOWN' | 'ITEM_DUPLICATE' | 'ITEM_INVALID' | 'TOO_MANY_ITEMS' | 'EDIT_EMPTY';

export type EditResult = { ok: true; items: MaterialItem[]; unchanged: boolean; kept: number; changed: number; added: number; removed: number } | { ok: false; reason: EditRefusal; index?: number };

/** Two texts are the same sentence when equal once sanitised and their whitespace collapsed. */
export function sameItemText(a: string, b: string): boolean {
    return plainLine(a) === plainLine(b);
}

function idNumber(id: string): number {
    const m = /^s([1-9][0-9]{0,5})$/.exec(id);
    return m ? Number(m[1]) : 0;
}

/** The ids a draft's items get: s1, s2, … in order. */
export function draftIds<T>(items: readonly T[]): Array<T & { id: string }> {
    return items.map((item, i) => ({ ...item, id: `s${i + 1}` }));
}

export function applyEdit(kind: MaterialKind, base: readonly MaterialItem[], input: readonly EditItemInput[]): EditResult {
    if (input.length === 0) return { ok: false, reason: 'EDIT_EMPTY' };
    if (input.length > MATERIAL_ITEMS_MAX[kind]) return { ok: false, reason: 'TOO_MANY_ITEMS' };
    const byId = new Map(base.map((item) => [item.id, item] as const));
    let next = base.reduce((n, item) => Math.max(n, idNumber(item.id)), 0);
    const seen = new Set<string>();
    const items: MaterialItem[] = [];
    let kept = 0;
    let changed = 0;
    let added = 0;
    for (const [index, entry] of input.entries()) {
        const text = plainLine(typeof entry.text === 'string' ? entry.text : '');
        if (text === '' || text.length > MATERIAL_ITEM_MAX_CHARS) return { ok: false, reason: 'ITEM_INVALID', index };
        const para = items.length > 0 && entry.para === true;
        if (entry.id === undefined) {
            items.push({ id: `s${++next}`, text, sources: [], author: true, para });
            added++;
            continue;
        }
        const was = byId.get(entry.id);
        if (!was) return { ok: false, reason: 'ITEM_UNKNOWN', index };
        if (seen.has(entry.id)) return { ok: false, reason: 'ITEM_DUPLICATE', index };
        seen.add(entry.id);
        if (sameItemText(was.text, text)) {
            items.push({ ...was, para });
            kept++;
        } else {
            items.push({ id: was.id, text, sources: [], author: true, para });
            changed++;
        }
    }
    const removed = base.filter((item) => !seen.has(item.id)).length;
    const unchanged = added === 0 && changed === 0 && removed === 0 && items.every((item, i) => item.id === base[i]?.id && item.para === (i > 0 && base[i].para));
    return { ok: true, items, unchanged, kept, changed, added, removed };
}

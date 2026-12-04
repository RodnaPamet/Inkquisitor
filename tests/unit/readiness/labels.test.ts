/**
 * Readiness wording (Phase 6.1, D38; roadmap 6.H item 5): every label, measure, reason and help line the Readiness
 * page shows is neutral — no craft framework's brand or authored wording (hazard 3), the same list the bible
 * templates are held to — and every item and reason has its words.
 */
import * as fs from 'node:fs';
import * as path from 'node:path';
import en from '../../../messages/en.json';
import { NOT_ASSESSED_REASONS, READINESS_ITEM_IDS } from '@/lib/readiness/vocabulary';
import { GENRE_RANGES } from '@/lib/readiness/genre-ranges';
import { BANNED_FRAMEWORK_TERMS } from '../../helpers/banned-framework-terms';

/** An item's label, as next-intl resolves `readiness.item.<id>` (the dot is nesting). */
function labelOf(id: string): unknown {
    return id.split('.').reduce<unknown>((o, k) => (o && typeof o === 'object' ? (o as Record<string, unknown>)[k] : undefined), ((en as Record<string, unknown>).readiness as Record<string, unknown>).item);
}

function strings(x: unknown): string[] {
    if (typeof x === 'string') return [x];
    if (Array.isArray(x)) return x.flatMap(strings);
    if (x && typeof x === 'object') return Object.values(x).flatMap(strings);
    return [];
}

describe('readiness wording', () => {
    const readiness = (en as Record<string, unknown>).readiness as Record<string, Record<string, unknown>>;

    it('names no craft framework anywhere on the page', () => {
        const text = strings(readiness).join('\n').toLowerCase();
        for (const term of BANNED_FRAMEWORK_TERMS) expect(text).not.toContain(term);
    });

    it('the check itself finds a planted framework name', () => {
        const text = strings({ ...readiness, planted: 'Hit every Save the Cat beat' }).join('\n').toLowerCase();
        expect(BANNED_FRAMEWORK_TERMS.some((term) => text.includes(term))).toBe(true);
    });

    it('every item and every not-assessed reason is worded', () => {
        // next-intl reads a dot as nesting: an item's label lives at item.<stage>.<name>.
        for (const id of READINESS_ITEM_IDS) expect(typeof labelOf(id)).toBe('string');
        for (const reason of NOT_ASSESSED_REASONS) expect(typeof readiness.notAssessed[reason]).toBe('string');
    });
});

describe('the help page (docs/user/readiness.md)', () => {
    const doc = fs.readFileSync(path.resolve(__dirname, '../../../docs/user/readiness.md'), 'utf8');
    it('defines every item, by the label the page shows', () => {
        for (const id of READINESS_ITEM_IDS) expect(doc).toContain(labelOf(id));
    });

    it('names no craft framework either (the page and its help are held to the same list)', () => {
        const text = doc.toLowerCase();
        for (const term of BANNED_FRAMEWORK_TERMS) expect(text).not.toContain(term);
        // The word ranges' labels and aliases are shown too, and the drop-on-purpose wording the help page describes.
        const ranges = strings(GENRE_RANGES).join('\n').toLowerCase();
        for (const term of BANNED_FRAMEWORK_TERMS) expect(ranges).not.toContain(term);
        const drop = strings(((en as Record<string, unknown>).continuity as Record<string, Record<string, unknown>>).threads.drop).join('\n').toLowerCase();
        expect(drop).not.toBe('');
        for (const term of BANNED_FRAMEWORK_TERMS) expect(drop).not.toContain(term);
    });

    it('lists every word range of the file with its figures', () => {
        for (const r of GENRE_RANGES.ranges) {
            expect(doc).toContain(`| ${r.label}`);
            expect(doc).toContain(`${r.minWords.toLocaleString('en-US')}–${r.maxWords.toLocaleString('en-US')} words`);
        }
    });
});

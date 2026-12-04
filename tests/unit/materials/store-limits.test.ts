/**
 * The stores' published limits (Phase 6.3, D40): one dated data file — every value with its source page,
 * unverified until the owner reads it — and one check a store, reporting violations by code. Categories are
 * typed by the author, so only their count and length are checked.
 */
import limitsJson from '@/lib/materials/store-limits.json';
import { charCount, checkStore, checkStores, STORE_IDS, STORE_LIMITS, tagsIn, type StoreLimits } from '@/lib/materials/store-limits';

function values(x: unknown): Array<{ value: unknown; source: string; verified: boolean }> {
    if (x && typeof x === 'object' && 'source' in x && 'verified' in x) return [x as { value: unknown; source: string; verified: boolean }];
    if (x && typeof x === 'object') return Object.values(x).flatMap(values);
    return [];
}

describe('the store limits file', () => {
    it('is dated, unreviewed, and names a source page for every value', () => {
        expect(limitsJson.checkedAt).toMatch(/^\d{4}-\d{2}-\d{2}$/);
        expect(limitsJson.reviewedAt).toBeNull();
        expect(limitsJson.reviewedBy).toBeNull();
        expect(limitsJson.basis).toMatch(/not fetched/i);
        const all = values(limitsJson.stores);
        expect(all.length).toBe(STORE_IDS.length * 6);
        for (const v of all) {
            expect(v.source).toMatch(/^https:\/\/[a-z0-9.-]+\//);
            // Drafted from memory: nothing is verified until the owner reads the page.
            expect(v.verified).toBe(false);
        }
    });

    it('holds exactly the five stores', () => {
        expect(Object.keys(STORE_LIMITS.stores).sort()).toEqual([...STORE_IDS].sort());
    });
});

/** A limits table with every value set, so each check is exercised whatever the file says. */
function limits(over: Partial<{ desc: number | null; tags: string[] | null; kw: number | null; kwChars: number | null; cat: number | null; catChars: number | null }> = {}): StoreLimits {
    const v = <T,>(value: T) => ({ value, source: 'https://example.com/', verified: false });
    const store = {
        name: 'Test store',
        description: { maxChars: v(over.desc === undefined ? 100 : over.desc), allowedTags: v(over.tags === undefined ? ['b', 'p'] : over.tags) },
        keywords: { maxCount: v(over.kw === undefined ? 3 : over.kw), maxChars: v(over.kwChars === undefined ? 10 : over.kwChars) },
        categories: { maxCount: v(over.cat === undefined ? 2 : over.cat), maxChars: v(over.catChars === undefined ? 20 : over.catChars) },
    };
    return { ...STORE_LIMITS, stores: Object.fromEntries(STORE_IDS.map((id) => [id, store])) as StoreLimits['stores'] };
}

describe('checkStore', () => {
    it('reports every violation by code, with the limit and what was found', () => {
        const check = checkStore('KDP', { description: `${'x'.repeat(101)} <i>no</i>`, keywords: ['one', 'two', 'three', 'a very long keyword'], categories: ['Fiction', 'Mystery', 'Thrillers and suspense of the long kind'] }, limits());
        expect(check.status).toBe('VIOLATIONS');
        expect(check.violations).toEqual(
            expect.arrayContaining([
                { code: 'DESCRIPTION_TOO_LONG', limit: 100, actual: 111 },
                { code: 'DESCRIPTION_TAG_NOT_ALLOWED', tag: 'i' },
                { code: 'KEYWORDS_TOO_MANY', limit: 3, actual: 4 },
                { code: 'KEYWORD_TOO_LONG', limit: 10, actual: 19, index: 3 },
                { code: 'CATEGORIES_TOO_MANY', limit: 2, actual: 3 },
                { code: 'CATEGORY_TOO_LONG', limit: 20, actual: 39, index: 2 },
            ]),
        );
    });

    it('within every limit is OK; a store that takes no paragraph tag is told the description has paragraphs', () => {
        expect(checkStore('KDP', { description: 'A short one.', keywords: ['river'], categories: ['Fiction'] }, limits()).status).toBe('OK');
        const noP = checkStore('KDP', { description: 'One.\n\nTwo.', keywords: [], categories: [] }, limits({ tags: ['b'] }));
        expect(noP.violations).toEqual([{ code: 'DESCRIPTION_PARAGRAPHS_NOT_ALLOWED' }]);
    });

    it('counts characters as a person does (an emoji is one), and reads tags without a pattern', () => {
        expect(charCount('🌊🌊')).toBe(2);
        expect(checkStore('KDP', { description: '🌊'.repeat(100), keywords: [], categories: [] }, limits()).violations).toEqual([]);
        expect(tagsIn('a <b>bold</b> and <BR/> and 3 < 4 and <1>')).toEqual(['b', 'b', 'br']);
    });

    it('a limit the file does not know is UNCHECKED and named, never passed silently', () => {
        const check = checkStore('KDP', { description: 'x'.repeat(5000), keywords: ['a'], categories: ['b'] }, limits({ desc: null, kw: null, catChars: null }));
        expect(check.violations).toEqual([]);
        expect(check.unchecked).toEqual(['description.maxChars', 'keywords.maxCount', 'categories.maxChars']);
    });

    it('zero is never complete: nothing to check is NOT ASSESSED, never OK (rule 6)', () => {
        const check = checkStore('KDP', { description: '  ', keywords: [' '], categories: [] }, limits());
        expect(check.status).toBe('NOT_ASSESSED');
        expect(check.empty).toEqual(['description', 'keywords', 'categories']);
    });

    it('something present but no known limit for it is NOT ASSESSED, never OK (rule 6)', () => {
        // Google Play publishes no keyword or category limits in the file: keywords alone check nothing.
        const check = checkStore('GOOGLE_PLAY', { description: null, keywords: ['river', 'flood'], categories: ['Fiction'] });
        expect(check.status).toBe('NOT_ASSESSED');
        expect(check.unchecked).toEqual(['keywords.maxCount', 'keywords.maxChars', 'categories.maxCount', 'categories.maxChars']);
        // One limit applied is an assessment.
        expect(checkStore('GOOGLE_PLAY', { description: 'A short one.', keywords: ['river'], categories: [] }).status).toBe('OK');
    });

    it('checks every store, in the file’s order, against the shipped limits', () => {
        expect(checkStores({ description: 'A short one.', keywords: ['river'], categories: ['Fiction'] }).map((c) => c.store)).toEqual([...STORE_IDS]);
    });
});

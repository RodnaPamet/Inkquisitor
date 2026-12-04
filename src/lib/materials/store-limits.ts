/**
 * THE STORES' METADATA LIMITS (Phase 6.3, D40) and the validator that reports each violation by code.
 * Client-safe (the Materials page shows the results).
 *
 * The limits are DATA, in `store-limits.json`: dated (`checkedAt`), each value with the public help page it
 * comes from (`source`) and `verified: false` until the owner reads that page and fills in `reviewedAt` /
 * `reviewedBy`. A null value is a limit the store does not publish (or has no such field): it is not checked,
 * and the result says so (`unchecked`), never "fine".
 *
 * Categories are the author's own, typed as the store names them: the product ships no category list (the
 * BISAC list is licensed by the Book Industry Study Group), so only their number and length are checked.
 */
import { z } from 'zod';
import limitsJson from './store-limits.json';

const Value = <T extends z.ZodTypeAny>(inner: T) => z.object({ value: inner.nullable(), source: z.url(), verified: z.boolean() }).strict();
const Count = Value(z.number().int().min(0).max(100_000));

const StoreSchema = z
    .object({
        name: z.string().min(1),
        description: z.object({ maxChars: Count, allowedTags: Value(z.array(z.string().regex(/^[a-z][a-z0-9]{0,9}$/))) }).strict(),
        keywords: z.object({ maxCount: Count, maxChars: Count }).strict(),
        categories: z.object({ maxCount: Count, maxChars: Count }).strict(),
    })
    .strict();

export const STORE_IDS = ['KDP', 'APPLE_BOOKS', 'KOBO', 'GOOGLE_PLAY', 'DRAFT2DIGITAL'] as const;
export type StoreId = (typeof STORE_IDS)[number];

const LimitsSchema = z
    .object({
        format: z.literal('inkquisitor-store-limits/1'),
        checkedAt: z.iso.date(),
        basis: z.string().min(1),
        reviewedAt: z.iso.date().nullable(),
        reviewedBy: z.string().min(1).nullable(),
        stores: z.object(Object.fromEntries(STORE_IDS.map((id) => [id, StoreSchema])) as Record<StoreId, typeof StoreSchema>).strict(),
    })
    .strict();
export type StoreLimits = z.infer<typeof LimitsSchema>;
export type StoreLimit = StoreLimits['stores'][StoreId];

/** The limits file, parsed when the module loads (a malformed file fails every test that reads it). */
export const STORE_LIMITS: StoreLimits = LimitsSchema.parse(limitsJson);

export const STORE_VIOLATIONS = [
    'DESCRIPTION_TOO_LONG',
    'DESCRIPTION_TAG_NOT_ALLOWED',
    'DESCRIPTION_PARAGRAPHS_NOT_ALLOWED',
    'KEYWORDS_TOO_MANY',
    'KEYWORD_TOO_LONG',
    'CATEGORIES_TOO_MANY',
    'CATEGORY_TOO_LONG',
] as const;
export type StoreViolationCode = (typeof STORE_VIOLATIONS)[number];

export interface StoreViolation {
    code: StoreViolationCode;
    /** The limit the value passed, and how far it went (characters or a count). */
    limit?: number;
    actual?: number;
    /** The keyword or category it is about (its place in the list, 0-based). */
    index?: number;
    /** A tag the store does not take. */
    tag?: string;
}

export type StoreField = 'description' | 'keywords' | 'categories';

export interface StoreCheck {
    store: StoreId;
    name: string;
    /** Rule 6: nothing to check is NOT_ASSESSED, never OK. */
    status: 'OK' | 'VIOLATIONS' | 'NOT_ASSESSED';
    violations: StoreViolation[];
    /** Parts the store's limits do not cover (a null value): not checked, said. */
    unchecked: string[];
    /** Parts with nothing in them yet. */
    empty: StoreField[];
}

export interface StoreMetadata {
    /** The description as plain paragraphs (blank line between them), or null. */
    description: string | null;
    keywords: readonly string[];
    categories: readonly string[];
}

/** Characters as a person counts them (code points, not UTF-16 units). */
export function charCount(text: string): number {
    return [...text].length;
}

/** The tag names written in a text (`<b>`, `</p>`), read without a pattern: `<`, an optional `/`, then letters. */
export function tagsIn(text: string): string[] {
    const out: string[] = [];
    for (let i = text.indexOf('<'); i !== -1; i = text.indexOf('<', i + 1)) {
        let j = i + 1;
        if (text[j] === '/') j++;
        let name = '';
        while (j < text.length && /[A-Za-z0-9]/.test(text[j]) && name.length < 12) name += text[j++];
        if (name !== '' && /^[A-Za-z]/.test(name)) out.push(name.toLowerCase());
    }
    return out;
}

/** One store's check of the metadata. */
export function checkStore(id: StoreId, meta: StoreMetadata, limits: StoreLimits = STORE_LIMITS): StoreCheck {
    const store = limits.stores[id];
    const violations: StoreViolation[] = [];
    const unchecked: string[] = [];
    const empty: StoreField[] = [];
    /** Limits actually applied to something present (rule 6: none applied is NOT_ASSESSED, never OK). */
    let applied = 0;
    const description = meta.description?.trim() ? meta.description.trim() : null;
    const keywords = meta.keywords.map((k) => k.trim()).filter((k) => k !== '');
    const categories = meta.categories.map((c) => c.trim()).filter((c) => c !== '');

    if (description === null) empty.push('description');
    else {
        const max = store.description.maxChars.value;
        if (max === null) unchecked.push('description.maxChars');
        else {
            applied++;
            if (charCount(description) > max) violations.push({ code: 'DESCRIPTION_TOO_LONG', limit: max, actual: charCount(description) });
        }
        const allowed = store.description.allowedTags.value;
        if (allowed === null) unchecked.push('description.allowedTags');
        else {
            applied++;
            for (const tag of new Set(tagsIn(description))) if (!allowed.includes(tag)) violations.push({ code: 'DESCRIPTION_TAG_NOT_ALLOWED', tag });
            // The product sends paragraphs as paragraphs: a store that takes no paragraph tag takes one block.
            if (!allowed.includes('p') && /\n\s*\n/.test(description)) violations.push({ code: 'DESCRIPTION_PARAGRAPHS_NOT_ALLOWED' });
        }
    }

    if (keywords.length === 0) empty.push('keywords');
    else {
        const count = store.keywords.maxCount.value;
        if (count === null) unchecked.push('keywords.maxCount');
        else {
            applied++;
            if (keywords.length > count) violations.push({ code: 'KEYWORDS_TOO_MANY', limit: count, actual: keywords.length });
        }
        const chars = store.keywords.maxChars.value;
        if (chars === null) unchecked.push('keywords.maxChars');
        else {
            applied++;
            keywords.forEach((k, index) => charCount(k) > chars && violations.push({ code: 'KEYWORD_TOO_LONG', limit: chars, actual: charCount(k), index }));
        }
    }

    if (categories.length === 0) empty.push('categories');
    else {
        const count = store.categories.maxCount.value;
        if (count === null) unchecked.push('categories.maxCount');
        else {
            applied++;
            if (categories.length > count) violations.push({ code: 'CATEGORIES_TOO_MANY', limit: count, actual: categories.length });
        }
        const chars = store.categories.maxChars.value;
        if (chars === null) unchecked.push('categories.maxChars');
        else {
            applied++;
            categories.forEach((c, index) => charCount(c) > chars && violations.push({ code: 'CATEGORY_TOO_LONG', limit: chars, actual: charCount(c), index }));
        }
    }

    // Rule 6: something present but no limit known for it is no more an assessment than nothing present.
    const assessed = applied > 0;
    return { store: id, name: store.name, status: !assessed ? 'NOT_ASSESSED' : violations.length > 0 ? 'VIOLATIONS' : 'OK', violations, unchecked, empty };
}

/** Every store's check, in the file's order. */
export function checkStores(meta: StoreMetadata, limits: StoreLimits = STORE_LIMITS): StoreCheck[] {
    return STORE_IDS.map((id) => checkStore(id, meta, limits));
}

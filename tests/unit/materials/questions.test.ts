/**
 * The materials interviews (Phase 6.3, D40): original questions, no craft framework's or published guide's terms
 * (the list the bible templates and the readiness page are held to), stable unique keys, and every kind, refusal,
 * blocker and store violation worded on the page.
 */
import * as fs from 'node:fs';
import * as path from 'node:path';
import en from '../../../messages/en.json';
import { BANNED_FRAMEWORK_TERMS } from '../../helpers/banned-framework-terms';
import { BOOK_MATERIAL_KINDS, kindOfSlug, MATERIAL_BLOCKERS, MATERIAL_KINDS, MATERIAL_QUESTIONS, materialSlug } from '@/lib/materials/vocabulary';
import { STORE_VIOLATIONS } from '@/lib/materials/store-limits';

const materials = (en as Record<string, unknown>).materials as Record<string, Record<string, unknown>>;

function strings(x: unknown): string[] {
    if (typeof x === 'string') return [x];
    if (Array.isArray(x)) return x.flatMap(strings);
    if (x && typeof x === 'object') return Object.values(x).flatMap(strings);
    return [];
}

describe('the materials interviews', () => {
    it('every kind has questions, at least one required, with keys unique within the kind', () => {
        for (const kind of MATERIAL_KINDS) {
            const keys = MATERIAL_QUESTIONS[kind].map((q) => q.key);
            expect(keys.length).toBeGreaterThan(0);
            expect(new Set(keys).size).toBe(keys.length);
            expect(MATERIAL_QUESTIONS[kind].some((q) => q.required)).toBe(true);
            for (const q of MATERIAL_QUESTIONS[kind]) expect(q.text.trim().length).toBeGreaterThan(10);
        }
    });

    it('names no craft framework, in the questions or anywhere on the page', () => {
        const text = [...MATERIAL_KINDS.flatMap((k) => MATERIAL_QUESTIONS[k].map((q) => q.text)), ...strings(materials)].join('\n').toLowerCase();
        for (const term of BANNED_FRAMEWORK_TERMS) expect(text).not.toContain(term);
    });

    it('the check itself finds a planted framework name', () => {
        const text = [...MATERIAL_QUESTIONS.LOGLINE.map((q) => q.text), 'Which Save the Cat beat opens the book?'].join('\n').toLowerCase();
        expect(BANNED_FRAMEWORK_TERMS.some((term) => text.includes(term))).toBe(true);
    });

    it('only the author bio is a workspace material, and every slug round-trips', () => {
        expect(MATERIAL_KINDS.filter((k) => !(BOOK_MATERIAL_KINDS as readonly string[]).includes(k))).toEqual(['AUTHOR_BIO']);
        for (const kind of MATERIAL_KINDS) expect(kindOfSlug(materialSlug(kind))).toBe(kind);
        expect(kindOfSlug('../logline')).toBeNull();
        expect(kindOfSlug('LOGLINE')).toBeNull();
    });

    it('the book field a question stands for is one the book holds (rule 5)', () => {
        for (const kind of MATERIAL_KINDS) for (const q of MATERIAL_QUESTIONS[kind]) if (q.answeredByBook) expect(['logline', 'genre', 'audience']).toContain(q.answeredByBook);
        expect(MATERIAL_QUESTIONS.AUTHOR_BIO.some((q) => q.answeredByBook)).toBe(false);
    });

    it('every kind, refusal, blocker and store violation is worded', () => {
        const kinds = materials.kinds as Record<string, Record<string, unknown>>;
        for (const kind of MATERIAL_KINDS) {
            expect(typeof kinds[kind]?.title).toBe('string');
            expect(typeof kinds[kind]?.help).toBe('string');
        }
        for (const code of MATERIAL_BLOCKERS) expect(typeof (materials.blocked as Record<string, unknown>)[code]).toBe('string');
        for (const code of STORE_VIOLATIONS) expect(typeof (materials.stores.violation as Record<string, unknown>)[code]).toBe('string');
    });

    it('every refusal the materials usecase answers with is worded on the page', () => {
        const source = fs.readFileSync(path.resolve(__dirname, '../../../src/app-layer/usecases/materials.ts'), 'utf8');
        // Errors carry `details.reason`; the page's availability blockers are worded under `blocked` (tested above).
        const reasons = new Set([...source.matchAll(/Error\([^)]*\{ reason: '([A-Z_]+)'/g)].map((m) => m[1]));
        expect(reasons.size).toBeGreaterThan(5);
        const worded = materials.reasons as Record<string, unknown>;
        expect([...reasons].filter((r) => typeof worded[r] !== 'string')).toEqual([]);
    });

    it('the draft label says it is a draft from the answers', () => {
        expect(String(materials.draftLabel ?? (en as Record<string, Record<string, unknown>>).materials.draftLabel).toLowerCase()).toContain('draft from your answers');
    });
});

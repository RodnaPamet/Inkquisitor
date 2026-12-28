/**
 * THE DISSECTION'S CODES AND BOUNDS (Phase 8.1; D70, D72). Each kind's refusal order is a subsequence of the one order,
 * so a code means one thing whichever kind refuses with it; the schema's bounds sit above the code's, so an item over a
 * code bound reaches the validator and is refused there by name; and D70's strict naming is a rule, not a switch.
 */
import * as bounds from '@/lib/patterns/dissect/bounds';
import {
    DISSECT_ENTITIES_PER_CALL_MAX,
    DISSECT_FRAMES_PER_CALL_MAX,
    DISSECT_GLOSS_MAX_CHARS,
    DISSECT_ENTITY_NAME_MAX,
    DISSECT_ITEM_KINDS,
    DISSECT_LISTENERS_MAX,
    DISSECT_OCCURRENCES_PER_UNIT_MAX,
    DISSECT_REFUSALS,
    DISSECT_SLOTS_PER_OCCURRENCE_MAX,
    DISSECT_STORY_ORDERS_PER_CALL_MAX,
    DISSECT_TIES_PER_CALL_MAX,
    GLOSS_RAW_MAX,
    NAME_RAW_MAX,
    QUOTE_ASK_CHARS,
    QUOTE_MAX_CHARS,
    QUOTE_RAW_MAX,
    REFUSALS_BY_ITEM_KIND,
    SCHEMA_ENTITIES_MAX,
    SCHEMA_FRAMES_MAX,
    SCHEMA_LISTENERS_MAX,
    SCHEMA_OCCURRENCES_MAX,
    SCHEMA_SLOTS_PER_OCCURRENCE_MAX,
    SCHEMA_STORY_ORDERS_MAX,
    SCHEMA_TIES_MAX,
    UNIT_KEY_MAX,
} from '@/lib/patterns/dissect/bounds';
import { MOVES } from '@/lib/patterns/vocabulary';

/** Whether `sub` keeps `all`'s order: every member of `sub` is in `all`, each after the one before it. */
function isSubsequence(sub: readonly string[], all: readonly string[]): boolean {
    let at = -1;
    for (const s of sub) {
        const next = all.indexOf(s, at + 1);
        if (next < 0) return false;
        at = next;
    }
    return true;
}

describe('the refusal codes', () => {
    it('each kind lists its rules in the one order, and every code is some kind\'s', () => {
        for (const kind of DISSECT_ITEM_KINDS) expect([kind, isSubsequence(REFUSALS_BY_ITEM_KIND[kind], DISSECT_REFUSALS)]).toEqual([kind, true]);
        const used = new Set(DISSECT_ITEM_KINDS.flatMap((k) => REFUSALS_BY_ITEM_KIND[k]));
        expect(DISSECT_REFUSALS.filter((c) => !used.has(c))).toEqual([]);
        expect(new Set(DISSECT_REFUSALS).size).toBe(DISSECT_REFUSALS.length);
    });

    it('the subsequence check refuses a reordered list (it is not vacuous)', () => {
        expect(isSubsequence(['QUOTE_NOT_FOUND', 'QUOTE_TOO_SHORT'], DISSECT_REFUSALS)).toBe(false);
        expect(isSubsequence(['NO_SUCH_CODE'], DISSECT_REFUSALS)).toBe(false);
    });

    it('D70: an occurrence names what it binds, judged after its span and before its gloss; a declared entity too', () => {
        const occ = REFUSALS_BY_ITEM_KIND.occurrences;
        expect(occ).toContain('ENTITY_NOT_NAMED');
        expect(occ.indexOf('ENTITY_NOT_NAMED')).toBeGreaterThan(occ.indexOf('QUOTE_TOO_LONG'));
        expect(occ.indexOf('ENTITY_NOT_NAMED')).toBeLessThan(occ.indexOf('GLOSS_EMPTY'));
        expect(REFUSALS_BY_ITEM_KIND.entities).toContain('ENTITY_NOT_NAMED');
        // The earlier draft's switch is gone: naming is a rule (D70).
        expect(Object.keys(bounds)).not.toContain('BOUND_ENTITIES_NAMED_IN_UNIT');
    });

    it('D72: a gloss citing a book and a line is refused, after the label refusals', () => {
        const occ = REFUSALS_BY_ITEM_KIND.occurrences;
        expect(occ.indexOf('LINE_CITATION')).toBe(occ.indexOf('LABEL_REFUSED') + 1);
        expect(DISSECT_REFUSALS.indexOf('LINE_CITATION')).toBe(DISSECT_REFUSALS.indexOf('LABEL_REFUSED') + 1);
    });
});

describe('the bounds', () => {
    it('every list maximum of the schema is twice the code bound, so OVER_LIMIT is the validator\'s to say', () => {
        expect([SCHEMA_ENTITIES_MAX, SCHEMA_OCCURRENCES_MAX, SCHEMA_TIES_MAX, SCHEMA_FRAMES_MAX, SCHEMA_STORY_ORDERS_MAX, SCHEMA_SLOTS_PER_OCCURRENCE_MAX, SCHEMA_LISTENERS_MAX]).toEqual(
            [DISSECT_ENTITIES_PER_CALL_MAX, DISSECT_OCCURRENCES_PER_UNIT_MAX, DISSECT_TIES_PER_CALL_MAX, DISSECT_FRAMES_PER_CALL_MAX, DISSECT_STORY_ORDERS_PER_CALL_MAX, DISSECT_SLOTS_PER_OCCURRENCE_MAX, DISSECT_LISTENERS_MAX].map((n) => 2 * n),
        );
    });

    it('the roadmap\'s numbers', () => {
        expect([DISSECT_OCCURRENCES_PER_UNIT_MAX, DISSECT_ENTITIES_PER_CALL_MAX, QUOTE_MAX_CHARS, DISSECT_GLOSS_MAX_CHARS]).toEqual([24, 40, 300, 200]);
        expect(bounds.DISSECT_ENTITY_BLOCK_MAX).toBe(200);
        expect(bounds.DISSECT_MAX_OUTPUT_TOKENS).toBe(8_000);
    });

    it('every raw string bound is at least three times its stored bound, and the prompt asks for less than the quote may store', () => {
        expect(QUOTE_RAW_MAX).toBeGreaterThanOrEqual(3 * QUOTE_MAX_CHARS);
        expect(GLOSS_RAW_MAX).toBeGreaterThanOrEqual(3 * DISSECT_GLOSS_MAX_CHARS);
        expect(NAME_RAW_MAX).toBeGreaterThanOrEqual(3 * DISSECT_ENTITY_NAME_MAX);
        expect(QUOTE_ASK_CHARS).toBeLessThan(QUOTE_MAX_CHARS);
    });

    it('a move has at most the slots the schema lets an occurrence bind, and a unit key leaves room for an item key', () => {
        expect(Math.max(...MOVES.map((m) => m.slots.length))).toBeLessThanOrEqual(DISSECT_SLOTS_PER_OCCURRENCE_MAX);
        // `${unit}:o${n}` and `${unit}:f${n}` within the input shape's 128 characters, n of three digits.
        expect(UNIT_KEY_MAX + ':o999'.length).toBeLessThanOrEqual(128);
    });
});

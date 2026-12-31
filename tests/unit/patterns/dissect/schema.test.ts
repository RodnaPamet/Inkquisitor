/**
 * THE DISSECTION'S OUTPUT SCHEMA (Phase 8.1; D5, 2.1's structured-output limits). Code, from the vocabulary: an
 * object root, every member required, no optional and no union parameter; list maxima twice the code bounds; and the
 * item-by-item reader, where one malformed item costs only itself.
 */
import { jsonSchemaFor } from '@/lib/ai/providers/anthropic';
import {
    DISSECT_ITEM_KINDS,
    SCHEMA_ENTITIES_MAX,
    SCHEMA_FRAMES_MAX,
    SCHEMA_OCCURRENCES_MAX,
    SCHEMA_STORY_ORDERS_MAX,
    SCHEMA_TIES_MAX,
    type DissectItemKind,
} from '@/lib/patterns/dissect/bounds';
import { DissectNarrativeOutputSchema, dissectOutputSchemaFor, dissectSchemasFor, domainSlotKeys, parseDissectOutput } from '@/lib/patterns/dissect/schema';
import { MOVES_BY_DOMAIN, TIE_CODES } from '@/lib/patterns/vocabulary';

type Node = Record<string, unknown>;

function walk(node: unknown, visit: (n: Node) => void): void {
    if (node === null || typeof node !== 'object') return;
    if (Array.isArray(node)) {
        node.forEach((n) => walk(n, visit));
        return;
    }
    visit(node as Node);
    for (const v of Object.values(node as Node)) walk(v, visit);
}

const entity = { tag: 'N1', name: 'the ferryman', kind: 'CHARACTER', quote: 'the ferryman took the coin' };
const occurrence = { tag: 'O1', move: 'DEPART', slots: [{ slot: 'traveller', entity: 'E1' }], quote: 'and he set out at dawn', gloss: 'Ulysses departs.' };
const tie = { tie: 'KIN', a: 'E1', b: 'E2', at: '', quote: 'his own father stood there' };
const frame = { teller: 'E1', listeners: ['E2'], opensQuote: 'and then he began his tale', closesQuote: '' };
const storyOrder = { before: 'O1', after: 'O2', quote: 'long before that he had sailed' };
const answer = () => ({ entities: [entity], occurrences: [occurrence], ties: [tie], frames: [frame], storyOrder: [storyOrder] });

describe('the output schema', () => {
    it('is within 2.1\'s limits: an object root, no record, no optional and no union parameter', () => {
        const schema = jsonSchemaFor(DissectNarrativeOutputSchema);
        expect(schema.type).toBe('object');
        let optional = 0;
        let unions = 0;
        walk(schema, (n) => {
            if (Array.isArray(n.anyOf) || Array.isArray(n.type)) unions += 1;
            if (n.properties && typeof n.properties === 'object') {
                const required = new Set(Array.isArray(n.required) ? (n.required as string[]) : []);
                optional += Object.keys(n.properties as Node).filter((k) => !required.has(k)).length;
            }
            expect('propertyNames' in n || 'patternProperties' in n).toBe(false);
        });
        expect([optional, unions]).toEqual([0, 0]);
    });

    it('every object is strict and every member is required', () => {
        let objects = 0;
        walk(jsonSchemaFor(DissectNarrativeOutputSchema), (n) => {
            if (!n.properties || typeof n.properties !== 'object') return;
            objects += 1;
            expect((n.required as string[]).slice().sort()).toEqual(Object.keys(n.properties as Node).sort());
            expect(n.additionalProperties).toBe(false);
        });
        // The root, and an entity, an occurrence, a slot, a tie, a frame and a story order.
        expect(objects).toBe(7);
        // The JSON schema says "no other member" of every object whatever Zod holds, so strictness is read off the parse:
        // an extra member anywhere refuses the answer.
        expect(DissectNarrativeOutputSchema.safeParse(answer()).success).toBe(true);
        for (const extra of [
            { ...answer(), extra: [] },
            { ...answer(), entities: [{ ...entity, extra: '' }] },
            { ...answer(), occurrences: [{ ...occurrence, extra: '' }] },
            { ...answer(), occurrences: [{ ...occurrence, slots: [{ ...occurrence.slots[0], extra: '' }] }] },
            { ...answer(), ties: [{ ...tie, extra: '' }] },
            { ...answer(), frames: [{ ...frame, extra: '' }] },
            { ...answer(), storyOrder: [{ ...storyOrder, extra: '' }] },
        ])
            expect(DissectNarrativeOutputSchema.safeParse(extra).success).toBe(false);
        const noGloss: Record<string, unknown> = { ...occurrence };
        delete noGloss.gloss;
        expect(DissectNarrativeOutputSchema.safeParse({ ...answer(), occurrences: [noGloss] }).success).toBe(false);
    });

    it('its enums are the vocabulary\'s codes: the domain\'s moves, its slots sorted, the ties', () => {
        const json = JSON.stringify(jsonSchemaFor(DissectNarrativeOutputSchema));
        for (const m of MOVES_BY_DOMAIN.NARRATIVE) expect(json).toContain(`"${m.code}"`);
        for (const t of TIE_CODES) expect(json).toContain(`"${t}"`);
        const keys = domainSlotKeys('NARRATIVE');
        expect([...keys]).toEqual([...new Set(MOVES_BY_DOMAIN.NARRATIVE.flatMap((m) => m.slots.map((s) => s.key)))].sort());
        expect(DissectNarrativeOutputSchema.safeParse({ ...answer(), occurrences: [{ ...occurrence, move: 'NOT_A_MOVE' }] }).success).toBe(false);
        expect(DissectNarrativeOutputSchema.safeParse({ ...answer(), occurrences: [{ ...occurrence, slots: [{ slot: 'nobody', entity: 'E1' }] }] }).success).toBe(false);
        expect(dissectOutputSchemaFor('NARRATIVE')).toBe(DissectNarrativeOutputSchema);
    });

    it('each list holds exactly twice its code bound', () => {
        const at = (kind: DissectItemKind, item: unknown, n: number) => DissectNarrativeOutputSchema.safeParse({ ...answer(), [kind]: Array.from({ length: n }, () => item) }).success;
        const items: Record<DissectItemKind, [unknown, number]> = {
            entities: [entity, SCHEMA_ENTITIES_MAX],
            occurrences: [occurrence, SCHEMA_OCCURRENCES_MAX],
            ties: [tie, SCHEMA_TIES_MAX],
            frames: [frame, SCHEMA_FRAMES_MAX],
            storyOrder: [storyOrder, SCHEMA_STORY_ORDERS_MAX],
        };
        for (const kind of DISSECT_ITEM_KINDS) {
            const [item, max] = items[kind];
            expect([kind, at(kind, item, max), at(kind, item, max + 1)]).toEqual([kind, true, false]);
        }
    });
});

describe('the item-by-item reader', () => {
    it('reads a valid answer whole, and calls it well formed', () => {
        const parsed = parseDissectOutput(answer());
        expect(parsed.wellFormed).toBe(true);
        for (const kind of DISSECT_ITEM_KINDS) expect([kind, parsed[kind].items.length, parsed[kind].malformed]).toEqual([kind, 1, 0]);
    });

    it('one malformed item costs only that item, in every kind', () => {
        const bad: Record<DissectItemKind, unknown> = {
            entities: { ...entity, kind: 'PREMISE' },
            occurrences: { ...occurrence, move: 'NOT_A_MOVE' },
            ties: { ...tie, tie: 'FRIENDSHIP' },
            frames: { ...frame, listeners: 'E2' },
            storyOrder: { before: 'O1', after: 'O2' },
        };
        for (const kind of DISSECT_ITEM_KINDS) {
            const raw = { ...answer(), [kind]: [answer()[kind][0], bad[kind], answer()[kind][0]] };
            const parsed = parseDissectOutput(raw);
            expect([kind, parsed[kind].items.length, parsed[kind].malformed, parsed.wellFormed]).toEqual([kind, 2, 1, false]);
            for (const other of DISSECT_ITEM_KINDS.filter((k) => k !== kind)) expect(parsed[other].items.length).toBe(1);
        }
    });

    it('reads no more of a list than its maximum, and counts the rest as malformed', () => {
        const long = parseDissectOutput({ ...answer(), occurrences: Array.from({ length: SCHEMA_OCCURRENCES_MAX + 5 }, () => occurrence) });
        expect([long.occurrences.items.length, long.occurrences.malformed, long.wellFormed]).toEqual([SCHEMA_OCCURRENCES_MAX, 5, false]);
    });

    it('a missing list reads as empty, and an answer that is not an object reads as nothing; neither is well formed', () => {
        const noTies: Record<string, unknown> = answer();
        delete noTies.ties;
        const parsed = parseDissectOutput(noTies);
        expect([parsed.ties.items.length, parsed.occurrences.items.length, parsed.wellFormed]).toEqual([0, 1, false]);
        for (const raw of [null, 'text', [answer()], 7]) {
            const p = parseDissectOutput(raw);
            expect([p.wellFormed, ...DISSECT_ITEM_KINDS.map((k) => p[k].items.length + p[k].malformed)]).toEqual([false, 0, 0, 0, 0, 0]);
        }
    });

    it('each item schema is the one the root holds', () => {
        const s = dissectSchemasFor('NARRATIVE');
        expect(s.root).toBe(DissectNarrativeOutputSchema);
        expect([s.entity, s.occurrence, s.tie, s.frame, s.storyOrder].map((x, i) => x.safeParse([entity, occurrence, tie, frame, storyOrder][i]).success)).toEqual([true, true, true, true, true]);
    });
});

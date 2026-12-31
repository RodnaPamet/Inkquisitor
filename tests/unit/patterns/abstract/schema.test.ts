/**
 * The abstraction's output schema (Phase 8.1, ABSTRACT; D5, D67): within 2.1's structured-output limits (every member
 * required, no optional and no union), its codes the vocabulary's, its raw bounds above what is kept, and each rule read
 * on its own so a malformed one costs only itself.
 */
import { jsonSchemaFor } from '@/lib/ai/providers/anthropic';
import { MOVES_BY_DOMAIN, TIE_CODES } from '@/lib/patterns/vocabulary';
import {
    ABSTRACT_CITES_PER_STEP_MAX,
    ABSTRACT_CONSTRAINTS_PER_RULE_MAX,
    ABSTRACT_DEFINITION_MAX,
    ABSTRACT_FRAMES_PER_RULE_MAX,
    ABSTRACT_LABEL_MAX,
    ABSTRACT_RULES_PER_CALL_MAX,
    ABSTRACT_TIES_PER_RULE_MAX,
} from '@/lib/patterns/abstract/limits';
import { ABSTRACT_MOVE_CODES, CandidateRuleSchema, parsePatternAbstractOutput, PatternAbstractCallSchema, PatternAbstractOutputSchema, type CandidateRuleOutput } from '@/lib/patterns/abstract/schema';

/** Every object in a JSON schema, with the path to it. */
function objectsIn(node: unknown, path = '$'): { path: string; node: Record<string, unknown> }[] {
    if (node === null || typeof node !== 'object') return [];
    const out: { path: string; node: Record<string, unknown> }[] = [];
    const record = node as Record<string, unknown>;
    if (record.type === 'object') out.push({ path, node: record });
    for (const [k, v] of Object.entries(record)) out.push(...objectsIn(v, `${path}.${k}`));
    return out;
}

const rule = (over: Partial<CandidateRuleOutput> = {}): CandidateRuleOutput => ({
    label: 'A test answered by a sign',
    definition: 'Someone is tested, and is known by a sign.',
    roles: [{ key: 'host', kinds: ['CHARACTER'] }],
    steps: [{ key: 'one', move: 'TEST', slots: [{ slot: 'tester', role: 'host' }], restsOn: ['O1', 'O9'] }],
    ties: [],
    frames: [],
    constraints: [],
    ...over,
});

describe('within the structured-output limits', () => {
    const schema = jsonSchemaFor(PatternAbstractOutputSchema);

    it('builds, with every member of every object required and no union anywhere', () => {
        const json = JSON.stringify(schema);
        expect(json).not.toMatch(/"(anyOf|oneOf|allOf)"/);
        const objects = objectsIn(schema);
        expect(objects.length).toBeGreaterThanOrEqual(7);
        for (const { path, node } of objects) {
            const properties = Object.keys((node.properties as Record<string, unknown>) ?? {}).sort();
            expect([path, [...((node.required as string[]) ?? [])].sort()]).toEqual([path, properties]);
            expect([path, node.additionalProperties]).toEqual([path, false]);
        }
    });

    it('offers the narrative moves and every tie code, and nothing else', () => {
        expect([...ABSTRACT_MOVE_CODES]).toEqual(MOVES_BY_DOMAIN.NARRATIVE.map((m) => m.code));
        const json = JSON.stringify(schema);
        for (const code of TIE_CODES) expect(json).toContain(`"${code}"`);
    });
});

describe('the schema the call is given', () => {
    it('is the strict schema to constrained decoding, but for the list’s own bound', () => {
        /** A JSON schema with every `$ref` to its own definitions replaced by the definition (none is recursive). */
        const inlined = (root: Record<string, unknown>): unknown => {
            const defs = (root.$defs ?? {}) as Record<string, unknown>;
            const walk = (n: unknown): unknown => {
                if (Array.isArray(n)) return n.map(walk);
                if (n === null || typeof n !== 'object') return n;
                const o = n as Record<string, unknown>;
                if (typeof o.$ref === 'string') return walk(defs[o.$ref.replace('#/$defs/', '')]);
                return Object.fromEntries(Object.entries(o).filter(([k]) => k !== '$defs').map(([k, v]) => [k, walk(v)]));
            };
            return walk(root);
        };
        const strict = inlined(jsonSchemaFor(PatternAbstractOutputSchema)) as { properties: { rules: Record<string, unknown> } };
        const call = inlined(jsonSchemaFor(PatternAbstractCallSchema));
        expect(strict.properties.rules.description).toBe(`{maxItems: ${ABSTRACT_RULES_PER_CALL_MAX * 2}}`);
        const strictRules = Object.fromEntries(Object.entries(strict.properties.rules).filter(([k]) => k !== 'description'));
        expect(call).toEqual({ ...strict, properties: { ...strict.properties, rules: strictRules } });
    });

    it('reads a rule that fails its own schema as one malformed item, and never fails the answer for it', () => {
        const good = rule();
        const answer = { rules: [good, { ...good, label: 'x'.repeat(300) }, ...Array.from({ length: 12 }, () => good)] };
        expect(PatternAbstractOutputSchema.safeParse(answer).success).toBe(false);
        const parsed = PatternAbstractCallSchema.safeParse(answer);
        expect(parsed.success).toBe(true);
        if (!parsed.success) return;
        expect(parsed.data.rules[1]).toBeUndefined();
        expect(parsed.data.rules).toHaveLength(14);
        const { items, malformed } = parsePatternAbstractOutput(parsed.data);
        expect(items).toHaveLength(13);
        expect(malformed).toBe(1);
        // As a record stores it (`null`), the replay counts it the same.
        expect(parsePatternAbstractOutput(JSON.parse(JSON.stringify(parsed.data)))).toEqual({ items, malformed: 1 });
    });
});

describe('the raw bounds sit above what is kept', () => {
    it('each list and text bound is at least twice what the abstraction keeps', () => {
        const shape = CandidateRuleSchema.shape;
        const maxOf = (s: { def: { checks?: readonly { _zod: { def: { check: string; maximum?: number; value?: number } } }[] } }) =>
            (s.def.checks ?? []).map((c) => c._zod.def).find((d) => d.check === 'max_length')?.maximum;
        expect(maxOf(shape.label)).toBeGreaterThanOrEqual(ABSTRACT_LABEL_MAX * 2);
        expect(maxOf(shape.definition)).toBeGreaterThanOrEqual(ABSTRACT_DEFINITION_MAX * 2);
        expect(maxOf(shape.ties)).toBeGreaterThanOrEqual(ABSTRACT_TIES_PER_RULE_MAX * 2);
        expect(maxOf(shape.frames)).toBeGreaterThanOrEqual(ABSTRACT_FRAMES_PER_RULE_MAX * 2);
        expect(maxOf(shape.constraints)).toBeGreaterThanOrEqual(ABSTRACT_CONSTRAINTS_PER_RULE_MAX * 2);
        const step = shape.steps.element.shape;
        expect(maxOf(step.restsOn)).toBeGreaterThanOrEqual(ABSTRACT_CITES_PER_STEP_MAX * 2);
        expect(maxOf(PatternAbstractOutputSchema.shape.rules)).toBe(ABSTRACT_RULES_PER_CALL_MAX * 2);
    });
});

describe('each rule read on its own', () => {
    it('keeps the well-formed rules in order and counts the rest', () => {
        const good = rule();
        const badMove = { ...rule(), steps: [{ key: 'x', move: 'NOT_A_MOVE', slots: [], restsOn: [] }] };
        const extra = { ...rule(), extra: true };
        expect(parsePatternAbstractOutput({ rules: [badMove, good, extra, rule({ label: 'Second' })] })).toEqual({ items: [good, rule({ label: 'Second' })], malformed: 2 });
    });

    it('reads at most four times the rules a call keeps, counting the rest without reading them', () => {
        const many = Array.from({ length: ABSTRACT_RULES_PER_CALL_MAX * 4 + 7 }, () => rule());
        const r = parsePatternAbstractOutput({ rules: many });
        expect(r.items).toHaveLength(ABSTRACT_RULES_PER_CALL_MAX * 4);
        expect(r.malformed).toBe(7);
    });

    it('counts an answer with no list of rules as malformed, never as an answer that found nothing', () => {
        expect(parsePatternAbstractOutput({})).toEqual({ items: [], malformed: 1 });
        expect(parsePatternAbstractOutput(null)).toEqual({ items: [], malformed: 1 });
        expect(parsePatternAbstractOutput({ rules: 'none' })).toEqual({ items: [], malformed: 1 });
        expect(parsePatternAbstractOutput({ rules: [] })).toEqual({ items: [], malformed: 0 });
    });
});

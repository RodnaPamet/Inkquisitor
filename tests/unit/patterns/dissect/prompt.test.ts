/**
 * THE DISSECTION PROMPT (Phase 8.1; D58, D67, D69, rule 4, rule 9). One template per domain, on the balanced tier, with
 * its version, output budget and cost budget; the vocabulary RENDERED into its static system prompt, so a change to a
 * move, a tie or the slot-kind rule moves its content hash (and the record pinning it); author text only in the two
 * fenced blocks; and nothing a framework, the engine or a line citation would bring.
 */
import { jsonSchemaFor } from '@/lib/ai/client';
import { buildModelRequest, definePrompt, resolveCall } from '@/lib/ai/prompt';
import { promptContentHash } from '@/lib/ai/prompt-hash';
import { DISSECT_CALL_COST_BUDGET_MICRO_USD, DISSECT_MAX_OUTPUT_TOKENS } from '@/lib/patterns/dissect/bounds';
import { entityBlockLine, entityBlockText, type BlockEntity } from '@/lib/patterns/dissect/entity-block';
import {
    DISSECT_BLOCK_LABELS,
    PATTERN_DISSECT_NARRATIVE_PROMPT,
    PATTERN_DISSECT_PROMPT_VERSION,
    PATTERN_DISSECT_PROMPTS,
    dissectBlocks,
    dissectPromptSpec,
    patternDissectPurpose,
} from '@/lib/patterns/dissect/prompt';
import { DissectNarrativeOutputSchema, dissectOutputSchemaFor } from '@/lib/patterns/dissect/schema';
import { kindsSlotTakes, slotKindRuleOf } from '@/lib/patterns/slot-kinds';
import { MOVES, MOVES_BY_DOMAIN, ORDER_SCALE_DEFINITIONS, PATTERN_DOMAINS, ROLE_KINDS, TIES } from '@/lib/patterns/vocabulary';
import { frameworkNamesIn } from '../../../helpers/banned-framework-terms';

const template = PATTERN_DISSECT_NARRATIVE_PROMPT;
const hashOf = (spec = dissectPromptSpec('NARRATIVE')) => promptContentHash(definePrompt(spec), DissectNarrativeOutputSchema);

describe('the template', () => {
    it('one per domain, the Record exhaustive over the domains', () => {
        expect(Object.keys(PATTERN_DISSECT_PROMPTS).sort()).toEqual([...PATTERN_DOMAINS].sort());
        expect(PATTERN_DISSECT_PROMPTS.NARRATIVE).toBe(PATTERN_DISSECT_NARRATIVE_PROMPT);
    });

    it('on the balanced tier, its id the purpose, with its version, output budget and cost budget (rule 9)', () => {
        expect(template.tier).toBe('balanced');
        expect(template.id).toBe('patterns.dissect.narrative');
        expect(template.purpose).toBe(template.id);
        expect(patternDissectPurpose('NARRATIVE')).toBe('patterns.dissect.narrative');
        expect(template.version).toBe(PATTERN_DISSECT_PROMPT_VERSION);
        expect(PATTERN_DISSECT_PROMPT_VERSION).toBe('patterns-dissect.8.1.1');
        expect(template.maxOutputTokens).toBe(DISSECT_MAX_OUTPUT_TOKENS);
        expect(template.costBudgetMicroUsd).toBe(DISSECT_CALL_COST_BUDGET_MICRO_USD);
        expect(resolveCall(template).maxOutputTokens).toBe(DISSECT_MAX_OUTPUT_TOKENS);
    });

    it('the frozen template is the spec rendered: the same domain gives the same template', () => {
        expect({ ...dissectPromptSpec('NARRATIVE') }).toEqual({ ...template });
        expect(Object.isFrozen(template)).toBe(true);
    });
});

describe('the vocabulary sits in the static template (D67, D69)', () => {
    it('every move with its code, label, definition and every slot with the kinds it takes, and every tie', () => {
        const system = template.system;
        for (const m of MOVES_BY_DOMAIN.NARRATIVE) {
            const slots = m.slots.map((s) => `${s.key} [${kindsSlotTakes(s).join(', ')}] ${s.required ? 'required' : 'optional'}`).join('; ');
            expect(system).toContain(`- ${m.code} (${m.label}): ${m.definition} Slots: ${slots}.`);
        }
        for (const t of TIES) {
            expect(system).toContain(`- ${t.code} (${t.label}): ${t.definition} End A: [${t.endA.join(', ')}]. End B: [${t.endB.join(', ')}].`);
            expect(system.includes(`${t.definition} End A: [${t.endA.join(', ')}]. End B: [${t.endB.join(', ')}]. The same read from either end.`)).toBe(t.symmetric);
        }
        for (const k of ROLE_KINDS) expect(system).toContain(`- ${k}: `);
        expect(system).toContain(ORDER_SCALE_DEFINITIONS.STORY.replace(/\.$/, '').toLowerCase().slice(0, 40));
    });

    it('rewording one definition, one slot\'s kinds or one tie moves the content hash; the same vocabulary keeps it', () => {
        const base = hashOf();
        expect(hashOf()).toBe(base);
        const move = MOVES[3] as { definition: string };
        const before = move.definition;
        try {
            move.definition = `${before} Reworded.`;
            expect(hashOf()).not.toBe(base);
        } finally {
            move.definition = before;
        }
        const tie = TIES[1] as { label: string };
        const label = tie.label;
        try {
            tie.label = `${label} reworded`;
            expect(hashOf()).not.toBe(base);
        } finally {
            tie.label = label;
        }
        expect(hashOf()).toBe(base);
    });

    it('a switch of the slot-kind rule moves the prompt with it: the kinds listed are the rule\'s', () => {
        let system = '';
        jest.isolateModules(() => {
            jest.doMock('@/lib/patterns/slot-kinds', () => {
                const actual = jest.requireActual<typeof import('@/lib/patterns/slot-kinds')>('@/lib/patterns/slot-kinds');
                const reading = slotKindRuleOf('ROLE_KINDS');
                return { ...actual, SLOT_KIND_RULE: 'ROLE_KINDS', SLOT_KIND_TABLES: reading.tables, slotTakesKind: reading.takes, kindsSlotTakes: reading.kinds };
            });
            // eslint-disable-next-line @typescript-eslint/no-require-imports
            system = (require('@/lib/patterns/dissect/prompt') as typeof import('@/lib/patterns/dissect/prompt')).PATTERN_DISSECT_NARRATIVE_PROMPT.system;
        });
        jest.dontMock('@/lib/patterns/slot-kinds');
        const reading = slotKindRuleOf('ROLE_KINDS');
        const differs = MOVES.flatMap((m) => m.slots).filter((s) => reading.kinds(s).join() !== kindsSlotTakes(s).join());
        expect(differs.length).toBeGreaterThan(0);
        expect(system).not.toBe(template.system);
        for (const m of MOVES) for (const s of m.slots) expect(system).toContain(`${s.key} [${reading.kinds(s).join(', ')}] ${s.required ? 'required' : 'optional'}`);
    });
});

describe('what the prompt never holds', () => {
    const text = `${template.system}\n${template.task}`;

    it('no framework name, no engine name, no bare number.number (D53, D61)', () => {
        expect(frameworkNamesIn(text)).toEqual([]);
        expect(/tensor[\s\-_.]{0,3}logic|domingos|einsum/i.test(text)).toBe(false);
        expect(text.match(/\b\d+\.\d+/g)).toBeNull();
    });

    it('no example of an entity block line, so a one-line block is never read as the template carrying author text', () => {
        expect(/\b[EN]\d+ \| [A-Z_]+ \|/.test(text)).toBe(false);
        const schema = jsonSchemaFor(DissectNarrativeOutputSchema);
        const line = (e: Partial<BlockEntity>): BlockEntity => ({ tag: 'E1', key: 'k', kind: 'CHARACTER', name: 'A long enough name to probe', aliases: [], narrator: false, ...e });
        for (const kind of ROLE_KINDS) {
            for (const e of [line({ kind }), line({ kind, aliases: ['Another name', 'A third'] }), line({ kind, narrator: true }), line({ kind, tag: 'E200', name: 'x' })]) {
                const blocks = dissectBlocks({ pieceText: 'A passage of the story, long enough to be probed.', entities: entityBlockLine(e) });
                expect(() => buildModelRequest(template, blocks, resolveCall(template), schema, '0'.repeat(32))).not.toThrow();
            }
        }
    });
});

describe('the data blocks (rule 4)', () => {
    it('the piece first, then the entity block, which is left out when it shows nobody', () => {
        expect(dissectBlocks({ pieceText: 'p', entities: '' })).toEqual([{ label: DISSECT_BLOCK_LABELS.UNIT_TEXT, text: 'p' }]);
        expect(dissectBlocks({ pieceText: 'p', entities: 'e' })).toEqual([
            { label: 'unit.text', text: 'p' },
            { label: 'work.entities', text: 'e' },
        ]);
    });

    it('a marker planted in the unit text and in an entity name reaches the request only inside the fence', () => {
        const marker = 'ZQXJ-MARKER-7731';
        const entities = entityBlockText([{ tag: 'E1', key: 'e1', kind: 'CHARACTER', name: `The ${marker} keeper`, aliases: [], narrator: false }]);
        const blocks = dissectBlocks({ pieceText: `Down the stair went ${marker} at dawn, and no one followed.`, entities });
        const schema = jsonSchemaFor(dissectOutputSchemaFor('NARRATIVE'));
        const nonce = 'a'.repeat(32);
        const request = buildModelRequest(template, blocks, resolveCall(template), schema, nonce);
        const system = JSON.stringify(request.system);
        expect(system).not.toContain(marker);
        expect(JSON.stringify(schema)).not.toContain(marker);
        const user = request.messages[0].content as string;
        const fence = new RegExp(`<author_data_${nonce} label="[^"]+">\\n([\\s\\S]*?)\\n</author_data_${nonce}>`, 'g');
        const inside = [...user.matchAll(fence)].map((m) => m[1]).join('\n');
        expect(inside.split(marker).length - 1).toBe(2);
        expect(user.split(marker).length - 1).toBe(2);
    });
});

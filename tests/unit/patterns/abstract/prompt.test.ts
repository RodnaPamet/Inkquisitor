/**
 * THE ABSTRACTION PROMPT (Phase 8.1, ABSTRACT; D67, D89, rule 4, rule 9): one deep-tier template with its version,
 * output budget and cost budget; the vocabulary rendered into its static system prompt (an edit to it moves the content
 * hash); the window only in fenced data blocks; and no example line, heading, framework name, engine name or number a
 * window or a copied label could bring.
 */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { jsonSchemaFor } from '@/lib/ai/providers/anthropic';
import { guardAuthorText } from '@/lib/ai/guard';
import { buildModelRequest, definePrompt, resolveCall } from '@/lib/ai/prompt';
import { promptContentHash } from '@/lib/ai/prompt-hash';
import { kindsSlotTakes } from '@/lib/patterns/slot-kinds';
import { CONSTRAINT_KINDS, MOVES, MOVES_BY_DOMAIN, ROLE_KINDS, TIES } from '@/lib/patterns/vocabulary';
import { buildAbstractLines } from '@/lib/patterns/abstract/lines';
import { PATTERN_ABSTRACT_CALL_COST_BUDGET_MICRO_USD, PATTERN_ABSTRACT_MAX_OUTPUT_TOKENS } from '@/lib/patterns/abstract/limits';
import {
    PATTERN_ABSTRACT_PROMPT,
    PATTERN_ABSTRACT_PROMPT_ID,
    PATTERN_ABSTRACT_PROMPT_VERSION,
    PATTERN_ABSTRACT_TASK,
    PATTERN_ABSTRACT_VOCABULARY,
    patternAbstractSystemFor,
    renderAbstractVocabulary,
} from '@/lib/patterns/abstract/prompt';
import { PatternAbstractCallSchema } from '@/lib/patterns/abstract/schema';
import { CONTEXT_BLOCK_HEADING, occurrencesHeading, windowBlocks } from '@/lib/patterns/abstract/windows';
import type { WorkDissection } from '@/lib/patterns/input-shape';
import { frameworkNamesIn } from '../../../helpers/banned-framework-terms';
import { catalogueFixture, longWork } from '../../../helpers/pattern-queries';

const template = PATTERN_ABSTRACT_PROMPT;
const schema = jsonSchemaFor(PatternAbstractCallSchema);
const hashOf = (vocabulary: string) => promptContentHash(definePrompt({ ...template, system: patternAbstractSystemFor(vocabulary) }), PatternAbstractCallSchema);
const request = (blocks: Parameters<typeof buildModelRequest>[1]) => buildModelRequest(template, blocks, resolveCall(template), schema, '0'.repeat(32));

describe('what the prompt says of a role’s kinds', () => {
    it('is what screening admits: kinds that every place the role fills takes, and SAME making one entity', () => {
        const line = template.system.split('\n').find((l) => l.startsWith('- Roles:'));
        expect(line).toContain('only kinds that every slot, tie end and frame part it fills takes');
        expect(line).toContain('Roles made one by SAME are one entity');
    });
});

describe('the template (rule 9)', () => {
    it('on the deep tier, its id the purpose, with its version, an eight-thousand-token output and its cost budget', () => {
        expect(template.tier).toBe('deep');
        expect(template.id).toBe('patterns.abstract');
        expect(PATTERN_ABSTRACT_PROMPT_ID).toBe(template.id);
        expect(template.purpose).toBe(template.id);
        expect(template.version).toBe(PATTERN_ABSTRACT_PROMPT_VERSION);
        expect(PATTERN_ABSTRACT_PROMPT_VERSION).toBe('pattern-abstract.8.1.5');
        expect(template.maxOutputTokens).toBe(8_000);
        expect(PATTERN_ABSTRACT_MAX_OUTPUT_TOKENS).toBe(8_000);
        expect(template.costBudgetMicroUsd).toBe(PATTERN_ABSTRACT_CALL_COST_BUDGET_MICRO_USD);
        expect(template.task).toBe(PATTERN_ABSTRACT_TASK);
        expect(Object.isFrozen(template)).toBe(true);
    });

    it('is declared on exactly one line, by name', () => {
        const source = readFileSync(join(__dirname, '../../../../src/lib/patterns/abstract/prompt.ts'), 'utf8');
        const declarations = source.split('\n').filter((l) => l.includes('definePrompt('));
        expect(declarations).toEqual(['export const PATTERN_ABSTRACT_PROMPT: Readonly<PromptTemplate> = definePrompt({']);
    });
});

describe('the vocabulary sits in the static template (D67, D89)', () => {
    it('every narrative move with its slots and the kinds each takes, every tie with its ends, the positive constraints', () => {
        for (const m of MOVES_BY_DOMAIN.NARRATIVE) {
            const slots = m.slots.map((s) => `${s.key} [${kindsSlotTakes(s).join(', ')}]${s.required ? '' : ', optional'}`).join('; ');
            expect(template.system).toContain(`- ${m.code} (${m.label}): ${m.definition} Slots: ${slots}.`);
        }
        for (const t of TIES) {
            expect(template.system).toContain(`- ${t.code} (${t.label}): ${t.definition} A: ${t.endA.join(', ')}; B: ${t.endB.join(', ')}`);
            expect(template.system.includes(`${t.definition} A: ${t.endA.join(', ')}; B: ${t.endB.join(', ')}; it reads the same from both ends.`)).toBe(t.symmetric);
        }
        for (const code of ['BEFORE', 'AFTER', 'DISTINCT', 'SAME', 'INSIDE']) expect(template.system).toContain(`- ${code}: `);
        for (const c of CONSTRAINT_KINDS.filter((k) => !['BEFORE', 'AFTER', 'DISTINCT', 'SAME', 'INSIDE'].includes(k.code))) expect(template.system).not.toContain(`- ${c.code}: `);
        expect(template.system).toContain(`Role kinds: ${ROLE_KINDS.join(', ')}.`);
        expect(template.system).toContain(PATTERN_ABSTRACT_VOCABULARY);
    });

    it('rewording a move or a tie moves the content hash; the same vocabulary keeps it', () => {
        const base = hashOf(PATTERN_ABSTRACT_VOCABULARY);
        expect(promptContentHash(template, PatternAbstractCallSchema)).toBe(base);
        const moves = MOVES_BY_DOMAIN.NARRATIVE.map((m, i) => (i === 3 ? { ...m, definition: `${m.definition} Reworded.` } : m));
        expect(hashOf(renderAbstractVocabulary(moves, TIES, CONSTRAINT_KINDS))).not.toBe(base);
        const ties = TIES.map((t, i) => (i === 1 ? { ...t, label: `${t.label} reworded` } : t));
        expect(hashOf(renderAbstractVocabulary(MOVES_BY_DOMAIN.NARRATIVE, ties, CONSTRAINT_KINDS))).not.toBe(base);
        expect(hashOf(renderAbstractVocabulary(MOVES_BY_DOMAIN.NARRATIVE, TIES, CONSTRAINT_KINDS))).toBe(base);
        expect(MOVES.length).toBeGreaterThan(MOVES_BY_DOMAIN.NARRATIVE.length - 1);
    });
});

describe('what a pattern states, as the set\'s seeds state it (the pre-run review; `seedConventionBreaches`)', () => {
    const system = template.system;

    it('states what every instance shows, and nothing they do not show', () => {
        expect(system).toContain('## What a pattern states');
        expect(system).toContain('- A pattern states what all of its instances show, and nothing they do not show:');
        expect(system).toContain('a required slot whose filler plays no other part may be bound to a role of its own or left out, which is the same pattern;');
        expect(system).toContain('their telling order (BEFORE or AFTER, TELLING) when it is the same in every instance, and their STORY order when the context states it in every instance;');
        expect(system).toContain('INSIDE from a step or a frame to a frame when, in every instance, that occurrence or that frame lies within the frame;');
    });

    it('states DISTINCT only to leave out an instance the window shows, since two roles may otherwise be played by one entity', () => {
        expect(system).toContain('Two different roles may be played by the same entity unless a DISTINCT between them says they may not');
        expect(system).toContain('State DISTINCT between two roles only to leave out an instance the window shows in which those two roles are played by one entity.');
    });

    it('gives the fullest form that holds at least twice, and never a looser form of it beside it', () => {
        expect(system).toContain('give the fullest form that holds at least twice, and never also give a looser form of it.');
    });

    it('D102: two roles one entity plays in some places and two in others are two patterns, the one with two stating DISTINCT', () => {
        expect(system).toContain(
            '- Where two roles are played by different entities in some places a shape holds and by one entity in others, those places are of two patterns, not one: the one with different entities states DISTINCT between the two roles, the one with one entity makes the two one role, and each is given only where it holds at least twice. Never give one pattern that covers both by leaving the DISTINCT out; and where the two roles are played by different entities in every place, state no DISTINCT between them.',
        );
        // It agrees with the rules beside it: DISTINCT only to leave an instance out, and the fullest form, never a looser one.
        const at = (needle: string) => system.indexOf(needle);
        expect(at('State DISTINCT between two roles only to leave out an instance')).toBeLessThan(at('those places are of two patterns'));
        expect(at('those places are of two patterns')).toBeLessThan(at('give the fullest form that holds at least twice'));
        // And an idle DISTINCT is never stated: both rules say so, the one before (only to leave an instance out) and
        // this one's last clause (different entities in every place, no DISTINCT), so they cannot be read apart.
        expect(system).toContain('State DISTINCT between two roles only to leave out an instance the window shows in which those two roles are played by one entity.');
    });
});

describe('what the prompt never holds', () => {
    const text = `${template.system}\n${template.task}`;

    it('no framework name, no engine name, and no digit at all', () => {
        expect(frameworkNamesIn(text)).toEqual([]);
        expect(/tensor[\s\-_.]{0,3}logic|domingos|einsum/i.test(text)).toBe(false);
        expect(/\d/.test(text)).toBe(false);
    });

    it('neither block heading, so no block can equal template text', () => {
        expect(text).not.toContain(CONTEXT_BLOCK_HEADING);
        expect(text).not.toContain(occurrencesHeading(1, 2, 3).slice(0, 12));
        expect(text).not.toContain('in the order it tells them.');
    });

    it('no example line: a one-line window and a one-line context of every move builds a request, for each kind of work', () => {
        const works: [WorkDissection['work'], string][] = [
            [{ own: true }, 'u1'],
            [{ catalogue: 'INFERNO' }, 'inf.1'],
            [{ catalogue: 'ODYSSEY' }, 'od.1'],
        ];
        for (const [work, unit] of works) {
            const units = 'own' in work ? ['u1'] : work.catalogue === 'INFERNO' ? Array.from({ length: 34 }, (_, i) => `inf.${i + 1}`) : Array.from({ length: 24 }, (_, i) => `od.${i + 1}`);
            for (const m of MOVES_BY_DOMAIN.NARRATIVE) {
                const kinds = m.slots.map((s) => kindsSlotTakes(s)[0]);
                const d: WorkDissection = {
                    work,
                    workUnits: units,
                    units: units.map((key) => ({ key, state: 'READ' })),
                    entities: [...m.slots.map((s, i) => ({ key: `e${i}`, kind: kinds[i] })), { key: 'x1', kind: 'CHARACTER' }, { key: 'x2', kind: 'CHARACTER' }],
                    occurrences: [{ key: 'o1', move: m.code, at: { unit, offset: 1 }, args: Object.fromEntries(m.slots.map((s, i) => [s.key, `e${i}`])) }],
                    ties: [{ key: 't1', tie: 'RIVALRY', a: 'x1', b: 'x2' }],
                    frames: [],
                    storyOrder: [],
                };
                const built = buildAbstractLines({ dissection: d, figureNames: [] });
                if (!built.ok) throw new Error(`${m.code}: ${built.reason} ${built.problems.join(', ')}`);
                // The whole occurrence line as one block, and the one context line as another: neither may be in the template.
                for (const blocks of [
                    [{ label: 'occurrences', text: built.lines.occurrences[0].text }],
                    [{ label: 'context', text: built.lines.context[0]?.text ?? 'RIVALRY a=E1 b=E2' }],
                    windowBlocks(built.lines, 0, 1, 1).blocks,
                ]) {
                    expect(() => request(blocks)).not.toThrow();
                }
            }
        }
    });

    it('a marker planted in a block reaches the request only inside the fence, never the system prompt or the schema', () => {
        const marker = 'ZQXJ-MARKER-7731';
        const req = request([{ label: 'occurrences', text: `Occurrences 1 to 1 of 1 in the work, in the order it tells them.\nO1 [u1 @1] DEPART traveller=E1 ${marker}` }]);
        expect(JSON.stringify(req.system)).not.toContain(marker);
        expect(JSON.stringify(schema)).not.toContain(marker);
        expect(JSON.stringify(req.messages)).toContain(marker);
    });

    it('the static text passes the guard, and a real window of each fixture does too', () => {
        expect(guardAuthorText([{ label: 'system', text: template.system }]).map((g) => g.verdict)).toEqual(['clean']);
        for (const d of [catalogueFixture('inferno'), catalogueFixture('odyssey'), longWork(400)]) {
            const built = buildAbstractLines({ dissection: d, figureNames: [] });
            if (!built.ok) throw new Error('refused');
            const { blocks } = windowBlocks(built.lines, 0, built.lines.occurrences.length, 200);
            expect(guardAuthorText(blocks).map((g) => g.verdict)).toEqual(blocks.map(() => 'clean'));
        }
    });
});

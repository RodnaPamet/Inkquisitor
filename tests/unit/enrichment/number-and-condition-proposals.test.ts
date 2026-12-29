/**
 * Neither reconcile nor research proposes a figure or a condition (12.3, D74): both types are the author's to set and to
 * clear, so each validator refuses one by the same code, `TYPE_NOT_SUPPORTED`, before anything else about it is judged.
 */
jest.mock('@/lib/bible/templates/setting.json', () => jest.requireActual('../../helpers/number-and-condition-templates').levelTemplate());

import type { FieldValue } from '@/lib/bible/field-values';
import type { FieldDef } from '@/lib/bible/template-schema';
import { getTemplate } from '@/lib/bible/templates';
import { storedForPrompt } from '@/lib/enrichment/prompt';
import { validateFieldOperation, validateReconcile, valueAsText, type ReconcileScopeElement } from '@/lib/enrichment/validate';
import { REFUSAL_CODES } from '@/lib/enrichment/vocabulary';
import { parseFitOutput } from '@/lib/research/schema';
import { validateFit } from '@/lib/research/validate';

const EL = 'el-1';
const fields = getTemplate('SETTING').fields;
const KEYS = ['play_minutes', 'entry_needs'];

describe('nothing proposes one', () => {
    const element: ReconcileScopeElement = { elementId: EL, kind: 'SETTING', stored: new Map<string, never>(), scopeKeys: KEYS };
    const def = (key: string) => fields.find((f) => f.key === key)!;

    it('reconcile: refused TYPE_NOT_SUPPORTED whatever the change; NO_CHANGE is no proposal', () => {
        expect(REFUSAL_CODES).toContain('TYPE_NOT_SUPPORTED');
        for (const key of ['play_minutes', 'entry_needs']) {
            for (const op of ['ADD', 'UPDATE', 'REMOVE'] as const) {
                expect(validateFieldOperation({ elementId: EL, fieldKey: key, op, value: op === 'REMOVE' ? null : '12', cites: ['a1'] }, element, def(key), [])).toEqual({ ok: false, code: 'TYPE_NOT_SUPPORTED' });
            }
            expect(validateFieldOperation({ elementId: EL, fieldKey: key, op: 'NO_CHANGE', value: null, cites: [] }, element, def(key), [])).toEqual({ ok: true, value: null });
        }
    });

    it('reconcile: a new relation carrying one in its fields is refused the same way, and stands without it', () => {
        const relation = (fields: Array<{ key: string; value: string }>) => ({ fromElementId: EL, toElementId: 'el-2', type: 'leads_to', note: null, fields, cites: ['a1'] });
        const run = (fields: Array<{ key: string; value: string }>) =>
            validateReconcile(
                { operations: [], newElements: [], newRelations: [relation(fields)], malformed: 0, unreadable: false },
                {
                    elements: [],
                    answers: [{ answerId: 'a1', status: 'ANSWERED', text: 'The Quarry leads to the Gatehouse over a rope bridge.', scale: null }],
                    bookElementNames: ['Quarry', 'Gatehouse'],
                    relationEnds: [
                        { elementId: EL, kind: 'SETTING', name: 'Quarry' },
                        { elementId: 'el-2', kind: 'SETTING', name: 'Gatehouse' },
                    ],
                },
            );
        for (const key of ['distance', 'needs']) expect(run([{ key, value: '12' }]).refusals.map((r) => r.code)).toEqual(['TYPE_NOT_SUPPORTED']);
        expect(run([{ key: 'way', value: 'The Quarry leads to the Gatehouse over a rope bridge.' }]).proposals).toHaveLength(1);
    });

    it('reconcile is shown a stored figure with its unit and a condition as its sentence, 0 included and an empty one as null', () => {
        const names = new Map([['lamp', 'Lamp']]);
        const words = (d: FieldDef, v: FieldValue) => valueAsText(d, v, names);
        expect(storedForPrompt(def('play_minutes'), 0, words)).toBe('0 minutes');
        expect(storedForPrompt(def('play_minutes'), null, words)).toBeNull();
        expect(storedForPrompt(def('entry_needs'), { is: 'HAS', id: 'lamp', atLeast: 1 }, words)).toBe('Lamp');
        // A 1 to 5 scale is sent as it always was.
        expect(storedForPrompt(def('prominence'), 4, words)).toBe(4);
    });

    it('research: the same code, before anything else is judged', () => {
        const finding = {
            ref: 'f1',
            claim: 'Quarries take twelve minutes to cross on foot.',
            summary: 'Quarries take twelve minutes to cross.',
            confidence: 'HIGH',
            citations: [],
        };
        const ctx = { elements: [{ elementId: EL, kind: 'SETTING' as const, name: 'Quarry', role: 'scope' as const, stored: new Map() }], findings: [finding as never], bookNames: ['Quarry'] };
        const proposal = (fieldKey: string, value: unknown) => ({ op: 'ADD', elementId: EL, fieldKey, value, newKind: null, newName: null, newSummary: null, rationale: 'It follows the finding.', cites: ['f1'] });
        for (const [key, value] of [['play_minutes', 12], ['entry_needs', 'Quarries']] as const) {
            const r = validateFit(parseFitOutput({ proposals: [proposal(key, value)], noFit: [] }), ctx);
            expect(r.proposals).toEqual([]);
            expect(r.refusals).toEqual({ TYPE_NOT_SUPPORTED: 1 });
        }
    });
});

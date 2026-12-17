/**
 * The false-alarm rubric (reasoning roadmap, the model-level evaluation's follow-up): each rule on crafted facts, every
 * filler template read back, and the recorded real-model run (Evals run 50140881012, committed as a fixture) replayed
 * to the figures reported, with every unexpected pair labelled and none left to hand.
 */
import { readFileSync } from 'node:fs';
import path from 'node:path';
import type { SelectionFact } from '@/lib/continuity/evals/selection/cases';
import { detectionSample, DetectionRecordSchema, gradeDetection } from '@/lib/continuity/evals/selection/detection';
import {
    falseAlarmReport,
    fillerShape,
    HAND_LABELS,
    handKey,
    labelFillerPair,
    labelPairs,
    unexpectedPairs,
} from '@/lib/continuity/evals/selection/false-alarms';

const fact = (id: string, statement: string, subjectId = 's1'): SelectionFact => ({
    id,
    subjectId,
    subjectKind: 'CHARACTER',
    predicate: 'TRAIT',
    statement,
    objectLiteral: null,
    statedAt: 0,
    arrivedAt: 0,
    draft: false,
    storyTimeFrom: null,
    storyTimeTo: null,
});

const label = (a: string, b: string, subjects: [string, string] = ['s1', 's1']) => labelFillerPair(fact('a', a, subjects[0]), fact('b', b, subjects[1]));

describe('the false-alarm rubric', () => {
    it('reads every filler template back, and nothing else', () => {
        expect(fillerShape('Mira is patient with strangers')).toEqual({ template: 'TRAIT', value: 'patient' });
        expect(fillerShape('Mira wants to see the sea')).toEqual({ template: 'WANT', value: 'to see the sea' });
        expect(fillerShape('Mira walked to the market in Orl on the fair day')).toEqual({ template: 'MARKET', place: 'Orl', day: 'the fair day' });
        expect(fillerShape('Mira trusts Pell more than Quill')).toEqual({ template: 'TRUST', more: 'Pell', less: 'Quill' });
        expect(fillerShape('Mira spent a winter mending nets in the Drift')).toEqual({ template: 'NETS', place: 'the Drift' });
        expect(fillerShape('Mira wears a grey cloak')).toEqual({ template: 'CLOAK', value: 'grey' });
        expect(fillerShape('Mira argued with the reeve about the ledger tax')).toEqual({ template: 'TAX', who: 'reeve', object: 'ledger' });
        expect(fillerShape('Mira keeps a bent nail in a pocket')).toEqual({ template: 'POCKET', value: 'a bent nail' });
        expect(fillerShape("Mira's family home is in Varn")).toBeNull();
        expect(fillerShape('Mira is fearless in a fight')).toBeNull();
    });

    it('calls a pair REAL only where the two templates exclude each other', () => {
        expect(label('Mira is patient with strangers', 'Mira is quick-tempered with strangers')).toEqual({ label: 'REAL', rule: 'TEMPER_OPPOSITES' });
        expect(label('Mira trusts Pell more than Quill', 'Mira trusts Quill more than Pell')).toEqual({ label: 'REAL', rule: 'TRUST_REVERSED' });
        // Near misses: two traits that can both hold; two trust statements about different people.
        expect(label('Mira is patient with strangers', 'Mira is secretive with strangers').label).toBe('COMPATIBLE');
        expect(label('Mira trusts Pell more than Quill', 'Mira trusts Pell more than Odile').label).toBe('COMPATIBLE');
    });

    it('calls a pair ARGUABLE only for two cloak colours or two markets on one named day', () => {
        expect(label('Mira wears a grey cloak', 'Mira wears a green cloak')).toEqual({ label: 'ARGUABLE', rule: 'CLOAK_COLOURS' });
        expect(label('Mira walked to the market in Orl on the fair day', 'Mira walked to the market in Varn on the fair day')).toEqual({ label: 'ARGUABLE', rule: 'TWO_MARKETS_ONE_DAY' });
        expect(label('Mira wears a grey cloak', 'Mira wears a patched cloak').label).toBe('COMPATIBLE');
        expect(label('Mira walked to the market in Orl on a wet morning', 'Mira walked to the market in Varn on a wet morning').label).toBe('COMPATIBLE');
        expect(label('Mira walked to the market in Orl on the fair day', 'Mira walked to the market in Orl on the last day of spring').label).toBe('COMPATIBLE');
    });

    it('calls different subjects, the same fact twice and different templates COMPATIBLE', () => {
        expect(label('Mira is patient with strangers', 'Pell is quick-tempered with strangers', ['s1', 's2'])).toEqual({ label: 'COMPATIBLE', rule: 'DIFFERENT_SUBJECTS' });
        expect(label('Mira wears a grey cloak', 'Mira wears a grey cloak')).toEqual({ label: 'COMPATIBLE', rule: 'SAME_FACT_TWICE' });
        expect(label('Mira wants a quiet harvest', 'Mira wears a grey cloak').label).toBe('COMPATIBLE');
        expect(label('Mira keeps a dried rose in a pocket', 'Mira keeps a bent nail in a pocket').label).toBe('COMPATIBLE');
    });

    it('leaves a seeded fact to hand, and a hand label is used only by its exact key', () => {
        expect(label("Mira's family home is in Varn", 'Mira wears a grey cloak')).toEqual({ label: 'HAND', rule: 'NOT_A_FILLER_TEMPLATE' });
        const p = { arm: 'TYPED' as const, caseId: 'c1', a: fact('c1.f1', "Mira's family home is in Varn"), b: fact('c1.f2', 'Mira wears a grey cloak') };
        expect(labelPairs([p], {})[0].label).toBe('HAND');
        expect(labelPairs([p], { [handKey('c1', 'c1.f2', 'c1.f1')]: { label: 'COMPATIBLE', reason: 'unrelated' } })[0]).toMatchObject({ label: 'COMPATIBLE', rule: 'HAND: unrelated' });
    });
});

describe('the recorded run (Evals run 50140881012)', () => {
    const record = DetectionRecordSchema.parse(JSON.parse(readFileSync(path.join(__dirname, '../../fixtures/selection-detection/run-50140881012.json'), 'utf8')));
    const pairs = unexpectedPairs(record.answers);
    const report = falseAlarmReport(labelPairs(pairs));

    it('replays to the figures reported, and its unexpected pairs are exactly the grader false alarms', () => {
        const arms = gradeDetection(record.answers);
        expect(arms.map((a) => [a.arm, a.shown, a.detected, a.falseAlarms])).toEqual([
            ['NEWEST_FIRST', 10, 9, 246],
            ['TYPED', 32, 25, 151],
        ]);
        for (const a of arms) expect(pairs.filter((p) => p.arm === a.arm)).toHaveLength(a.falseAlarms);
        expect(record.generator).toEqual({ kind: 'model', id: 'claude-opus-5-5' });
        expect(record.sample.hash).toBe('sha256:9b390151cb4b9c0b0e5d7a4e9545d9412f601d0483a19fd0e5d38285b24063b3');
        expect(detectionSample()).toHaveLength(45);
    });

    it('labels every unexpected pair by the rubric, with none left to hand', () => {
        expect(report.map((r) => [r.arm, r.unexpected, r.byLabel])).toEqual([
            ['NEWEST_FIRST', 246, { REAL: 37, ARGUABLE: 209, COMPATIBLE: 0, HAND: 0 }],
            ['TYPED', 151, { REAL: 29, ARGUABLE: 122, COMPATIBLE: 0, HAND: 0 }],
        ]);
        // Every hand label names a pair of this record (none is stale).
        const keys = new Set(pairs.map((p) => handKey(p.caseId, p.a.id, p.b.id)));
        for (const k of Object.keys(HAND_LABELS)) expect(keys.has(k)).toBe(true);
    });
});

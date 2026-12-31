/**
 * The owner's review of a catalogue reading (Phase 8.2; D54, D111): the content hash a verdict is keyed on, the
 * candidate as the review reads it (and every refusal), a correction's slot rules, the citation, the export, and the
 * gloss rules a rewritten gloss is held to (the reading's own, `judgeGlossOutsideACall`).
 */
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { readCatalogueCandidate, unitTextReader } from '@/lib/patterns/catalogue/candidate-file';
import { correctionProblem, occurrenceCitation, occurrenceContentHash, parseCatalogueCandidate, reviewFileOf, type ReviewEntity } from '@/lib/patterns/catalogue/review';
import { judgeGlossOutsideACall } from '@/lib/patterns/dissect/validate';

const FIXTURE = path.join(process.cwd(), 'tests/fixtures/patterns/catalogue-review/commedia-candidate.json');
const fixtureBytes = () => fs.readFileSync(FIXTURE);
const texts = unitTextReader('commedia');
interface RawCandidate {
    generator: { kind: string; id: string };
    dissection: { work: { catalogue: string }; workUnits: string[]; occurrences: Array<{ move: string; args: Record<string, string> }> };
    occurrences: Array<{ start: number; gloss: string }>;
    entities?: unknown;
}
const mutated = (edit: (c: RawCandidate) => void): Uint8Array => {
    const c = JSON.parse(fixtureBytes().toString('utf8')) as RawCandidate;
    edit(c);
    return Buffer.from(JSON.stringify(c));
};

const BASE = { move: 'GUIDE', args: { guide: 'e.virgil', ward: 'e.dante' }, unit: 'inf.1', start: 10, end: 20, quote: 'a forest d', gloss: 'A gloss.' };

describe('the content hash a verdict is keyed on', () => {
    it('is a SHA-256, stable, and blind to the order the bindings were written in', () => {
        const h = occurrenceContentHash(BASE);
        expect(h).toMatch(/^sha256:[0-9a-f]{64}$/);
        expect(occurrenceContentHash({ ...BASE })).toBe(h);
        expect(occurrenceContentHash({ ...BASE, args: { ward: 'e.dante', guide: 'e.virgil' } })).toBe(h);
    });

    it.each([
        ['the code', { move: 'DEPART' }],
        ['a binding', { args: { guide: 'e.dante', ward: 'e.virgil' } }],
        ['the unit', { unit: 'inf.2' }],
        ['the start', { start: 11 }],
        ['the end', { end: 21 }],
        ['the quote', { quote: 'a forest e' }],
        ['the gloss', { gloss: 'Another gloss.' }],
    ])('moves when %s changes, so a changed occurrence reads as unreviewed', (_what, change) => {
        expect(occurrenceContentHash({ ...BASE, ...change })).not.toBe(occurrenceContentHash(BASE));
    });
});

describe('the candidate as the review reads it', () => {
    it('reads the synthetic fixture: its occurrences, each with its content hash and its own quote', () => {
        const parsed = parseCatalogueCandidate('commedia', fixtureBytes(), texts);
        if (!parsed.ok) throw new Error(parsed.reason);
        expect(parsed.candidate.occurrences.map((o) => o.key)).toEqual(['inf.1:o1', 'inf.1:o2', 'inf.2:o1']);
        expect(parsed.candidate.units).toHaveLength(100);
        expect(parsed.candidate.sha256).toMatch(/^sha256:[0-9a-f]{64}$/);
        for (const o of parsed.candidate.occurrences) expect(texts(o.unit)?.slice(o.start, o.end)).toBe(o.quote);
    });

    it('reads nothing when no reading is committed', () => {
        expect(readCatalogueCandidate('odyssey', path.join(process.cwd(), 'tests/fixtures/patterns/catalogue-review/none.json'))).toEqual({ present: false });
    });

    it('reads the committed file through one handle: the fixture as parsed, a directory as none, past the bound as TOO_LARGE unread', () => {
        expect(readCatalogueCandidate('commedia', FIXTURE)).toEqual({ present: true, ...parseCatalogueCandidate('commedia', fixtureBytes(), texts) });
        const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'catalogue-candidate-'));
        try {
            expect(readCatalogueCandidate('commedia', dir)).toEqual({ present: false });
            const big = path.join(dir, 'candidate.json');
            fs.closeSync(fs.openSync(big, 'w'));
            fs.truncateSync(big, 32 * 1024 * 1024 + 1);
            expect(readCatalogueCandidate('commedia', big)).toEqual({ present: true, ok: false, reason: 'TOO_LARGE' });
        } finally {
            fs.rmSync(dir, { recursive: true, force: true });
        }
    });

    it('holds a unit text to its recorded hash and its bound', () => {
        const root = fs.mkdtempSync(path.join(os.tmpdir(), 'catalogue-texts-'));
        try {
            fs.mkdirSync(path.join(root, 'works/commedia/text'), { recursive: true });
            const text = 'Midway upon the journey of our life';
            const sha = (b: Buffer | string) => createHash('sha256').update(b).digest('hex');
            fs.writeFileSync(path.join(root, 'works/commedia/text/inf.1.txt'), text);
            fs.writeFileSync(path.join(root, 'works/commedia/text/inf.2.txt'), 'changed since it was recorded');
            const huge = 'x'.repeat(512 * 1024 + 1);
            fs.writeFileSync(path.join(root, 'works/commedia/text/inf.3.txt'), huge);
            fs.writeFileSync(
                path.join(root, 'texts.json'),
                JSON.stringify({
                    commedia: [
                        { unit: 'inf.1', file: 'works/commedia/text/inf.1.txt', sha256: sha(text) },
                        { unit: 'inf.2', file: 'works/commedia/text/inf.2.txt', sha256: sha('the recorded text') },
                        { unit: 'inf.3', file: 'works/commedia/text/inf.3.txt', sha256: sha(huge) },
                        { unit: 'inf.4', file: 'works/commedia/text/inf.4.txt', sha256: sha('') },
                    ],
                }),
            );
            const read = unitTextReader('commedia', root);
            expect(read('inf.1')).toBe(text);
            expect(read('inf.2')).toBeNull();
            expect(read('inf.3')).toBeNull();
            expect(read('inf.4')).toBeNull();
            expect(read('inf.5')).toBeNull();
        } finally {
            fs.rmSync(root, { recursive: true, force: true });
        }
    });

    it.each([
        ['NOT_A_MODEL', (c: RawCandidate) => (c.generator = { kind: 'structural', id: 'structural' })],
        ['NOT_AN_EVALS_RUN', (c: RawCandidate) => (c.generator = { kind: 'model', id: 'loopback-stub' })],
        ['WRONG_WORK', (c: RawCandidate) => (c.dissection.work = { catalogue: 'ODYSSEY' })],
        ['WORK_UNITS_MISMATCH', (c: RawCandidate) => c.dissection.workUnits.pop()],
        ['OCCURRENCES_MISMATCH', (c: RawCandidate) => c.occurrences.pop()],
        ['UNKNOWN_MOVE', (c: RawCandidate) => (c.dissection.occurrences[0].move = 'NOT_A_MOVE')],
        ['UNKNOWN_ENTITY', (c: RawCandidate) => (c.dissection.occurrences[0].args.waker = 'e.nobody')],
        ['QUOTE_NOT_IN_TEXT', (c: RawCandidate) => (c.occurrences[0].start += 1)],
        ['SHAPE', (c: RawCandidate) => delete c.entities],
    ])('refuses %s', (reason, edit) => {
        expect(parseCatalogueCandidate('commedia', mutated(edit), texts)).toEqual({ ok: false, reason });
    });

    it('refuses a file that is not JSON', () => {
        expect(parseCatalogueCandidate('commedia', Buffer.from('{ not json'), texts)).toEqual({ ok: false, reason: 'NOT_JSON' });
    });
});

describe('a correction', () => {
    const entities = new Map<string, ReviewEntity>([
        ['e.dante', { key: 'e.dante', kind: 'CHARACTER', name: 'Dante' }],
        ['e.forest', { key: 'e.forest', kind: 'SETTING', name: 'forest' }],
    ]);
    it('stands when its move holds its slots and each entity is of a kind the slot takes', () => {
        expect(correctionProblem('WAKE_IN_A_STRANGE_PLACE', { waker: 'e.dante', place: 'e.forest' }, entities)).toBeNull();
    });
    it.each([
        ['UNKNOWN_MOVE', 'NOT_A_MOVE', { waker: 'e.dante' }],
        ['UNKNOWN_SLOT', 'WAKE_IN_A_STRANGE_PLACE', { waker: 'e.dante', place: 'e.forest', sleeper: 'e.dante' }],
        ['UNKNOWN_ENTITY', 'WAKE_IN_A_STRANGE_PLACE', { waker: 'e.nobody', place: 'e.forest' }],
        ['KIND_NOT_ACCEPTED', 'WAKE_IN_A_STRANGE_PLACE', { waker: 'e.forest', place: 'e.forest' }],
        ['SLOT_REQUIRED', 'WAKE_IN_A_STRANGE_PLACE', { waker: 'e.dante' }],
    ])('is refused %s', (problem, move, args) => {
        expect(correctionProblem(move, args, entities)).toBe(problem);
    });
});

describe('the citation', () => {
    it('is the translator’s own numbering (D53)', () => {
        expect(occurrenceCitation({ unit: 'inf.1', opens: 2, closes: 2 })).toBe('Inf. 1.2');
        expect(occurrenceCitation({ unit: 'purg.26', opens: 140, closes: 147 })).toBe('Purg. 26.140–147');
        expect(occurrenceCitation({ unit: 'od.5', opens: 3, closes: 4 })).toBe('Butler V ¶3–4');
    });
});

describe('review.json', () => {
    it('carries the reading’s hash, the owner, and every verdict whose occurrence the reading still holds, in its order', () => {
        const parsed = parseCatalogueCandidate('commedia', fixtureBytes(), texts);
        if (!parsed.ok) throw new Error(parsed.reason);
        const [a, b] = parsed.candidate.occurrences;
        const file = reviewFileOf(
            parsed.candidate,
            [
                { occurrenceKey: b.key, contentHash: b.contentHash, verdict: 'CORRECT', correctedMove: 'SEND_A_HELPER', correctedArgs: { sender: 'e.dante', helper: 'e.virgil' }, correctedGloss: null },
                { occurrenceKey: a.key, contentHash: a.contentHash, verdict: 'ACCEPT', correctedMove: null, correctedArgs: null, correctedGloss: null },
                { occurrenceKey: 'gone', contentHash: `sha256:${'9'.repeat(64)}`, verdict: 'REJECT', correctedMove: null, correctedArgs: null, correctedGloss: null },
            ],
            'The Owner',
        );
        expect(file).toEqual({
            format: 'inkquisitor-pattern-catalogue-review/1',
            work: 'commedia',
            candidate: parsed.candidate.sha256,
            reviewedBy: 'The Owner',
            verdicts: [
                { occurrence: a.key, contentHash: a.contentHash, verdict: 'ACCEPT' },
                { occurrence: b.key, contentHash: b.contentHash, verdict: 'CORRECT', correction: { move: 'SEND_A_HELPER', args: { sender: 'e.dante', helper: 'e.virgil' }, gloss: null } },
            ],
        });
    });
});

describe('a rewritten gloss is held to the reading’s own gloss rules', () => {
    const unitText = texts('inf.1')!;
    const quote = 'I found myself within a forest dark';
    const start = unitText.indexOf(quote);
    const judge = (gloss: string) => judgeGlossOutsideACall({ gloss, unitText, quote: { start, end: start + quote.length, quote }, names: ['Dante'], move: 'WAKE_IN_A_STRANGE_PLACE', domain: 'NARRATIVE' });

    it('keeps a gloss grounded in the passage and anchored on the quote', () => {
        expect(judge('Dante finds himself within a dark forest.')).toEqual({ ok: true, gloss: 'Dante finds himself within a dark forest.' });
    });

    it.each([
        ['GLOSS_EMPTY', '   '],
        ['NOT_GROUNDED', 'Dante sails across the wine-dark sea to Ithaca.'],
        ['POLARITY_CHANGED', 'Dante never finds himself within a dark forest.'],
        ['CODE_IN_TEXT', 'Dante finds himself within a dark forest: WAKE_IN_A_STRANGE_PLACE.'],
    ])('refuses %s', (code, gloss) => {
        expect(judge(gloss)).toMatchObject({ ok: false, code });
    });
});

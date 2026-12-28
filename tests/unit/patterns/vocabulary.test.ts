/**
 * The pattern vocabulary (Phase 8.0; D52, D61, D64, D67): its closed lists are exactly the specification's (the role
 * kinds, the nine ties, the seven constraint kinds with every one that reads an order tagged TELLING or STORY, and the
 * pattern shape agreeing with it, one domain), its moves are
 * about forty, each seeded move is present and every code is unique; its wording names no framework, no method's
 * stage or beat label, no scholarly term and no index number, and states moves positively; and every passage a move
 * or a tie was written from is a real place in the two works, by their own line and paragraph counts, and is cited as
 * D53 cites it (the Odyssey by book and Butler's paragraph and nothing else: no Odyssey passage carries a line).
 *
 * The works' structure (canto line counts, Butler's paragraph count of each book) is the vocabulary's own
 * (`CANTO_LINES`, `BUTLER_PARAGRAPHS`), counted from the texts named in docs/patterns/research/two-works.md, section 2,
 * and read by the loader's rules too (`passageProblems` in relations.ts), so the reviewed tables' examples are held to
 * it as the vocabulary's provenance is. It is held here, count by count, to a copy kept apart from the module
 * (`tests/fixtures/patterns/work-units.json`, beside each text's SHA-256), whose digest this file pins, so a count
 * changed in the module alone (two counts swapped keep every sum) fails here rather than passing a wrong locator; and
 * each table's sum is held to the total that file records.
 */
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { BIBLE_KINDS } from '@/lib/bible/kinds';
import {
    BUTLER_PARAGRAPHS,
    CANTO_LINES,
    CANTOS_OF,
    CONSTRAINT_KIND_CODES,
    CONSTRAINT_KINDS,
    MOVE_CODES,
    MOVES,
    MOVES_BY_DOMAIN,
    ODYSSEY_BOOKS,
    ORDER_SCALE_DEFINITIONS,
    ORDER_SCALES,
    PATTERN_DOMAINS,
    passageLocator,
    ROLE_KINDS,
    TIE_CODES,
    TIES,
    type ConstraintKind,
    type OrderConstraintKind,
    type OrderScale,
    type Passage,
} from '@/lib/patterns/vocabulary';
import type { PatternConstraint } from '@/lib/patterns/input-shape';
import { frameworkNamesIn, foldForScan, stringsIn } from '../../helpers/banned-framework-terms';

/** True exactly when two types are the same (the checker, not the test run, holds this). */
type Equal<A, B> = (<T>() => T extends A ? 1 : 2) extends <T>() => T extends B ? 1 : 2 ? true : false;

// ─── The two works' structure ───────────────────────────────────────────────────────────────────────────────────────

const sum = (xs: readonly number[]) => xs.reduce((a, b) => a + b, 0);

/** Why a passage is not a real place in its work, or null. */
function passageOutOfBounds(p: Passage): string | null {
    if (p.work === 'COMMEDIA') {
        const [from, to] = p.lines;
        if (from < 1 || from > to) return `lines ${from}-${to} are not a range`;
        const lines = CANTO_LINES[p.cantica][p.canto - 1];
        if (lines === undefined) return `${p.cantica} has no canto ${p.canto}`;
        return to > lines ? `${p.cantica} ${p.canto} has ${lines} lines, not ${to}` : null;
    }
    const paragraphs = BUTLER_PARAGRAPHS[p.book - 1];
    if (paragraphs === undefined) return `the Odyssey has no book ${p.book}`;
    const [p1, p2] = p.paragraphs;
    if (p1 < 0 || p1 > p2) return `paragraphs ${p1}-${p2} are not a range`;
    return p2 > paragraphs ? `book ${p.book} has ${paragraphs} paragraphs in Butler, not ${p2}` : null;
}

/** The units counted from the pinned texts, kept apart from the vocabulary (`tests/fixtures/patterns/work-units.json`). */
interface CountedUnits {
    readonly commedia: { readonly sha256: string; readonly cantoLines: Readonly<Record<'INFERNO' | 'PURGATORIO' | 'PARADISO', readonly number[]>> };
    readonly odyssey: { readonly sha256: string; readonly bookParagraphs: readonly number[] };
}
const COUNTED = JSON.parse(readFileSync(join(__dirname, '../../fixtures/patterns/work-units.json'), 'utf8')) as CountedUnits;

/** The counts as one string: every cantica's in order, then the Odyssey's. */
const joinedCounts = (lines: CountedUnits['commedia']['cantoLines'], paragraphs: readonly number[]): string =>
    `${(['INFERNO', 'PURGATORIO', 'PARADISO'] as const).map((c) => `${c}:${lines[c].join(',')}`).join(';')};ODYSSEY:${paragraphs.join(',')}`;

/** The SHA-256 of the counts as counted by hand from the two texts below: an edit to the copy is an edit here too. */
const COUNTED_DIGEST = 'ec7902bfa98c51f91ddb57e74dac69f4cb9483125575eec3685ca5cbf2649e98';

describe('the works’ structure the provenance is checked against', () => {
    it('is, count by count, the copy counted from the pinned texts, which is as it was counted', () => {
        // The texts the counts were taken from (two-works.md, section 2).
        expect([COUNTED.commedia.sha256, COUNTED.odyssey.sha256]).toEqual([
            '1027a101aebb0902ce1a767267e5ee4090549042cc8ccce810762ec379b431ad',
            'e8adbea2fc5284d1eeb338bc2fa2b937084608700f0058b69fe03feef23fb568',
        ]);
        expect(createHash('sha256').update(joinedCounts(COUNTED.commedia.cantoLines, COUNTED.odyssey.bookParagraphs)).digest('hex')).toBe(COUNTED_DIGEST);
        // Element by element, so a swapped pair names the cantos (or books) it moved.
        const each = (xs: readonly number[]) => xs.map((n, i) => [i + 1, n]);
        for (const cantica of ['INFERNO', 'PURGATORIO', 'PARADISO'] as const) expect([cantica, each(CANTO_LINES[cantica])]).toEqual([cantica, each(COUNTED.commedia.cantoLines[cantica])]);
        expect(each(BUTLER_PARAGRAPHS)).toEqual(each(COUNTED.odyssey.bookParagraphs));
    });

    it('adds up to the totals counted from the texts', () => {
        expect([sum(CANTO_LINES.INFERNO), sum(CANTO_LINES.PURGATORIO), sum(CANTO_LINES.PARADISO)]).toEqual([4720, 4755, 4758]);
        expect([CANTO_LINES.INFERNO.length, CANTO_LINES.PURGATORIO.length, CANTO_LINES.PARADISO.length]).toEqual([34, 33, 33]);
        expect(sum(BUTLER_PARAGRAPHS)).toBe(1027);
        expect(BUTLER_PARAGRAPHS.length).toBe(24);
        // Each cantica ends on its last line as two-works.md records it (Inf. 34.139, Purg. 33.145, Par. 33.145), and the
        // shortest and longest cantos are where it says (115 lines: Inf. 6 and 11; 160: Purg. 32).
        expect([CANTO_LINES.INFERNO[33], CANTO_LINES.PURGATORIO[32], CANTO_LINES.PARADISO[32]]).toEqual([139, 145, 145]);
        const all = [...CANTO_LINES.INFERNO, ...CANTO_LINES.PURGATORIO, ...CANTO_LINES.PARADISO];
        expect([Math.min(...all), Math.max(...all), CANTO_LINES.INFERNO[5], CANTO_LINES.INFERNO[10], CANTO_LINES.PURGATORIO[31]]).toEqual([115, 160, 115, 115, 160]);
    });

    it('the units the vocabulary names are the tables\' own: each cantica\'s cantos and the Odyssey\'s books', () => {
        expect(CANTOS_OF).toEqual({ INFERNO: 34, PURGATORIO: 33, PARADISO: 33 });
        expect(ODYSSEY_BOOKS).toBe(24);
    });

    it('refuses a passage past its canto, its book or Butler’s paragraphs', () => {
        expect(passageOutOfBounds({ work: 'COMMEDIA', cantica: 'INFERNO', canto: 6, lines: [100, 116] })).toMatch(/115 lines/);
        expect(passageOutOfBounds({ work: 'COMMEDIA', cantica: 'PARADISO', canto: 34, lines: [1, 2] })).toMatch(/no canto/);
        expect(passageOutOfBounds({ work: 'ODYSSEY', book: 6, paragraphs: [20, 27] })).toMatch(/26 paragraphs/);
        expect(passageOutOfBounds({ work: 'ODYSSEY', book: 25, paragraphs: [1, 1] })).toMatch(/no book 25/);
        expect(passageOutOfBounds({ work: 'ODYSSEY', book: 6, paragraphs: [5, 4] })).toMatch(/not a range/);
        expect(passageOutOfBounds({ work: 'ODYSSEY', book: 6, paragraphs: [20, 26] })).toBeNull();
    });
});

// ─── The closed lists ───────────────────────────────────────────────────────────────────────────────────────────────

describe('the closed lists are the specification’s', () => {
    it('role kinds bind exactly the six bible kinds the specification names', () => {
        expect([...ROLE_KINDS]).toEqual(['CHARACTER', 'FACTION', 'SETTING', 'OBJECT', 'WORLD_RULE', 'TIMELINE_EVENT']);
        for (const k of ROLE_KINDS) expect(BIBLE_KINDS).toContain(k);
    });

    it('the ties are exactly kin, guest bond, oath, debt, rivalry, authority, allegiance, love and guidance', () => {
        expect([...TIE_CODES]).toEqual(['KIN', 'GUEST_BOND', 'OATH', 'DEBT', 'RIVALRY', 'AUTHORITY', 'ALLEGIANCE', 'LOVE', 'GUIDANCE']);
        expect(TIES.map((t) => t.label)).toEqual(['kin', 'guest bond', 'oath', 'debt', 'rivalry', 'authority', 'allegiance', 'love', 'guidance']);
    });

    it('the constraint kinds are exactly the seven, and every one that reads an order carries one, TELLING or STORY (D64)', () => {
        expect([...CONSTRAINT_KIND_CODES]).toEqual(['BEFORE', 'AFTER', 'DISTINCT', 'SAME', 'INSIDE', 'NOT', 'NOT_BETWEEN']);
        // BEFORE and AFTER compare two steps; NOT_BETWEEN asks what lies between them, which is read in an order too.
        expect(CONSTRAINT_KINDS.filter((c) => c.ordered).map((c) => c.code)).toEqual(['BEFORE', 'AFTER', 'NOT_BETWEEN']);
        for (const c of CONSTRAINT_KINDS.filter((k) => k.ordered)) expect([c.code, c.definition.includes('the order the constraint names')]).toEqual([c.code, true]);
        expect([...ORDER_SCALES]).toEqual(['TELLING', 'STORY']);
        for (const s of ORDER_SCALES) expect(ORDER_SCALE_DEFINITIONS[s].length).toBeGreaterThan(0);
    });

    it('the pattern shape agrees: the kinds a pattern constraint may be are the vocabulary\'s, and exactly the ordered ones name an order', () => {
        // Held by the type checker: a kind marked ordered here and not given an `order` in `PatternConstraint` (or the
        // reverse), or a constraint kind one side has and the other lacks, fails the typecheck.
        const sameKinds: Equal<PatternConstraint['kind'], ConstraintKind> = true;
        const orderedAgree: Equal<Extract<PatternConstraint, { readonly order: OrderScale }>['kind'], OrderConstraintKind> = true;
        expect([sameKinds, orderedAgree]).toEqual([true, true]);
    });

    it('NARRATIVE is the only domain now, and every move is filed under its own domain', () => {
        expect([...PATTERN_DOMAINS]).toEqual(['NARRATIVE']);
        expect(Object.keys(MOVES_BY_DOMAIN)).toEqual([...PATTERN_DOMAINS]);
        for (const m of MOVES) expect(MOVES_BY_DOMAIN[m.domain]).toContain(m);
        expect(MOVES_BY_DOMAIN.NARRATIVE.length).toBe(MOVES.length);
    });

    it('has about forty moves, every code unique across moves, ties and constraints', () => {
        expect(MOVES.length).toBeGreaterThanOrEqual(36);
        expect(MOVES.length).toBeLessThanOrEqual(44);
        const all = [...MOVE_CODES, ...TIE_CODES, ...CONSTRAINT_KIND_CODES];
        expect(new Set(all).size).toBe(all.length);
        for (const c of all) expect(c).toMatch(/^[A-Z][A-Z0-9]*(?:_[A-Z0-9]+)*$/);
    });

    it('holds every move the specification seeds from the two works', () => {
        const seeds = [
            'DEPART',
            'CROSS_A_THRESHOLD',
            'GO_DOWN_AMONG_THE_DEAD',
            'CALL_UP_THE_DEAD',
            'ESCORT_THE_DEAD',
            'RETURN',
            'INSTRUCT',
            'GUIDE',
            'HAND_ON_THE_CHARGE',
            'WELCOME_A_STRANGER',
            'ABUSE_A_WELCOME',
            'PLEAD_AT_THE_KNEES',
            'TEST',
            'TEMPT',
            'HOLD_BACK_BY_SONG',
            'RESIST',
            'YIELD',
            'CONCEAL',
            'DISGUISE',
            'RECOGNISE_BY_A_SIGN',
            'FAIL_TO_RECOGNISE',
            'FORETELL',
            'JUDGE_AND_PLACE_THE_DEAD',
            'PUNISH_TO_FIT_THE_FAULT',
            'REACH_FOR_A_SHADE',
            'TELL_ONE_OWN_STORY',
            'CLIMB_A_DEGREE',
            'RESTORE_A_HOUSEHOLD',
        ];
        expect(seeds.filter((s) => !(MOVE_CODES as readonly string[]).includes(s))).toEqual([]);
    });
});

// ─── The moves' shape ───────────────────────────────────────────────────────────────────────────────────────────────

describe('every move is a typed event', () => {
    it.each(MOVES.map((m) => [m.code, m] as const))('%s has one to four slots, a required one, each accepting role kinds', (_code, m) => {
        expect(m.slots.length).toBeGreaterThanOrEqual(1);
        expect(m.slots.length).toBeLessThanOrEqual(4);
        expect(m.slots.some((s) => s.required)).toBe(true);
        expect(new Set(m.slots.map((s) => s.key)).size).toBe(m.slots.length);
        for (const s of m.slots) {
            expect(s.key).toMatch(/^[a-z][a-z0-9]*(_[a-z0-9]+)*$/);
            expect(s.accepts.length).toBeGreaterThan(0);
            for (const k of s.accepts) expect(ROLE_KINDS).toContain(k);
        }
    });

    it.each(MOVES.map((m) => [m.code, m] as const))('%s has a plain lower-case label and a one-sentence definition', (_code, m) => {
        expect(m.label).toMatch(/^[a-z][a-z' ]*[a-z]$/);
        expect(m.definition).toMatch(/^[A-Z][^.!?]*\.$/);
    });
});

// ─── Wording (hazards 3 and 5, D61) ─────────────────────────────────────────────────────────────────────────────────

/** Multi-word stage and beat labels of named methods, translators' function names and other terms the wording must not use. */
const REFUSED_PHRASES: readonly string[] = [
    // Stage names of the monomyth and its adaptations.
    'call to adventure',
    'refusal of the call',
    'supernatural aid',
    'first threshold',
    'belly of the whale',
    'road of trials',
    'meeting with the goddess',
    'woman as temptress',
    'atonement with the father',
    'ultimate boon',
    'refusal of the return',
    'magic flight',
    'rescue from without',
    'return threshold',
    'master of two worlds',
    'master of the two worlds',
    'freedom to live',
    'ordinary world',
    'meeting with the mentor',
    'meeting the mentor',
    'tests, allies and enemies',
    'inmost cave',
    'the road back',
    'return with the elixir',
    // Beat-sheet labels.
    'opening image',
    'theme stated',
    'break into two',
    'b story',
    'fun and games',
    'bad guys close in',
    'all is lost',
    'dark night of the soul',
    'break into three',
    'final image',
    // Plot names.
    'overcoming the monster',
    'rags to riches',
    'voyage and return',
    // Translators' multi-word function names.
    'violation of interdiction',
    'unrecognized arrival',
    'unrecognised arrival',
    'difficult task',
    'magical agent',
    'function of the donor',
    'spatial transference',
    'beginning counteraction',
    'counteraction',
    'unfounded claims',
    'liquidation',
    // Scholarly terms of art: allowed in a gloss, never in a label or a definition (D61).
    'katabasis',
    'nekyia',
    'nekuia',
    'nostos',
    'xenia',
    'contrapasso',
    'type-scene',
    'type scene',
    'ring composition',
    'frame tale',
    'monomyth',
];

/** Index-number shapes: a tale-type number or a motif number. */
const INDEX_NUMBER = /\b(?:ATU|AaTh|AT)\s*-?\d+|\b[A-Z]\d{1,4}(?:\.\d+)*\b/;

const WORDING: ReadonlyArray<readonly [string, string]> = [
    ...MOVES.flatMap((m) => [[`${m.code} label`, m.label] as const, [`${m.code} definition`, m.definition] as const, ...m.slots.map((s) => [`${m.code} slot`, s.key] as const)]),
    ...TIES.flatMap((t) => [[`${t.code} label`, t.label] as const, [`${t.code} definition`, t.definition] as const]),
    ...CONSTRAINT_KINDS.map((c) => [`${c.code} definition`, c.definition] as const),
    ...ORDER_SCALES.map((s) => [`${s} definition`, ORDER_SCALE_DEFINITIONS[s]] as const),
];

describe('the wording is our own, in neutral words', () => {
    it('names no craft framework (the product’s framework-name list)', () => {
        const all = stringsIn({ MOVES, TIES, CONSTRAINT_KINDS, ORDER_SCALE_DEFINITIONS });
        expect(all.flatMap((s) => frameworkNamesIn(s).map((h) => `${s}: ${h.name}`))).toEqual([]);
    });

    it('uses no method’s stage or beat label, no translator’s function name and no scholarly term', () => {
        const hits = WORDING.flatMap(([where, text]) => REFUSED_PHRASES.filter((p) => foldForScan(text).includes(p)).map((p) => `${where}: "${p}"`));
        expect(hits).toEqual([]);
    });

    it('carries no index number', () => {
        expect(WORDING.filter(([, text]) => INDEX_NUMBER.test(text)).map(([where]) => where)).toEqual([]);
    });

    it('the refusal checks themselves catch what they are for', () => {
        expect(REFUSED_PHRASES.filter((p) => foldForScan('Answer the Call to Adventure, then the Road of Trials.').includes(p))).toEqual(['call to adventure', 'road of trials']);
        expect(REFUSED_PHRASES.some((p) => foldForScan('A Katábasis of sorts.').includes(p))).toBe(true);
        expect(INDEX_NUMBER.test('ATU 425A')).toBe(true);
        expect(INDEX_NUMBER.test('motif F81.1')).toBe(true);
        expect(INDEX_NUMBER.test('motif F81')).toBe(true);
        expect(INDEX_NUMBER.test('Q580 punishment')).toBe(true);
        expect(INDEX_NUMBER.test('a descent (F81)')).toBe(true);
        expect(INDEX_NUMBER.test('Inf. 3.1-21')).toBe(false);
        expect(INDEX_NUMBER.test('Butler XI ¶2')).toBe(false);
        expect(INDEX_NUMBER.test('A traveller leaves.')).toBe(false);
    });

    it('states moves positively (hazard 12): no label is a negation', () => {
        expect(MOVES.filter((m) => /\b(?:not|never|no|without|refuse|refuses|refusal)\b/.test(m.label)).map((m) => m.code)).toEqual([]);
    });
});

// ─── Provenance ─────────────────────────────────────────────────────────────────────────────────────────────────────

describe('every move and tie names the passages it was written from', () => {
    const owners = [...MOVES.map((m) => [m.code, m.provenance] as const), ...TIES.map((t) => [t.code, t.provenance] as const)];

    it.each(owners)('%s: every passage is a real place in its work, and none is cited twice', (_code, provenance) => {
        expect(provenance.length).toBeGreaterThan(0);
        expect(provenance.map(passageOutOfBounds).filter((r) => r !== null)).toEqual([]);
        const locators = provenance.map(passageLocator);
        expect(new Set(locators).size).toBe(locators.length);
    });

    it('both works are drawn on', () => {
        const works = (w: Passage['work']) => MOVES.filter((m) => m.provenance.some((p) => p.work === w)).length;
        expect(works('COMMEDIA')).toBeGreaterThanOrEqual(MOVES.length / 4);
        expect(works('ODYSSEY')).toBeGreaterThanOrEqual(MOVES.length / 4);
    });

    it('a passage reads as a reader cites it', () => {
        expect(passageLocator({ work: 'COMMEDIA', cantica: 'INFERNO', canto: 3, lines: [1, 21] })).toBe('Inf. 3.1–21');
        expect(passageLocator({ work: 'COMMEDIA', cantica: 'INFERNO', canto: 2, lines: [140, 140] })).toBe('Inf. 2.140');
        expect(passageLocator({ work: 'COMMEDIA', cantica: 'PURGATORIO', canto: 27, lines: [124, 142] })).toBe('Purg. 27.124–142');
        expect(passageLocator({ work: 'ODYSSEY', book: 11, paragraphs: [2, 2] })).toBe('Butler XI ¶2');
        expect(passageLocator({ work: 'ODYSSEY', book: 24, paragraphs: [1, 1] })).toBe('Butler XXIV ¶1');
        expect(passageLocator({ work: 'ODYSSEY', book: 19, paragraphs: [1, 5] })).toBe('Butler XIX ¶1–5');
        expect(passageLocator({ work: 'ODYSSEY', book: 23, paragraphs: [9, 9] })).toBe('Butler XXIII ¶9');
        expect(passageLocator({ work: 'ODYSSEY', book: 8, paragraphs: [0, 0] })).toBe('Butler VIII ¶0');
    });

    it('an Odyssey passage is its book and Butler\'s paragraphs and nothing else, and its locator shows exactly that (D53)', () => {
        const odyssey = [...MOVES, ...TIES].flatMap((m) => m.provenance).filter((p): p is Extract<Passage, { work: 'ODYSSEY' }> => p.work === 'ODYSSEY');
        expect(odyssey.length).toBeGreaterThan(10);
        for (const p of odyssey) {
            expect(Object.keys(p).sort()).toEqual(['book', 'paragraphs', 'work']);
            expect(passageLocator(p)).toMatch(/^Butler [IVXL]+ ¶\d+(?:–\d+)?$/);
        }
    });

    it('the descent and the consultation of the dead are told apart by where they were written from', () => {
        // The engine's 8.0 fixtures rest on this split: going down is the Inferno's, calling up the Odyssey's.
        const down = MOVES.find((m) => m.code === 'GO_DOWN_AMONG_THE_DEAD');
        const up = MOVES.find((m) => m.code === 'CALL_UP_THE_DEAD');
        expect(down?.provenance.every((p) => p.work === 'COMMEDIA')).toBe(true);
        expect(up?.provenance.every((p) => p.work === 'ODYSSEY')).toBe(true);
    });
});

/**
 * The pattern input shape over facts entered by hand from the two works (Phase 8.0, TESTS; `src/lib/patterns/input-shape.ts`).
 *
 * The facts (`tests/fixtures/patterns/`) are keys, codes and passage locators: a sample of the Inferno's moves, every
 * canto marked read as the tests' premise (so NOT_FOUND is asked of it only for a move the vocabulary does not place
 * there, or for an order or a frame its occurrences decide), and the Odyssey's Books 9 to 12 and 24 (Book 9 only where
 * Odysseus's own telling opens). Each case here fails when the behaviour it names regresses:
 *   - a descent with a guide holds for the Inferno, and fails for the Odyssey's consultation of the dead at the
 *     threshold (Od. 11) and for Hermes's escort of the suitors' shades (Od. 24), which are moves of their own;
 *   - Od. 9 to 12 is a frame, and Ulysses's tale in Inf. 26 is a frame inside the exchange Virgil's request opens;
 *   - an Odyssey passage is placed by its book and Butler paragraph alone (D53): places in one paragraph share a
 *     telling rank, a frame holds what the paragraphs it opens and closes in tell, and a passage that carries a line
 *     range is refused by name;
 *   - a TELLING constraint reads the telling ranks and never the story order (here the two disagree: Francesca tells
 *     of a yielding that happened before her telling), and an AFTER reads each order the right way round;
 *   - a tie stated at an occurrence (TieAt) binds that occurrence and no other of the same move;
 *   - a consistency rule comes to FALSE over closed data and to UNKNOWN under a truncated stratum, never to FALSE or a
 *     violation; over extracted data it never comes to FALSE at all;
 *   - an absence over complete extracted coverage reads NOT_FOUND, and over partial coverage UNKNOWN; coverage is the
 *     WHOLE work's, so the Odyssey, read here in five of its twenty-four books, answers UNKNOWN for an absence and
 *     names the nineteen books not read, a dissection that leaves a unit of the work off its list is no more
 *     complete than one that says it was not read, and a dissection states which work it is: a catalogue work's list
 *     is held to that work's own units whatever keys it was written with, so one that names only what it read, or is
 *     keyed another way, is refused (WORK_UNITS_MISMATCH) rather than made complete, and an author's own work may be
 *     keyed any way;
 *   - the shapes refuse a malformed dissection, pattern or book by named code, every problem at once.
 *
 * The works' structure used to check the locators (canto line counts and Butler's paragraph count of each book) is the
 * one `tests/unit/patterns/vocabulary.test.ts` counts from the texts; each table's sum is held to the total
 * `docs/patterns/research/two-works.md` records.
 */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { z } from 'zod';
import {
    bookInput,
    bookProblems,
    bookProgram,
    CATALOGUE_WORKS,
    catalogueWorkUnits,
    frameVar,
    passagePlaces,
    patternProgram,
    patternRule,
    roleVar,
    stepVar,
    workInput,
    workProblems,
    workProgram,
    type BookStructure,
    type CitedPassage,
    type DissectedWork,
    type PatternDef,
    type PatternPurpose,
    type ShapeProblem,
    type TellingPlace,
    type WorkDissection,
} from '@/lib/patterns/input-shape';
import { BUTLER_PARAGRAPHS, CANTO_LINES, isMoveCode, isRoleKind, isTieCode, moveByCode, type Passage } from '@/lib/patterns/vocabulary';
import { answer, compile, evaluate, holds, type BodyItem, type Evaluation, type EvaluationInput, type Program, type Rule, type Term, type TlCaps } from '@/lib/tensor-logic';

// ─── The works' structure ───────────────────────────────────────────────────────────────────────────────────────────

/** Lines in each canto of the Inferno (Longfellow keeps the Italian's): 4,720 in all. The vocabulary's own count. */
const INFERNO_CANTO_LINES: readonly number[] = CANTO_LINES.INFERNO;
/** Butler's paragraphs in each book (1922), not counting the argument (¶0): 1,027 in all. The vocabulary's own count. */
const BUTLER_BOOK_PARAGRAPHS: readonly number[] = BUTLER_PARAGRAPHS;

// ─── The fixtures ───────────────────────────────────────────────────────────────────────────────────────────────────

const Line = z.number().int().positive();
const PassageSchema = z.union([
    z.object({ work: z.literal('COMMEDIA'), cantica: z.literal('INFERNO'), canto: z.number().int(), lines: z.tuple([Line, Line]) }).strict(),
    // D53: book and Butler paragraphs, nothing else. Strict, so a fixture passage that carries a line range fails to parse.
    z.object({ work: z.literal('ODYSSEY'), book: z.number().int(), paragraphs: z.tuple([z.number().int().nonnegative(), z.number().int().nonnegative()]) }).strict(),
]);
const FixtureSchema = z
    .object({
        $comment: z.string(),
        source: z.string(),
        work: z.object({ catalogue: z.enum(['INFERNO', 'ODYSSEY']) }).strict(),
        workUnits: z.array(z.string()),
        units: z.array(z.object({ key: z.string(), state: z.string() }).strict()),
        entities: z.array(z.object({ key: z.string(), kind: z.string() }).strict()),
        occurrences: z.array(z.object({ key: z.string(), move: z.string(), passage: PassageSchema, args: z.record(z.string(), z.string()) }).strict()),
        ties: z.array(z.object({ key: z.string(), tie: z.string(), a: z.string(), b: z.string(), at: z.string(), passage: PassageSchema }).strict()),
        frames: z.array(z.object({ key: z.string(), teller: z.string(), listeners: z.array(z.string()), opens: PassageSchema, closes: PassageSchema }).strict()),
        storyOrder: z.array(z.object({ before: z.string(), after: z.string(), passage: PassageSchema }).strict()),
    })
    .strict();
type Fixture = z.infer<typeof FixtureSchema>;

function readFixture(name: string): { raw: unknown; fixture: Fixture } {
    const raw: unknown = JSON.parse(readFileSync(join(__dirname, '../../fixtures/patterns', name), 'utf8'));
    return { raw, fixture: FixtureSchema.parse(raw) };
}

const INFERNO = readFixture('inferno.json');
const ODYSSEY = readFixture('odyssey.json');

/** Where the input shape places a cited passage: its unit, and where it opens and closes (a line, or for the Odyssey a Butler paragraph). */
function placesOf(p: Passage): { opens: TellingPlace; closes: TellingPlace } {
    const r = passagePlaces(p, 'passage');
    if (!r.ok) throw new Error(JSON.stringify(r.problems));
    return r;
}
const unitOf = (p: Passage): string => placesOf(p).opens.unit;
const opening = (p: Passage): TellingPlace => placesOf(p).opens;
const closing = (p: Passage): TellingPlace => placesOf(p).closes;

/** A fixture as the dissection the input shape reads: each place is its passage's unit and first (or last) line or paragraph. */
function dissectionOf(f: Fixture): WorkDissection {
    return {
        work: f.work,
        workUnits: f.workUnits,
        units: f.units,
        entities: f.entities,
        occurrences: f.occurrences.map((o) => ({ key: o.key, move: o.move, at: opening(o.passage), args: o.args })),
        ties: f.ties.map((t) => ({ key: t.key, tie: t.tie, a: t.a, b: t.b, at: t.at })),
        frames: f.frames.map((fr) => ({ key: fr.key, teller: fr.teller, listeners: fr.listeners, opens: opening(fr.opens), closes: closing(fr.closes) })),
        storyOrder: f.storyOrder.map((s) => ({ before: s.before, after: s.after })),
    };
}

const INFERNO_D = dissectionOf(INFERNO.fixture);
const ODYSSEY_D = dissectionOf(ODYSSEY.fixture);

// ─── Running a program ──────────────────────────────────────────────────────────────────────────────────────────────

function built(d: WorkDissection): EvaluationInput {
    const w = workInput(d);
    if (!w.ok) throw new Error(JSON.stringify(w.problems));
    return w.input;
}

function compiled(p: Program) {
    const c = compile(p);
    if (!c.ok) throw new Error(JSON.stringify(c.refusals));
    return c.program;
}

function matchWork(defs: readonly PatternDef[], d: WorkDissection, options: { purpose?: PatternPurpose; caps?: Partial<TlCaps> } = {}): Evaluation {
    const p = patternProgram(defs, options.purpose);
    if (!p.ok) throw new Error(JSON.stringify(p.problems));
    return evaluate(compiled(p.program), built(d), { caps: options.caps });
}

function runWork(rules: Rule[], d: WorkDissection, caps?: Partial<TlCaps>): Evaluation {
    return evaluate(compiled(workProgram(rules)), built(d), { caps });
}

function bound(e: Evaluation, head: string): Record<string, string> {
    const a = holds(e, head);
    if (a.value !== 'TRUE') throw new Error(`${head} is ${a.value}`);
    return Object.fromEntries(a.witness.binding);
}

const keysOf = (e: Evaluation, head: string) => e.heads.find((h) => h.name === head)!.tuples.map((t) => t.keys);
const atom = (rel: string, ...args: (string | { const: string })[]): Extract<BodyItem, { kind: 'ATOM' }> => ({
    kind: 'ATOM',
    rel,
    args: args.map((a): Term => (typeof a === 'string' ? { var: a } : a)),
});

// ─── The patterns ───────────────────────────────────────────────────────────────────────────────────────────────────

/** A living traveller is offered a guide, then goes down among the dead with that guide. */
const DESCENT_WITH_A_GUIDE: PatternDef = {
    name: 'DescentWithAGuide',
    roles: ['traveller', 'guide', 'realm'],
    steps: [
        { key: 'offer', move: 'GUIDE', slots: { guide: 'guide', ward: 'traveller' } },
        { key: 'descent', move: 'GO_DOWN_AMONG_THE_DEAD', slots: { traveller: 'traveller', realm: 'realm', guide: 'guide' } },
    ],
    constraints: [
        { kind: 'BEFORE', a: 'offer', b: 'descent', order: 'TELLING' },
        { kind: 'DISTINCT', a: 'traveller', b: 'guide' },
    ],
};

/** Told how, a living figure calls the dead up from the threshold. */
const CONSULTATION: PatternDef = {
    name: 'ConsultationAtTheThreshold',
    roles: ['caller', 'instructor'],
    steps: [
        { key: 'instruction', move: 'INSTRUCT', slots: { instructor: 'instructor', instructed: 'caller' } },
        { key: 'consultation', move: 'CALL_UP_THE_DEAD', slots: { caller: 'caller' } },
    ],
    constraints: [{ kind: 'BEFORE', a: 'instruction', b: 'consultation', order: 'TELLING' }],
};

/** A guide leads the dead to where they belong. */
const ESCORT: PatternDef = { name: 'EscortOfTheDead', roles: ['escort', 'dead'], steps: [{ key: 'escort', move: 'ESCORT_THE_DEAD', slots: { escort: 'escort', dead: 'dead' } }] };

function yieldingTale(name: string, a: 'tell' | 'yielding', order: 'TELLING' | 'STORY'): PatternDef {
    return {
        name,
        roles: ['teller'],
        steps: [
            { key: 'tell', move: 'TELL_ONE_OWN_STORY', slots: { teller: 'teller' } },
            { key: 'yielding', move: 'YIELD', slots: { yielder: 'teller' } },
        ],
        constraints: [{ kind: 'BEFORE', a, b: a === 'tell' ? 'yielding' : 'tell', order }],
    };
}

// ─── The facts ──────────────────────────────────────────────────────────────────────────────────────────────────────

describe('the hand-entered facts', () => {
    it('the structure tables add up to the works', () => {
        expect(INFERNO_CANTO_LINES).toHaveLength(34);
        expect(INFERNO_CANTO_LINES.reduce((s, n) => s + n, 0)).toBe(4720);
        expect(BUTLER_BOOK_PARAGRAPHS).toHaveLength(24);
        expect(BUTLER_BOOK_PARAGRAPHS.reduce((s, n) => s + n, 0)).toBe(1027);
    });

    const passagesOf = (f: Fixture): [string, Passage][] => [
        ...f.occurrences.map((o): [string, Passage] => [o.key, o.passage]),
        ...f.ties.map((t): [string, Passage] => [t.key, t.passage]),
        ...f.frames.flatMap((fr): [string, Passage][] => [[`${fr.key}.opens`, fr.opens], [`${fr.key}.closes`, fr.closes]]),
        ...f.storyOrder.map((s): [string, Passage] => [`${s.before}<${s.after}`, s.passage]),
    ];

    it('each fixture names its work\'s every unit, in telling order: the Inferno\'s 34 cantos, the Odyssey\'s 24 books', () => {
        expect(INFERNO.fixture.workUnits).toEqual(INFERNO_CANTO_LINES.map((_, i) => `inf.${i + 1}`));
        expect(ODYSSEY.fixture.workUnits).toEqual(BUTLER_BOOK_PARAGRAPHS.map((_, i) => `od.${i + 1}`));
        // The Inferno is read whole; the Odyssey in five books only.
        expect(INFERNO.fixture.units.map((u) => u.key)).toEqual(INFERNO.fixture.workUnits);
        expect(ODYSSEY.fixture.units.map((u) => u.key)).toEqual(['od.9', 'od.10', 'od.11', 'od.12', 'od.24']);
    });

    it.each([['inferno', INFERNO.fixture] as const, ['odyssey', ODYSSEY.fixture] as const])('every %s locator is a real place in the work, and a unit the dissection lists', (_name, f) => {
        const units = new Set(f.units.map((u) => u.key));
        for (const [key, p] of passagesOf(f)) {
            expect([key, units.has(unitOf(p))]).toEqual([key, true]);
            if (p.work === 'COMMEDIA') {
                expect([key, p.lines[0] >= 1 && p.lines[0] <= p.lines[1]]).toEqual([key, true]);
                expect([key, p.canto >= 1 && p.canto <= 34 && p.lines[1] <= INFERNO_CANTO_LINES[p.canto - 1]]).toEqual([key, true]);
            } else {
                expect([key, Object.keys(p).sort()]).toEqual([key, ['book', 'paragraphs', 'work']]);
                expect([key, p.book >= 1 && p.book <= 24 && p.paragraphs[0] >= 1 && p.paragraphs[0] <= p.paragraphs[1] && p.paragraphs[1] <= BUTLER_BOOK_PARAGRAPHS[p.book - 1]]).toEqual([key, true]);
            }
        }
    });

    it('a cited passage is placed by the input shape: a canto and its lines, or a book and its Butler paragraphs, opening at the first and closing at the last', () => {
        expect(passagePlaces({ work: 'COMMEDIA', cantica: 'INFERNO', canto: 26, lines: [90, 142] }, 'p')).toEqual({ ok: true, opens: { unit: 'inf.26', offset: 90 }, closes: { unit: 'inf.26', offset: 142 } });
        expect(passagePlaces({ work: 'COMMEDIA', cantica: 'PURGATORIO', canto: 9, lines: [127, 132] }, 'p')).toMatchObject({ ok: true, opens: { unit: 'purg.9', offset: 127 } });
        expect(passagePlaces({ work: 'COMMEDIA', cantica: 'PARADISO', canto: 31, lines: [58, 69] }, 'p')).toMatchObject({ ok: true, closes: { unit: 'par.31', offset: 69 } });
        expect(passagePlaces({ work: 'ODYSSEY', book: 10, paragraphs: [43, 45] }, 'p')).toEqual({ ok: true, opens: { unit: 'od.10', offset: 43 }, closes: { unit: 'od.10', offset: 45 } });
        // A canto's last line and a book's last paragraph are places; one past either is not (the refusals below).
        expect(passagePlaces({ work: 'COMMEDIA', cantica: 'INFERNO', canto: 6, lines: [CANTO_LINES.INFERNO[5], CANTO_LINES.INFERNO[5]] }, 'p')).toMatchObject({ ok: true, closes: { unit: 'inf.6', offset: 115 } });
        expect(passagePlaces({ work: 'ODYSSEY', book: 7, paragraphs: [BUTLER_PARAGRAPHS[6], BUTLER_PARAGRAPHS[6]] }, 'p')).toMatchObject({ ok: true, closes: { unit: 'od.7', offset: 29 } });
        // A book's argument line is ¶0, a place like any other.
        expect(passagePlaces({ work: 'ODYSSEY', book: 9, paragraphs: [0, 0] }, 'p')).toEqual({ ok: true, opens: { unit: 'od.9', offset: 0 }, closes: { unit: 'od.9', offset: 0 } });
        // Every fixture place is the paragraph, never anything finer: the frame of Books 9 to 12 opens at Book 9 ¶1.
        expect(ODYSSEY_D.frames.map((f) => [f.opens, f.closes])).toEqual([[{ unit: 'od.9', offset: 1 }, { unit: 'od.12', offset: 39 }]]);
        expect(ODYSSEY_D.occurrences.map((o) => `${o.at.unit} ¶${o.at.offset}`)).toEqual(['od.9 ¶1', 'od.10 ¶43', 'od.11 ¶2', 'od.11 ¶15', 'od.12 ¶14', 'od.24 ¶1']);
    });

    it('an Odyssey passage that carries a line range is refused by name, and nothing is placed from it (D53)', () => {
        // The shape an Odyssey passage had before D53 was applied: a line range beside the paragraphs.
        const old = { work: 'ODYSSEY', book: 11, lines: [23, 50], paragraphs: [2, 2] };
        expect(passagePlaces(old, 'occurrences[2].passage')).toEqual({ ok: false, problems: [{ code: 'ODYSSEY_CITED_BY_LINE', path: 'occurrences[2].passage.lines' }] });
        // A line range alone is refused the same way, and the paragraphs it lacks besides.
        expect(passagePlaces({ work: 'ODYSSEY', book: 11, lines: [23, 50] }, 'p')).toEqual({
            ok: false,
            problems: [
                { code: 'ODYSSEY_CITED_BY_LINE', path: 'p.lines' },
                { code: 'BAD_PASSAGE', path: 'p.paragraphs' },
            ],
        });
        // The fixtures' own schema refuses it before the shape is reached, so old data cannot come back through a fixture.
        expect(PassageSchema.safeParse(old).success).toBe(false);
        expect(PassageSchema.safeParse({ work: 'ODYSSEY', book: 11, paragraphs: [2, 2] }).success).toBe(true);
    });

    it.each<[string, CitedPassage, ShapeProblem[]]>([
        ['a work outside the two', { work: 'AENEID', book: 6, lines: [1, 3] }, [{ code: 'UNKNOWN_WORK', path: 'p.work' }]],
        ['a cantica that is none', { work: 'COMMEDIA', cantica: 'LIMBO', canto: 4, lines: [1, 3] }, [{ code: 'BAD_PASSAGE', path: 'p.cantica' }]],
        ['a canto that is no whole number', { work: 'COMMEDIA', cantica: 'INFERNO', canto: 4.5, lines: [1, 3] }, [{ code: 'BAD_PASSAGE', path: 'p.canto' }]],
        ['a line range backwards', { work: 'COMMEDIA', cantica: 'INFERNO', canto: 4, lines: [9, 3] }, [{ code: 'BAD_PASSAGE', path: 'p.lines' }]],
        ['a Commedia passage cited by paragraph too', { work: 'COMMEDIA', cantica: 'INFERNO', canto: 4, lines: [1, 3], paragraphs: [1, 1] }, [{ code: 'BAD_PASSAGE', path: 'p.paragraphs' }]],
        ['a paragraph range backwards', { work: 'ODYSSEY', book: 9, paragraphs: [3, 1] }, [{ code: 'BAD_PASSAGE', path: 'p.paragraphs' }]],
        ['a book that is none', { work: 'ODYSSEY', book: 0, paragraphs: [1, 1] }, [{ code: 'BAD_PASSAGE', path: 'p.book' }]],
        ['an Odyssey passage naming a canto', { work: 'ODYSSEY', book: 9, canto: 9, paragraphs: [1, 1] }, [{ code: 'BAD_PASSAGE', path: 'p.canto' }]],
        ['a line past its canto\'s last (Inferno 6 has 115)', { work: 'COMMEDIA', cantica: 'INFERNO', canto: 6, lines: [100, 116] }, [{ code: 'BAD_PASSAGE', path: 'p.lines' }]],
        ['a line past its canto\'s last, a range that opens there', { work: 'COMMEDIA', cantica: 'PURGATORIO', canto: 5, lines: [200, 210] }, [{ code: 'BAD_PASSAGE', path: 'p.lines' }]],
        ['a paragraph past its book\'s last (Book 7 has 29)', { work: 'ODYSSEY', book: 7, paragraphs: [28, 30] }, [{ code: 'BAD_PASSAGE', path: 'p.paragraphs' }]],
    ])('a passage with %s is refused by name', (_name, p, problems) => {
        expect(passagePlaces(p, 'p')).toEqual({ ok: false, problems });
    });

    it('a passage of a book the work does not have is placed, and the dissection naming it is refused UNKNOWN_UNIT', () => {
        const at = passagePlaces({ work: 'ODYSSEY', book: 25, paragraphs: [1, 1] }, 'p');
        expect(at).toMatchObject({ ok: true, opens: { unit: 'od.25', offset: 1 } });
        if (!at.ok) return;
        const d: WorkDissection = { ...ODYSSEY_D, occurrences: ODYSSEY_D.occurrences.map((o, i) => (i === 0 ? { ...o, at: at.opens } : o)) };
        expect(workProblems(d)).toEqual([{ code: 'UNKNOWN_UNIT', path: 'occurrences[0].at.unit' }]);
    });

    it('an occurrence key names its unit and where its place opens (a first line, a first paragraph), and a tie is stated in the unit of the occurrence it names', () => {
        for (const f of [INFERNO.fixture, ODYSSEY.fixture]) {
            for (const o of f.occurrences) expect([o.key, o.key.startsWith(`${opening(o.passage).unit}.${opening(o.passage).offset}.`)]).toEqual([o.key, true]);
            for (const t of f.ties) expect(unitOf(t.passage)).toBe(unitOf(f.occurrences.find((o) => o.key === t.at)!.passage));
            for (const o of f.occurrences) expect(isMoveCode(o.move)).toBe(true);
            for (const t of f.ties) expect(isTieCode(t.tie)).toBe(true);
            for (const e of f.entities) expect(isRoleKind(e.kind)).toBe(true);
        }
    });

    it('holds no text of either work: every value but the header is a key, a code or a number', () => {
        const values = (v: unknown, out: string[]): string[] => {
            if (typeof v === 'string') out.push(v);
            else if (Array.isArray(v)) v.forEach((x) => values(x, out));
            else if (v !== null && typeof v === 'object') for (const [k, x] of Object.entries(v)) if (k !== '$comment' && k !== 'source') values(x, out);
            return out;
        };
        for (const { raw } of [INFERNO, ODYSSEY]) {
            const strings = values(raw, []);
            expect(strings.length).toBeGreaterThan(50);
            expect(strings.filter((s) => !/^[A-Za-z0-9._:-]+$/.test(s))).toEqual([]);
        }
    });

    it('both dissections build: every relation EXTRACTED with the whole work\'s coverage, places ranked densely in telling order', () => {
        const inf = workInput(INFERNO_D);
        const od = workInput(ODYSSEY_D);
        expect(inf.ok && od.ok).toBe(true);
        if (!inf.ok || !od.ok) return;
        // Nine occurrences and three frames name eleven distinct places in the Inferno: two pairs coincide (26.90 opens a
        // frame and holds two occurrences) and two frames close on one line.
        expect(inf.places).toBe(11);
        for (const rel of Object.values(inf.input.relations)) expect(rel.coverage!.units.every((u) => u.state === 'READ')).toBe(true);
        // The Odyssey's coverage is its 24 books: the five read are READ, the nineteen it does not list are CUT (not read).
        const read = new Set(['od.9', 'od.10', 'od.11', 'od.12', 'od.24']);
        for (const rel of [...Object.values(od.input.relations), ...Object.values(od.input.ranks!)]) {
            expect(rel.coverage!.units).toEqual(ODYSSEY.fixture.workUnits.map((key) => ({ key, state: read.has(key) ? 'READ' : 'CUT' })));
        }
        const pos = new Map(od.input.ranks!.Pos.entries.map((e) => [e.key, e.rank]));
        const order = [...pos.keys()].sort((a, b) => pos.get(a)! - pos.get(b)!);
        expect(order).toEqual(['od.9.1.tell', 'od.10.43.instruct', 'od.11.2.call', 'od.11.15.reach', 'od.12.14.song', 'od.24.1.escort']);
        // Ranks are dense: 0..n−1 over every place, with no gap.
        const all = [...od.input.ranks!.Pos.entries, ...od.input.ranks!.FrameStart.entries, ...od.input.ranks!.FrameEnd.entries].map((e) => e.rank);
        expect([...new Set(all)].sort((a, b) => a - b)).toEqual([...Array(od.places).keys()]);
    });
});

// ─── A descent with a guide ─────────────────────────────────────────────────────────────────────────────────────────

describe('the descent with a guide', () => {
    it('holds for the Inferno: Virgil offers to guide Dante (1.112) and leads him down (4.13)', () => {
        const e = matchWork([DESCENT_WITH_A_GUIDE], INFERNO_D);
        expect(holds(e, 'DescentWithAGuide')).toMatchObject({ value: 'TRUE', keys: ['dante', 'virgil', 'hell'], support: { count: 1, atLeast: false } });
        expect(bound(e, 'DescentWithAGuide')).toEqual({
            [stepVar('offer')]: 'inf.1.112.guide',
            [roleVar('guide')]: 'virgil',
            [roleVar('traveller')]: 'dante',
            [stepVar('descent')]: 'inf.4.13.descend',
            [roleVar('realm')]: 'hell',
        });
    });

    it('holds only in that order: an offer told after the descent is no descent with a guide', () => {
        const late = { ...INFERNO_D, occurrences: INFERNO_D.occurrences.map((o) => (o.key === 'inf.1.112.guide' ? { ...o, at: { unit: 'inf.5', offset: 1 } } : o)) };
        expect(holds(matchWork([DESCENT_WITH_A_GUIDE], late), 'DescentWithAGuide')).toEqual({ value: 'NOT_FOUND' });
    });

    it("fails for the Odyssey's consultation at the threshold (Od. 11) and for Hermes's escort of the suitors (Od. 24): both are moves of their own", () => {
        const e = matchWork([DESCENT_WITH_A_GUIDE, CONSULTATION, ESCORT], ODYSSEY_D);
        // No descent holds. The dissection read five of the poem's twenty-four books, so the absence is UNKNOWN, naming
        // the nineteen it did not read: never NOT_FOUND, which only a dissection of every book could say, and never FALSE.
        const unread = ODYSSEY.fixture.workUnits.filter((u) => !['od.9', 'od.10', 'od.11', 'od.12', 'od.24'].includes(u));
        expect(unread).toHaveLength(19);
        const verdict = holds(e, 'DescentWithAGuide');
        expect(verdict.value).toBe('UNKNOWN');
        if (verdict.value === 'UNKNOWN') expect(new Set(verdict.reasons.map((r) => r.code))).toEqual(new Set(['UNCOVERED_UNIT']));
        expect(e.inputs.find((i) => i.name === 'Occ')).toMatchObject({ coverage: 'INCOMPLETE', uncoveredUnits: [...unread].sort() });
        expect(answer(e, 'DescentWithAGuide', ['odysseus', 'circe', 'hades']).value).toBe('UNKNOWN');
        expect(answer(e, 'DescentWithAGuide', ['suitors', 'hermes', 'hades']).value).toBe('UNKNOWN');
        // The facts are there; they are a consultation and an escort, not a descent.
        expect(holds(e, 'ConsultationAtTheThreshold')).toMatchObject({ value: 'TRUE', keys: ['odysseus', 'circe'] });
        expect(bound(e, 'ConsultationAtTheThreshold')[stepVar('consultation')]).toBe('od.11.2.call');
        expect(holds(e, 'EscortOfTheDead')).toMatchObject({ value: 'TRUE', keys: ['hermes', 'suitors'] });
        expect(bound(e, 'EscortOfTheDead')[stepVar('escort')]).toBe('od.24.1.escort');
    });

    it('and the Inferno, for its part, holds an escort (Charon) and no consultation', () => {
        const e = matchWork([CONSULTATION, ESCORT], INFERNO_D);
        expect(holds(e, 'ConsultationAtTheThreshold')).toEqual({ value: 'NOT_FOUND' });
        expect(holds(e, 'EscortOfTheDead')).toMatchObject({ value: 'TRUE', keys: ['charon', 'the_damned'] });
    });
});

// ─── Frames ─────────────────────────────────────────────────────────────────────────────────────────────────────────

describe('frames', () => {
    const IN_FRAME: Rule = { head: { rel: 'InFrame', args: ['o', 'f'] }, body: [atom('Occ', 'o', 'm'), atom('Frame', 'f', 't'), { kind: 'INSIDE', item: 'o', frame: 'f' }] };
    const NESTED: Rule = { head: { rel: 'Nested', args: ['g', 'f'] }, body: [atom('Frame', 'g', 'a'), atom('Frame', 'f', 'b'), { kind: 'INSIDE', item: 'g', frame: 'f' }] };

    it("Od. 9–12 is a frame: Odysseus's telling opens in Book 9 and holds every move of Books 10 to 12, and nothing of Book 24", () => {
        const e = runWork([IN_FRAME], ODYSSEY_D);
        expect(keysOf(e, 'InFrame')).toEqual([
            ['od.10.43.instruct', 'od.9.1.tale'],
            ['od.11.15.reach', 'od.9.1.tale'],
            ['od.11.2.call', 'od.9.1.tale'],
            ['od.12.14.song', 'od.9.1.tale'],
            ['od.9.1.tell', 'od.9.1.tale'],
        ]);
        // The escort is not among them; with nineteen books unread the absence is UNKNOWN, and the ranks show why it
        // is not there: Book 24 is told after the frame closes.
        expect(answer(e, 'InFrame', ['od.24.1.escort', 'od.9.1.tale']).value).toBe('UNKNOWN');
        const input = built(ODYSSEY_D);
        expect(input.ranks!.FrameStart.entries).toEqual([{ key: 'od.9.1.tale', rank: 0 }]);
        const songAt = input.ranks!.Pos.entries.find((x) => x.key === 'od.12.14.song')!.rank;
        const escortAt = input.ranks!.Pos.entries.find((x) => x.key === 'od.24.1.escort')!.rank;
        const end = input.ranks!.FrameEnd.entries[0].rank;
        expect(songAt < end && end < escortAt).toBe(true);
    });

    it("the telling opens in the paragraph its frame opens in (Book 9 ¶1): one place and one rank, and the telling is inside the frame, which reads its ends inclusively", () => {
        const w = workInput(ODYSSEY_D);
        expect(w.ok).toBe(true);
        if (!w.ok) return;
        const pos = new Map(w.input.ranks!.Pos.entries.map((x) => [x.key, x.rank]));
        expect(pos.get('od.9.1.tell')).toBe(w.input.ranks!.FrameStart.entries[0].rank);
        // Six occurrences and the frame's two ends name seven distinct places: the telling and the frame's opening are one.
        expect(w.places).toBe(7);
        expect(keysOf(runWork([IN_FRAME], ODYSSEY_D), 'InFrame')).toContainEqual(['od.9.1.tell', 'od.9.1.tale']);
        // Opened a paragraph later, the frame no longer holds the telling of ¶1: the paragraph decides, and only it.
        const later: WorkDissection = { ...ODYSSEY_D, frames: ODYSSEY_D.frames.map((f) => ({ ...f, opens: { unit: 'od.9', offset: 2 } })) };
        const held = keysOf(runWork([IN_FRAME], later), 'InFrame');
        expect(held).not.toContainEqual(['od.9.1.tell', 'od.9.1.tale']);
        expect(held).toContainEqual(['od.10.43.instruct', 'od.9.1.tale']);
        // And a move told in the paragraph the frame closes in (Odysseus says, in Book 12 ¶39, that he has told the rest) is inside it too.
        const atTheClose: WorkDissection = {
            ...ODYSSEY_D,
            occurrences: [...ODYSSEY_D.occurrences, { key: 'od.12.39.told', move: 'TELL_ONE_OWN_STORY', at: { unit: 'od.12', offset: 39 }, args: { teller: 'odysseus', listener: 'alcinous' } }],
        };
        expect(keysOf(runWork([IN_FRAME], atTheClose), 'InFrame')).toContainEqual(['od.12.39.told', 'od.9.1.tale']);
    });

    it('two moves told in one paragraph share a telling rank: neither comes before the other, whatever order the dissection lists them in', () => {
        // Butler XIII ¶19 holds two moves the vocabulary was written from: Odysseus wakes on Ithaca and does not know it.
        const book13: WorkDissection = {
            ...ODYSSEY_D,
            units: [...ODYSSEY_D.units, { key: 'od.13', state: 'READ' }],
            entities: [...ODYSSEY_D.entities, { key: 'ithaca', kind: 'SETTING' }],
            occurrences: [
                ...ODYSSEY_D.occurrences,
                { key: 'od.13.19.wake', move: 'WAKE_IN_A_STRANGE_PLACE', at: opening({ work: 'ODYSSEY', book: 13, paragraphs: [19, 19] }), args: { waker: 'odysseus', place: 'ithaca' } },
                { key: 'od.13.19.unknown', move: 'FAIL_TO_RECOGNISE', at: opening({ work: 'ODYSSEY', book: 13, paragraphs: [19, 19] }), args: { viewer: 'odysseus', unknown: 'ithaca' } },
            ],
        };
        const order = (o: 'BEFORE' | 'AFTER'): Rule => ({
            head: { rel: `Woke${o}`, args: ['a', 'b'] },
            body: [atom('Occ', 'a', { const: 'WAKE_IN_A_STRANGE_PLACE' }), atom('Occ', 'b', { const: 'FAIL_TO_RECOGNISE' }), { kind: o, a: 'a', b: 'b', order: 'TELLING' }],
        });
        const e = runWork([order('BEFORE'), order('AFTER')], book13);
        expect(keysOf(e, 'WokeBEFORE')).toEqual([]);
        expect(keysOf(e, 'WokeAFTER')).toEqual([]);
        const ranks = (d: WorkDissection) => new Map(built(d).ranks!.Pos.entries.map((x) => [x.key, x.rank]));
        expect(ranks(book13).get('od.13.19.wake')).toBe(ranks(book13).get('od.13.19.unknown'));
        // Listed the other way round, every rank is the same: no order inside a paragraph is read from the list.
        const swapped: WorkDissection = { ...book13, occurrences: [...book13.occurrences].reverse() };
        expect(ranks(swapped)).toEqual(ranks(book13));
        // Both are told after the frame of Books 9 to 12 closes, so neither is inside it.
        expect(keysOf(runWork([IN_FRAME], book13), 'InFrame').filter(([o]) => o.startsWith('od.13.'))).toEqual([]);
    });

    it('a frame that closes in the paragraph where another opens crosses it at this grain, and is refused rather than ordered by guess', () => {
        const withNext = (opens: TellingPlace): WorkDissection => ({
            ...ODYSSEY_D,
            units: [...ODYSSEY_D.units, { key: 'od.13', state: 'READ' }],
            frames: [...ODYSSEY_D.frames, { key: 'od.next', teller: 'alcinous', listeners: ['odysseus'], opens, closes: { unit: 'od.24', offset: 1 } }],
        });
        // Odysseus's telling closes in Book 12 ¶39; a frame opening there cannot be said to come after it.
        expect(workProblems(withNext({ unit: 'od.12', offset: 39 }))).toEqual([{ code: 'FRAMES_CROSS', path: 'frames[1]' }]);
        // Opened in the next paragraph, the next book's first, the two are disjoint.
        expect(workProblems(withNext({ unit: 'od.13', offset: 1 }))).toEqual([]);
    });

    it('a consultation told by its caller inside that frame, to the listener who hears it', () => {
        const told: PatternDef = {
            name: 'ConsultationToldInAFrame',
            roles: ['caller', 'listener'],
            steps: [{ key: 'consultation', move: 'CALL_UP_THE_DEAD', slots: { caller: 'caller' } }],
            frames: [{ key: 'telling', teller: 'caller', listener: 'listener' }],
            constraints: [{ kind: 'INSIDE', item: 'consultation', frame: 'telling' }],
        };
        const e = matchWork([told], ODYSSEY_D);
        expect(holds(e, 'ConsultationToldInAFrame')).toMatchObject({ value: 'TRUE', keys: ['odysseus', 'alcinous'] });
        expect(bound(e, 'ConsultationToldInAFrame')[frameVar('telling')]).toBe('od.9.1.tale');
        expect(holds(matchWork([told], INFERNO_D), 'ConsultationToldInAFrame')).toEqual({ value: 'NOT_FOUND' });
    });

    it("Inf. 26: Ulysses's tale is a frame inside the exchange Virgil's request opens, and Francesca's is inside none", () => {
        const e = runWork([NESTED, IN_FRAME], INFERNO_D);
        expect(keysOf(e, 'Nested')).toEqual([['inf.26.90.tale', 'inf.26.79.request']]);
        expect(answer(e, 'Nested', ['inf.26.79.request', 'inf.26.90.tale'])).toEqual({ value: 'NOT_FOUND' });
        expect(answer(e, 'Nested', ['inf.5.121.francesca', 'inf.26.79.request'])).toEqual({ value: 'NOT_FOUND' });
        // The ban Ulysses breaks is told inside his tale, and so inside the request too; the descent of Inf. 4 in no frame.
        expect(answer(e, 'InFrame', ['inf.26.106.ban', 'inf.26.90.tale']).value).toBe('TRUE');
        expect(answer(e, 'InFrame', ['inf.26.106.ban', 'inf.26.79.request']).value).toBe('TRUE');
        expect(keysOf(e, 'InFrame').filter(([o]) => o === 'inf.4.13.descend')).toEqual([]);
    });

    it('as a pattern: a breaker of a ban tells of it inside a tale that is itself inside a request', () => {
        const nested = (name: string, inner: string, outer: string): PatternDef => ({
            name,
            roles: ['teller', 'requester'],
            steps: [{ key: 'ban', move: 'BREAK_A_BAN', slots: { breaker: 'teller' } }],
            frames: [
                { key: 'tale', teller: 'teller' },
                { key: 'request', teller: 'requester' },
            ],
            constraints: [
                { kind: 'INSIDE', item: inner, frame: outer },
                { kind: 'INSIDE', item: 'ban', frame: 'tale' },
            ],
        });
        const e = matchWork([nested('TaleInsideARequest', 'tale', 'request'), nested('RequestInsideATale', 'request', 'tale')], INFERNO_D);
        expect(holds(e, 'TaleInsideARequest')).toMatchObject({ value: 'TRUE', keys: ['ulysses', 'virgil'] });
        expect(holds(e, 'RequestInsideATale')).toEqual({ value: 'NOT_FOUND' });
    });

    it('frames with no teller named each get a teller of their own: a tale inside a request, told by two different figures', () => {
        const nestedUntold: PatternDef = {
            name: 'BanToldTwoFramesDeep',
            roles: ['breaker'],
            steps: [{ key: 'ban', move: 'BREAK_A_BAN', slots: { breaker: 'breaker' } }],
            frames: [{ key: 'tale' }, { key: 'request' }],
            constraints: [
                { kind: 'INSIDE', item: 'ban', frame: 'tale' },
                { kind: 'INSIDE', item: 'tale', frame: 'request' },
            ],
        };
        // Ulysses tells the tale and Virgil opens the request: one teller shared by both frames would find nothing.
        const e = matchWork([nestedUntold], INFERNO_D);
        expect(holds(e, 'BanToldTwoFramesDeep')).toMatchObject({ value: 'TRUE', keys: ['ulysses'] });
        expect(bound(e, 'BanToldTwoFramesDeep')).toMatchObject({ [frameVar('tale')]: 'inf.26.90.tale', [frameVar('request')]: 'inf.26.79.request' });
    });

    it('two occurrences told at one place share a telling rank: neither comes before the other', () => {
        const rule = (order: 'BEFORE' | 'AFTER'): Rule => ({
            head: { rel: `Told${order}`, args: ['a', 'b'] },
            body: [atom('Occ', 'a', { const: 'TELL_ONE_OWN_STORY' }), atom('Occ', 'b', { const: 'DEPART' }), atom('Arg_traveller', 'b', 'u'), { kind: order, a: 'a', b: 'b', order: 'TELLING' }],
        });
        const e = runWork([rule('BEFORE'), rule('AFTER')], INFERNO_D);
        expect(answer(e, 'ToldBEFORE', ['inf.26.90.tell', 'inf.26.90.depart'])).toEqual({ value: 'NOT_FOUND' });
        expect(answer(e, 'ToldAFTER', ['inf.26.90.tell', 'inf.26.90.depart'])).toEqual({ value: 'NOT_FOUND' });
        // Dante's own departure (2.139) is told before Francesca's tale (5.121) and before Ulysses's (26.90).
        expect(keysOf(e, 'ToldAFTER')).toEqual([['inf.26.90.tell', 'inf.2.139.depart'], ['inf.5.121.tell', 'inf.2.139.depart']]);
    });
});

// ─── TELLING and STORY ──────────────────────────────────────────────────────────────────────────────────────────────

describe('a TELLING constraint is never checked against story order', () => {
    // Francesca begins her tale at Inf. 5.121 and tells of the day of reading at 5.127: in the telling the tale comes
    // first; in the story the yielding does (the dissection cites it: storyOrder, 5.127 before 5.121).
    const TELLING_TALE_FIRST = yieldingTale('TaleFirstInTelling', 'tell', 'TELLING');
    const TELLING_YIELD_FIRST = yieldingTale('YieldingFirstInTelling', 'yielding', 'TELLING');
    const STORY_YIELD_FIRST = yieldingTale('YieldingFirstInStory', 'yielding', 'STORY');
    const STORY_TALE_FIRST = yieldingTale('TaleFirstInStory', 'tell', 'STORY');
    const ALL = [TELLING_TALE_FIRST, TELLING_YIELD_FIRST, STORY_YIELD_FIRST, STORY_TALE_FIRST];

    const withStory = (storyOrder: WorkDissection['storyOrder']): WorkDissection => ({ ...INFERNO_D, storyOrder });
    const yieldingAt = (offset: number): WorkDissection => ({ ...INFERNO_D, occurrences: INFERNO_D.occurrences.map((o) => (o.key === 'inf.5.127.yield' ? { ...o, at: { unit: 'inf.5', offset } } : o)) });

    it('the telling and the story disagree, and each constraint reads its own order', () => {
        const e = matchWork(ALL, INFERNO_D);
        expect(holds(e, 'TaleFirstInTelling')).toMatchObject({ value: 'TRUE', keys: ['francesca'] });
        expect(holds(e, 'YieldingFirstInTelling')).toEqual({ value: 'NOT_FOUND' });
        expect(holds(e, 'YieldingFirstInStory')).toMatchObject({ value: 'TRUE', keys: ['francesca'] });
        expect(holds(e, 'TaleFirstInStory')).toEqual({ value: 'NOT_FOUND' });
    });

    it('a TELLING pattern reads no story order: its program declares none, and reversing or removing the cited order changes nothing it answers', () => {
        const p = patternProgram([TELLING_TALE_FIRST]);
        expect(p.ok).toBe(true);
        if (!p.ok) return;
        expect(p.program.inputs.map((i) => i.name)).not.toContain('StoryBefore');
        expect(p.program.orders).toEqual({ TELLING: 'Pos' });
        const heads = (d: WorkDissection) => matchWork([TELLING_TALE_FIRST], d).heads;
        const base = heads(INFERNO_D);
        expect(heads(withStory([]))).toEqual(base);
        expect(heads(withStory([{ before: 'inf.5.121.tell', after: 'inf.5.127.yield' }]))).toEqual(base);
        // Moving the TELLING places does change it.
        expect(holds(matchWork([TELLING_TALE_FIRST], yieldingAt(120)), 'TaleFirstInTelling')).toEqual({ value: 'NOT_FOUND' });
    });

    it('a STORY pattern reads the cited order and never a telling rank', () => {
        const rule = patternRule(STORY_YIELD_FIRST);
        expect(rule.ok).toBe(true);
        if (!rule.ok) return;
        expect(rule.rule.body.filter((b) => b.kind === 'BEFORE' || b.kind === 'AFTER')).toEqual([]);
        expect(rule.rule.body).toContainEqual({ kind: 'CLOSURE', rel: 'StoryBefore', from: stepVar('yielding'), to: stepVar('tell') });
        const heads = (d: WorkDissection) => matchWork([STORY_YIELD_FIRST], d).heads;
        expect(heads(yieldingAt(120))).toEqual(heads(INFERNO_D));
        expect(holds(matchWork([STORY_YIELD_FIRST], withStory([])), 'YieldingFirstInStory')).toEqual({ value: 'NOT_FOUND' });
    });

    it('an AFTER in the telling order reads the telling ranks the right way round', () => {
        const after = (name: string, a: 'offer' | 'descent', b: 'offer' | 'descent'): PatternDef => ({
            ...DESCENT_WITH_A_GUIDE,
            name,
            constraints: [
                { kind: 'AFTER', a, b, order: 'TELLING' },
                { kind: 'DISTINCT', a: 'traveller', b: 'guide' },
            ],
        });
        const e = matchWork([after('DescentAfterOffer', 'descent', 'offer'), after('OfferAfterDescent', 'offer', 'descent')], INFERNO_D);
        // The descent (4.13) is told after the offer (1.112); the offer is not told after the descent.
        expect(holds(e, 'DescentAfterOffer')).toMatchObject({ value: 'TRUE', keys: ['dante', 'virgil', 'hell'] });
        expect(holds(e, 'OfferAfterDescent')).toEqual({ value: 'NOT_FOUND' });
        // And it is the telling comparison, never a story closure.
        const rule = patternRule(after('DescentAfterOffer', 'descent', 'offer'));
        expect(rule.ok && rule.rule.body).toContainEqual({ kind: 'AFTER', a: stepVar('descent'), b: stepVar('offer'), order: 'TELLING' });
    });

    it('an AFTER in the story order reads the cited order the right way round: Francesca tells of the day after it happened', () => {
        const after = (name: string, a: 'tell' | 'yielding', b: 'tell' | 'yielding'): PatternDef => ({
            ...yieldingTale(name, 'tell', 'STORY'),
            constraints: [{ kind: 'AFTER', a, b, order: 'STORY' }],
        });
        const e = matchWork([after('TellingAfterYielding', 'tell', 'yielding'), after('YieldingAfterTelling', 'yielding', 'tell')], INFERNO_D);
        expect(holds(e, 'TellingAfterYielding')).toMatchObject({ value: 'TRUE', keys: ['francesca'] });
        expect(holds(e, 'YieldingAfterTelling')).toEqual({ value: 'NOT_FOUND' });
        // a AFTER b in the story is b before a: the closure runs from b to a, whatever the telling says.
        const rule = patternRule(after('TellingAfterYielding', 'tell', 'yielding'));
        expect(rule.ok && rule.rule.body).toContainEqual({ kind: 'CLOSURE', rel: 'StoryBefore', from: stepVar('yielding'), to: stepVar('tell') });
        // Reversing the cited order reverses both answers.
        const reversed = matchWork([after('TellingAfterYielding', 'tell', 'yielding'), after('YieldingAfterTelling', 'yielding', 'tell')], { ...INFERNO_D, storyOrder: [{ before: 'inf.5.121.tell', after: 'inf.5.127.yield' }] });
        expect(holds(reversed, 'TellingAfterYielding')).toEqual({ value: 'NOT_FOUND' });
        expect(holds(reversed, 'YieldingAfterTelling')).toMatchObject({ value: 'TRUE', keys: ['francesca'] });
    });

    it('a story order cited in steps is read through: A before B and B before C puts A before C', () => {
        const d: WorkDissection = {
            ...INFERNO_D,
            storyOrder: [
                { before: 'inf.26.90.depart', after: 'inf.26.106.ban' },
                { before: 'inf.26.106.ban', after: 'inf.26.90.tell' },
            ],
        };
        const departedBeforeTelling: PatternDef = {
            name: 'DepartedBeforeTheTelling',
            roles: ['traveller'],
            steps: [
                { key: 'departure', move: 'DEPART', slots: { traveller: 'traveller' } },
                { key: 'telling', move: 'TELL_ONE_OWN_STORY', slots: { teller: 'traveller' } },
            ],
            constraints: [{ kind: 'BEFORE', a: 'departure', b: 'telling', order: 'STORY' }],
        };
        expect(holds(matchWork([departedBeforeTelling], d), 'DepartedBeforeTheTelling')).toMatchObject({ value: 'TRUE', keys: ['ulysses'] });
    });

    it('a work program has no story rank, so a STORY comparison written by hand is refused rather than read against telling', () => {
        const rule: Rule = { head: { rel: 'H', args: ['a', 'b'] }, body: [atom('Occ', 'a', 'm'), atom('Occ', 'b', 'n'), { kind: 'BEFORE', a: 'a', b: 'b', order: 'STORY' }] };
        const c = compile(workProgram([rule]));
        expect(c.ok).toBe(false);
        if (!c.ok) expect(c.refusals).toEqual([{ code: 'UNKNOWN_RELATION', rule: 0, item: 2, detail: 'ORDER:STORY' }]);
    });

    it('on a book, TELLING reads the scene ranks and STORY the beat ranks', () => {
        const order = (rel: string, o: 'TELLING' | 'STORY'): Rule => ({
            head: { rel, args: ['s1', 's2'] },
            body: [atom('Realize', 's1', 'b1'), atom('Realize', 's2', 'b2'), { kind: 'BEFORE', a: 'b1', b: 'b2', order: o }],
        });
        const program = compiled(bookProgram([order('InTelling', 'TELLING'), order('InStory', 'STORY')]));
        const book = (offerRank: string, descentRank: string): BookStructure => ({
            ...BOOK,
            elements: BOOK.elements.map((e) => (e.key === 'b.offer' ? { ...e, orderRank: offerRank } : e.key === 'b.descent' ? { ...e, orderRank: descentRank } : e)),
        });
        // Story: the descent's beat is placed first; telling: the offer's scene comes first.
        const e = evaluate(program, bookBuilt(book('s', 'c')), {});
        expect(keysOf(e, 'InTelling')).toEqual([['offer', 'descent']]);
        expect(keysOf(e, 'InStory')).toEqual([['descent', 'offer']]);
        const swapped = evaluate(program, bookBuilt(book('c', 's')), {});
        expect(swapped.heads.find((h) => h.name === 'InTelling')).toEqual(e.heads.find((h) => h.name === 'InTelling'));
        expect(keysOf(swapped, 'InStory')).toEqual([['offer', 'descent']]);
    });
});

// ─── Ties ───────────────────────────────────────────────────────────────────────────────────────────────────────────

describe('ties', () => {
    it('a symmetric tie reads from either end (KIN, entered from Odysseus), and never matches one entity at both ends', () => {
        const kinOfTheShade: PatternDef = {
            name: 'ReachForAShadeOfKin',
            roles: ['reacher', 'shade'],
            steps: [{ key: 'reach', move: 'REACH_FOR_A_SHADE', slots: { reacher: 'reacher', shade: 'shade' } }],
            ties: [{ tie: 'KIN', a: 'shade', b: 'reacher', at: 'reach' }],
        };
        const kinPairs: PatternDef = { name: 'KinPairs', roles: ['a', 'b'], steps: [{ key: 'reach', move: 'REACH_FOR_A_SHADE', slots: {} }], ties: [{ tie: 'KIN', a: 'a', b: 'b', at: 'reach' }] };
        const e = matchWork([kinOfTheShade, kinPairs], ODYSSEY_D);
        expect(holds(e, 'ReachForAShadeOfKin')).toMatchObject({ value: 'TRUE', keys: ['odysseus', 'anticleia'] });
        expect(keysOf(e, 'KinPairs')).toEqual([['anticleia', 'odysseus'], ['odysseus', 'anticleia']]);
        // Read by hand without the DISTINCT the helper adds, a symmetric tie's both ends meet themselves.
        const raw: Rule = { head: { rel: 'RawKin', args: ['x', 'y'] }, body: [atom('Tie', 't', { const: 'KIN' }), atom('TieA', 't', 'x'), atom('TieB', 't', 'y')] };
        expect(keysOf(runWork([raw], ODYSSEY_D), 'RawKin')).toHaveLength(4);
    });

    it('a directed tie reads from A to B only', () => {
        const guided = (name: string, a: string, b: string): PatternDef => ({
            name,
            roles: ['traveller', 'guide'],
            steps: [{ key: 'departure', move: 'DEPART', slots: { traveller: 'traveller' } }],
            ties: [{ tie: 'GUIDANCE', a, b, at: 'departure' }],
        });
        const e = matchWork([guided('GuidedDeparture', 'guide', 'traveller'), guided('GuidingDeparture', 'traveller', 'guide')], INFERNO_D);
        expect(holds(e, 'GuidedDeparture')).toMatchObject({ value: 'TRUE', keys: ['dante', 'virgil'] });
        expect(bound(e, 'GuidedDeparture')[stepVar('departure')]).toBe('inf.2.139.depart');
        expect(holds(e, 'GuidingDeparture')).toEqual({ value: 'NOT_FOUND' });
    });

    it('TieAt binds the occurrence the tie is stated at, and no other of the same move', () => {
        // Planted: a second departure of Dante's, told earlier (so first in key and telling order), at which no tie is
        // stated. A rule that ignored TieAt would bind it, and count two.
        const twoDepartures: WorkDissection = {
            ...INFERNO_D,
            occurrences: [...INFERNO_D.occurrences, { key: 'inf.1.61.depart', move: 'DEPART', at: { unit: 'inf.1', offset: 61 }, args: { traveller: 'dante' } }],
        };
        const guidedDeparture: PatternDef = {
            name: 'GuidedDeparture',
            roles: ['traveller', 'guide'],
            steps: [{ key: 'departure', move: 'DEPART', slots: { traveller: 'traveller' } }],
            ties: [{ tie: 'GUIDANCE', a: 'guide', b: 'traveller', at: 'departure' }],
        };
        // The tie is stated at the departure of 2.139, not at the guide's offer (1.112): a pattern whose `at` names a
        // step the tie is not stated at does not hold.
        const guidedOffer: PatternDef = {
            name: 'GuidanceStatedAtTheOffer',
            roles: ['traveller', 'guide'],
            steps: [{ key: 'offer', move: 'GUIDE', slots: { guide: 'guide', ward: 'traveller' } }],
            ties: [{ tie: 'GUIDANCE', a: 'guide', b: 'traveller', at: 'offer' }],
        };
        const e = matchWork([guidedDeparture, guidedOffer], twoDepartures);
        expect(holds(e, 'GuidedDeparture')).toMatchObject({ value: 'TRUE', keys: ['dante', 'virgil'], support: { count: 1, atLeast: false } });
        expect(bound(e, 'GuidedDeparture')[stepVar('departure')]).toBe('inf.2.139.depart');
        expect(holds(e, 'GuidanceStatedAtTheOffer')).toEqual({ value: 'NOT_FOUND' });
        // Without `at`, the same tie admits both departures, and the least witness is the planted one.
        const unplaced = matchWork([{ ...guidedDeparture, name: 'GuidedAnyDeparture', ties: [{ tie: 'GUIDANCE', a: 'guide', b: 'traveller' }] }], twoDepartures);
        expect(holds(unplaced, 'GuidedAnyDeparture')).toMatchObject({ value: 'TRUE', support: { count: 2, atLeast: false } });
        expect(bound(unplaced, 'GuidedAnyDeparture')[stepVar('departure')]).toBe('inf.1.61.depart');
    });
});

// ─── Consistency rules ──────────────────────────────────────────────────────────────────────────────────────────────

/** A small book bound to the descent pattern's roles: closed data, the author's own. */
const BOOK: BookStructure = {
    elements: [
        { key: 'e.mira', kind: 'CHARACTER' },
        { key: 'e.oren', kind: 'CHARACTER' },
        { key: 'e.under', kind: 'SETTING' },
        { key: 'b.offer', kind: 'PLOT_BEAT', orderRank: 'c' },
        { key: 'b.descent', kind: 'PLOT_BEAT', orderRank: 'm' },
    ],
    relations: [{ key: 'r.mentor', type: 'mentor_of', a: 'e.oren', b: 'e.mira' }],
    scenes: [
        { key: 's.1', place: ['i', 'i', 'i'] },
        { key: 's.2', place: ['i', 'r', 'i'] },
    ],
    beatScenes: [
        { beat: 'b.offer', scene: 's.1' },
        { beat: 'b.descent', scene: 's.2' },
    ],
    bindings: [
        { role: 'guide', element: 'e.oren' },
        { role: 'traveller', element: 'e.mira' },
        { role: 'realm', element: 'e.under' },
    ],
    realized: [
        { step: 'offer', beat: 'b.offer' },
        { step: 'descent', beat: 'b.descent' },
    ],
};

function bookBuilt(b: BookStructure): EvaluationInput {
    const r = bookInput(b);
    if (!r.ok) throw new Error(JSON.stringify(r.problems));
    return r.input;
}

describe('consistency rules', () => {
    /** The guide the plan binds has no `mentor_of` relation to the traveller: GUIDANCE's relation type is missing. */
    const UNGUIDED: Rule = {
        head: { rel: 'UnguidedTraveller', args: ['g', 't'] },
        body: [
            atom('Bind', { const: 'guide' }, 'g'),
            atom('Bind', { const: 'traveller' }, 't'),
            { kind: 'NOT', items: [atom('Rel', 'r', { const: 'mentor_of' }), atom('RelA', 'r', 'g'), atom('RelB', 'r', 't')] },
        ],
    };
    /** A bound element that no relation starts from. */
    const UNRELATED: Rule = { head: { rel: 'BoundButUnrelated', args: ['role', 'e'] }, body: [atom('Bind', 'role', 'e'), { kind: 'NOT', items: [atom('RelA', 'r', 'e')] }] };
    const program = compiled(bookProgram([UNGUIDED, UNRELATED]));

    it('over closed data: FALSE when the plan is consistent, TRUE with its witness when it is not', () => {
        const clean = evaluate(program, bookBuilt(BOOK), {});
        expect(holds(clean, 'UnguidedTraveller')).toEqual({ value: 'FALSE' });
        expect(answer(clean, 'UnguidedTraveller', ['e.oren', 'e.mira'])).toEqual({ value: 'FALSE' });
        const broken = evaluate(program, bookBuilt({ ...BOOK, relations: [] }), {});
        expect(holds(broken, 'UnguidedTraveller')).toMatchObject({ value: 'TRUE', keys: ['e.oren', 'e.mira'] });
        // The traveller and the setting are bound and start no relation: findings on clean data too.
        expect(keysOf(clean, 'BoundButUnrelated')).toEqual([['realm', 'e.under'], ['traveller', 'e.mira']]);
    });

    it('over closed data under a truncated stratum: UNKNOWN, never FALSE and never a violation', () => {
        // A read of the relations cut at one row keeps the first by key, not the mentor relation.
        const cutInput = bookBuilt({ ...BOOK, relations: [{ key: 'r.a.other', type: 'related_to', a: 'e.mira', b: 'e.under' }, ...BOOK.relations] });
        const cut = evaluate(program, { ...cutInput, relations: { ...cutInput.relations, Rel: { ...cutInput.relations.Rel, cap: 1 } } }, {});
        expect(holds(cut, 'UnguidedTraveller').value).toBe('UNKNOWN');
        expect(cut.heads.find((h) => h.name === 'UnguidedTraveller')!.tuples).toEqual([]);
        // A derived stratum cut by the cap on tuples: the NOT's auxiliary head holds both bound elements, the cap keeps one.
        const twoRelated = bookBuilt({
            ...BOOK,
            relations: [...BOOK.relations, { key: 'r.ward', type: 'related_to', a: 'e.mira', b: 'e.oren' }],
            bindings: BOOK.bindings.filter((x) => x.role !== 'realm'),
        });
        expect(holds(evaluate(program, twoRelated, {}), 'BoundButUnrelated')).toEqual({ value: 'FALSE' });
        const capped = evaluate(program, twoRelated, { caps: { derivedTuples: 1 } });
        expect(holds(capped, 'BoundButUnrelated').value).toBe('UNKNOWN');
        expect(capped.heads.find((h) => h.name === 'BoundButUnrelated')!.tuples).toEqual([]);
    });

    it('over a book read cut short (the caller says so): UNKNOWN, never FALSE', () => {
        const cut = bookBuilt({ ...BOOK, truncated: true });
        for (const r of [...Object.values(cut.relations), ...Object.values(cut.ranks!)]) expect(r.truncated).toBe(true);
        const e = evaluate(program, cut, {});
        expect(holds(e, 'UnguidedTraveller').value).toBe('UNKNOWN');
        expect(answer(e, 'UnguidedTraveller', ['e.oren', 'e.mira']).value).toBe('UNKNOWN');
        expect(e.heads.find((h) => h.name === 'UnguidedTraveller')!.tuples).toEqual([]);
        // Uncut, the same book is FALSE: the flag, not the data, made it UNKNOWN.
        expect(holds(evaluate(program, bookBuilt({ ...BOOK, truncated: false }), {}), 'UnguidedTraveller')).toEqual({ value: 'FALSE' });
        // A book comparison over cut ranks is UNKNOWN too, never FALSE.
        const earlier: Rule = { head: { rel: 'OfferAfterDescent', args: ['a', 'b'] }, body: [atom('Realize', { const: 'offer' }, 'a'), atom('Realize', { const: 'descent' }, 'b'), { kind: 'BEFORE', a: 'b', b: 'a', order: 'STORY' }] };
        const ranks = compiled(bookProgram([earlier]));
        expect(holds(evaluate(ranks, bookBuilt(BOOK), {}), 'OfferAfterDescent')).toEqual({ value: 'FALSE' });
        expect(holds(evaluate(ranks, cut, {}), 'OfferAfterDescent').value).toBe('UNKNOWN');
    });

    it('over extracted data: never FALSE (NOT_FOUND when clean), UNKNOWN where it would be a violation, UNKNOWN under truncation', () => {
        const guideWithoutTie: PatternDef = {
            name: 'GuideWithoutGuidance',
            roles: ['guide', 'ward'],
            steps: [{ key: 'offer', move: 'GUIDE', slots: { guide: 'guide', ward: 'ward' } }],
            constraints: [{ kind: 'NOT', ties: [{ tie: 'GUIDANCE', a: 'guide', b: 'ward' }] }],
        };
        const clean = matchWork([guideWithoutTie], INFERNO_D, { purpose: 'FINDINGS' });
        expect(holds(clean, 'GuideWithoutGuidance')).toEqual({ value: 'NOT_FOUND' });
        const untied = matchWork([guideWithoutTie], { ...INFERNO_D, ties: [] }, { purpose: 'FINDINGS' });
        const head = untied.heads.find((h) => h.name === 'GuideWithoutGuidance')!;
        expect(head.tuples).toEqual([]);
        expect(head.unknown.map((u) => [u.keys, u.reasons.map((r) => r.code)])).toEqual([[['virgil', 'dante'], ['NEGATION_OVER_EXTRACTED']]]);
        expect(holds(untied, 'GuideWithoutGuidance').value).toBe('UNKNOWN');
        // The caller's read of the dissection was cut: every relation truncated.
        expect(holds(matchWork([guideWithoutTie], { ...INFERNO_D, truncated: true }, { purpose: 'FINDINGS' }), 'GuideWithoutGuidance').value).toBe('UNKNOWN');
        // A derived stratum cut: five occurrences are told inside a frame, the cap keeps two.
        const outOfFrame: Rule = { head: { rel: 'ToldInNoFrame', args: ['o'] }, body: [atom('Occ', 'o', 'm'), { kind: 'NOT', items: [atom('Frame', 'f', 't'), { kind: 'INSIDE', item: 'o', frame: 'f' }] }] };
        const capped = runWork([outOfFrame], INFERNO_D, { derivedTuples: 2 });
        expect(capped.heads.find((h) => h.name === 'ToldInNoFrame')!.tuples).toEqual([]);
        expect(answer(capped, 'ToldInNoFrame', ['inf.26.106.ban']).value).toBe('UNKNOWN');
    });
});

// ─── Coverage ───────────────────────────────────────────────────────────────────────────────────────────────────────

describe('an absence and its coverage', () => {
    const withUnit = (d: WorkDissection, unit: string, state: 'CUT' | 'REFUSED' | 'DECLINED'): WorkDissection => {
        const unread = state !== 'CUT';
        const occurrences = unread ? d.occurrences.filter((o) => o.at.unit !== unit) : d.occurrences;
        const kept = new Set(occurrences.map((o) => o.key));
        return {
            ...d,
            units: d.units.map((u) => (u.key === unit ? { ...u, state } : u)),
            occurrences,
            ties: d.ties.filter((t) => t.at === undefined || kept.has(t.at)),
            storyOrder: d.storyOrder.filter((s) => kept.has(s.before) && kept.has(s.after)),
        };
    };

    it('over complete extracted coverage an absence reads NOT_FOUND: the Inferno, every canto read', () => {
        // The fixture's READ marks are the tests' premise, not a dissection of the cantica (its comment): so NOT_FOUND is
        // asked only of a move the vocabulary itself does not place in the Inferno. Calling the dead up is the Odyssey's.
        expect(moveByCode('CALL_UP_THE_DEAD').provenance.filter((p) => p.work === 'COMMEDIA' && p.cantica === 'INFERNO')).toEqual([]);
        expect(holds(matchWork([CONSULTATION], INFERNO_D), 'ConsultationAtTheThreshold')).toEqual({ value: 'NOT_FOUND' });
        expect(matchWork([CONSULTATION], INFERNO_D).inputs.find((i) => i.name === 'Occ')).toMatchObject({ coverage: 'COMPLETE', uncoveredUnits: [] });
    });

    it('a catalogue work is held to its own units: a dissection that names only what it read is refused, never complete', () => {
        // The honest mistake: the population taken from what was read. Over the Odyssey's five read books that would
        // make the escort's absence NOT_FOUND over a work four-fifths unread; the shape refuses the list instead.
        const readOnly: WorkDissection = { ...ODYSSEY_D, workUnits: ['od.11'], units: [{ key: 'od.11', state: 'READ' }], occurrences: ODYSSEY_D.occurrences.filter((o) => o.at.unit === 'od.11'), ties: [], frames: [] };
        expect(workProblems(readOnly)).toEqual([{ code: 'WORK_UNITS_MISMATCH', path: 'workUnits' }]);
        // Every unit the work has, read or not, is accepted, and the same absence is then UNKNOWN, naming what was not read.
        const whole: WorkDissection = { ...readOnly, workUnits: ODYSSEY_D.workUnits };
        expect(workProblems(whole)).toEqual([]);
        expect(holds(matchWork([ESCORT], whole), 'EscortOfTheDead').value).toBe('UNKNOWN');
        // One cantica is a work, and so is the whole poem in its order; a list that is not the named work's is not.
        const cantos = (prefix: string, n: number) => Array.from({ length: n }, (_, i) => `${prefix}.${i + 1}`);
        const empty = (work: DissectedWork, workUnits: readonly string[]): WorkDissection => ({ work, workUnits, units: [], entities: [], occurrences: [], ties: [], frames: [], storyOrder: [] });
        expect(workProblems(empty({ catalogue: 'PURGATORIO' }, cantos('purg', 33)))).toEqual([]);
        expect(workProblems(empty({ catalogue: 'COMMEDIA' }, [...cantos('inf', 34), ...cantos('purg', 33), ...cantos('par', 33)]))).toEqual([]);
        expect(workProblems(empty({ catalogue: 'COMMEDIA' }, [...cantos('inf', 34), ...cantos('par', 33)]))).toEqual([{ code: 'WORK_UNITS_MISMATCH', path: 'workUnits' }]);
        expect(workProblems(empty({ catalogue: 'COMMEDIA' }, [...cantos('purg', 33), ...cantos('inf', 34), ...cantos('par', 33)]))).toEqual([{ code: 'WORK_UNITS_MISMATCH', path: 'workUnits' }]);
        expect(workProblems(empty({ catalogue: 'INFERNO' }, cantos('purg', 33)))).toEqual([{ code: 'WORK_UNITS_MISMATCH', path: 'workUnits' }]);
        expect(workProblems(empty({ catalogue: 'PURGATORIO' }, [...cantos('inf', 34), ...cantos('purg', 33), ...cantos('par', 33)]))).toEqual([{ code: 'WORK_UNITS_MISMATCH', path: 'workUnits' }]);
        // An author's own work (8.1, 8.5) is the caller's to vouch for: the shape cannot know its units, so the caller
        // passes the work's stored unit list, never the units it read.
        expect(workProblems(empty({ own: true }, ['ch.1', 'ch.2']))).toEqual([]);
    });

    it('which work it is is stated, not read off the keys: a catalogue dissection keyed any other way is refused, and an author\'s may be keyed any way', () => {
        // The Odyssey fixture as it would be keyed by a catalogue cut into files named for their books, or in another
        // case, listing only the five books read as the work: with every place moved to the same keys the dissection is
        // consistent with itself, so only its stated work can refuse it. Unrefused, the escort's absence would read
        // NOT_FOUND over a poem four-fifths unread.
        const rekeyed = (rename: (unit: string) => string, work: DissectedWork): WorkDissection => ({
            ...ODYSSEY_D,
            work,
            workUnits: ODYSSEY_D.units.map((u) => rename(u.key)),
            units: ODYSSEY_D.units.map((u) => ({ ...u, key: rename(u.key) })),
            occurrences: ODYSSEY_D.occurrences.map((o) => ({ ...o, at: { ...o.at, unit: rename(o.at.unit) } })),
            frames: ODYSSEY_D.frames.map((f) => ({ ...f, opens: { ...f.opens, unit: rename(f.opens.unit) }, closes: { ...f.closes, unit: rename(f.closes.unit) } })),
        });
        const renames: [string, (unit: string) => string][] = [
            ['in title case', (u) => u.replace(/^od\./, 'Od.')],
            ['in upper case', (u) => u.replace(/^od\./, 'OD.')],
            ['by book number', (u) => u.replace(/^od\./, 'book.')],
            ['by the files of a cut catalogue', (u) => u.replace(/^od\.(\d+)$/, 'odyssey-$1')],
            ['in the scheme itself', (u) => u],
        ];
        for (const [how, rename] of renames) {
            expect([how, workProblems(rekeyed(rename, { catalogue: 'ODYSSEY' }))]).toEqual([how, [{ code: 'WORK_UNITS_MISMATCH', path: 'workUnits' }]]);
        }
        // Stated as an author's own, the same lists are the caller's to vouch for, under any key, the catalogue's
        // prefixes included: a three-part book may be keyed par.1 to par.3.
        for (const [how, rename] of renames) expect([how, workProblems(rekeyed(rename, { own: true }))]).toEqual([how, []]);
        const threeParts: WorkDissection = { work: { own: true }, workUnits: ['par.1', 'par.2', 'par.3'], units: [{ key: 'par.1', state: 'READ' }], entities: [], occurrences: [], ties: [], frames: [], storyOrder: [] };
        expect(workProblems(threeParts)).toEqual([]);
        // The catalogue's units are the keys passagePlaces places a cited passage in, for every work it names.
        expect(catalogueWorkUnits('ODYSSEY')).toEqual(BUTLER_BOOK_PARAGRAPHS.map((_, i) => `od.${i + 1}`));
        expect(catalogueWorkUnits('INFERNO')).toEqual(INFERNO_CANTO_LINES.map((_, i) => `inf.${i + 1}`));
        expect(catalogueWorkUnits('COMMEDIA')).toEqual([...catalogueWorkUnits('INFERNO'), ...catalogueWorkUnits('PURGATORIO'), ...catalogueWorkUnits('PARADISO')]);
        const lastOf: Record<(typeof CATALOGUE_WORKS)[number], Passage> = {
            ODYSSEY: { work: 'ODYSSEY', book: 24, paragraphs: [45, 45] },
            INFERNO: { work: 'COMMEDIA', cantica: 'INFERNO', canto: 34, lines: [139, 139] },
            PURGATORIO: { work: 'COMMEDIA', cantica: 'PURGATORIO', canto: 33, lines: [145, 145] },
            PARADISO: { work: 'COMMEDIA', cantica: 'PARADISO', canto: 33, lines: [145, 145] },
            COMMEDIA: { work: 'COMMEDIA', cantica: 'PARADISO', canto: 33, lines: [145, 145] },
        };
        for (const work of CATALOGUE_WORKS) expect([work, catalogueWorkUnits(work).at(-1)]).toEqual([work, unitOf(lastOf[work])]);
    });

    it('a dissection that states no work the shape knows is refused, by name', () => {
        const stating = (work: unknown): WorkDissection => ({ ...INFERNO_D, work: work as DissectedWork });
        for (const work of [undefined, null, 'INFERNO', { catalogue: 'ILIAD' }, { catalogue: 'inferno' }, { own: false }, { own: 'true' }, { catalogue: 'INFERNO', own: true }, {}, ['INFERNO']]) {
            expect([JSON.stringify(work), workProblems(stating(work))]).toEqual([JSON.stringify(work), [{ code: 'UNKNOWN_WORK', path: 'work' }]]);
        }
    });

    it('over partial coverage the same absence reads UNKNOWN, naming the uncovered unit, and what was found stays TRUE', () => {
        const cut = matchWork([DESCENT_WITH_A_GUIDE, CONSULTATION], withUnit(INFERNO_D, 'inf.26', 'CUT'));
        const verdict = holds(cut, 'ConsultationAtTheThreshold');
        expect(verdict.value).toBe('UNKNOWN');
        if (verdict.value === 'UNKNOWN') {
            expect(verdict.reasons.length).toBeGreaterThan(0);
            expect(new Set(verdict.reasons.map((r) => r.code))).toEqual(new Set(['UNCOVERED_UNIT']));
        }
        expect(cut.inputs.find((i) => i.name === 'Occ')).toMatchObject({ coverage: 'INCOMPLETE', uncoveredUnits: ['inf.26'] });
        expect(holds(cut, 'DescentWithAGuide')).toMatchObject({ value: 'TRUE', keys: ['dante', 'virgil', 'hell'] });
    });

    it('a dissection that leaves a unit of the work off its list reads that unit as not read: never complete, never NOT_FOUND', () => {
        // The honest mistake: the unread canto is dropped from `units` rather than listed CUT, REFUSED or DECLINED.
        const dropped: WorkDissection = { ...INFERNO_D, units: INFERNO_D.units.filter((u) => u.key !== 'inf.20') };
        expect(workProblems(dropped)).toEqual([]);
        const e = matchWork([CONSULTATION], dropped);
        expect(holds(e, 'ConsultationAtTheThreshold').value).toBe('UNKNOWN');
        expect(e.inputs.find((i) => i.name === 'Occ')).toMatchObject({ coverage: 'INCOMPLETE', uncoveredUnits: ['inf.20'] });
        // The same holds of every relation built from it, ranks included.
        const input = built(dropped);
        for (const r of [...Object.values(input.relations), ...Object.values(input.ranks!)]) expect(r.coverage!.units.find((u) => u.key === 'inf.20')).toEqual({ key: 'inf.20', state: 'CUT' });
        // A unit the work does not have is refused, never quietly added to the coverage.
        expect(workProblems({ ...INFERNO_D, units: [...INFERNO_D.units, { key: 'inf.35', state: 'READ' }] })).toEqual([{ code: 'UNIT_NOT_IN_WORK', path: `units[${INFERNO_D.units.length}].key` }]);
    });

    it('the telling order is the work\'s, whatever order the read units are listed in', () => {
        const shuffled: WorkDissection = { ...INFERNO_D, units: [...INFERNO_D.units].reverse() };
        expect(built(shuffled).ranks).toEqual(built(INFERNO_D).ranks);
        expect(holds(matchWork([DESCENT_WITH_A_GUIDE], shuffled), 'DescentWithAGuide')).toMatchObject({ value: 'TRUE', keys: ['dante', 'virgil', 'hell'] });
    });

    it('a unit refused or declined yields nothing, and the absence it leaves is UNKNOWN, never NOT_FOUND', () => {
        expect(holds(matchWork([ESCORT], INFERNO_D), 'EscortOfTheDead')).toMatchObject({ value: 'TRUE', keys: ['charon', 'the_damned'] });
        expect(holds(matchWork([ESCORT], withUnit(INFERNO_D, 'inf.3', 'REFUSED')), 'EscortOfTheDead')).toMatchObject({ value: 'UNKNOWN' });
        expect(holds(matchWork([DESCENT_WITH_A_GUIDE], withUnit(INFERNO_D, 'inf.4', 'DECLINED')), 'DescentWithAGuide')).toMatchObject({ value: 'UNKNOWN' });
    });

    it('an empty dissection answers EMPTY_POPULATION, never "nothing holds"', () => {
        const empty: WorkDissection = { work: { own: true }, workUnits: [], units: [], entities: [], occurrences: [], ties: [], frames: [], storyOrder: [] };
        expect(holds(matchWork([DESCENT_WITH_A_GUIDE], empty), 'DescentWithAGuide')).toEqual({ value: 'EMPTY_POPULATION' });
    });
});

// ─── Refusals ───────────────────────────────────────────────────────────────────────────────────────────────────────

describe('the shapes refuse by named code', () => {
    const occ = (key: string) => INFERNO_D.occurrences.findIndex((o) => o.key === key);
    const editOcc = (key: string, edit: (o: WorkDissection['occurrences'][number]) => WorkDissection['occurrences'][number]): WorkDissection => ({
        ...INFERNO_D,
        occurrences: INFERNO_D.occurrences.map((o) => (o.key === key ? edit(o) : o)),
    });
    const editFrame = (key: string, edit: (f: WorkDissection['frames'][number]) => WorkDissection['frames'][number]): WorkDissection => ({
        ...INFERNO_D,
        frames: INFERNO_D.frames.map((f) => (f.key === key ? edit(f) : f)),
    });
    const guide = occ('inf.1.112.guide');
    const tie0 = INFERNO_D.ties[0];

    const cases: [string, WorkDissection, ShapeProblem[]][] = [
        ['an unknown move', editOcc('inf.1.112.guide', (o) => ({ ...o, move: 'DESCEND' })), [{ code: 'UNKNOWN_MOVE', path: `occurrences[${guide}].move` }]],
        ['an unknown slot', editOcc('inf.1.112.guide', (o) => ({ ...o, args: { ...o.args, companion: 'charon' } })), [{ code: 'UNKNOWN_SLOT', path: `occurrences[${guide}].args.companion` }]],
        ['a required slot left out', editOcc('inf.1.112.guide', (o) => ({ ...o, args: { guide: 'virgil' } })), [{ code: 'SLOT_REQUIRED', path: `occurrences[${guide}].args.ward` }]],
        ['a kind the slot does not accept', editOcc('inf.1.112.guide', (o) => ({ ...o, args: { ...o.args, ward: 'the_damned' } })), [{ code: 'KIND_NOT_ACCEPTED', path: `occurrences[${guide}].args.ward` }]],
        ['an entity the dissection does not name', editOcc('inf.1.112.guide', (o) => ({ ...o, args: { ...o.args, ward: 'beatrice' } })), [{ code: 'UNKNOWN_ENTITY', path: `occurrences[${guide}].args.ward` }]],
        ['a unit the work does not have', editOcc('inf.1.112.guide', (o) => ({ ...o, at: { unit: 'inf.35', offset: 1 } })), [{ code: 'UNKNOWN_UNIT', path: `occurrences[${guide}].at.unit` }]],
        [
            'a position in a unit of the work the dissection does not list',
            { ...INFERNO_D, units: INFERNO_D.units.filter((u) => u.key !== 'inf.4') },
            [{ code: 'POSITION_IN_UNREAD_UNIT', path: `occurrences[${occ('inf.4.13.descend')}].at.unit` }],
        ],
        ['a read unit that is not one of the work', { ...INFERNO_D, units: [...INFERNO_D.units, { key: 'purg.1', state: 'READ' }] }, [{ code: 'UNIT_NOT_IN_WORK', path: `units[${INFERNO_D.units.length}].key` }]],
        ['a unit of the work named twice', { ...INFERNO_D, workUnits: [...INFERNO_D.workUnits, 'inf.1'] }, [{ code: 'DUPLICATE_KEY', path: `workUnits[${INFERNO_D.workUnits.length}]` }]],
        ['a unit of the work that is not a stable key', { ...INFERNO_D, workUnits: [...INFERNO_D.workUnits, 'canto 35'] }, [{ code: 'BAD_KEY', path: `workUnits[${INFERNO_D.workUnits.length}]` }]],
        // A catalogue work's units are known, so its dissection cannot make itself complete by naming only what it read.
        ['a catalogue work that names only the books it read as the work', { ...ODYSSEY_D, workUnits: ODYSSEY_D.units.map((u) => u.key) }, [{ code: 'WORK_UNITS_MISMATCH', path: 'workUnits' }]],
        ['the Odyssey short of a book', { ...ODYSSEY_D, workUnits: ODYSSEY_D.workUnits.slice(1) }, [{ code: 'WORK_UNITS_MISMATCH', path: 'workUnits' }]],
        ['a canto past the end of the Inferno', { ...INFERNO_D, workUnits: [...INFERNO_D.workUnits, 'inf.35'] }, [{ code: 'WORK_UNITS_MISMATCH', path: 'workUnits' }]],
        ['the Inferno out of its order', { ...INFERNO_D, workUnits: [...INFERNO_D.workUnits].reverse() }, [{ code: 'WORK_UNITS_MISMATCH', path: 'workUnits' }]],
        ['two works named as one', { ...INFERNO_D, workUnits: [...INFERNO_D.workUnits, ...ODYSSEY_D.workUnits] }, [{ code: 'WORK_UNITS_MISMATCH', path: 'workUnits' }]],
        ['a catalogue unit beside a unit of another scheme', { ...INFERNO_D, workUnits: [...INFERNO_D.workUnits, 'prologue'] }, [{ code: 'WORK_UNITS_MISMATCH', path: 'workUnits' }]],
        ['a negative offset', editOcc('inf.1.112.guide', (o) => ({ ...o, at: { unit: 'inf.1', offset: -1 } })), [{ code: 'BAD_OFFSET', path: `occurrences[${guide}].at.offset` }]],
        ['a key that is not a stable key', editOcc('inf.1.112.guide', (o) => ({ ...o, key: 'the guide' })), [{ code: 'BAD_KEY', path: `occurrences[${guide}].key` }]],
        ['a key given twice', { ...INFERNO_D, occurrences: [...INFERNO_D.occurrences, INFERNO_D.occurrences[0]] }, [{ code: 'DUPLICATE_KEY', path: `occurrences[${INFERNO_D.occurrences.length}].key` }]],
        ['an entity of a kind that is no role kind', { ...INFERNO_D, entities: [...INFERNO_D.entities, { key: 'gate', kind: 'PLACE' }] }, [{ code: 'UNKNOWN_KIND', path: `entities[${INFERNO_D.entities.length}].kind` }]],
        ['a unit state that is none', { ...INFERNO_D, units: INFERNO_D.units.map((u, i) => (i === 0 ? { ...u, state: 'SKIMMED' } : u)) }, [{ code: 'BAD_UNIT_STATE', path: 'units[0].state' }]],
        ['a position in a refused unit', { ...INFERNO_D, units: INFERNO_D.units.map((u) => (u.key === 'inf.4' ? { ...u, state: 'REFUSED' } : u)) }, [{ code: 'POSITION_IN_UNREAD_UNIT', path: `occurrences[${occ('inf.4.13.descend')}].at.unit` }]],
        ['an unknown tie', { ...INFERNO_D, ties: [{ ...tie0, tie: 'FRIENDSHIP' }] }, [{ code: 'UNKNOWN_TIE', path: 'ties[0].tie' }]],
        ['a tie end of the wrong kind', { ...INFERNO_D, ties: [{ ...tie0, a: 'hell' }] }, [{ code: 'TIE_END_KIND', path: 'ties[0].a' }]],
        ['a tie from an entity to itself', { ...INFERNO_D, ties: [{ ...tie0, b: 'virgil' }] }, [{ code: 'TIE_SELF', path: 'ties[0].b' }]],
        ['a tie stated at no occurrence', { ...INFERNO_D, ties: [{ ...tie0, at: 'inf.2.140.depart' }] }, [{ code: 'UNKNOWN_OCCURRENCE', path: 'ties[0].at' }]],
        ['a frame closing before it opens', editFrame('inf.5.121.francesca', (f) => ({ ...f, closes: { unit: 'inf.5', offset: 100 } })), [{ code: 'FRAME_SPAN_INVERTED', path: 'frames[0].closes' }]],
        ['frames that cross', editFrame('inf.26.79.request', (f) => ({ ...f, closes: { unit: 'inf.26', offset: 120 } })), [{ code: 'FRAMES_CROSS', path: 'frames[2]' }]],
        ['a frame told by a place', editFrame('inf.5.121.francesca', (f) => ({ ...f, teller: 'hell' })), [{ code: 'FRAME_TELLER_KIND', path: 'frames[0].teller' }]],
        ['a frame heard by a place', editFrame('inf.5.121.francesca', (f) => ({ ...f, listeners: ['dante', 'hell'] })), [{ code: 'FRAME_LISTENER_KIND', path: 'frames[0].listeners[1]' }]],
        ['a frame heard by an entity the dissection does not name', editFrame('inf.5.121.francesca', (f) => ({ ...f, listeners: ['paolo'] })), [{ code: 'UNKNOWN_ENTITY', path: 'frames[0].listeners[0]' }]],
        ['a listener named twice', editFrame('inf.5.121.francesca', (f) => ({ ...f, listeners: ['dante', 'dante'] })), [{ code: 'DUPLICATE_LISTENER', path: 'frames[0].listeners[1]' }]],
        ['a story order of an occurrence before itself', { ...INFERNO_D, storyOrder: [{ before: 'inf.5.121.tell', after: 'inf.5.121.tell' }] }, [{ code: 'STORY_ORDER_SELF', path: 'storyOrder[0].after' }]],
        ['a story order cited twice', { ...INFERNO_D, storyOrder: [...INFERNO_D.storyOrder, ...INFERNO_D.storyOrder] }, [{ code: 'STORY_ORDER_REPEATED', path: 'storyOrder[1]' }]],
        ['a story order that contradicts itself', { ...INFERNO_D, storyOrder: [...INFERNO_D.storyOrder, { before: 'inf.5.121.tell', after: 'inf.5.127.yield' }] }, [{ code: 'STORY_ORDER_CYCLE', path: 'storyOrder' }]],
        ['a story order naming no occurrence', { ...INFERNO_D, storyOrder: [{ before: 'inf.5.121.tell', after: 'inf.5.128.kiss' }] }, [{ code: 'UNKNOWN_OCCURRENCE', path: 'storyOrder[0].after' }]],
    ];

    it.each(cases)('a dissection with %s', (_name, d, problems) => {
        expect(workProblems(d)).toEqual(problems);
        expect(workInput(d)).toEqual({ ok: false, problems });
    });

    it('the clean fixtures have no problem, and every problem is answered at once, sorted by path', () => {
        expect(workProblems(INFERNO_D)).toEqual([]);
        expect(workProblems(ODYSSEY_D)).toEqual([]);
        const two = editOcc('inf.1.112.guide', (o) => ({ ...o, move: 'DESCEND', at: { unit: 'inf.35', offset: 1 } }));
        expect(workProblems(two)).toEqual([
            { code: 'UNKNOWN_UNIT', path: `occurrences[${guide}].at.unit` },
            { code: 'UNKNOWN_MOVE', path: `occurrences[${guide}].move` },
        ]);
    });

    const pattern = (over: Partial<PatternDef>): PatternDef => ({ ...DESCENT_WITH_A_GUIDE, ...over });
    const patternCases: [string, PatternDef, PatternPurpose, { code: string; path: string }[]][] = [
        ['a negation in a pattern', pattern({ constraints: [{ kind: 'NOT', steps: [{ move: 'RETURN', slots: { traveller: 'traveller' } }] }] }), 'MATCH', [{ code: 'NEGATION_ONLY_IN_FINDINGS', path: 'constraints[0]' }]],
        [
            'a NOT_BETWEEN in story order over a work',
            pattern({ constraints: [{ kind: 'NOT_BETWEEN', start: 'offer', end: 'descent', order: 'STORY', step: { move: 'RETURN', slots: {} } }] }),
            'FINDINGS',
            [{ code: 'BETWEEN_NEEDS_TELLING', path: 'constraints[0].order' }],
        ],
        ['an empty NOT', pattern({ constraints: [{ kind: 'NOT' }] }), 'FINDINGS', [{ code: 'EMPTY_NOT', path: 'constraints[0]' }]],
        ['a role no step, tie or frame binds', pattern({ roles: ['traveller', 'guide', 'realm', 'judge'] }), 'MATCH', [{ code: 'ROLE_UNBOUND', path: 'roles[3]' }]],
        [
            'a role no kind can play',
            pattern({ steps: [...DESCENT_WITH_A_GUIDE.steps, { key: 'arrival', move: 'RETURN', slots: { traveller: 'realm', home: 'realm' } }] }),
            'MATCH',
            [{ code: 'ROLE_KINDS_DISJOINT', path: 'roles[2]' }],
        ],
        ['a head past the arity bound', pattern({ roles: ['traveller', 'guide', 'realm', 'a', 'b'] }), 'MATCH', [{ code: 'HEAD_TOO_WIDE', path: 'roles' }, { code: 'ROLE_UNBOUND', path: 'roles[3]' }, { code: 'ROLE_UNBOUND', path: 'roles[4]' }]],
        [
            'an unknown move',
            pattern({ steps: [{ key: 'offer', move: 'DESCEND', slots: {} }] }),
            'MATCH',
            [{ code: 'UNKNOWN_STEP', path: 'constraints[0].b' }, { code: 'ROLE_UNBOUND', path: 'roles[0]' }, { code: 'ROLE_UNBOUND', path: 'roles[1]' }, { code: 'ROLE_UNBOUND', path: 'roles[2]' }, { code: 'UNKNOWN_MOVE', path: 'steps[0].move' }],
        ],
        ['an unknown slot', pattern({ steps: [DESCENT_WITH_A_GUIDE.steps[0], { ...DESCENT_WITH_A_GUIDE.steps[1], slots: { ...DESCENT_WITH_A_GUIDE.steps[1].slots, lantern: 'guide' } }] }), 'MATCH', [{ code: 'UNKNOWN_SLOT', path: 'steps[1].slots.lantern' }]],
        ['a constraint naming no step', pattern({ constraints: [{ kind: 'BEFORE', a: 'offer', b: 'arrival', order: 'TELLING' }] }), 'MATCH', [{ code: 'UNKNOWN_STEP', path: 'constraints[0].b' }]],
        ['an order of a step against itself', pattern({ constraints: [{ kind: 'AFTER', a: 'offer', b: 'offer', order: 'TELLING' }] }), 'MATCH', [{ code: 'SAME_STEP', path: 'constraints[0].b' }]],
        ['a role not declared', pattern({ constraints: [{ kind: 'DISTINCT', a: 'traveller', b: 'judge' }] }), 'MATCH', [{ code: 'UNDECLARED_ROLE', path: 'constraints[0].b' }]],
        ['a frame not named', pattern({ constraints: [{ kind: 'INSIDE', item: 'offer', frame: 'tale' }] }), 'MATCH', [{ code: 'UNKNOWN_FRAME', path: 'constraints[0].frame' }]],
        ['a step and a frame of one name', pattern({ frames: [{ key: 'offer', teller: 'guide' }] }), 'MATCH', [{ code: 'DUPLICATE_NAME', path: 'frames[0].key' }]],
        ['a tie from a role to itself', pattern({ ties: [{ tie: 'GUIDANCE', a: 'guide', b: 'guide' }] }), 'MATCH', [{ code: 'TIE_SELF', path: 'ties[0].b' }]],
        ['a head named for an input', pattern({ name: 'Occ' }), 'MATCH', [{ code: 'PATTERN_NAME', path: 'name' }]],
        ['no steps', pattern({ steps: [], constraints: [] }), 'MATCH', [{ code: 'ROLE_UNBOUND', path: 'roles[0]' }, { code: 'ROLE_UNBOUND', path: 'roles[1]' }, { code: 'ROLE_UNBOUND', path: 'roles[2]' }, { code: 'NO_STEPS', path: 'steps' }]],
        ['a role name that is not a lower-snake name', pattern({ roles: ['traveller', 'guide', 'Realm'], steps: [DESCENT_WITH_A_GUIDE.steps[0], { ...DESCENT_WITH_A_GUIDE.steps[1], slots: { traveller: 'traveller', realm: 'Realm', guide: 'guide' } }] }), 'MATCH', [{ code: 'BAD_NAME', path: 'roles[2]' }]],
        ['a role named twice', pattern({ roles: ['traveller', 'guide', 'realm', 'guide'] }), 'MATCH', [{ code: 'DUPLICATE_NAME', path: 'roles[3]' }]],
        ['a step name that is not a lower-snake name', pattern({ steps: [{ ...DESCENT_WITH_A_GUIDE.steps[0], key: 'Offer' }, DESCENT_WITH_A_GUIDE.steps[1]], constraints: [] }), 'MATCH', [{ code: 'BAD_NAME', path: 'steps[0].key' }]],
        [
            'no roles',
            { name: 'NoRoles', roles: [], steps: [{ key: 'offer', move: 'GUIDE', slots: {} }] },
            'MATCH',
            [{ code: 'NO_ROLES', path: 'roles' }],
        ],
        ['an unknown tie', pattern({ ties: [{ tie: 'FRIENDSHIP', a: 'guide', b: 'traveller' }] }), 'MATCH', [{ code: 'UNKNOWN_TIE', path: 'ties[0].tie' }]],
        ['an unknown tie inside a NOT', pattern({ constraints: [{ kind: 'NOT', ties: [{ tie: 'FRIENDSHIP', a: 'guide', b: 'traveller' }] }] }), 'FINDINGS', [{ code: 'UNKNOWN_TIE', path: 'constraints[0].ties[0].tie' }]],
        ['a DISTINCT of a role and itself', pattern({ constraints: [{ kind: 'DISTINCT', a: 'guide', b: 'guide' }] }), 'MATCH', [{ code: 'SAME_ROLE', path: 'constraints[0].b' }]],
        ['a SAME of a role and itself', pattern({ constraints: [{ kind: 'SAME', a: 'realm', b: 'realm' }] }), 'MATCH', [{ code: 'SAME_ROLE', path: 'constraints[0].b' }]],
    ];

    it.each(patternCases)('a pattern with %s', (_name, def, purpose, problems) => {
        expect(patternRule(def, purpose)).toEqual({ ok: false, problems });
    });

    it('a FINDINGS query may negate, and its NOT_BETWEEN reads the telling order', () => {
        const noTaleBetween: PatternDef = pattern({
            name: 'DescentWithNoTaleBetween',
            constraints: [...DESCENT_WITH_A_GUIDE.constraints!, { kind: 'NOT_BETWEEN', start: 'offer', end: 'descent', order: 'TELLING', step: { move: 'TELL_ONE_OWN_STORY', slots: {} } }],
        });
        expect(() => patternRule(noTaleBetween, 'MATCH')).not.toThrow();
        expect(patternRule(noTaleBetween, 'MATCH').ok).toBe(false);
        // Over extracted data a negation never makes a TRUE: the descent with no tale between is UNKNOWN.
        const e = matchWork([noTaleBetween], INFERNO_D, { purpose: 'FINDINGS' });
        expect(holds(e, 'DescentWithNoTaleBetween')).toMatchObject({ value: 'UNKNOWN', keys: ['dante', 'virgil', 'hell'] });
    });

    const bookCases: [string, BookStructure, ShapeProblem[]][] = [
        ['two beats on one rank', { ...BOOK, elements: BOOK.elements.map((e) => (e.key === 'b.descent' ? { ...e, orderRank: 'c' } : e)) }, [{ code: 'RANK_DUPLICATE', path: 'elements[4].orderRank' }]],
        ['a rank that is not a D25 rank', { ...BOOK, elements: BOOK.elements.map((e) => (e.key === 'b.offer' ? { ...e, orderRank: 'C0' } : e)) }, [{ code: 'BAD_RANK', path: 'elements[3].orderRank' }]],
        ['a rank on a kind with no story order', { ...BOOK, elements: BOOK.elements.map((e) => (e.key === 'e.mira' ? { ...e, orderRank: 'c' } : e)) }, [{ code: 'RANK_ON_UNORDERED_KIND', path: 'elements[0].orderRank' }]],
        ['a step realized by a character', { ...BOOK, realized: [{ step: 'offer', beat: 'e.mira' }] }, [{ code: 'NOT_A_BEAT', path: 'realized[0].beat' }]],
        ['a role bound twice', { ...BOOK, bindings: [...BOOK.bindings, { role: 'guide', element: 'e.mira' }] }, [{ code: 'DUPLICATE_KEY', path: 'bindings[3].key' }]],
        ['a binding to no element', { ...BOOK, bindings: [{ role: 'guide', element: 'e.nobody' }] }, [{ code: 'UNKNOWN_ELEMENT', path: 'bindings[0].element' }]],
        ['a beat linked to no scene', { ...BOOK, beatScenes: [{ beat: 'b.offer', scene: 's.9' }] }, [{ code: 'UNKNOWN_SCENE', path: 'beatScenes[0].scene' }]],
        ['two scenes in one place', { ...BOOK, scenes: [BOOK.scenes[0], { ...BOOK.scenes[1], place: ['i', 'i', 'i'] }] }, [{ code: 'PLACE_DUPLICATE', path: 'scenes[1].place' }]],
        ['a relation type that is no identifier', { ...BOOK, relations: [{ ...BOOK.relations[0], type: 'Mentor Of' }] }, [{ code: 'BAD_RELATION_TYPE', path: 'relations[0].type' }]],
        ['a kind that is no bible kind', { ...BOOK, elements: [...BOOK.elements, { key: 'e.x', kind: 'HERO' }] }, [{ code: 'UNKNOWN_KIND', path: 'elements[5].kind' }]],
        ['a beat linked to one scene twice', { ...BOOK, beatScenes: [...BOOK.beatScenes, BOOK.beatScenes[0]] }, [{ code: 'LINK_REPEATED', path: 'beatScenes[2]' }]],
        ['a scene linked to a character, as if a beat', { ...BOOK, beatScenes: [...BOOK.beatScenes, { beat: 'e.mira', scene: 's.1' }] }, [{ code: 'NOT_A_BEAT', path: 'beatScenes[2].beat' }]],
        ['a scene linked to no element', { ...BOOK, beatScenes: [...BOOK.beatScenes, { beat: 'b.nowhere', scene: 's.1' }] }, [{ code: 'UNKNOWN_ELEMENT', path: 'beatScenes[2].beat' }]],
        ['a scene placed four levels deep', { ...BOOK, scenes: [BOOK.scenes[0], { ...BOOK.scenes[1], place: ['i', 'r', 'i', 'i'] }] }, [{ code: 'BAD_PLACE', path: 'scenes[1].place' }]],
        ['a scene placed by something that is not a rank', { ...BOOK, scenes: [BOOK.scenes[0], { ...BOOK.scenes[1], place: ['i', 'R0', 'i'] }] }, [{ code: 'BAD_PLACE', path: 'scenes[1].place' }]],
        ['a scene with no place', { ...BOOK, scenes: [BOOK.scenes[0], { ...BOOK.scenes[1], place: [] }] }, [{ code: 'BAD_PLACE', path: 'scenes[1].place' }]],
    ];

    it.each(bookCases)('a book with %s', (_name, b, problems) => {
        expect(bookProblems(b)).toEqual(problems);
    });
});

// ─── The book shape's ranks ─────────────────────────────────────────────────────────────────────────────────────────

describe("the book shape's ranks", () => {
    const beat = (key: string, orderRank: string | null) => ({ key, kind: 'PLOT_BEAT', orderRank });
    const book: BookStructure = {
        elements: [beat('b1', 'm'), beat('b2', 'c'), beat('b3', 'z5'), beat('b4', null), beat('b5', 'c5'), { key: 'ev', kind: 'TIMELINE_EVENT', orderRank: 'a' }],
        relations: [],
        scenes: [
            { key: 's4', place: ['r', 'a', 'a'] },
            { key: 's2', place: ['i', 'i', 'r'] },
            { key: 's3', place: ['i', 'r', 'a'] },
            { key: 's1', place: ['i', 'i', 'i'] },
        ],
        beatScenes: [
            { beat: 'b1', scene: 's3' },
            { beat: 'b1', scene: 's2' },
            { beat: 'b2', scene: 's4' },
            { beat: 'b3', scene: 's2' },
            { beat: 'b5', scene: 's1' },
        ],
        bindings: [],
        realized: [],
    };

    it('BeatRank: placed beats only, their D25 ranks sorted with compareRanks into 0..N−1; a timeline event is not a beat', () => {
        expect(bookBuilt(book).ranks!.BeatRank.entries).toEqual([
            { key: 'b2', rank: 0 },
            { key: 'b5', rank: 1 },
            { key: 'b1', rank: 2 },
            { key: 'b3', rank: 3 },
        ]);
    });

    it("SceneRank: each beat's first linked scene in manuscript order (part, chapter, scene), densely ranked", () => {
        expect(bookBuilt(book).ranks!.SceneRank.entries).toEqual([
            { key: 'b1', rank: 1 },
            { key: 'b2', rank: 2 },
            { key: 'b3', rank: 1 },
            { key: 'b5', rank: 0 },
        ]);
    });

    it('every book relation is CLOSED, and an unplaced beat is UNRANKED in a story comparison', () => {
        const rule: Rule = { head: { rel: 'Earlier', args: ['a', 'b'] }, body: [atom('Elem', 'a', { const: 'PLOT_BEAT' }), atom('Elem', 'b', { const: 'PLOT_BEAT' }), { kind: 'BEFORE', a: 'a', b: 'b', order: 'STORY' }] };
        const p = bookProgram([rule]);
        expect(p.inputs).toEqual([{ name: 'Elem', columns: ['element', 'bibleKind'], kind: 'CLOSED' }]);
        const e = evaluate(compiled(p), bookBuilt(book), {});
        expect(answer(e, 'Earlier', ['b2', 'b1']).value).toBe('TRUE');
        expect(answer(e, 'Earlier', ['b1', 'b2'])).toEqual({ value: 'FALSE' });
        expect(answer(e, 'Earlier', ['b4', 'b1'])).toMatchObject({ value: 'UNKNOWN', reasons: [{ code: 'UNRANKED', relation: 'BeatRank' }] });
    });
});

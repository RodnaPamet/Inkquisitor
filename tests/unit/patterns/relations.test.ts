/**
 * The reviewed tables (Phase 8.0, D62): the population is exactly the specification's list and the directory holds
 * exactly its built tables (git's file list, so a stray table fails); every code, kind, beat function, relation type
 * and field name a table names is held to the vocabulary and to the bible templates, read through the template
 * registry; every role-kinds row is shown by examples the works give, each a part only the stand-in lets its kind play
 * (the rows first written named parts that already took the kind, and are refused here as planted copies), each at a
 * place within its canto's lines or its book's Butler paragraphs, and every passage its reason cites is one of them or
 * one their moves were written from, written as `passageLocator` writes it (a citation in any other form, by a
 * cantica's name, in lower case, by an Arabic or lower-case Butler book or a paragraph in words, is refused); each rule
 * the loader enforces refuses a planted broken table by name; each table says whether the owner has reviewed it, a
 * half-filled or non-owner review is refused, and a review is bound to the content it read (an edit after it reads as
 * unreviewed, and a committed stale review fails here); the module's SHA-256 is node's; the stand-in
 * pairs no tie row covers are named; and the vocabulary's structural rules (provenance, a definition, one to four
 * slots, a slot accepting a role kind once, unique slot keys, unique upper-snake codes across moves, ties and
 * constraints) refuse planted broken moves.
 */
import { createHash } from 'node:crypto';
import { builtinModules } from 'node:module';
import * as path from 'node:path';
import { getFieldDef, getTemplate, relationAllowed } from '@/lib/bible/templates';
import { BUILT_IN_RELATION_KEY } from '@/lib/bible/template-schema';
import { THREAD_KINDS } from '@/lib/continuity/vocabulary';
import { LAUNCH_RECORD_OWNER } from '@/lib/launch/owner';
import {
    beatFunctionOf,
    threadKindOf,
    BUILT_TABLE_FILES,
    canonicalJson,
    BUILT_TABLE_NAMES,
    fieldsForRole,
    kindMayFill,
    parseReviewedTables,
    RAW_REVIEWED_TABLES,
    relationForTie,
    REVIEWED_TABLES,
    reviewedTableProblems,
    sha256Hex,
    staleReviews,
    TABLES,
    tableContentHash,
    tableReview,
    tiePairsOnlyByStandIn,
    unreviewedTables,
    VOCABULARY,
    vocabularyProblems,
    type BuiltTableName,
    type ReviewedTables,
    type VocabularyShape,
} from '@/lib/patterns/relations';
import { MOVE_CODES, moveByCode, passageLocator, ROLE_KINDS, TIE_CODES, TIES, type Passage } from '@/lib/patterns/vocabulary';
import { stringsIn, frameworkNamesIn } from '../../helpers/banned-framework-terms';
import { reachFrom } from '../../helpers/client-import-graph';
import { repoRelativeFiles } from '../../helpers/repo-files';

const RELATIONS_DIR = 'src/lib/patterns/relations/';

/** A deep copy of the committed raw tables, to plant a break in. */
const rawCopy = (): Record<BuiltTableName, Record<string, unknown> & { rows: Array<Record<string, unknown>> }> =>
    JSON.parse(JSON.stringify(RAW_REVIEWED_TABLES)) as Record<BuiltTableName, Record<string, unknown> & { rows: Array<Record<string, unknown>> }>;

/** A real place in the Inferno, for a planted example whose passage is not what the case is about. */
const INF_4_1 = { work: 'COMMEDIA', cantica: 'INFERNO', canto: 4, lines: [1, 9] };

/** Parse a planted copy; a copy that does not parse answers its parse problems. */
function problemsOf(raw: ReturnType<typeof rawCopy>, owner: string | null = LAUNCH_RECORD_OWNER): string[] {
    const { tables, problems } = parseReviewedTables(raw);
    return tables === null ? problems : reviewedTableProblems(tables, owner);
}

/** What is wrong with the files a directory listing holds for the population (relative to `src/lib/patterns/relations/`). */
function directoryProblems(files: readonly string[]): string[] {
    const out: string[] = [];
    for (const f of files) {
        if (f.includes('/')) out.push(`${f}: a subdirectory of the reviewed tables`);
        else if (!BUILT_TABLE_FILES.includes(f)) {
            const named = REVIEWED_TABLES.find((t) => t.file === f);
            out.push(named ? `${f}: ${named.name} is not built yet (${named.subphase}); mark it built and load it` : `${f}: not a reviewed table of the population`);
        }
    }
    for (const f of BUILT_TABLE_FILES) if (!files.includes(f)) out.push(`${f}: a built table with no file`);
    return out;
}

// ─── The population ─────────────────────────────────────────────────────────────────────────────────────────────────

describe('the population of reviewed tables (D62)', () => {
    it('is exactly the specification’s list, in its order, with the subphase that builds each', () => {
        expect(REVIEWED_TABLES.map((t) => [t.name, t.subphase])).toEqual([
            ['role-kinds', '8.0'],
            ['move-beat-function', '8.0'],
            ['tie-relation-type', '8.0'],
            ['role-fields', '8.0'],
            ['aliases', '8.2'],
            ['figures', '8.2'],
            ['move-thread', '8.4'],
            ['substitutions', '8.6'],
        ]);
        expect([...BUILT_TABLE_NAMES]).toEqual(['role-kinds', 'move-beat-function', 'tie-relation-type', 'role-fields', 'aliases', 'figures', 'move-thread']);
        for (const t of REVIEWED_TABLES) expect(t.file).toBe(`${t.name}.json`);
    });

    it('the directory holds exactly the built tables, by git’s file list', () => {
        const listed = repoRelativeFiles()
            .filter((f) => f.startsWith(RELATIONS_DIR))
            .map((f) => f.slice(RELATIONS_DIR.length));
        expect(directoryProblems(listed)).toEqual([]);
    });

    it('refuses a table outside the population, a later table not marked built, a subdirectory, and a built table missing', () => {
        const built = [...BUILT_TABLE_FILES];
        expect(directoryProblems([...built, 'stray.json'])).toEqual(['stray.json: not a reviewed table of the population']);
        expect(directoryProblems([...built, 'substitutions.json'])).toEqual(['substitutions.json: substitutions is not built yet (8.6); mark it built and load it']);
        expect(directoryProblems([...built, 'old/role-kinds.json'])).toEqual(['old/role-kinds.json: a subdirectory of the reviewed tables']);
        expect(directoryProblems(built.slice(1))).toEqual([`${built[0]}: a built table with no file`]);
    });

    it('every built table is loaded, each file naming its own table', () => {
        expect(Object.keys(RAW_REVIEWED_TABLES).sort()).toEqual([...BUILT_TABLE_NAMES].sort());
        for (const name of BUILT_TABLE_NAMES) expect((RAW_REVIEWED_TABLES[name] as { table: string }).table).toBe(name);
        expect(Object.keys(TABLES).sort()).toEqual([...BUILT_TABLE_NAMES].sort());
    });

    it('every table carries its provenance and the owner’s review fields, and its wording names no framework', () => {
        for (const name of BUILT_TABLE_NAMES) {
            const raw = RAW_REVIEWED_TABLES[name] as Record<string, unknown>;
            expect(typeof raw.provenance).toBe('string');
            expect(raw).toHaveProperty('reviewedAt');
            expect(raw).toHaveProperty('reviewedBy');
            expect(stringsIn(raw).flatMap((s) => frameworkNamesIn(s).map((h) => `${name}: ${h.name}`))).toEqual([]);
        }
    });
});

// ─── Held to the vocabulary and the bible templates ─────────────────────────────────────────────────────────────────

describe('every name a table uses is the vocabulary’s or the bible templates’', () => {
    it('the committed tables and the vocabulary break none of the loader’s rules', () => {
        expect(reviewedTableProblems(TABLES)).toEqual([]);
        expect(vocabularyProblems(VOCABULARY)).toEqual([]);
    });

    it('role-kinds: two different role kinds a row', () => {
        for (const r of TABLES['role-kinds'].rows) {
            expect(ROLE_KINDS).toContain(r.kind);
            expect(ROLE_KINDS).toContain(r.standsFor);
            expect(r.kind).not.toBe(r.standsFor);
        }
    });

    it('role-kinds: every example a row gives is a part only the stand-in lets its kind play, so each row is shown by the works rather than asserted', () => {
        let examples = 0;
        for (const r of TABLES['role-kinds'].rows) {
            expect(r.shownBy.length).toBeGreaterThan(0);
            for (const e of r.shownBy) {
                examples++;
                const slot = moveByCode(e.move).slots.find((x) => x.key === e.slot);
                expect(slot).toBeDefined();
                // The part is written for the kind stood for, and not for the kind standing in: without the row the
                // entity the passage gives it to could not fill it, and with the row it can.
                expect([r.kind, r.standsFor, e.move, e.slot, slot!.accepts.includes(r.standsFor), slot!.accepts.includes(r.kind)]).toEqual([r.kind, r.standsFor, e.move, e.slot, true, false]);
                expect(kindMayFill(r.kind, slot!.accepts)).toBe(true);
            }
        }
        expect(examples).toBeGreaterThanOrEqual(TABLES['role-kinds'].rows.length);
    });

    it('move-beat-function: every move once, each a beat function the PLOT_BEAT template offers', () => {
        const def = getFieldDef('PLOT_BEAT', 'beat_function');
        const offered = def?.type === 'choice' ? def.options.map((o) => o.value) : [];
        expect(offered.length).toBeGreaterThan(0);
        const rows = TABLES['move-beat-function'].rows;
        expect(rows.map((r) => r.move).sort()).toEqual([...MOVE_CODES].sort());
        for (const r of rows) expect(offered).toContain(r.beatFunction);
    });

    it('tie-relation-type: every pair of kinds a tie joins once, each a type its starting kind declares (or related_to) and may start towards the other end', () => {
        const rows = TABLES['tie-relation-type'].rows;
        const expected = TIES.flatMap((t) => t.endA.flatMap((a) => t.endB.map((b) => `${t.code}:${a}:${b}`))).sort();
        expect(rows.map((r) => `${r.tie}:${r.endA}:${r.endB}`).sort()).toEqual(expected);
        for (const r of rows) {
            expect(TIE_CODES).toContain(r.tie);
            const start = r.from === 'A' ? r.endA : r.endB;
            const other = r.from === 'A' ? r.endB : r.endA;
            const declared = getTemplate(start).relationTypes.some((t) => t.key === r.relationType);
            expect(declared || r.relationType === BUILT_IN_RELATION_KEY).toBe(true);
            expect(relationAllowed(start, r.relationType, other)).toBe(true);
        }
    });

    it('move-thread: a listed move once, each a thread kind of the continuity registry (8.4)', () => {
        const rows = TABLES['move-thread'].rows;
        expect(rows.length).toBeGreaterThan(0);
        expect(new Set(rows.map((r) => r.move)).size).toBe(rows.length);
        for (const r of rows) {
            expect(MOVE_CODES).toContain(r.move);
            expect(THREAD_KINDS).toContain(r.threadKind);
        }
        const doubled = structuredClone(RAW_REVIEWED_TABLES) as Record<string, { rows: unknown[] }>;
        doubled['move-thread'].rows.push(doubled['move-thread'].rows[0]);
        const parsed = parseReviewedTables(doubled as never);
        expect(parsed.tables && reviewedTableProblems(parsed.tables)).toEqual(['move-thread: FORETELL has 2 rows, not one']);
        expect(threadKindOf('FORETELL')).toBe('PROMISE');
        expect(threadKindOf('CONCEAL')).toBe('CLUE');
        expect(threadKindOf('ASK_A_NAME')).toBe('OPEN_QUESTION');
        expect(threadKindOf('DEPART')).toBeUndefined();
    });

    it('role-fields: every role kind once, every field one its template declares', () => {
        const rows = TABLES['role-fields'].rows;
        expect(rows.map((r) => r.kind).sort()).toEqual([...ROLE_KINDS].sort());
        for (const r of rows) {
            const keys = getTemplate(r.kind).fields.map((f) => f.key);
            for (const f of r.fields) expect(keys).toContain(f);
        }
    });
});

// ─── The loader refuses a broken table ──────────────────────────────────────────────────────────────────────────────

describe('a broken table is refused, by name', () => {
    type Raw = ReturnType<typeof rawCopy>;
    it.each<[string, (r: Raw) => void, RegExp]>([
        ['an unknown move code', (r) => (r['move-beat-function'].rows[0].move = 'TAKE_A_NAP'), /move-beat-function: rows\.0\.move: not a move code/],
        ['a move with two rows', (r) => r['move-beat-function'].rows.push({ ...r['move-beat-function'].rows[0] }), /move-beat-function: DEPART has 2 rows/],
        ['a move with no row', (r) => r['move-beat-function'].rows.shift(), /move-beat-function: DEPART has 0 rows/],
        ['a beat function PLOT_BEAT does not offer', (r) => (r['move-beat-function'].rows[0].beatFunction = 'foreshadows'), /DEPART: foreshadows is not a PLOT_BEAT beat function/],
        ['an unknown tie code', (r) => (r['tie-relation-type'].rows[0].tie = 'FEUD'), /tie-relation-type: rows\.0\.tie: not a tie code/],
        ['a pair of kinds the tie does not join', (r) => r['tie-relation-type'].rows.push({ tie: 'LOVE', endA: 'CHARACTER', endB: 'FACTION', relationType: 'related_to', from: 'A', reason: 'x' }), /LOVE does not join CHARACTER to FACTION/],
        ['a pair the tie joins with no row', (r) => (r['tie-relation-type'].rows = r['tie-relation-type'].rows.filter((x) => x.tie !== 'GUIDANCE')), /GUIDANCE:CHARACTER:CHARACTER has 0 rows/],
        ['a relation type the starting kind does not declare', (r) => Object.assign(r['tie-relation-type'].rows.find((x) => x.tie === 'GUIDANCE')!, { relationType: 'guards' }), /CHARACTER declares no relation guards/],
        ['a declared type that does not reach the other end', (r) => Object.assign(r['tie-relation-type'].rows.find((x) => x.tie === 'AUTHORITY' && x.endA === 'CHARACTER' && x.endB === 'FACTION')!, { relationType: 'answers_to', from: 'B' }), /FACTION's answers_to does not reach CHARACTER/],
        ['a field the kind’s template does not declare', (r) => (r['role-fields'].rows[0].fields = ['role', 'shoe_size']), /role-fields: CHARACTER has no template field shoe_size/],
        ['a field named twice', (r) => (r['role-fields'].rows[0].fields = ['role', 'role']), /role-fields: CHARACTER names a field twice/],
        ['a role kind with no row', (r) => (r['role-fields'].rows = r['role-fields'].rows.filter((x) => x.kind !== 'OBJECT')), /role-fields: OBJECT has 0 rows/],
        ['a role kind not in the vocabulary', (r) => (r['role-fields'].rows[0].kind = 'THEME'), /role-fields: rows\.0\.kind/],
        ['a kind standing for itself', (r) => r['role-kinds'].rows.push({ kind: 'SETTING', standsFor: 'SETTING', reason: 'x', shownBy: [{ move: 'WAKE_IN_A_STRANGE_PLACE', slot: 'place', passage: INF_4_1 }] }), /role-kinds: SETTING standing for itself/],
        // The two rows the table first held, each with the example its reason gave: each named a part that already
        // accepted the kind standing in, so neither showed a stand-in at all (the review's P-6).
        [
            'an example whose part already accepts the kind (a faction singing where singers may be factions)',
            (r) => (r['role-kinds'].rows[0].shownBy = [{ move: 'HOLD_BACK_BY_SONG', slot: 'singer', passage: { work: 'COMMEDIA', cantica: 'PURGATORIO', canto: 19, lines: [16, 24] } }]),
            /role-kinds: FACTION standing for CHARACTER: shownBy 0: HOLD_BACK_BY_SONG's singer already accepts FACTION, so it shows no stand-in/,
        ],
        [
            'an example whose part already accepts the kind (a queen pleaded with, where the one pleaded with is a character)',
            (r) => r['role-kinds'].rows.push({ kind: 'CHARACTER', standsFor: 'FACTION', reason: 'x', shownBy: [{ move: 'PLEAD_AT_THE_KNEES', slot: 'asked', passage: { work: 'ODYSSEY', book: 7, paragraphs: [12, 13] } }] }),
            /role-kinds: CHARACTER standing for FACTION: shownBy 0: PLEAD_AT_THE_KNEES's asked already accepts CHARACTER, so it shows no stand-in/,
        ],
        [
            'an example whose part does not take the kind stood for',
            (r) => (r['role-kinds'].rows[0].shownBy = [{ move: 'CARRY_ACROSS', slot: 'destination', passage: { work: 'COMMEDIA', cantica: 'INFERNO', canto: 8, lines: [13, 30] } }]),
            /role-kinds: FACTION standing for CHARACTER: shownBy 0: CARRY_ACROSS's destination does not accept CHARACTER/,
        ],
        ['an example naming a slot its move does not have', (r) => (r['role-kinds'].rows[0].shownBy = [{ move: 'ASK_A_NAME', slot: 'questioner', passage: INF_4_1 }]), /shownBy 0: ASK_A_NAME has no slot questioner/],
        ['an example naming no move of the vocabulary', (r) => (r['role-kinds'].rows[0].shownBy = [{ move: 'SING', slot: 'singer', passage: INF_4_1 }]), /role-kinds: rows\.0\.shownBy\.0\.move: not a move code/],
        [
            'an example of the Odyssey cited by line, not by paragraph (D53)',
            (r) => (r['role-kinds'].rows[0].shownBy = [{ move: 'ASK_A_NAME', slot: 'asker', passage: { work: 'ODYSSEY', book: 12, lines: [165, 200], paragraphs: [14, 16] } }]),
            /shownBy 0: an Odyssey passage is cited by book and paragraph, never by line/,
        ],
        ['an example at no place in the work', (r) => (r['role-kinds'].rows[0].shownBy = [{ move: 'ASK_A_NAME', slot: 'asker', passage: { work: 'COMMEDIA', cantica: 'INFERNO', canto: 35, lines: [1, 3] } }]), /shownBy 0: INFERNO has no canto 35/],
        // A canto or a book that exists is not enough: the range must lie within its lines or Butler's paragraphs.
        ['an example past the last line of its canto', (r) => (r['role-kinds'].rows[0].shownBy = [{ move: 'ASK_A_NAME', slot: 'asker', passage: { work: 'COMMEDIA', cantica: 'PURGATORIO', canto: 5, lines: [200, 210] } }]), /shownBy 0: PURGATORIO 5 has 136 lines, not 210/],
        ['an example far past the end of its canto', (r) => (r['role-kinds'].rows[0].shownBy = [{ move: 'ASK_A_NAME', slot: 'asker', passage: { work: 'COMMEDIA', cantica: 'PURGATORIO', canto: 5, lines: [9000, 9001] } }]), /shownBy 0: PURGATORIO 5 has 136 lines, not 9001/],
        ['an example ending one line past its canto', (r) => (r['role-kinds'].rows[0].shownBy = [{ move: 'ASK_A_NAME', slot: 'asker', passage: { work: 'COMMEDIA', cantica: 'INFERNO', canto: 6, lines: [100, 116] } }]), /shownBy 0: INFERNO 6 has 115 lines, not 116/],
        ['an Odyssey example past the last paragraph of its book', (r) => (r['role-kinds'].rows[0].shownBy = [{ move: 'ASK_A_NAME', slot: 'asker', passage: { work: 'ODYSSEY', book: 7, paragraphs: [90, 95] } }]), /shownBy 0: book 7 has 29 paragraphs in Butler, not 95/],
        // The reason's own citations are held to the row: each is a passage it is shown by, or one its moves were written from.
        [
            'a reason citing a passage the row is not shown by',
            (r) => (r['role-kinds'].rows[0].reason = 'A band of souls sends two of their number to ask (Purg. 5.28–30).'),
            /role-kinds: FACTION standing for CHARACTER: its reason cites Purg\. 5\.28–30, which is neither a passage it is shown by nor one its moves were written from/,
        ],
        ['a reason citing a Butler paragraph no example\'s move was written from', (r) => (r['role-kinds'].rows[0].reason = 'The Sirens sing as one (Butler XII ¶14–16).'), /its reason cites Butler XII ¶14–16, which is neither/],
        ['a reason citing a passage inside an example, not the example itself', (r) => (r['role-kinds'].rows[0].reason = 'A host asks who comes there alive (Inf. 8.84).'), /its reason cites Inf\. 8\.84, which is neither/],
        // A citation in any other form than passageLocator's is refused, never read as no citation (so never compared).
        ...(
            [
                ['by the cantica\'s name', '(Purgatorio 5.28–30)', 'Purgatorio 5.28'],
                ['in lower case', '(purg. 5.28–30)', 'purg. 5.28'],
                ['with no full stop after the abbreviation', '(Purg 5.28–30)', 'Purg 5.28'],
                ['with a colon', '(Purg. 5:28–30)', 'Purg. 5:28'],
                ['with a roman canto', '(Inf. VIII.82–85)', 'Inf. VIII.82'],
                ['with an Arabic Butler book', '(Butler 7 ¶3)', 'Butler 7 ¶3'],
                ['with a lower-case roman Butler book', '(Butler vii ¶3)', 'Butler vii ¶3'],
                ['by book and paragraph in words', '(Book VII, paragraph 3)', 'Book VII, paragraph 3'],
                ['by a paragraph sign alone', '(VII ¶3)', '¶3'],
                ['by the Odyssey\'s book and a paragraph in words', '(Odyssey VII, paragraph 20)', 'paragraph 20'],
            ] as const
        ).map(([form, citation, cited]): [string, (r: Raw) => void, RegExp] => {
            const escaped = cited.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
            return [
                `a reason citing a passage ${form}`,
                (r) => (r['role-kinds'].rows[0].reason = `A band of souls sends two of their number to ask ${citation}.`),
                new RegExp(`its reason cites ${escaped}, which is not written as passageLocator writes a passage`),
            ];
        }),
        ['an example with a member a passage does not have', (r) => (r['role-kinds'].rows[0].shownBy = [{ move: 'ASK_A_NAME', slot: 'asker', passage: { ...INF_4_1, book: 4 } }]), /shownBy 0: a Commedia passage with a book member/],
        ['a row with no example', (r) => (r['role-kinds'].rows[0].shownBy = []), /role-kinds: rows\.0\.shownBy/],
        ['a pair of kinds twice', (r) => r['role-kinds'].rows.push({ ...r['role-kinds'].rows[0] }), /role-kinds: a second row for FACTION standing for CHARACTER/],
        ['a file naming another table', (r) => (r['role-kinds'].table = 'role-fields'), /role-kinds: table:/],
        ['a member the schema does not know', (r) => (r['role-kinds'].rows[0].note = 'x'), /role-kinds: rows\.0/],
        ['a table with no provenance', (r) => delete r['role-fields'].provenance, /role-fields: provenance/],
        ['a table with no rows', (r) => (r['role-kinds'].rows = []), /role-kinds: rows/],
    ])('%s', (_name, plant, expected) => {
        const raw = rawCopy();
        plant(raw);
        const problems = problemsOf(raw);
        expect(problems.some((p) => expected.test(p))).toBe(true);
    });

    it('the unbroken copy is accepted, so each case above fails for its own break', () => {
        expect(problemsOf(rawCopy())).toEqual([]);
    });

    it('a passage ending on its canto\'s or its book\'s last line or paragraph is a place in the work, and the reason\'s citations are read as to spaces and the dash', () => {
        const raw = rawCopy();
        raw['role-kinds'].rows[0].shownBy = [
            { move: 'ASK_A_NAME', slot: 'asker', passage: { work: 'COMMEDIA', cantica: 'INFERNO', canto: 6, lines: [100, 115] } },
            { move: 'INSTRUCT', slot: 'instructor', passage: { work: 'COMMEDIA', cantica: 'PURGATORIO', canto: 3, lines: [100, 102] } },
        ];
        // Butler VII ¶20 and X ¶43–45 are the moves' own provenance; a hyphen and a doubled space name the same places.
        raw['role-kinds'].rows[0].reason = 'Asked (Butler VII ¶20; Inf.  6.100-115), told (Butler X ¶43 - 45; Purg. 3.100–102).';
        expect(problemsOf(raw)).toEqual([]);
        // The committed examples, one by one, are the reason's places too.
        expect(TABLES['role-kinds'].rows[0].shownBy.map((e) => passageLocator(e.passage as unknown as Passage))).toEqual(['Inf. 8.82–85', 'Purg. 3.100–102']);
        for (const locator of ['Inf. 8.82–85', 'Purg. 3.100–102', 'Butler VII ¶20', 'Butler X ¶43–45']) expect(TABLES['role-kinds'].rows[0].reason).toContain(locator);
    });
});

// ─── Review (D62) ───────────────────────────────────────────────────────────────────────────────────────────────────

describe('each table says whether the owner has reviewed it', () => {
    type Raw = ReturnType<typeof rawCopy>;
    const parsed = (raw: Raw): ReviewedTables => {
        const { tables } = parseReviewedTables(raw);
        if (tables === null) throw new Error('the planted copy should parse');
        return tables;
    };
    /** The committed copy with review fields set, the hash defaulting to the content's own (the owner's real review). */
    const reviewedCopy = (name: BuiltTableName, at: string | null, by: string | null, hash: string | null | 'CONTENT' = 'CONTENT', edit?: (r: Raw) => void): ReviewedTables => {
        const raw = rawCopy();
        const reviewedHash = hash === 'CONTENT' ? tableContentHash(TABLES[name]) : hash;
        Object.assign(raw[name], { reviewedAt: at, reviewedBy: by, reviewedHash });
        edit?.(raw);
        return parsed(raw);
    };

    it('the committed tables: the owner reviewed the alias and figure tables (D111, 2026-12-31), the 8.0 tables and 8.4’s move-thread wait', () => {
        const reviewedByOwner: readonly BuiltTableName[] = ['aliases', 'figures'];
        for (const name of BUILT_TABLE_NAMES) {
            const review = tableReview(name);
            if (reviewedByOwner.includes(name)) {
                expect(review).toMatchObject({ table: name, reviewed: true, stale: false, reviewedAt: '2026-12-31', reviewedBy: LAUNCH_RECORD_OWNER });
            } else {
                expect(review).toEqual({ table: name, reviewed: false, stale: false, reviewedAt: null, reviewedBy: null, reviewedHash: null, contentHash: tableContentHash(TABLES[name]) });
            }
        }
        expect(unreviewedTables()).toEqual(BUILT_TABLE_NAMES.filter((n) => !reviewedByOwner.includes(n)));
    });

    it('no committed table carries a review of other content: an edit after a review clears it, or carries the owner\'s new one', () => {
        // The failure names the hash the owner's new review of the table as it stands would record.
        expect(staleReviews()).toEqual([]);
    });

    it('a table with every field set by the owner, over the content it has, reads as reviewed and leaves the unreviewed list', () => {
        const tables = reviewedCopy('move-beat-function', '2026-12-28', LAUNCH_RECORD_OWNER);
        expect(reviewedTableProblems(tables)).toEqual([]);
        expect(tableReview('move-beat-function', tables)).toMatchObject({ reviewed: true, stale: false });
        expect(unreviewedTables(tables)).toEqual(['role-kinds', 'tie-relation-type', 'role-fields', 'move-thread']);
        expect(staleReviews(tables)).toEqual([]);
    });

    it.each<[string, (r: Raw) => void]>([
        ['a row\'s reason edited by one character', (r) => (r['role-kinds'].rows[0].reason = `${String(r['role-kinds'].rows[0].reason)}!`)],
        ['a row\'s kind changed', (r) => (r['role-kinds'].rows[0].kind = 'OBJECT')],
        ['the provenance edited', (r) => (r['role-kinds'].provenance = `${String(r['role-kinds'].provenance)} `)],
        ['a row added', (r) => r['role-kinds'].rows.push({ kind: 'SETTING', standsFor: 'OBJECT', reason: 'x', shownBy: [{ move: 'CONCEAL', slot: 'hidden', passage: { work: 'ODYSSEY', book: 13, paragraphs: [30, 31] } }] })],
        // The loader holds the reason's citations to the examples, so the reason moves with the passage it cites.
        [
            'an example\'s passage moved by a line, with its citation in the reason',
            (r) => {
                (r['role-kinds'].rows[0].shownBy as Array<{ passage: { lines: number[] } }>)[0].passage.lines[1] += 1;
                r['role-kinds'].rows[0].reason = String(r['role-kinds'].rows[0].reason).replace('Inf. 8.82–85', 'Inf. 8.82–86');
            },
        ],
        ['two examples swapped', (r) => (r['role-kinds'].rows[0].shownBy as unknown[]).reverse()],
    ])('a reviewed table edited after its review (%s) reads as unreviewed again, and as a stale review', (_name, edit) => {
        const tables = reviewedCopy('role-kinds', '2026-12-28', LAUNCH_RECORD_OWNER, 'CONTENT', edit);
        // Not a structural break: the load accepts it, and every consumer reads it as unreviewed.
        expect(reviewedTableProblems(tables)).toEqual([]);
        expect(tableReview('role-kinds', tables)).toMatchObject({ reviewed: false, stale: true });
        expect(unreviewedTables(tables)).toContain('role-kinds');
        expect(staleReviews(tables)).toEqual([{ table: 'role-kinds', reviewedHash: tableContentHash(TABLES['role-kinds']), contentHash: tableContentHash(tables['role-kinds']) }]);
    });

    it('the hash is of the table\'s content, not its comment or its review fields: neither moves it', () => {
        const raw = rawCopy();
        Object.assign(raw['role-fields'], { $comment: 'another comment', reviewedAt: '2026-12-28', reviewedBy: LAUNCH_RECORD_OWNER, reviewedHash: `sha256:${'0'.repeat(64)}` });
        expect(tableContentHash(parsed(raw)['role-fields'])).toBe(tableContentHash(TABLES['role-fields']));
    });

    it('a hash of other content, or one that is not a hash, is no review', () => {
        expect(tableReview('role-fields', reviewedCopy('role-fields', '2026-12-28', LAUNCH_RECORD_OWNER, `sha256:${'a'.repeat(64)}`))).toMatchObject({ reviewed: false, stale: true });
        const raw = rawCopy();
        Object.assign(raw['role-fields'], { reviewedAt: '2026-12-28', reviewedBy: LAUNCH_RECORD_OWNER, reviewedHash: 'sha256:abc' });
        expect(problemsOf(raw).some((p) => /role-fields: reviewedHash/.test(p))).toBe(true);
    });

    it('some review fields without the others are refused', () => {
        const message = 'role-kinds: reviewedAt, reviewedBy and reviewedHash are set together, or none is';
        expect(reviewedTableProblems(reviewedCopy('role-kinds', '2026-12-28', null))).toEqual([message]);
        expect(reviewedTableProblems(reviewedCopy('role-kinds', null, LAUNCH_RECORD_OWNER))).toEqual([message]);
        expect(reviewedTableProblems(reviewedCopy('role-kinds', '2026-12-28', LAUNCH_RECORD_OWNER, null))).toEqual([message]);
        expect(reviewedTableProblems(reviewedCopy('role-kinds', null, null))).toEqual([message]);
    });

    it('a reviewer who is not the owner is refused, and with no owner configured nobody may review', () => {
        expect(reviewedTableProblems(reviewedCopy('role-fields', '2026-12-28', 'Somebody Else'))).toEqual([`role-fields: reviewedBy must be the owner (${LAUNCH_RECORD_OWNER})`]);
        // The alias and figure tables carry the owner's review (D111), so with no owner configured they are refused too.
        expect(reviewedTableProblems(reviewedCopy('role-fields', '2026-12-28', 'Anyone'), null)).toEqual([
            'role-fields: reviewedBy must be the owner (not configured)',
            'aliases: reviewedBy must be the owner (not configured)',
            'figures: reviewedBy must be the owner (not configured)',
        ]);
    });

    it('a review date that is not a date is refused', () => {
        const raw = rawCopy();
        Object.assign(raw['role-fields'], { reviewedAt: '28 December', reviewedBy: LAUNCH_RECORD_OWNER, reviewedHash: tableContentHash(TABLES['role-fields']) });
        expect(problemsOf(raw).some((p) => /role-fields: reviewedAt/.test(p))).toBe(true);
    });
});

// ─── The content hash ───────────────────────────────────────────────────────────────────────────────────────────────

describe('the content hash a review binds', () => {
    it('the module\'s SHA-256 is node\'s, over empty, short, multi-block and non-ASCII input', () => {
        const node = (t: string) => createHash('sha256').update(t, 'utf8').digest('hex');
        const inputs = ['', 'abc', 'a'.repeat(55), 'a'.repeat(56), 'a'.repeat(64), 'a'.repeat(1000), 'Purg. 27.124–142 ¶ Ψυχή 心 🜂', canonicalJson(TABLES['tie-relation-type'])];
        for (const t of inputs) expect([t.length, sha256Hex(t)]).toEqual([t.length, node(t)]);
        // The standard's own vector.
        expect(sha256Hex('abc')).toBe('ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad');
    });

    it('canonical JSON sorts keys at every level and keeps arrays in order', () => {
        expect(canonicalJson({ b: [2, 1, { z: 1, a: null }], a: 'x' })).toBe('{"a":"x","b":[2,1,{"a":null,"z":1}]}');
        expect(canonicalJson({ a: 1, b: undefined })).toBe('{"a":1}');
    });

    it('the pattern modules stay client-safe with it: their import closure reaches no Node built-in, and no package but zod', () => {
        const roots = ['vocabulary.ts', 'relations.ts', 'input-shape.ts'].map((f) => path.join(process.cwd(), 'src/lib/patterns', f));
        const reach = reachFrom(roots);
        expect(reach.reached.size).toBeGreaterThan(roots.length);
        const builtins = new Set(builtinModules);
        const outside = reach.unresolved.filter((u) => u.spec !== 'zod').map((u) => `${reach.via(u.module)}: ${u.spec}${u.spec.startsWith('node:') || builtins.has(u.spec) ? ' (a Node built-in)' : ''}`);
        expect(outside).toEqual([]);
    });

    it('every built table has a distinct content hash of the sha256: shape', () => {
        const hashes = BUILT_TABLE_NAMES.map((n) => tableContentHash(TABLES[n]));
        for (const h of hashes) expect(h).toMatch(/^sha256:[0-9a-f]{64}$/);
        expect(new Set(hashes).size).toBe(hashes.length);
    });
});

// ─── The vocabulary's structural rules ──────────────────────────────────────────────────────────────────────────────

describe('the vocabulary’s structural rules refuse a broken move or tie', () => {
    type MoveShape = VocabularyShape['moves'][number];
    const good = (): MoveShape => ({
        code: 'TAKE_SHELTER',
        label: 'take shelter',
        definition: 'A traveller finds a roof for the night.',
        slots: [{ key: 'traveller', accepts: ['CHARACTER'], required: true }],
        provenance: [{ work: 'COMMEDIA', cantica: 'INFERNO', canto: 1, lines: [1, 3] }],
    });
    const check = (moves: MoveShape[], ties: VocabularyShape['ties'] = [], constraints: VocabularyShape['constraints'] = []) => vocabularyProblems({ moves, ties, constraints });

    it('accepts a well-formed move', () => {
        expect(check([good()])).toEqual([]);
    });

    it.each<[string, (m: MoveShape) => MoveShape, RegExp]>([
        ['no provenance', (m) => ({ ...m, provenance: [] }), /no provenance/],
        ['an empty definition', (m) => ({ ...m, definition: '  ' }), /an empty definition/],
        ['an empty label', (m) => ({ ...m, label: '' }), /an empty label/],
        ['no slots', (m) => ({ ...m, slots: [] }), /0 slots, not one to four/],
        ['five slots', (m) => ({ ...m, slots: ['a', 'b', 'c', 'd', 'e'].map((key) => ({ key, accepts: ['CHARACTER'], required: true })) }), /5 slots, not one to four/],
        ['a slot accepting no role kind', (m) => ({ ...m, slots: [{ key: 'traveller', accepts: [], required: true }] }), /slot traveller accepts no role kind/],
        ['a slot accepting a kind that is not a role kind', (m) => ({ ...m, slots: [{ key: 'traveller', accepts: ['THEME'], required: true }] }), /accepts THEME, not a role kind/],
        ['no required slot', (m) => ({ ...m, slots: [{ key: 'traveller', accepts: ['CHARACTER'], required: false }] }), /no required slot/],
        ['a slot key that is not lower snake', (m) => ({ ...m, slots: [{ key: 'Traveller', accepts: ['CHARACTER'], required: true }] }), /not a lower-snake key/],
        ['a code that is not upper snake', (m) => ({ ...m, code: 'take-shelter' }), /a code is upper snake case/],
        ['a canto the cantica does not have', (m) => ({ ...m, provenance: [{ work: 'COMMEDIA', cantica: 'PURGATORIO', canto: 34, lines: [1, 3] }] }), /PURGATORIO has no canto 34/],
        ['a book the Odyssey does not have', (m) => ({ ...m, provenance: [{ work: 'ODYSSEY', book: 25, paragraphs: [1, 1] }] }), /no book 25/],
        ['an Odyssey passage with no paragraphs', (m) => ({ ...m, provenance: [{ work: 'ODYSSEY', book: 9 }] }), /needs a paragraph range/],
        ['a paragraph range backwards', (m) => ({ ...m, provenance: [{ work: 'ODYSSEY', book: 9, paragraphs: [3, 1] }] }), /needs a paragraph range/],
        // D53: the Odyssey is cited by book and Butler paragraph alone; a line range beside the paragraphs is refused, not ignored.
        ['an Odyssey passage that carries a line range', (m) => ({ ...m, provenance: [{ work: 'ODYSSEY', book: 9, lines: [1, 3], paragraphs: [1, 1] }] }), /cited by book and paragraph, never by line/],
        ['a line range backwards', (m) => ({ ...m, provenance: [{ work: 'COMMEDIA', cantica: 'INFERNO', canto: 1, lines: [9, 3] }] }), /needs a line range/],
        ['a line past the end of its canto', (m) => ({ ...m, provenance: [{ work: 'COMMEDIA', cantica: 'INFERNO', canto: 6, lines: [100, 116] }] }), /INFERNO 6 has 115 lines, not 116/],
        ['a paragraph past the end of its book', (m) => ({ ...m, provenance: [{ work: 'ODYSSEY', book: 6, paragraphs: [20, 27] }] }), /book 6 has 26 paragraphs in Butler, not 27/],
        ['a work outside the catalogue', (m) => ({ ...m, provenance: [{ work: 'AENEID', book: 6, lines: [1, 3] }] }), /unknown work AENEID/],
        [
            'a slot key used twice',
            (m) => ({ ...m, slots: [{ key: 'traveller', accepts: ['CHARACTER'], required: true }, { key: 'traveller', accepts: ['SETTING'], required: false }] }),
            /slot traveller twice/,
        ],
        ['a slot naming a kind twice', (m) => ({ ...m, slots: [{ key: 'traveller', accepts: ['CHARACTER', 'FACTION', 'CHARACTER'], required: true }] }), /slot traveller names a kind twice/],
    ])('%s', (_name, mutate, expected) => {
        const problems = check([mutate(good())]);
        expect(problems.some((p) => expected.test(p))).toBe(true);
    });

    it('a duplicate code is refused, between two moves and between a move and a tie', () => {
        expect(check([good(), good()])).toEqual(['move TAKE_SHELTER: a duplicate code']);
        const tie = { code: 'TAKE_SHELTER', label: 'shelter', definition: 'A shelters B.', endA: ['CHARACTER'], endB: ['CHARACTER'], provenance: good().provenance };
        expect(check([good()], [tie])).toEqual(['tie TAKE_SHELTER: a duplicate code']);
    });

    it('a constraint code that is not upper snake, or that a move already uses, is refused; an empty constraint definition too', () => {
        expect(check([], [], [{ code: 'not-between', definition: 'x.' }])).toEqual(['constraint not-between: a code is upper snake case']);
        expect(check([good()], [], [{ code: 'TAKE_SHELTER', definition: 'x.' }])).toEqual(['constraint TAKE_SHELTER: a duplicate code']);
        expect(check([], [], [{ code: 'WITHIN', definition: ' ' }])).toEqual(['constraint WITHIN: an empty definition']);
        expect(check([], [], [{ code: 'WITHIN', definition: 'A step is within a frame.' }])).toEqual([]);
    });

    it('a tie whose end accepts no role kind, or one that is not a role kind, is refused', () => {
        const tie = { code: 'SHELTERS', label: 'shelter', definition: 'A shelters B.', endA: [], endB: ['MOOD'], provenance: good().provenance };
        expect(check([], [tie])).toEqual(['tie SHELTERS: end A accepts no role kind', 'tie SHELTERS: end B accepts MOOD, not a role kind']);
    });
});

// ─── Reading the tables ─────────────────────────────────────────────────────────────────────────────────────────────

describe('reading the tables', () => {
    it('a kind fills a slot that names it, or one it may stand for, and no other', () => {
        expect(kindMayFill('CHARACTER', ['CHARACTER'])).toBe(true);
        expect(kindMayFill('FACTION', ['CHARACTER'])).toBe(true);
        // No passage was found where a work gives an object a setting's part, or a character a faction's: no row.
        expect(kindMayFill('OBJECT', ['SETTING'])).toBe(false);
        expect(kindMayFill('CHARACTER', ['SETTING', 'FACTION'])).toBe(false);
        expect(kindMayFill('SETTING', ['OBJECT'])).toBe(false);
        expect(kindMayFill('WORLD_RULE', ['CHARACTER', 'FACTION'])).toBe(false);
    });

    it('the stand-ins meet the tie table only where a tie of two characters is bound through a faction: those pairs are named, and have no row', () => {
        // role-kinds lets a faction stand for a character; KIN, LOVE and GUIDANCE join two characters only, so a binding
        // through the stand-in reaches a pair the tie-relation-type table holds no row for. 8.3 and 8.4 decide what such a
        // binding proposes; until they do, the pairs are listed here and relationForTie answers undefined for each.
        const gaps = tiePairsOnlyByStandIn();
        const expected = ['KIN', 'LOVE', 'GUIDANCE'].flatMap((tie) => [
            { tie, endA: 'CHARACTER', endB: 'FACTION' },
            { tie, endA: 'FACTION', endB: 'CHARACTER' },
            { tie, endA: 'FACTION', endB: 'FACTION' },
        ]);
        expect(gaps).toEqual(expected);
        for (const g of gaps) expect(relationForTie(g.tie, g.endA, g.endB)).toBeUndefined();
        // Every other pair a binding can reach has its row.
        for (const t of TIES) for (const a of ROLE_KINDS) for (const b of ROLE_KINDS) if (t.endA.includes(a) && t.endB.includes(b)) expect(relationForTie(t.code, a, b)).toBeDefined();
        // With no stand-in rows the two tables do not meet at all.
        const raw = rawCopy();
        raw['role-kinds'].rows = [{ kind: 'OBJECT', standsFor: 'SETTING', reason: 'x', shownBy: [{ move: 'WAKE_IN_A_STRANGE_PLACE', slot: 'place', passage: INF_4_1 }] }];
        const { tables } = parseReviewedTables(raw);
        expect(tables === null ? null : tiePairsOnlyByStandIn(tables)).toEqual([]);
    });

    it('a move’s beat function, a tie’s relation type and a role’s fields come from their tables', () => {
        expect(beatFunctionOf('RECOGNISE_BY_A_SIGN')).toBe('reveals');
        expect(relationForTie('GUIDANCE', 'CHARACTER', 'CHARACTER')).toEqual({ relationType: 'mentor_of', from: 'A' });
        expect(relationForTie('AUTHORITY', 'FACTION', 'CHARACTER')).toEqual({ relationType: 'answers_to', from: 'B' });
        expect(relationForTie('LOVE', 'CHARACTER', 'FACTION')).toBeUndefined();
        expect(fieldsForRole('CHARACTER')).toEqual(['role', 'want', 'need']);
    });

    it('the module reads its tables from the directory the population names', () => {
        // The loader imports one file per built table; a moved file would leave the import, and the directory check, wrong.
        expect(BUILT_TABLE_FILES.map((f) => path.posix.join(RELATIONS_DIR, f)).every((f) => repoRelativeFiles().includes(f))).toBe(true);
    });
});

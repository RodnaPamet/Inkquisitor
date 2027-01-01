/**
 * 12.5a (D74, D75): a game is questioned with packs of its own. Eleven craft packs, one per shipped game kind; one
 * relations pack for the links a game's templates declare, over exactly their four keys; and four voices, each with its
 * own situations. Words a player reads are asked for OPEN and never suggested: the rule is the code's
 * (`openOnlyKeysOf`, the `PLAYER_TEXT` strip), never the model's alone. A book's packs, voices and prompt are unchanged
 * (`tests/unit/medium/book-unchanged.test.ts`, `tests/guards/evaluation-records-current.test.ts`).
 */
import * as fs from 'node:fs';
import * as path from 'node:path';
import { BOOK_KINDS, INTERVIEWABLE_GAME_KINDS, SHIPPED_GAME_KINDS, isInterviewableKind } from '@/lib/bible/kinds';
import { getTemplate, relationFieldKeysFor } from '@/lib/bible/templates';
import type { FieldDef } from '@/lib/bible/template-schema';
import { openOnlyKeysOf, playerTextKeysOf, STRIP_BEHAVIOURS, validateCandidate, type Candidate, type ValidationContext } from '@/lib/interview/candidates';
import { resolveDials } from '@/lib/interview/dial-settings';
import { refKey } from '@/lib/interview/frontier';
import { packNamesFor, relationPackOptions } from '@/lib/interview/pack-mount';
import { GAME_RELATIONS_PACK_NAME, PACKS_DIR, getPacks, isGamePackFile, parseRelationsPack, relationPackNameOf, RELATIONS_PACK_NAME } from '@/lib/interview/packs';
import { judgedPackNames, packMountsAtStart } from '@/lib/interview/pack-mount';
import { processSharedMap } from '@/lib/process-shared-cache';
import { packForSubject, produceRound, type RoundElement, type RoundInput } from '@/lib/interview/round';
import { GAME_PERSONA_KEYS, PANEL_PERSONA_KEYS, PERSONA_KEYS, personaInMedium, personasFor } from '@/lib/interview/vocabulary';
import { dataBlocks, fakeGenerator } from '../../helpers/fake-question-generator';

const packs = getPacks();

describe('the packs a game is questioned with', () => {
    it('every shipped game kind can be asked about, and has a craft pack under game/craft that says once it is a game', () => {
        expect([...INTERVIEWABLE_GAME_KINDS]).toEqual([...SHIPPED_GAME_KINDS]);
        for (const kind of SHIPPED_GAME_KINDS) {
            expect(isInterviewableKind(kind)).toBe(true);
            const file = packs.files[`craft-${kind.toLowerCase()}`];
            expect(file.dir).toBe(path.join('game', 'craft', kind.toLowerCase()));
            expect(packs.craftEvals[kind]).toHaveLength(12);
            expect(packs.craft[kind].text.match(/The author is designing a game/g)).toHaveLength(1);
            // Every field but the author's own filing is covered.
            expect([...packs.craft[kind].coverage]).toEqual(getTemplate(kind).fields.filter((f) => f.key !== 'tags').map((f) => f.key));
        }
    });

    it('an example on a figure, a condition or words a player reads is OPEN, and asks for the words or the reason with the figure', () => {
        for (const kind of SHIPPED_GAME_KINDS) {
            const fields = getTemplate(kind).fields as unknown as FieldDef[];
            const openOnly = openOnlyKeysOf(fields);
            const playerText = playerTextKeysOf(fields);
            for (const e of packs.craft[kind].examples.filter((x) => x.keys.some((k) => openOnly.has(k)))) {
                expect([kind, e.keys, e.kind]).toEqual([kind, e.keys, 'OPEN']);
                const field = fields.find((f) => f.key === e.keys[0])!;
                if (playerText.has(field.key)) expect(e.text).toMatch(/your exact words|word for word as you want it/);
                if (field.type === 'number') expect(e.text).toMatch(/, and (why|what|how|does)/);
                if (field.type === 'condition') expect(e.text).toMatch(/every one of those needed, or any one of them/);
            }
        }
    });

    it('a game’s relations pack covers exactly the four keys a game’s links declare, and a fifth refuses it at load', () => {
        const pack = packs.gameRelations;
        expect([...pack.coverage].sort()).toEqual([...relationFieldKeysFor('GAME').keys].sort());
        expect([...pack.coverage].sort()).toEqual(['amount', 'chance', 'needs', 'why_it_matters']);
        expect(packs.gameRelationEvals.map((c) => c.id)).toEqual(Array.from({ length: 12 }, (_, i) => `game-relations-${String(i + 1).padStart(2, '0')}`));
        const raw = fs.readFileSync(path.join(PACKS_DIR, 'game', 'relations', 'PACK.md'), 'utf8');
        expect(() => parseRelationsPack(raw.replace('  - needs\n', '  - needs\n  - nature\n'), GAME_RELATIONS_PACK_NAME)).toThrow(/coverage names a key the template lacks|every relation field key/);
        // A figure's example in another kind is refused too.
        expect(() => parseRelationsPack(raw.replace('2. [OPEN] (amount)', '2. [SCENARIO] (amount)'), GAME_RELATIONS_PACK_NAME)).toThrow(/OPEN question only/);
        // The story's pack is read as it always was.
        expect(packs.relations.name).toBe(RELATIONS_PACK_NAME);
    });

    it('a link a game template declares is asked with the game’s pack; a story’s link, and `related_to` from a game kind, with the story’s', () => {
        expect(relationPackNameOf('ITEM', 'opens')).toBe(GAME_RELATIONS_PACK_NAME);
        expect(relationPackNameOf('LEVEL', 'set_in')).toBe(GAME_RELATIONS_PACK_NAME);
        expect(relationPackNameOf('ITEM', 'related_to')).toBe(RELATIONS_PACK_NAME);
        expect(relationPackNameOf('CHARACTER', 'loves')).toBe(RELATIONS_PACK_NAME);
        const subject = (fromKind: 'ITEM' | 'CHARACTER', type: string) => ({ kind: fromKind, relation: { fromKind, type } as never });
        expect(packForSubject(subject('ITEM', 'opens'), packs.craft, packs.relations, packs.scene, packs.gameRelations)).toBe(packs.gameRelations);
        expect(packForSubject(subject('ITEM', 'related_to'), packs.craft, packs.relations, packs.scene, packs.gameRelations)).toBe(packs.relations);
        expect(packForSubject(subject('CHARACTER', 'loves'), packs.craft, packs.relations, packs.scene, packs.gameRelations)).toBe(packs.relations);
        expect(relationPackOptions([{ fromKind: 'ITEM', type: 'related_to' }])).toEqual({ relations: true, gameRelations: false });
        expect(packNamesFor([], [], relationPackOptions([{ fromKind: 'ITEM', type: 'opens' }]))).toEqual([GAME_RELATIONS_PACK_NAME]);
    });

    it('four voices of a game, each with its own three situations, all on a game’s entries', () => {
        for (const key of GAME_PERSONA_KEYS) {
            expect(packs.files[`persona-${key}`].dir).toBe(path.join('game', 'personas', key));
            expect(packs.personaEvals[key].length).toBeLessThanOrEqual(10);
            const own = packs.personaSituations[key];
            expect(own).toBeDefined();
            for (const s of Object.values(own!)) expect(SHIPPED_GAME_KINDS as readonly string[]).toContain(s.kind);
            expect(packs.personas[key].text.match(/The author is designing a game/g)).toHaveLength(1);
        }
    });
});

describe('which voices question which project', () => {
    it('a game gets its four and the Socratic voice; a book exactly the nine it had', () => {
        expect([...personasFor('GAME')]).toEqual(['socratic', ...GAME_PERSONA_KEYS]);
        expect([...personasFor('BOOK')]).toEqual(['gentle-mentor', 'ruthless-editor', 'socratic', 'devils-advocate', 'target-reader', 'genre-specialist', ...PANEL_PERSONA_KEYS]);
        expect(PERSONA_KEYS.filter((k) => !personaInMedium('BOOK', k) && !personaInMedium('GAME', k))).toEqual([]);
    });

    it('a voice a default layer holds that the project does not have is dropped, the rest kept; the session’s own list is the caller’s', () => {
        const workspace = { personaKeys: ['gentle-mentor', 'socratic'] } as never;
        expect(resolveDials({ workspace }, 'GAME').settings.personaKeys).toEqual(['socratic']);
        expect(resolveDials({ workspace }, 'BOOK').settings.personaKeys).toEqual(['gentle-mentor', 'socratic']);
        expect(resolveDials({ workspace }).settings.personaKeys).toEqual(['gentle-mentor', 'socratic']);
        expect(resolveDials({ book: { personaKeys: ['game-producer'] } as never }, 'BOOK').settings.personaKeys).toEqual([]);
        expect(resolveDials({ session: { personaKeys: ['game-producer'] } as never, workspace }, 'GAME').settings.personaKeys).toEqual(['game-producer']);
    });
});

describe('words a player reads (D75)', () => {
    const EL = 'el-item';
    const fields = getTemplate('ITEM').fields as unknown as FieldDef[];
    const candidate = (over: Partial<Candidate>): Candidate => ({
        elementId: EL,
        targetsFieldKeys: ['shown_name'],
        mode: 'FRONTIER',
        kind: 'OPEN',
        text: 'What name does the player read for this item, in your exact words?',
        options: null,
        scaleLabels: null,
        challengeQuote: null,
        recommendedAnswer: null,
        recommendationBasis: null,
        rationale: null,
        personaKey: null,
        ...over,
    });
    const ctx = (offerRecommended: boolean): ValidationContext => ({
        detail: 3,
        offerRecommended,
        elements: new Map([[EL, { elementId: EL, fieldKeys: new Set(fields.map((f) => f.key)), openOnlyKeys: openOnlyKeysOf(fields), playerTextKeys: playerTextKeysOf(fields), storedText: new Map([['use', 'Opens the old gate.']]) }]]),
        assignments: new Map([refKey({ elementId: EL, fieldKey: 'shown_name' }), refKey({ elementId: EL, fieldKey: 'use' })].map((k) => [k, null])),
        challenge: null,
        answerText: new Map(),
    });

    it('take an OPEN question only, and never keep a suggestion, whatever the toggle and the basis say', () => {
        expect([...playerTextKeysOf(fields)].sort()).toEqual(['shown_name', 'shown_text']);
        expect(validateCandidate(candidate({ kind: 'CHOICE', text: 'Which name does the player read?', options: ['Brass key', 'Old key', 'Gate key'] }), ctx(true))).toEqual({ ok: false, reason: 'KIND_NOT_ALLOWED' });
        const rec = validateCandidate(candidate({ recommendedAnswer: 'The Gatekeeper’s Key', recommendationBasis: { fieldKeys: ['use'], answerIds: [] } }), ctx(true));
        expect(rec).toMatchObject({ ok: true, stripped: 'PLAYER_TEXT', candidate: { recommendedAnswer: null } });
        expect(validateCandidate(candidate({ recommendedAnswer: 'x' }), ctx(false))).toMatchObject({ ok: true, stripped: 'PLAYER_TEXT' });
        expect(STRIP_BEHAVIOURS.PLAYER_TEXT).toBe('SUGGESTS_PLAYER_TEXT');
        // Another field of the same entry keeps its suggestion when it rests on what is stored.
        expect(validateCandidate(candidate({ targetsFieldKeys: ['use'], text: 'What is it used for?', recommendedAnswer: 'Opens the old gate.', recommendationBasis: { fieldKeys: ['use'], answerIds: [] } }), ctx(true))).toMatchObject({ ok: true, stripped: null });
    });

    it('in a round, the name a player reads is asked OPEN with no options and no suggestion, and the call is told so as data', async () => {
        const element: RoundElement = { elementId: EL, kind: 'ITEM', name: 'Brass key', customLabel: null, fields, storedText: new Map([['use', 'Opens the old gate.']]) };
        const gen = fakeGenerator({ mutate: (q) => ({ ...q, recommendedAnswer: 'The Gatekeeper’s Key', recommendationBasis: { fieldKeys: ['use'], answerIds: [] } }) });
        const input: RoundInput = {
            bookId: 'game-1',
            dials: { depth: 5, detail: 3 },
            offerRecommended: true,
            preferChoice: false,
            personaKeys: [],
            plan: { targets: [{ elementId: EL, fieldKey: 'shown_name', kind: 'ITEM', level: 1, required: false, personaKey: null }], challenge: null } as unknown as RoundInput['plan'],
            elements: [element],
            related: [],
            sessionAnswers: [],
            asked: [],
            packs,
        };
        const out = await produceRound(input, { generator: gen });
        expect(out.questions).toHaveLength(1);
        expect(out.questions[0]).toMatchObject({ kind: 'OPEN', options: null, recommendedAnswer: null });
        expect(out.metrics.recommendationsStripped).toEqual({ PLAYER_TEXT: 1 });
        const targets = JSON.parse(dataBlocks(gen.calls[0]).get('targets.1')!) as { open_only: Record<string, unknown> };
        expect(targets.open_only).toEqual({ shown_name: { takes: 'player_text', kind: 'OPEN', recommendation: 'none' } });
    });
});

it('no story kind gained a game pack, and the story’s packs are where they were', () => {
    for (const kind of BOOK_KINDS) expect(packs.files[`craft-${kind.toLowerCase()}`].dir).toBe(path.join('craft', kind.toLowerCase()));
});

it('the start-up report and the launch judge a book’s packs, and a game’s once games are released (their structural records hold no launch back while games are dark)', () => {
    const judged = judgedPackNames(packs, false);
    expect(judged).toHaveLength(27);
    expect(judged.filter((n) => isGamePackFile(packs.files[n]))).toEqual([]);
    expect(judgedPackNames(packs, true)).toHaveLength(43);
});

it('the start-up check replays every pack, a game’s too, so a game’s first session replays none inside its transaction; it answers only the judged ones', async () => {
    // The verdicts the code under test makes, in the one map every module graph reads (`pack-mount.ts`).
    const verdicts = processSharedMap<unknown>('pack-mount-verdicts');
    verdicts.clear();
    const answered = await packMountsAtStart(packs, 'structural', false);
    expect([...answered.keys()].sort()).toEqual(judgedPackNames(packs, false).sort());
    const warmed = (name: string) => [...verdicts.keys()].some((k) => k.startsWith('structural\u0000') && k.includes(`\u0000${name}\u0000${packs.files[name].contentHash}\u0000`));
    expect(Object.keys(packs.files).filter((name) => !warmed(name))).toEqual([]);
    expect(Object.keys(packs.files).filter((name) => isGamePackFile(packs.files[name]))).toHaveLength(16);
}, 120_000);

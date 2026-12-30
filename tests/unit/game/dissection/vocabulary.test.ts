/**
 * The game vocabulary (17.1): its closed lists are exactly the specification's, written out here (the eleven role
 * kinds, the twenty-seven moves in their five groups, the six ties, the eight constraints, the two orders); every code
 * is stored under a namespace of its own, so the one code it shares with the story vocabulary is never mistaken for it;
 * it imports nothing, the frozen story vocabulary least of all; its structural rules refuse a planted broken move; and
 * its wording names no framework and none of the words the product never prints about a studied game.
 */
import { builtinModules } from 'node:module';
import * as fs from 'node:fs';
import * as path from 'node:path';
import {
    GAME_CODE_PREFIX,
    GAME_CONSTRAINT_CODES,
    GAME_CONSTRAINTS,
    GAME_LOCK_MOVES,
    GAME_MOVE_CODES,
    GAME_MOVE_GROUP_LABELS,
    GAME_MOVE_GROUPS,
    GAME_MOVES,
    GAME_MOVES_BY_GROUP,
    GAME_ORDER_DEFINITIONS,
    GAME_ORDERS,
    GAME_PART_STATES,
    GAME_ROLE_KIND_DEFS,
    GAME_ROLE_KINDS,
    GAME_TIE_CODES,
    GAME_TIES,
    GAME_VOCABULARY,
    gameCode,
    gameCodeOf,
    gameMoveOf,
    gameRoleKindOf,
    gameTieOf,
    gameVocabularyProblems,
    type GameMoveDef,
    type GameVocabularyShape,
} from '@/lib/game/dissection/vocabulary';
import { MOVE_CODES } from '@/lib/patterns/vocabulary';
import { frameworkNamesIn, frameworkNamesInFile, stringsIn } from '../../../helpers/banned-framework-terms';
import { reachFrom, specifiersOf } from '../../../helpers/client-import-graph';

const DISSECTION = path.join(process.cwd(), 'src/lib/game/dissection');
const VOCABULARY_FILE = path.join(DISSECTION, 'vocabulary.ts');

describe('the closed lists are the specification\'s', () => {
    it('eleven role kinds', () => {
        expect(GAME_ROLE_KINDS).toEqual(['PLAYER', 'OPPONENT', 'HELPER', 'PLACE', 'ITEM', 'RESOURCE', 'ABILITY', 'SKILL', 'GOAL', 'RULE', 'SCREEN']);
    });

    it('twenty-seven moves, in five groups', () => {
        expect(GAME_MOVE_GROUPS).toEqual(['ECONOMY', 'PROGRESS', 'TEACHING_AND_PRESSURE', 'FAILURE', 'STORY']);
        expect(Object.fromEntries(GAME_MOVE_GROUPS.map((g) => [g, GAME_MOVES_BY_GROUP[g].map((m) => m.code)]))).toEqual({
            ECONOMY: ['EARN', 'SPEND', 'TURN_INTO', 'LOSE', 'STORE', 'REFILL'],
            PROGRESS: ['OPEN_THE_WAY', 'BAR_THE_WAY', 'GROW_STRONGER', 'CHOOSE_ONE_PATH', 'FINISH_A_GOAL'],
            TEACHING_AND_PRESSURE: ['SHOW_HOW', 'LET_TRY_SAFELY', 'TEST_A_SKILL', 'COMBINE_SKILLS', 'WARN_OF_AN_ATTACK', 'RAISE_THE_PRESSURE', 'GIVE_A_REST'],
            FAILURE: ['FAIL', 'PAY_FOR_FAILURE', 'TRY_AGAIN', 'SAVE_PROGRESS'],
            STORY: ['TELL_IN_A_SCENE', 'TELL_THROUGH_THE_PLACE', 'TELL_THROUGH_AN_ITEM', 'TELL_WHILE_PLAYING', 'LET_THE_PLAYER_DECIDE'],
        });
        expect(GAME_MOVE_CODES).toHaveLength(27);
        expect(Object.keys(GAME_MOVE_GROUP_LABELS)).toEqual([...GAME_MOVE_GROUPS]);
    });

    it('six ties, one of them symmetric', () => {
        expect(GAME_TIE_CODES).toEqual(['NEEDS', 'COUNTERS', 'IMPROVES', 'CONTAINS', 'COMPETES_WITH', 'SHOWN_BY']);
        expect(GAME_TIES.filter((t) => t.symmetric).map((t) => t.code)).toEqual(['COMPETES_WITH']);
    });

    it('eight constraints, each that reads an order tagged so, and two orders that are defined apart', () => {
        expect(GAME_CONSTRAINT_CODES).toEqual(['BEFORE', 'AFTER', 'DISTINCT', 'SAME', 'INSIDE', 'NOT', 'NOT_BETWEEN', 'LEADS_BACK_TO']);
        expect(GAME_CONSTRAINTS.filter((c) => c.ordered).map((c) => c.code)).toEqual(['BEFORE', 'AFTER', 'NOT_BETWEEN']);
        expect(GAME_ORDERS).toEqual(['CAPTURED', 'FIXED']);
        expect(Object.keys(GAME_ORDER_DEFINITIONS)).toEqual([...GAME_ORDERS]);
        expect(GAME_ORDER_DEFINITIONS.FIXED).toMatch(/lock/);
        expect(GAME_PART_STATES).toEqual(['READ', 'CUT']);
    });

    it('SKILL is what the person learns, and an ability what the one being played can do', () => {
        const by = Object.fromEntries(GAME_ROLE_KIND_DEFS.map((k) => [k.code, k.definition]));
        expect(by.SKILL).toMatch(/person at the controls learns/);
        expect(by.ABILITY).toMatch(/one being played can do/);
    });

    it('the moves that are evidence of a lock are the two that open and bar the way', () => {
        expect(GAME_LOCK_MOVES).toEqual(['OPEN_THE_WAY', 'BAR_THE_WAY']);
    });
});

describe('a namespace of its own', () => {
    it('stores every code under the prefix, and reads none without it', () => {
        expect(GAME_CODE_PREFIX).toBe('game:');
        expect(gameCode('BAR_THE_WAY')).toBe('game:BAR_THE_WAY');
        expect(gameCodeOf('game:BAR_THE_WAY')).toBe('BAR_THE_WAY');
        for (const not of ['BAR_THE_WAY', 'Game:BAR_THE_WAY', 'game:', 'game:bar_the_way', 'game: BAR_THE_WAY', 'story:BAR_THE_WAY', null, 7]) expect(gameCodeOf(not)).toBeNull();
        expect(gameMoveOf('game:BAR_THE_WAY')?.code).toBe('BAR_THE_WAY');
        expect(gameMoveOf('BAR_THE_WAY')).toBeNull();
        expect(gameRoleKindOf('game:PLACE')).toBe('PLACE');
        expect(gameRoleKindOf('PLACE')).toBeNull();
        expect(gameTieOf('game:NEEDS')?.code).toBe('NEEDS');
        // A code of one list is not a code of another.
        expect(gameMoveOf('game:NEEDS')).toBeNull();
        expect(gameTieOf('game:EARN')).toBeNull();
        expect(gameRoleKindOf('game:EARN')).toBeNull();
    });

    it('shares a bare code with the story vocabulary, which is why the prefix is there, and no stored one', () => {
        const shared = GAME_MOVE_CODES.filter((c) => (MOVE_CODES as readonly string[]).includes(c));
        expect(shared).toContain('BAR_THE_WAY');
        expect(GAME_MOVE_CODES.map(gameCode).filter((c) => (MOVE_CODES as readonly string[]).includes(c))).toEqual([]);
    });

    it('imports nothing: not the frozen story vocabulary, not a package, not a built-in', () => {
        expect(specifiersOf(VOCABULARY_FILE)).toEqual([]);
        expect(fs.readFileSync(VOCABULARY_FILE, 'utf8')).not.toMatch(/^\s*import\b|\brequire\(|\bimport\(/m);
    });

    it('no module of the game dissection imports the story vocabulary, and the story side imports none of them', () => {
        const mine = fs.readdirSync(DISSECTION).filter((f) => f.endsWith('.ts')).map((f) => path.join(DISSECTION, f));
        expect(mine.length).toBeGreaterThanOrEqual(4);
        const naming = mine.filter((f) => specifiersOf(f).some((s) => /patterns\/vocabulary/.test(s)));
        expect(naming).toEqual([]);
        const story = fs.readdirSync(path.join(process.cwd(), 'src/lib/patterns')).filter((f) => f.endsWith('.ts')).map((f) => path.join(process.cwd(), 'src/lib/patterns', f));
        expect(story.filter((f) => specifiersOf(f).some((s) => /game\/dissection/.test(s)))).toEqual([]);
    });

    it('nothing of the story side loads with the game side: no dissection module reaches a module of src/lib/patterns, by any path', () => {
        const mine = fs.readdirSync(DISSECTION).filter((f) => f.endsWith('.ts')).map((f) => path.join(DISSECTION, f));
        const reach = reachFrom(mine);
        const story = [...reach.reached.keys()].filter((f) => f.split(path.sep).join('/').includes('/src/lib/patterns/'));
        expect(story.map((f) => reach.via(f))).toEqual([]);
        // The walk does follow an import: it reaches the engine the input shape is written for.
        expect([...reach.reached.keys()].some((f) => f.split(path.sep).join('/').includes('/src/lib/tensor-logic/'))).toBe(true);
    });

    it('the dissection modules stay client-safe: their import closure reaches no Node built-in, and no package but zod', () => {
        const roots = ['vocabulary.ts', 'role-kinds.ts', 'content-hash.ts', 'input-shape.ts', 'evidence.ts'].map((f) => path.join(DISSECTION, f));
        const reach = reachFrom(roots);
        const builtins = new Set(builtinModules);
        const outside = reach.unresolved.filter((u) => u.spec !== 'zod').map((u) => `${reach.via(u.module)}: ${u.spec}${u.spec.startsWith('node:') || builtins.has(u.spec) ? ' (a Node built-in)' : ''}`);
        expect(outside).toEqual([]);
    });
});

describe('the structural rules', () => {
    it('the committed vocabulary breaks none', () => {
        expect(gameVocabularyProblems()).toEqual([]);
    });

    const withMove = (move: GameMoveDef): GameVocabularyShape => ({ ...GAME_VOCABULARY, moves: [...GAME_VOCABULARY.moves, move] });
    const good: GameMoveDef = { code: 'WAIT_A_TURN', group: 'ECONOMY', label: 'wait a turn', definition: 'The player lets a turn go by.', slots: [{ key: 'who', accepts: ['PLAYER'], required: true }] };

    it('accepts a well-formed move', () => {
        expect(gameVocabularyProblems(withMove(good))).toEqual([]);
    });

    it.each([
        ['a code used twice', { ...good, code: 'EARN' }, /used twice/],
        ['a code a tie already uses', { ...good, code: 'NEEDS' }, /used twice/],
        ['a code that is not upper snake', { ...good, code: 'waitATurn' }, /upper snake/],
        ['a label with a capital', { ...good, label: 'Wait a turn' }, /lower case/],
        ['two sentences for a definition', { ...good, definition: 'The player waits. A turn goes by.' }, /one sentence/],
        ['no definition', { ...good, definition: ' ' }, /one sentence/],
        ['a group that is none of the five', { ...good, group: 'COMBAT' }, /not a group/],
        ['a first slot that may be left out', { ...good, slots: [{ key: 'who', accepts: ['PLAYER'], required: false }] }, /first slot is required/],
        ['a slot key twice', { ...good, slots: [{ key: 'who', accepts: ['PLAYER'], required: true }, { key: 'who', accepts: ['HELPER'], required: false }] }, /slot who twice/],
        ['a slot key that is not lower-case letters', { ...good, slots: [{ key: 'the_one', accepts: ['PLAYER'], required: true }] }, /lower-case letters/],
        ['a slot that accepts a kind twice', { ...good, slots: [{ key: 'who', accepts: ['PLAYER', 'PLAYER'], required: true }] }, /role kind twice/],
        ['a slot that accepts what is no role kind', { ...good, slots: [{ key: 'who', accepts: ['CHARACTER'], required: true }] }, /CHARACTER is not a role kind/],
        ['`takes` given to what cannot be held', { ...good, slots: [{ key: 'takes', accepts: ['PLACE'], required: true }] }, /only what can be held/],
        ['five slots', { ...good, slots: ['aa', 'bb', 'cc', 'dd', 'ee'].map((key) => ({ key, accepts: ['PLAYER'], required: true })) }, /one to four slots/],
    ])('%s is refused', (_name, move, problem) => {
        expect(gameVocabularyProblems(withMove(move as unknown as GameMoveDef)).join('\n')).toMatch(problem);
    });

    it('a symmetric tie joins the same kinds at both ends', () => {
        const broken: GameVocabularyShape = { ...GAME_VOCABULARY, ties: GAME_VOCABULARY.ties.map((t) => (t.code === 'COMPETES_WITH' ? { ...t, endB: ['RESOURCE'] } : t)) };
        expect(gameVocabularyProblems(broken).join('\n')).toMatch(/symmetric tie joins the same kinds/);
    });

    it('every move that says "this turns into that" names both ends by the two shared slot keys', () => {
        expect(GAME_MOVES.filter((m) => m.slots.some((s) => s.key === 'takes') && m.slots.some((s) => s.key === 'gives')).map((m) => m.code)).toEqual(['EARN', 'SPEND', 'TURN_INTO', 'GROW_STRONGER']);
    });
});

describe('the wording', () => {
    const words = stringsIn(GAME_VOCABULARY);

    it('names no framework, as written and as the file is read', () => {
        expect(words.length).toBeGreaterThan(100);
        expect(frameworkNamesIn(words.join('\n'))).toEqual([]);
        expect(frameworkNamesInFile(VOCABULARY_FILE, fs.readFileSync(VOCABULARY_FILE, 'utf8'))).toEqual([]);
    });

    it('never prints the words the product does not say of a studied game, in the vocabulary or the role-kinds table', () => {
        const table = fs.readFileSync(path.join(DISSECTION, 'role-kinds.json'), 'utf8');
        const never = /\blegal(?:ly)?\b|\bsafe\b|\bcleared\b|copyright[- ]free|clean[- ]room/i;
        expect([...words, ...stringsIn(JSON.parse(table))].filter((w) => never.test(w))).toEqual([]);
    });

    it('a definition says what can be seen to happen: none names a feeling or what the makers meant', () => {
        const feeling = /\b(?:feels?|felt|fun|enjoy\w*|excit\w*|satisf\w*|frustrat\w*|intend\w*|meant|designed to)\b/i;
        expect([...GAME_MOVES, ...GAME_TIES].filter((d) => feeling.test(d.definition)).map((d) => d.code)).toEqual([]);
    });
});

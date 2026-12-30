/**
 * THE GAME VOCABULARY (Phase 17.1; D81): the closed set of words a studied game is described in. A module of its own
 * beside the story one (`src/lib/patterns/vocabulary.ts`), which is frozen (D67): nothing is imported from it and
 * nothing is added to it, so no story prompt's hash moves when a word here does.
 *
 *   GAME_ROLE_KINDS    what a thing in a game may be (11)
 *   GAME_MOVES         what happens in a game, as a typed event with one to four named slots (27, in five groups)
 *   GAME_TIES          the standing bonds between two things (6)
 *   GAME_CONSTRAINTS   what a pattern may say beside its moves and ties (8); every one that reads an order names it,
 *                      CAPTURED or FIXED
 *
 * NAMES. `BAR_THE_WAY` is a story code too, so this vocabulary has a namespace of its own: every type here begins with
 * `Game`, and every code is STORED with the prefix `game:` (`gameCode`, `GAME_CODE_PREFIX`): a role kind, a move and a
 * tie alike. A stored code without the prefix is not one of ours (`gameCodeOf` answers null).
 *
 * WORDING (hazards 3 and 5 of the roadmap). Every label and definition is written by us, in plain words, and none is
 * taken from a published way of describing games, a book of patterns or mechanisms, a tool's diagram language or a
 * player-type scheme. Plain words (loop, mechanic, economy, quest, boss) are ordinary English and stay allowed; the
 * names the product never says are `FRAMEWORK_NAMES` (`tests/helpers/banned-framework-terms.ts`), and this file is
 * scanned for them (`GAME_REVIEWED_PATHS`). A definition says what can be SEEN to happen. What a player feels is the
 * player's own report, and what a maker meant is unknown until someone says it: no code here names a feeling or an
 * intention.
 *
 * SKILL is what the PERSON learns (to dodge, to read a sign, to plan a route). ABILITY is what the thing they play can
 * do (a double jump, a spell). A lesson teaches a skill; a game hands out an ability.
 *
 * Client-safe: plain data, types and small pure helpers; it imports nothing.
 */

// ─── The namespace ──────────────────────────────────────────────────────────────────────────────────────────────────

/** What every stored code of this vocabulary begins with. */
export const GAME_CODE_PREFIX = 'game:';

export type GameCode<Code extends string = string> = `game:${Code}`;

/** A code as it is stored: `game:EARN`. */
export function gameCode<Code extends string>(code: Code): GameCode<Code> {
    return `${GAME_CODE_PREFIX}${code}`;
}

/** The bare code a stored one holds, or null when the value is not a stored code of this vocabulary's shape. */
export function gameCodeOf(stored: unknown): string | null {
    if (typeof stored !== 'string' || !stored.startsWith(GAME_CODE_PREFIX)) return null;
    const bare = stored.slice(GAME_CODE_PREFIX.length);
    return /^[A-Z][A-Z_]*$/.test(bare) ? bare : null;
}

// ─── Role kinds ─────────────────────────────────────────────────────────────────────────────────────────────────────

export interface GameRoleKindDef<Code extends string = string> {
    readonly code: Code;
    /** A short label in plain words, lower case. */
    readonly label: string;
    /** One sentence of our own. */
    readonly definition: string;
}

const ROLE_KIND_DEFS = [
    { code: 'PLAYER', label: 'player', definition: 'The one the person plays as, or the person at the controls where the game shows no one.' },
    { code: 'OPPONENT', label: 'opponent', definition: 'Someone or something that acts against the player.' },
    { code: 'HELPER', label: 'helper', definition: 'Someone or something that acts for the player without being played.' },
    { code: 'PLACE', label: 'place', definition: 'Somewhere the player can be: an area, a room, a level, a stretch of a map.' },
    { code: 'ITEM', label: 'item', definition: 'One thing the player can hold, use or wear, counted singly.' },
    { code: 'RESOURCE', label: 'resource', definition: 'Something the game counts in amounts, which goes up and down as the player plays.' },
    { code: 'ABILITY', label: 'ability', definition: 'Something the one being played can do, which the game gives, improves or takes away.' },
    { code: 'SKILL', label: 'skill', definition: 'Something the person at the controls learns to do, which no screen of the game holds.' },
    { code: 'GOAL', label: 'goal', definition: 'Something the game asks the player to bring about, with a way to tell that it was done.' },
    { code: 'RULE', label: 'rule', definition: 'A stated or observed regularity: when this happens, that follows.' },
    { code: 'SCREEN', label: 'screen', definition: 'A menu, a panel or a display the game shows outside or over its play.' },
] as const satisfies readonly GameRoleKindDef[];

export type GameRoleKind = (typeof ROLE_KIND_DEFS)[number]['code'];

export const GAME_ROLE_KIND_DEFS: readonly GameRoleKindDef<GameRoleKind>[] = ROLE_KIND_DEFS;
export const GAME_ROLE_KINDS = ROLE_KIND_DEFS.map((k) => k.code) as unknown as readonly [GameRoleKind, ...GameRoleKind[]];

export function isGameRoleKind(value: unknown): value is GameRoleKind {
    return typeof value === 'string' && (GAME_ROLE_KINDS as readonly string[]).includes(value);
}

/** The role kind a stored code (`game:PLACE`) names, or null. */
export function gameRoleKindOf(stored: unknown): GameRoleKind | null {
    const bare = gameCodeOf(stored);
    return isGameRoleKind(bare) ? bare : null;
}

// ─── Moves ──────────────────────────────────────────────────────────────────────────────────────────────────────────

/** The five groups the moves are written in, in the order a reader meets them. */
export const GAME_MOVE_GROUPS = ['ECONOMY', 'PROGRESS', 'TEACHING_AND_PRESSURE', 'FAILURE', 'STORY'] as const;
export type GameMoveGroup = (typeof GAME_MOVE_GROUPS)[number];

export const GAME_MOVE_GROUP_LABELS: Readonly<Record<GameMoveGroup, string>> = {
    ECONOMY: 'economy',
    PROGRESS: 'progress',
    TEACHING_AND_PRESSURE: 'teaching and pressure',
    FAILURE: 'failure',
    STORY: 'story',
};

export interface GameMoveSlot {
    /** Lower-case letters: the slot's relation is named after it. */
    readonly key: string;
    readonly accepts: readonly [GameRoleKind, ...GameRoleKind[]];
    readonly required: boolean;
}

/** One to four slots. */
export type GameMoveSlots =
    | readonly [GameMoveSlot]
    | readonly [GameMoveSlot, GameMoveSlot]
    | readonly [GameMoveSlot, GameMoveSlot, GameMoveSlot]
    | readonly [GameMoveSlot, GameMoveSlot, GameMoveSlot, GameMoveSlot];

export interface GameMoveDef<Code extends string = string> {
    readonly code: Code;
    readonly group: GameMoveGroup;
    /** A short label in plain words, lower case. */
    readonly label: string;
    /** One sentence of our own, about what can be seen to happen. */
    readonly definition: string;
    readonly slots: GameMoveSlots;
}

const PLAYER = 'PLAYER';
const OPPONENT = 'OPPONENT';
const HELPER = 'HELPER';
const PLACE = 'PLACE';
const ITEM = 'ITEM';
const RESOURCE = 'RESOURCE';
const ABILITY = 'ABILITY';
const SKILL = 'SKILL';
const GOAL = 'GOAL';
const RULE = 'RULE';
const SCREEN = 'SCREEN';

/**
 * TWO SLOT KEYS MEAN THE SAME IN EVERY MOVE THAT HAS THEM, and the input shape reads them by name
 * (`./input-shape.ts`, LEADS_BACK_TO):
 *   takes   what the action uses, uses up or takes away
 *   gives   what the action yields
 * An occurrence that fills both says "this turns into that".
 */
export const GAME_SLOT_TAKES = 'takes';
export const GAME_SLOT_GIVES = 'gives';

/**
 * THREE MORE ARE READ BY NAME, on the two moves that are evidence of a lock (`GAME_LOCK_MOVES`), where the input shape
 * asks what a fixed order rests on:
 *   opens, bars   the way that was opened, or was barred
 *   needs         what the way cannot be taken without
 */
export const GAME_SLOT_OPENS = 'opens';
export const GAME_SLOT_BARS = 'bars';
export const GAME_SLOT_NEEDS = 'needs';

const MOVE_DEFS = [
    // ---- Economy
    {
        code: 'EARN',
        group: 'ECONOMY',
        label: 'earn',
        definition: 'The player comes to hold more of something through what they did.',
        slots: [
            { key: 'gives', accepts: [RESOURCE, ITEM, ABILITY], required: true },
            { key: 'takes', accepts: [RESOURCE, ITEM, ABILITY], required: false },
            { key: 'source', accepts: [PLACE, OPPONENT, HELPER, GOAL, SCREEN], required: false },
        ],
    },
    {
        code: 'SPEND',
        group: 'ECONOMY',
        label: 'spend',
        definition: 'The player gives something up by choice, usually for something else.',
        slots: [
            { key: 'takes', accepts: [RESOURCE, ITEM], required: true },
            { key: 'gives', accepts: [RESOURCE, ITEM, ABILITY], required: false },
            { key: 'source', accepts: [PLACE, HELPER, SCREEN], required: false },
        ],
    },
    {
        code: 'TURN_INTO',
        group: 'ECONOMY',
        label: 'turn into',
        definition: 'One thing is changed into another by a step the game provides.',
        slots: [
            { key: 'takes', accepts: [RESOURCE, ITEM, ABILITY], required: true },
            { key: 'gives', accepts: [RESOURCE, ITEM, ABILITY], required: true },
            { key: 'source', accepts: [PLACE, HELPER, SCREEN], required: false },
        ],
    },
    {
        code: 'LOSE',
        group: 'ECONOMY',
        label: 'lose',
        definition: 'Something the player held is taken away without their choosing it.',
        slots: [
            { key: 'takes', accepts: [RESOURCE, ITEM, ABILITY], required: true },
            { key: 'cause', accepts: [OPPONENT, PLACE, RULE], required: false },
        ],
    },
    {
        code: 'STORE',
        group: 'ECONOMY',
        label: 'store',
        definition: 'The player puts something by, where it is kept until they take it out again.',
        slots: [
            { key: 'what', accepts: [RESOURCE, ITEM], required: true },
            { key: 'where', accepts: [PLACE, SCREEN, ITEM], required: false },
        ],
    },
    {
        code: 'REFILL',
        group: 'ECONOMY',
        label: 'refill',
        definition: 'Something that was run down comes back, in time or at a set point.',
        slots: [
            { key: 'gives', accepts: [RESOURCE, ABILITY], required: true },
            { key: 'source', accepts: [PLACE, ITEM, HELPER, RULE], required: false },
        ],
    },
    // ---- Progress
    {
        code: 'OPEN_THE_WAY',
        group: 'PROGRESS',
        label: 'open the way',
        definition: 'Something that could not be reached or used before now can be.',
        slots: [
            { key: 'opens', accepts: [PLACE, SCREEN, GOAL, ABILITY], required: true },
            { key: 'needs', accepts: [ITEM, ABILITY, RESOURCE, SKILL, GOAL, OPPONENT], required: false },
        ],
    },
    {
        code: 'BAR_THE_WAY',
        group: 'PROGRESS',
        label: 'bar the way',
        definition: 'The game keeps the player from going on until something is had or done.',
        slots: [
            { key: 'bars', accepts: [PLACE, SCREEN, GOAL], required: true },
            { key: 'needs', accepts: [ITEM, ABILITY, RESOURCE, SKILL, GOAL, OPPONENT], required: false },
        ],
    },
    {
        code: 'GROW_STRONGER',
        group: 'PROGRESS',
        label: 'grow stronger',
        definition: 'Someone or something on the player\u2019s side becomes able to do more, and stays so.',
        slots: [
            { key: 'who', accepts: [PLAYER, HELPER, ABILITY, ITEM], required: true },
            { key: 'takes', accepts: [RESOURCE, ITEM], required: false },
            { key: 'gives', accepts: [ABILITY], required: false },
        ],
    },
    {
        code: 'CHOOSE_ONE_PATH',
        group: 'PROGRESS',
        label: 'choose one path',
        definition: 'The player takes one of several ways on, and at least one of the others closes.',
        slots: [
            { key: 'chosen', accepts: [PLACE, ABILITY, GOAL, ITEM, HELPER], required: true },
            { key: 'closed', accepts: [PLACE, ABILITY, GOAL, ITEM, HELPER], required: false },
        ],
    },
    {
        code: 'FINISH_A_GOAL',
        group: 'PROGRESS',
        label: 'finish a goal',
        definition: 'The game marks something it asked for as done.',
        slots: [
            { key: 'goal', accepts: [GOAL], required: true },
            { key: 'gives', accepts: [RESOURCE, ITEM, ABILITY], required: false },
        ],
    },
    // ---- Teaching and pressure
    {
        code: 'SHOW_HOW',
        group: 'TEACHING_AND_PRESSURE',
        label: 'show how',
        definition: 'The game shows or tells the player how something is done.',
        slots: [
            { key: 'skill', accepts: [SKILL, ABILITY, RULE], required: true },
            { key: 'teacher', accepts: [HELPER, SCREEN, PLACE, OPPONENT], required: false },
        ],
    },
    {
        code: 'LET_TRY_SAFELY',
        group: 'TEACHING_AND_PRESSURE',
        label: 'let try safely',
        definition: 'The player can try something where getting it wrong costs little or nothing.',
        slots: [
            { key: 'skill', accepts: [SKILL, ABILITY, RULE], required: true },
            { key: 'where', accepts: [PLACE, SCREEN], required: false },
        ],
    },
    {
        code: 'TEST_A_SKILL',
        group: 'TEACHING_AND_PRESSURE',
        label: 'test a skill',
        definition: 'The player has to do something well enough to go on, and getting it wrong costs them.',
        slots: [
            { key: 'skill', accepts: [SKILL, ABILITY, RULE], required: true },
            { key: 'tester', accepts: [OPPONENT, PLACE, GOAL, RULE], required: false },
        ],
    },
    {
        code: 'COMBINE_SKILLS',
        group: 'TEACHING_AND_PRESSURE',
        label: 'combine skills',
        definition: 'The player has to use two things they learned apart, together.',
        slots: [
            { key: 'skill', accepts: [SKILL, ABILITY], required: true },
            { key: 'other', accepts: [SKILL, ABILITY], required: true },
            { key: 'tester', accepts: [OPPONENT, PLACE, GOAL, RULE], required: false },
        ],
    },
    {
        code: 'WARN_OF_AN_ATTACK',
        group: 'TEACHING_AND_PRESSURE',
        label: 'warn of an attack',
        definition: 'The game gives a sign that harm is coming, before it comes.',
        slots: [
            { key: 'attacker', accepts: [OPPONENT, PLACE, RULE], required: true },
            { key: 'sign', accepts: [SCREEN, ITEM, RULE], required: false },
        ],
    },
    {
        code: 'RAISE_THE_PRESSURE',
        group: 'TEACHING_AND_PRESSURE',
        label: 'raise the pressure',
        definition: 'What the player faces becomes harder, faster or more at once than it was.',
        slots: [{ key: 'cause', accepts: [OPPONENT, RULE, PLACE, RESOURCE, GOAL], required: true }],
    },
    {
        code: 'GIVE_A_REST',
        group: 'TEACHING_AND_PRESSURE',
        label: 'give a rest',
        definition: 'The game lets up for a while: nothing presses the player, and they can recover.',
        slots: [{ key: 'where', accepts: [PLACE, SCREEN, GOAL], required: true }],
    },
    // ---- Failure
    {
        code: 'FAIL',
        group: 'FAILURE',
        label: 'fail',
        definition: 'An attempt ends without what it was for, and the game says so.',
        slots: [{ key: 'cause', accepts: [OPPONENT, PLACE, RULE, GOAL], required: true }],
    },
    {
        code: 'PAY_FOR_FAILURE',
        group: 'FAILURE',
        label: 'pay for failure',
        definition: 'Failing takes something from the player beyond the attempt itself.',
        slots: [
            { key: 'takes', accepts: [RESOURCE, ITEM, ABILITY], required: true },
            { key: 'cause', accepts: [OPPONENT, PLACE, RULE, GOAL], required: false },
        ],
    },
    {
        code: 'TRY_AGAIN',
        group: 'FAILURE',
        label: 'try again',
        definition: 'After failing, the player is put back somewhere and may make the attempt once more.',
        slots: [{ key: 'where', accepts: [PLACE, SCREEN, GOAL], required: true }],
    },
    {
        code: 'SAVE_PROGRESS',
        group: 'FAILURE',
        label: 'save progress',
        definition: 'What the player has done is kept, so that a later failure or a break does not undo it.',
        slots: [{ key: 'where', accepts: [PLACE, SCREEN, ITEM, RULE], required: true }],
    },
    // ---- Story
    {
        code: 'TELL_IN_A_SCENE',
        group: 'STORY',
        label: 'tell in a scene',
        definition: 'The game stops or narrows play to show or tell part of its story.',
        slots: [
            { key: 'about', accepts: [PLAYER, OPPONENT, HELPER, PLACE, GOAL, ITEM], required: true },
            { key: 'where', accepts: [PLACE, SCREEN], required: false },
        ],
    },
    {
        code: 'TELL_THROUGH_THE_PLACE',
        group: 'STORY',
        label: 'tell through the place',
        definition: 'What a place holds and how it looks tells part of the story, with no one telling it.',
        slots: [
            { key: 'place', accepts: [PLACE], required: true },
            { key: 'about', accepts: [PLAYER, OPPONENT, HELPER, PLACE, GOAL, ITEM], required: false },
        ],
    },
    {
        code: 'TELL_THROUGH_AN_ITEM',
        group: 'STORY',
        label: 'tell through an item',
        definition: 'Something the player finds or holds carries part of the story in its text or its look.',
        slots: [
            { key: 'item', accepts: [ITEM], required: true },
            { key: 'about', accepts: [PLAYER, OPPONENT, HELPER, PLACE, GOAL, ITEM], required: false },
        ],
    },
    {
        code: 'TELL_WHILE_PLAYING',
        group: 'STORY',
        label: 'tell while playing',
        definition: 'Part of the story is told while the player keeps the controls.',
        slots: [
            { key: 'about', accepts: [PLAYER, OPPONENT, HELPER, PLACE, GOAL, ITEM], required: true },
            { key: 'teller', accepts: [HELPER, OPPONENT, PLAYER, SCREEN], required: false },
        ],
    },
    {
        code: 'LET_THE_PLAYER_DECIDE',
        group: 'STORY',
        label: 'let the player decide',
        definition: 'The player makes a choice that changes what the story goes on to tell.',
        slots: [
            { key: 'about', accepts: [GOAL, HELPER, OPPONENT, PLACE, ITEM, PLAYER], required: true },
            { key: 'chosen', accepts: [GOAL, HELPER, OPPONENT, PLACE, ITEM], required: false },
        ],
    },
] as const satisfies readonly GameMoveDef[];

export type GameMoveCode = (typeof MOVE_DEFS)[number]['code'];

export const GAME_MOVES: readonly GameMoveDef<GameMoveCode>[] = MOVE_DEFS;
export const GAME_MOVE_CODES: readonly GameMoveCode[] = GAME_MOVES.map((m) => m.code);

export function isGameMoveCode(value: unknown): value is GameMoveCode {
    return typeof value === 'string' && (GAME_MOVE_CODES as readonly string[]).includes(value);
}

export function gameMoveByCode(code: GameMoveCode): GameMoveDef<GameMoveCode> {
    const found = GAME_MOVES.find((m) => m.code === code);
    if (found === undefined) throw new Error(`unknown game move code ${code}`);
    return found;
}

/** The move a stored code (`game:EARN`) names, or null. */
export function gameMoveOf(stored: unknown): GameMoveDef<GameMoveCode> | null {
    const bare = gameCodeOf(stored);
    return isGameMoveCode(bare) ? gameMoveByCode(bare) : null;
}

/** Each group's moves, in the vocabulary's order. */
export const GAME_MOVES_BY_GROUP: Readonly<Record<GameMoveGroup, readonly GameMoveDef<GameMoveCode>[]>> = Object.freeze(
    {
        ECONOMY: GAME_MOVES.filter((m) => m.group === 'ECONOMY'),
        PROGRESS: GAME_MOVES.filter((m) => m.group === 'PROGRESS'),
        TEACHING_AND_PRESSURE: GAME_MOVES.filter((m) => m.group === 'TEACHING_AND_PRESSURE'),
        FAILURE: GAME_MOVES.filter((m) => m.group === 'FAILURE'),
        STORY: GAME_MOVES.filter((m) => m.group === 'STORY'),
    },
);

/** The two moves that are evidence of a LOCK: something cannot be reached until something else is had or done. */
export const GAME_LOCK_MOVES = ['OPEN_THE_WAY', 'BAR_THE_WAY'] as const satisfies readonly GameMoveCode[];

// ─── Ties ───────────────────────────────────────────────────────────────────────────────────────────────────────────

export interface GameTieDef<Code extends string = string> {
    readonly code: Code;
    readonly label: string;
    readonly definition: string;
    readonly endA: readonly [GameRoleKind, ...GameRoleKind[]];
    readonly endB: readonly [GameRoleKind, ...GameRoleKind[]];
    /** One fact from either end. */
    readonly symmetric: boolean;
}

const TIE_DEFS = [
    {
        code: 'NEEDS',
        label: 'needs',
        definition: 'A cannot be had, used or reached without B.',
        endA: [ABILITY, ITEM, GOAL, PLACE, SKILL, RULE],
        endB: [ABILITY, ITEM, RESOURCE, SKILL, GOAL, PLACE],
        symmetric: false,
    },
    {
        code: 'COUNTERS',
        label: 'counters',
        definition: 'A is what the player answers B with: it undoes, blocks or beats it.',
        endA: [ABILITY, ITEM, SKILL, HELPER, PLAYER],
        endB: [OPPONENT, ABILITY, RULE],
        symmetric: false,
    },
    {
        code: 'IMPROVES',
        label: 'improves',
        definition: 'Having A makes B do more than it did.',
        endA: [ITEM, ABILITY, RESOURCE, HELPER, SKILL],
        endB: [ABILITY, ITEM, PLAYER, HELPER, RESOURCE],
        symmetric: false,
    },
    {
        code: 'CONTAINS',
        label: 'contains',
        definition: 'B is found in A, or is part of it.',
        endA: [PLACE, SCREEN, ITEM],
        endB: [PLACE, ITEM, RESOURCE, OPPONENT, HELPER, GOAL, SCREEN],
        symmetric: false,
    },
    {
        code: 'COMPETES_WITH',
        label: 'competes with',
        definition: 'A and B draw on the same limited thing, so that more of one leaves less for the other.',
        endA: [RESOURCE, ITEM, ABILITY, GOAL, OPPONENT, PLAYER],
        endB: [RESOURCE, ITEM, ABILITY, GOAL, OPPONENT, PLAYER],
        symmetric: true,
    },
    {
        code: 'SHOWN_BY',
        label: 'shown by',
        definition: 'B is how the game lets the player see that A holds or has happened.',
        endA: [RULE, RESOURCE, ABILITY, GOAL],
        endB: [SCREEN, PLACE, ITEM],
        symmetric: false,
    },
] as const satisfies readonly GameTieDef[];

export type GameTieCode = (typeof TIE_DEFS)[number]['code'];

export const GAME_TIES: readonly GameTieDef<GameTieCode>[] = TIE_DEFS;
export const GAME_TIE_CODES: readonly GameTieCode[] = GAME_TIES.map((t) => t.code);

export function isGameTieCode(value: unknown): value is GameTieCode {
    return typeof value === 'string' && (GAME_TIE_CODES as readonly string[]).includes(value);
}

export function gameTieByCode(code: GameTieCode): GameTieDef<GameTieCode> {
    const found = GAME_TIES.find((t) => t.code === code);
    if (found === undefined) throw new Error(`unknown game tie code ${code}`);
    return found;
}

/** The tie a stored code (`game:NEEDS`) names, or null. */
export function gameTieOf(stored: unknown): GameTieDef<GameTieCode> | null {
    const bare = gameCodeOf(stored);
    return isGameTieCode(bare) ? gameTieByCode(bare) : null;
}

// ─── Orders ─────────────────────────────────────────────────────────────────────────────────────────────────────────

/**
 * The two orders a BEFORE, an AFTER or a NOT_BETWEEN may mean. Every order constraint names one; neither is a default,
 * and neither is ever read as the other.
 *   CAPTURED  this one player's run, as it was recorded or noted.
 *   FIXED     the order the game itself holds everyone to, known only where evidence shows a lock.
 * One run never proves a fixed order.
 */
export const GAME_ORDERS = ['CAPTURED', 'FIXED'] as const;
export type GameOrder = (typeof GAME_ORDERS)[number];

export const GAME_ORDER_DEFINITIONS: Readonly<Record<GameOrder, string>> = {
    CAPTURED: 'The order in which things happened in this one player\u2019s run, as it was recorded or noted.',
    FIXED: 'The order the game holds every player to, taken only from evidence of a lock: one thing cannot be reached without another.',
};

// ─── Constraints ────────────────────────────────────────────────────────────────────────────────────────────────────

export interface GameConstraintDef<Code extends string = string> {
    readonly code: Code;
    readonly definition: string;
    /** True for every constraint that reads an order (BEFORE, AFTER, NOT_BETWEEN): it names that order, CAPTURED or FIXED. */
    readonly ordered: boolean;
}

const CONSTRAINT_DEFS = [
    { code: 'BEFORE', definition: 'One step comes before another in the order the constraint names.', ordered: true },
    { code: 'AFTER', definition: 'One step comes after another in the order the constraint names.', ordered: true },
    { code: 'DISTINCT', definition: 'Two roles are filled by different things.', ordered: false },
    { code: 'SAME', definition: 'Two roles are filled by one and the same thing.', ordered: false },
    { code: 'INSIDE', definition: 'A step happens within a span of the run: a visit, a fight, a lesson.', ordered: false },
    { code: 'NOT', definition: 'A step must be absent, which only a query that reports findings may ask.', ordered: false },
    { code: 'NOT_BETWEEN', definition: 'No occurrence of a move falls between two steps, in the order the constraint names.', ordered: true },
    { code: 'LEADS_BACK_TO', definition: 'Following what turns into what from one thing arrives at another, or back at the thing itself.', ordered: false },
] as const satisfies readonly GameConstraintDef[];

export type GameConstraintKind = (typeof CONSTRAINT_DEFS)[number]['code'];
export type GameOrderConstraintKind = Extract<(typeof CONSTRAINT_DEFS)[number], { ordered: true }>['code'];

export const GAME_CONSTRAINTS: readonly GameConstraintDef<GameConstraintKind>[] = CONSTRAINT_DEFS;
export const GAME_CONSTRAINT_CODES: readonly GameConstraintKind[] = GAME_CONSTRAINTS.map((c) => c.code);

export function isGameConstraintKind(value: unknown): value is GameConstraintKind {
    return typeof value === 'string' && (GAME_CONSTRAINT_CODES as readonly string[]).includes(value);
}

// ─── Coverage ───────────────────────────────────────────────────────────────────────────────────────────────────────

/**
 * How a part of the game the author listed (an area, a system, a menu) stands in a study: READ, played and reviewed in
 * full, or CUT, not played, not recorded or not reviewed to its end. The list is the author's own claim of what the game
 * holds, and a page that shows it says so.
 */
export const GAME_PART_STATES = ['READ', 'CUT'] as const;
export type GamePartState = (typeof GAME_PART_STATES)[number];

// ─── The structural rules ───────────────────────────────────────────────────────────────────────────────────────────

const UPPER_SNAKE = /^[A-Z][A-Z]*(?:_[A-Z]+)*$/;
const SLOT_KEY = /^[a-z]{2,16}$/;

export interface GameVocabularyShape {
    readonly kinds: readonly GameRoleKindDef[];
    readonly moves: readonly GameMoveDef[];
    readonly ties: readonly GameTieDef[];
    readonly constraints: readonly GameConstraintDef[];
}

export const GAME_VOCABULARY: GameVocabularyShape = { kinds: GAME_ROLE_KIND_DEFS, moves: GAME_MOVES, ties: GAME_TIES, constraints: GAME_CONSTRAINTS };

/**
 * Every structural rule the vocabulary is held to, as problems (empty when it holds): each code upper snake and used
 * once across kinds, moves, ties and constraints; a label and a one-sentence definition; one to four slots a move,
 * each key lower-case letters and used once, each accepting a role kind once; a move's first slot required; `takes`
 * and `gives` accepting only what can be held (a resource, an item, an ability); a tie's ends naming role kinds, and a
 * symmetric tie's two ends the same kinds.
 */
export function gameVocabularyProblems(v: GameVocabularyShape = GAME_VOCABULARY): string[] {
    const out: string[] = [];
    const seen = new Set<string>();
    const kindCodes = new Set(v.kinds.map((k) => k.code));
    const code = (what: string, c: string) => {
        if (!UPPER_SNAKE.test(c)) out.push(`${what} ${c}: a code is upper snake`);
        if (seen.has(c)) out.push(`${what} ${c}: the code is used twice`);
        seen.add(c);
    };
    const worded = (what: string, label: string | null, definition: string) => {
        if (label !== null && (label.trim() === '' || label !== label.toLowerCase())) out.push(`${what}: a label is plain words in lower case`);
        if (definition.trim() === '' || !/[.]$/.test(definition) || /[.!?]\s+\S/.test(definition)) out.push(`${what}: a definition is one sentence`);
    };
    const kindsOf = (what: string, kinds: readonly string[]) => {
        if (kinds.length === 0) out.push(`${what}: accepts no role kind`);
        if (new Set(kinds).size !== kinds.length) out.push(`${what}: names a role kind twice`);
        for (const k of kinds) if (!kindCodes.has(k)) out.push(`${what}: ${k} is not a role kind`);
    };
    for (const k of v.kinds) {
        code('role kind', k.code);
        worded(`role kind ${k.code}`, k.label, k.definition);
    }
    for (const m of v.moves) {
        code('move', m.code);
        worded(`move ${m.code}`, m.label, m.definition);
        if (!(GAME_MOVE_GROUPS as readonly string[]).includes(m.group)) out.push(`move ${m.code}: ${m.group} is not a group`);
        if (m.slots.length < 1 || m.slots.length > 4) out.push(`move ${m.code}: one to four slots`);
        if (m.slots[0] !== undefined && !m.slots[0].required) out.push(`move ${m.code}: its first slot is required`);
        const keys = new Set<string>();
        for (const s of m.slots) {
            if (!SLOT_KEY.test(s.key)) out.push(`move ${m.code}: slot ${s.key} is not lower-case letters`);
            if (keys.has(s.key)) out.push(`move ${m.code}: slot ${s.key} twice`);
            keys.add(s.key);
            kindsOf(`move ${m.code}: slot ${s.key}`, s.accepts);
            if ((s.key === GAME_SLOT_TAKES || s.key === GAME_SLOT_GIVES) && s.accepts.some((k) => k !== 'RESOURCE' && k !== 'ITEM' && k !== 'ABILITY')) {
                out.push(`move ${m.code}: slot ${s.key} takes only what can be held`);
            }
        }
    }
    for (const t of v.ties) {
        code('tie', t.code);
        worded(`tie ${t.code}`, t.label, t.definition);
        kindsOf(`tie ${t.code}: end A`, t.endA);
        kindsOf(`tie ${t.code}: end B`, t.endB);
        if (t.symmetric && [...t.endA].sort().join() !== [...t.endB].sort().join()) out.push(`tie ${t.code}: a symmetric tie joins the same kinds at both ends`);
    }
    for (const c of v.constraints) {
        code('constraint', c.code);
        worded(`constraint ${c.code}`, null, c.definition);
    }
    return out;
}

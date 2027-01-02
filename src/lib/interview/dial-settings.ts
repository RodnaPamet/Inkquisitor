/**
 * THE INTERVIEW DIALS AS SETTINGS (Phase 2.3): what a session runs with, and
 * where each value came from. Pure and client-safe (no server import), so the
 * usecases, the API and 2.4's setup sheet read one rule.
 *
 *   depth             1..5  how far down the field dependencies, and how many rounds
 *   detail            1..5  how specific a question is and how long a reply it invites
 *   personaKeys       0..3  the manner: the interviewer personas (STORM's perspectives)
 *   offerRecommended        "offer a recommended answer"
 *   preferChoice            "multiple choice where possible"
 *   generatorsOff     0..4  Phase 4.4 (D30): the question generators switched off (the frontier, the
 *                           deepening ladder, relations, source questions, continuity); every one is on by
 *                           default, and at least one stays on
 *
 * PRECEDENCE, per dial and independently: the session's own request, then the
 * book's default, then the workspace's default, then the code default
 * (`CODE_DEFAULT_DIALS`). A layer that does not set a dial (undefined or null)
 * passes it on; a layer that sets the personas to `[]` sets "no persona", which
 * is a choice, not an absence.
 *
 * A DIAL CHANGES PROMPTS AND BUDGETS ONLY (roadmap 2.3): which fields are in
 * reach and how many rounds (depth), how many questions a round holds, which
 * question kinds and how long a reply (detail), who words the questions and
 * how (manner). It never changes what may be written to the bible: no module
 * on the bible's write path imports this file or `dials.ts`
 * (tests/guards/dials-stay-off-the-bible-write-path.test.ts), and no dial
 * reaches a write-path type.
 */
import {
    DEFAULT_DIALS,
    DEPTH,
    DETAIL,
    DIAL_MAX,
    DIAL_MIN,
    TOKENS_PER_GENERATION_CALL,
    TOKENS_PER_RECONCILE_CALL,
    answerTextMax,
    isDial,
    kindsAllowed,
    roundCapFor,
} from './dials';
import { ladderDepthFor } from './generators/ladder-depth';
import { DEFAULT_SESSION_LENGTH, tokenBudgetFor, type SessionLength } from './session-length';
import {
    PERSONA_KEYS,
    QUESTION_GENERATORS,
    STORED_QUESTION_GENERATORS,
    isPersonaKey,
    isQuestionGenerator,
    isStoredQuestionGenerator,
    personaInMedium,
    type PersonaKey,
    type QuestionGeneratorKey,
    type QuestionKind,
    type StoredQuestionGeneratorKey,
} from './vocabulary';
import type { ProjectMedium } from '@/lib/bible/kinds';

/** At most this many personas question one session (design 8.3: one generation call each per round). */
export const PERSONAS_PER_SESSION_MAX = 3;

export const DIAL_KEYS = ['depth', 'detail', 'personaKeys', 'offerRecommended', 'preferChoice', 'generatorsOff'] as const;
export type DialKey = (typeof DIAL_KEYS)[number];

export interface DialSettings {
    depth: number;
    detail: number;
    /** In the order the author chose them: the first leads round 1, and the lead rotates (design 4.2). */
    personaKeys: PersonaKey[];
    offerRecommended: boolean;
    preferChoice: boolean;
    /** Phase 4.4 (D30): the generators switched off, in `QUESTION_GENERATORS` order. `[]`: all on. */
    generatorsOff: QuestionGeneratorKey[];
}

/** One layer of defaults or a request: each dial set, or left to the layer below (undefined or null). */
export type DialLayer = {
    [K in DialKey]?: DialSettings[K] | null;
};

/** What a session runs with when no layer sets a dial. */
export const CODE_DEFAULT_DIALS: Readonly<DialSettings> = Object.freeze({
    depth: DEFAULT_DIALS.depth,
    detail: DEFAULT_DIALS.detail,
    personaKeys: [],
    offerRecommended: true,
    preferChoice: false,
    generatorsOff: [],
});

export const DIAL_SOURCES = ['session', 'book', 'workspace', 'code'] as const;
export type DialSource = (typeof DIAL_SOURCES)[number];

export interface ResolvedDials {
    settings: DialSettings;
    /** Which layer each dial came from. */
    sources: Record<DialKey, DialSource>;
}

/** Is this a persona list a layer may store: known keys, no repeats, at most three? */
export function isPersonaList(value: unknown): value is PersonaKey[] {
    return (
        Array.isArray(value) &&
        value.length <= PERSONAS_PER_SESSION_MAX &&
        value.every(isPersonaKey) &&
        new Set(value).size === value.length
    );
}

/** Is this a list of generators a layer may switch off: known keys, no repeats, at least one generator left on (D30)? */
export function isGeneratorList(value: unknown): value is QuestionGeneratorKey[] {
    return Array.isArray(value) && value.length < QUESTION_GENERATORS.length && value.every(isQuestionGenerator) && new Set(value).size === value.length;
}

/**
 * Is this a STORED list of generators switched off, as a later release may write it (8.3, deploy 1 of 2): known stored
 * keys (PATTERNS among them), no repeats, and at least one generator this release runs left on. A reader keeps only
 * `QUESTION_GENERATORS` of it; a list that would switch off every one of those reads as not set.
 */
export function isStoredGeneratorList(value: unknown): value is StoredQuestionGeneratorKey[] {
    return (
        Array.isArray(value) &&
        value.length < STORED_QUESTION_GENERATORS.length &&
        value.every(isStoredQuestionGenerator) &&
        new Set(value).size === value.length &&
        QUESTION_GENERATORS.some((g) => !value.includes(g))
    );
}

/** The generators a session runs with: every generator its `generatorsOff` does not name. */
export function generatorsOn(off: readonly string[]): Set<QuestionGeneratorKey> {
    return new Set(QUESTION_GENERATORS.filter((g) => !off.includes(g)));
}

/** Is `value` an acceptable setting of `key` (never null: null means "not set")? */
export function isDialValue<K extends DialKey>(key: K, value: unknown): value is DialSettings[K] {
    switch (key) {
        case 'depth':
        case 'detail':
            return isDial(value);
        case 'personaKeys':
            return isPersonaList(value);
        case 'generatorsOff':
            return isGeneratorList(value);
        default:
            return typeof value === 'boolean';
    }
}

/**
 * Resolve the dials a session runs with: session > book > workspace > code
 * default, dial by dial. A value a layer holds that is not acceptable (a row
 * written before a rule tightened) is passed over, never used. Pure.
 *
 * With a `medium` (12.5), a voice a default layer holds that a project of that medium does not have (`personasFor`) is
 * dropped from it, the rest of the list kept: a workspace's book voices must never stop a game from starting. The
 * session's own list is the caller's to refuse (400), since the author chose it.
 */
export function resolveDials(layers: { session?: DialLayer | null; book?: DialLayer | null; workspace?: DialLayer | null }, medium?: ProjectMedium): ResolvedDials {
    const order: Array<[DialSource, DialLayer | null | undefined]> = [
        ['session', layers.session],
        ['book', layers.book],
        ['workspace', layers.workspace],
    ];
    const settings = { ...CODE_DEFAULT_DIALS, personaKeys: [...CODE_DEFAULT_DIALS.personaKeys], generatorsOff: [...CODE_DEFAULT_DIALS.generatorsOff] } as DialSettings;
    const sources = {} as Record<DialKey, DialSource>;
    for (const key of DIAL_KEYS) {
        sources[key] = 'code';
        for (const [source, layer] of order) {
            let value = layer?.[key];
            if (value === undefined || value === null || !isDialValue(key, value)) continue;
            if (key === 'personaKeys' && medium !== undefined && source !== 'session') value = (value as PersonaKey[]).filter((k) => personaInMedium(medium, k));
            (settings as unknown as Record<DialKey, unknown>)[key] =
                key === 'personaKeys' ? [...(value as PersonaKey[])] : key === 'generatorsOff' ? QUESTION_GENERATORS.filter((g) => (value as string[]).includes(g)) : value;
            sources[key] = source;
            break;
        }
    }
    return { settings, sources };
}

/**
 * WHAT A SETTING DOES — the prompts and budgets it moves, and nothing else. A
 * dial's whole effect is this table plus the sentences the prompt carries for
 * it (`DEPTH[d].emphasis`, `DETAIL[d].reply`, the toggles, the persona packs);
 * 2.4's setup sheet previews it.
 */
export interface DialEffects {
    /** Fields of at most this dependency level are in reach. */
    levelsInReach: number;
    /** Phase 4.4: how many layers of the deepening ladder a follow-up may go down (the depth dial's other effect). */
    ladderLayers: number;
    /** Rounds the session runs at most: its length's, or null for a QUESTIONS or open-ended session (Phase 4.4). */
    roundBudget: number | null;
    /** Questions a round holds at most. */
    roundCap: number;
    /** The question kinds a question may take. */
    kindsAllowed: readonly QuestionKind[];
    /** The longest written answer accepted (refused beyond, never cut). */
    answerTextMax: number;
    /** A generation call's answer budget in tokens, before the thinking allowance. */
    answerOutputTokens: number;
    /** Generation calls a round makes: one per persona (one when the session has none). */
    generationCallsPerRound: number;
    /** The session's token budget, input and output together (design 8.4; sized from its length since 4.4). */
    tokenBudget: number;
    /** Phase 4.4 (D30): the question generators on, in order. */
    generatorsOn: readonly string[];
    /** The sentences the prompt carries for depth and detail. */
    depthEmphasis: string;
    detailReply: string;
    offerRecommended: boolean;
    preferChoice: boolean;
}

export function dialEffects(settings: DialSettings, length: SessionLength = DEFAULT_SESSION_LENGTH): DialEffects {
    const personas = settings.personaKeys.length;
    return {
        levelsInReach: settings.depth,
        ladderLayers: ladderDepthFor(settings.depth),
        roundBudget: length.mode === 'ROUNDS' ? length.rounds : null,
        roundCap: roundCapFor(settings.detail),
        kindsAllowed: kindsAllowed(settings.detail),
        answerTextMax: answerTextMax(settings.detail),
        answerOutputTokens: DETAIL[settings.detail].maxOutputTokens,
        generationCallsPerRound: nextRoundGenerationCalls(personas),
        tokenBudget: tokenBudgetFor(length, settings.detail, personas),
        generatorsOn: [...generatorsOn(settings.generatorsOff)],
        depthEmphasis: DEPTH[settings.depth].emphasis,
        detailReply: DETAIL[settings.detail].reply,
        offerRecommended: settings.offerRecommended,
        preferChoice: settings.preferChoice,
    };
}

/** The generation calls one more round makes at most: one per persona, one when the session has none. */
export function nextRoundGenerationCalls(personaCount: number): number {
    return Math.max(1, personaCount);
}

/** The tokens one more round of this session would spend at most on generation. */
export function nextRoundGenerationTokens(personaCount: number): number {
    return nextRoundGenerationCalls(personaCount) * TOKENS_PER_GENERATION_CALL;
}

/**
 * The tokens one more round would spend at most, its reconcile call included
 * (Phase 2.H item 2): a round is not opened unless the session's budget can
 * also take the reconcile of its answers, so the last round's answers are not
 * left un-proposed by a budget the questions spent. `tokenBudgetFor` gives
 * every round both shares. Phase 4.4: `generationCalls` is the calls the round
 * will actually make (0 for a round of code-worded questions only).
 */
export function nextRoundTokens(personaCount: number, generationCalls: number = nextRoundGenerationCalls(personaCount)): number {
    return generationCalls * TOKENS_PER_GENERATION_CALL + TOKENS_PER_RECONCILE_CALL;
}

export { DIAL_MAX, DIAL_MIN, PERSONA_KEYS };

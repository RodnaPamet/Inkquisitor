/**
 * THE ONE FUNCTION EVERY ACT CALLS (Phase 17.1; D81): `assertActAllowed(declaration, act, target)`, asked in the request
 * and again in the job. It answers with an `ActGrant`, and the evidence writers take nothing without one
 * (`src/app-layer/repositories/evidence.repository.ts`), so an act that did not ask can store nothing.
 *
 * THE FIVE RULES THAT STAND ABOVE THE TABLE (`rights.ts`), as this function holds them:
 *
 *   1. THE STRICTEST CELL WINS for a target that mixes grounds (a paid plug-in inside the author's own game): the cell
 *      is read for the declaration's basis and for every other ground the target names, and the strictest counts.
 *   2. ONLINE PLAY, A SERVER AND OTHER PEOPLE'S DATA ARE OUT: no tool act on a target that is online, found or said.
 *      Beside it, by the owner's decision of 2026-12-30: TERMS THAT BAR ANALYSIS REFUSE EVERY TOOL ACT (the same acts,
 *      every one but playing and writing notes), when the declaration says they do (`termsBarAnalysis` YES,
 *      `TERMS_BAR_ANALYSIS`). "No" and "not stated" change nothing: no scan reads terms, and only the author's yes
 *      counts. Playing and notes stay open, since terms are not asked of them.
 *   3. ANTI-CHEAT PRESENT MEANS NO TOOL RUNS, on any ground.
 *   4. A DUTY NOT TO LOOK OVERRIDES EVERY ALLOW, playing included: `noDuty` must be true, and so must `lawfulCopy`.
 *   5. AN EMPLOYEE'S GAME IS THE EMPLOYER'S: it is WRITTEN_PERMISSION, never OWN_WORK. "Own work" held by someone else
 *      is refused RIGHTS_BASIS_MISMATCH; the declaration's own wording asks the rest (17.5), since no field can tell an
 *      employee from an owner.
 *
 * THE ORDER, so that each refusal has one code: no declaration; an answer that was no; the basis against its holder; the
 * cell (REFUSE, then COUNSEL, then OWNER); and then, for every act but playing, what the act needs to have been said,
 * a request to take things for use, a stale declaration, and the target as it was said and as it was found, the
 * stricter of the two (a console image, anti-cheat, online play, terms that bar analysis, a lock). What nobody could tell is refused: an unknown never reads as a no.
 *
 * It never says that something is allowed by law. It says what this product does with the answers it was given.
 * Counsel reviews this file and `vocabulary.ts` (`STUDY_REVIEWED_PATHS`): a change to either makes every sign-off of a
 * cell stale.
 */
import { ForbiddenError } from '@/lib/errors/types';
import { RIGHTS_MATRIX, type CellState, type StudyAct, type StudyBasis } from './rights';
import type { RightsHolder, StudyRefusal, StudyRefusalDetails, TargetAnswer, TermsAnswer } from './vocabulary';

/** A study's newest declaration, as the rules read it. The texts it holds beside these are sealed and are not asked here. */
export interface RightsDeclaration {
    readonly studyId: string;
    readonly basis: StudyBasis;
    readonly lawfulCopy: boolean;
    readonly noDuty: boolean;
    /** Null in a play study, which does not ask. */
    readonly rightsHolder: RightsHolder | null;
    readonly protection: TargetAnswer | null;
    readonly antiCheat: TargetAnswer | null;
    readonly online: TargetAnswer | null;
    /** Whether the game's terms bar analysis, as the author read them. Null in a play study. Only YES refuses (rule 2's neighbour). */
    readonly termsBarAnalysis: TermsAnswer | null;
    /** A listed file's hash, or the game's version, changed since it was made. */
    readonly stale: boolean;
    /** With written permission: the acts it names and the day it ends, if it does (`YYYY-MM-DD`). */
    readonly permission?: { readonly acts: readonly StudyAct[]; readonly endsOn: string | null } | null;
}

/** What the act is aimed at, as code found it. */
export interface StudyTarget {
    /** Other grounds inside the target (rule 1). */
    readonly otherBases?: readonly StudyBasis[];
    /** What a scan of the files found; null: nobody looked. An act that opens files is refused then. */
    readonly scan: { readonly protection: TargetAnswer; readonly antiCheat: TargetAnswer; readonly online: TargetAnswer; readonly consoleImage: boolean } | null;
    /** Models, pictures, sound or text asked for to be used, not studied. */
    readonly forUse?: boolean;
    /** Today, `YYYY-MM-DD` (UTC): what a permission's end is judged against. Nothing here reads a clock. */
    readonly today: string;
}

/** A target nobody scanned and nothing was asked of: what playing and writing notes is aimed at. */
export const playTarget = (today: string): StudyTarget => ({ scan: null, today });

/** The acts that open files of the game: a scan comes first. Capturing the screen opens none. */
const FILE_ACTS: readonly StudyAct[] = ['PLAIN_FILES', 'MOD_KIT_DATA', 'CONTAINER_DATA', 'METADATA_NAMES', 'DECOMPILED_CODE', 'SAVE_FILES', 'PROTECTED_CONTENT'];

declare const grantBrand: unique symbol;
/** The answer "yes": for one study, one act, on one ground. Made here and nowhere else. */
export interface ActGrant {
    readonly [grantBrand]: true;
    readonly studyId: string;
    readonly act: StudyAct;
    readonly basis: StudyBasis;
}
const issued = new WeakSet<object>();

/** Whether this very object came from `assertActAllowed`: what a writer asks before it stores anything. */
export function isActGrant(value: unknown): value is ActGrant {
    return typeof value === 'object' && value !== null && issued.has(value);
}

export type ActVerdict = { allowed: true; grant: ActGrant } | ({ allowed: false } & StudyRefusalDetails);

/**
 * Rule 1's order, from the mildest to the strictest. It is here, among the rules counsel reviews, and not beside the
 * table (`rights.ts`, whose edit opens a cell and stales no sign-off): which state is the stricter is a rule.
 */
const STRICTNESS: readonly CellState[] = ['ALLOW', 'OWNER', 'COUNSEL', 'REFUSE'];

/** The strictest of several states (rule 1: a game that mixes grounds). */
export function strictest(states: readonly CellState[]): CellState {
    return states.reduce<CellState>((worst, s) => (STRICTNESS.indexOf(s) > STRICTNESS.indexOf(worst) ? s : worst), 'ALLOW');
}

const CELL_REFUSALS: Readonly<Record<Exclude<CellState, 'ALLOW'>, StudyRefusal>> = { REFUSE: 'RIGHTS_ACT_NOT_ALLOWED', COUNSEL: 'RIGHTS_AWAITS_COUNSEL', OWNER: 'RIGHTS_AWAITS_OWNER' };

/** The stricter of what was said and what was found: a yes from either, else an unknown from either. */
function stricter(said: TargetAnswer, found: TargetAnswer | undefined): TargetAnswer {
    if (said === 'YES' || found === 'YES') return 'YES';
    return said === 'UNKNOWN' || found === 'UNKNOWN' ? 'UNKNOWN' : 'NO';
}

/** The verdict, as a value. `matrix` is the table; only a test hands in another, and what it is then granted is no grant (`isActGrant`). */
export function judgeAct(declaration: RightsDeclaration | null, act: StudyAct, target: StudyTarget, matrix: typeof RIGHTS_MATRIX = RIGHTS_MATRIX): ActVerdict {
    const no = (reason: StudyRefusal, named: Partial<StudyRefusalDetails> = {}): ActVerdict => ({ allowed: false, reason, ...named });
    if (declaration === null) return no('RIGHTS_BASIS_MISSING');
    if (declaration.lawfulCopy !== true) return no('COPY_NOT_LAWFUL');
    if (declaration.noDuty !== true) return no('DUTY_NOT_TO_LOOK');
    const { basis } = declaration;
    if (basis === 'OWN_WORK' && declaration.rightsHolder === 'SOMEONE_ELSE') return no('RIGHTS_BASIS_MISMATCH', { basis });

    // Rule 1. The basis that gives the strictest cell is the one a refusal names.
    const bases = [basis, ...(target.otherBases ?? [])];
    const state = strictest(bases.map((b) => matrix[b][act].state));
    if (state !== 'ALLOW') {
        const named = bases.find((b) => matrix[b][act].state === state) ?? basis;
        return no(CELL_REFUSALS[state], { basis: named, act });
    }
    if (act !== 'PLAY_NOTES') {
        const { rightsHolder, protection, antiCheat, online, termsBarAnalysis } = declaration;
        // A play study's declaration says nothing of the files: the act has no declaration of its own yet.
        if (rightsHolder === null || protection === null || antiCheat === null || online === null || termsBarAnalysis === null) return no('RIGHTS_BASIS_MISSING', { act });
        if (target.forUse === true) return no('ASSET_EXTRACTION_REFUSED', { act });
        if (declaration.stale) return no('DECLARATION_STALE', { act });
        const opensFiles = FILE_ACTS.includes(act);
        if (target.scan?.consoleImage === true) return no('TARGET_CONSOLE_IMAGE', { act });
        const cheat = stricter(antiCheat, target.scan?.antiCheat);
        const net = stricter(online, target.scan?.online);
        const locked = stricter(protection, target.scan?.protection);
        if (cheat === 'YES') return no('TARGET_ANTI_CHEAT', { act });
        if (net === 'YES') return no('TARGET_ONLINE', { act });
        if (termsBarAnalysis === 'YES') return no('TERMS_BAR_ANALYSIS', { act });
        if (locked === 'YES') return no('TARGET_PROTECTED', { act });
        if (cheat === 'UNKNOWN' || net === 'UNKNOWN' || locked === 'UNKNOWN' || (opensFiles && target.scan === null)) return no('TARGET_PROTECTION_UNKNOWN', { act });
        if (bases.includes('WRITTEN_PERMISSION')) {
            const permission = declaration.permission ?? null;
            if (permission === null || !permission.acts.includes(act)) return no('PERMISSION_OUT_OF_SCOPE', { basis: 'WRITTEN_PERMISSION', act });
            if (permission.endsOn !== null && permission.endsOn < target.today) return no('PERMISSION_EXPIRED', { basis: 'WRITTEN_PERMISSION', act });
        }
    }
    const grant = Object.freeze({ studyId: declaration.studyId, act, basis }) as ActGrant;
    // Only the product's own table makes a grant a writer takes: a verdict over a table a test handed in opens nothing.
    if (matrix === RIGHTS_MATRIX) issued.add(grant);
    return { allowed: true, grant };
}

/** A refusal of an act, as a route answers it: 403, `details.reason` and the matrix's names, never a word of the game. */
export class StudyRefusedError extends ForbiddenError {
    constructor(readonly refusal: StudyRefusalDetails) {
        super('This cannot be done with this game.', refusal);
        this.name = 'StudyRefusedError';
    }
}

/** The grant, or a `StudyRefusedError`. Every act asks here, in the request and again in the job. */
export function assertActAllowed(declaration: RightsDeclaration | null, act: StudyAct, target: StudyTarget): ActGrant {
    const verdict = judgeAct(declaration, act, target);
    if (verdict.allowed) return verdict.grant;
    throw new StudyRefusedError(refusalOf(verdict));
}

/** A refusal as it is thrown and audited: its code, and the ground and act where the matrix gave it. */
export function refusalOf(verdict: Extract<ActVerdict, { allowed: false }>): StudyRefusalDetails {
    return { reason: verdict.reason, ...(verdict.basis === undefined ? {} : { basis: verdict.basis }), ...(verdict.act === undefined ? {} : { act: verdict.act }) };
}

/** Every cell that is not ALLOW, as `[basis, act, state]`: what a page lists as closed, and what the tests walk. */
export function closedCells(matrix: typeof RIGHTS_MATRIX = RIGHTS_MATRIX): Array<[StudyBasis, StudyAct, CellState]> {
    return (Object.keys(matrix) as StudyBasis[]).flatMap((b) => (Object.keys(matrix[b]) as StudyAct[]).filter((a) => matrix[b][a].state !== 'ALLOW').map((a): [StudyBasis, StudyAct, CellState] => [b, a, matrix[b][a].state]));
}

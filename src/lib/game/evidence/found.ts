/**
 * "WHAT I FOUND" (Phase 17.2; D81): the author's KEPT claims, read back through the logic engine
 * (`src/lib/game/dissection/input-shape.ts`, unchanged), as a study of what was RECORDED. No model.
 *
 *   - the kept claims by group, each with its words, its status and how many kinds of evidence stand behind it (a count,
 *     never a score: the page does that from the claims themselves);
 *   - LOOPS: a thing that is used up and, through what it turns into, comes back, with its path in the author's names;
 *   - TAUGHT BEFORE TESTED: for each skill a mark says was tested, whether a lesson (or a safe try) came before the test
 *     in the order the author played. TRUE names the two marks. An absence is worded only as the engine allows it
 *     (`absenceMayBeWorded`: every listed part was read); otherwise it is UNKNOWN, naming the parts not read.
 *
 * WHAT A NAME BECOMES: the engine takes keys, never names. Each role the author typed (its name folded, and its kind) is
 * an entity `e1`, `e2`, … in the order first met; each part a unit's id; each sitting its id. A mark made in a sitting
 * that names no part is placed in the part `unplaced`, which is never read: nothing it holds may be worded as an absence.
 *
 * A mark the shape refuses (a thing that turns into itself, say) is left out and counted, never fatal. With no kept
 * claim the whole is NOT_ASSESSED (rule 6), never an empty success.
 *
 * Pure and client-safe.
 */
import {
    absenceMayBeWorded,
    assessGamePatterns,
    gameFinding,
    gameInputProblems,
    gameStepVar,
    type GameDissection,
    type GamePatternDef,
} from '@/lib/game/dissection/input-shape';
import { GAME_MOVE_GROUPS, gameCode, gameMoveOf, type GameMoveGroup } from '@/lib/game/dissection/vocabulary';
import type { UnitState } from './vocabulary';

export const UNPLACED_PART = 'unplaced';

export interface FoundInput {
    readonly units: readonly { readonly id: string; readonly name: string; readonly state: UnitState }[];
    /** In the order played. */
    readonly sessions: readonly { readonly id: string; readonly unitId: string | null }[];
    /** Kept claims only. `noteId` is the note the mark was made on. */
    readonly claims: readonly { readonly id: string; readonly code: string; readonly slots: Readonly<Record<string, { readonly name: string; readonly kind: string }>>; readonly noteId: string | null }[];
    /** Notes of play, oldest first: where each was written, and so its place in the captured order. */
    readonly notes: readonly { readonly id: string; readonly sessionId: string }[];
}

export interface FoundLoop {
    /** The things of the loop, in the author's names, from where it starts back to it. */
    readonly path: readonly string[];
}

export interface FoundLesson {
    readonly skill: string;
    readonly value: 'TRUE' | 'NOT_FOUND' | 'UNKNOWN';
    /** With TRUE: the claim that taught it and the claim that tested it. */
    readonly taught: string | null;
    readonly tested: string | null;
    /** With UNKNOWN: the parts not read, in the author's names (`unplaced` for a sitting with no part). */
    readonly partsNotRead: readonly string[];
}

export type FoundView =
    | { readonly state: 'NOT_ASSESSED'; readonly reason: 'NO_KEPT_CLAIM' | 'SHAPE' }
    | {
          readonly state: 'ASSESSED';
          readonly groups: readonly { readonly group: GameMoveGroup; readonly claimIds: readonly string[] }[];
          readonly loops: readonly FoundLoop[];
          /** Whether "no loop was found" may be said: every part read, and none found. */
          readonly noLoopFound: boolean;
          readonly lessons: readonly FoundLesson[];
          /** Kept marks the engine could not take, counted. */
          readonly leftOut: number;
          /** Some marks were made in a sitting that names no part. */
          readonly unplaced: boolean;
      };

/** A role's name as one thing: case and spacing aside. The mark's own check (a thing does not turn into itself) folds alike. */
export const foldRoleName = (s: string): string => s.normalize('NFKC').toLowerCase().replace(/\s+/g, ' ').trim();
const fold = foldRoleName;

const USED = ['TURN_INTO', 'SPEND', 'EARN'] as const;
const loopName = (move: string): string => `Loop${move.replace(/_/g, '')}`;
const LOOPS: GamePatternDef[] = USED.map((move) => ({
    name: loopName(move),
    roles: ['thing'],
    steps: [{ key: 'used', move: gameCode(move), slots: { takes: 'thing' } }],
    constraints: [{ kind: 'LEADS_BACK_TO', from: 'thing', to: 'thing' }],
}));
const LESSONS: GamePatternDef[] = (['SHOW_HOW', 'LET_TRY_SAFELY'] as const).map((move) => ({
    name: `Before${move.replace(/_/g, '')}`,
    roles: ['skill'],
    steps: [
        { key: 'taught', move: gameCode(move), slots: { skill: 'skill' } },
        { key: 'tested', move: gameCode('TEST_A_SKILL'), slots: { skill: 'skill' } },
    ],
    constraints: [{ kind: 'BEFORE', a: 'taught', b: 'tested', order: 'CAPTURED' }],
}));

/** The study's kept claims as a dissection, and what the keys stand for. */
export function studyDissection(input: FoundInput): { dissection: GameDissection; names: Map<string, string>; kinds: Map<string, string>; claimOf: Map<string, string>; partNames: Map<string, string> } {
    const unitOf = new Map(input.sessions.map((s) => [s.id, s.unitId]));
    const place = new Map<string, { session: string; offset: number }>();
    const perSession = new Map<string, number>();
    for (const n of input.notes) {
        const offset = perSession.get(n.sessionId) ?? 0;
        perSession.set(n.sessionId, offset + 1);
        place.set(n.id, { session: n.sessionId, offset });
    }
    const entities = new Map<string, { key: string; kind: string }>();
    const names = new Map<string, string>();
    const kinds = new Map<string, string>();
    const entity = (name: string, kind: string): string => {
        const id = `${kind}\u0000${fold(name)}`;
        let e = entities.get(id);
        if (!e) {
            e = { key: `e${entities.size + 1}`, kind: gameCode(kind) };
            entities.set(id, e);
            names.set(e.key, name);
            kinds.set(e.key, kind);
        }
        return e.key;
    };
    const claimOf = new Map<string, string>();
    let unplaced = false;
    const occurrences = input.claims.flatMap((c, i) => {
        if (!gameMoveOf(c.code)) return [];
        const at = c.noteId ? place.get(c.noteId) : undefined;
        const unit = at ? (unitOf.get(at.session) ?? null) : null;
        if (unit === null) unplaced = true;
        const key = `c${i + 1}`;
        claimOf.set(key, c.id);
        return [{ key, move: c.code, part: unit ?? UNPLACED_PART, ...(at ? { at } : {}), args: Object.fromEntries(Object.entries(c.slots).map(([slot, f]) => [slot, entity(f.name, f.kind)])) }];
    });
    const partNames = new Map(input.units.map((u) => [u.id, u.name]));
    const parts = input.units.map((u) => ({ key: u.id, state: u.state as string }));
    if (unplaced) parts.push({ key: UNPLACED_PART, state: 'CUT' });
    return {
        dissection: { basis: 'RECORDED', parts, sessions: input.sessions.map((s) => s.id), entities: [...entities.values()], occurrences, ties: [], spans: [], fixedOrder: [] },
        names,
        kinds,
        claimOf,
        partNames,
    };
}

export function foundInStudy(input: FoundInput): FoundView {
    if (input.claims.length === 0) return { state: 'NOT_ASSESSED', reason: 'NO_KEPT_CLAIM' };
    const built = studyDissection(input);
    let d = built.dissection;
    // A mark the shape refuses is left out, and counted.
    const refusedAt = new Set(gameInputProblems(d).flatMap((p) => (/^occurrences\[(\d+)\]/.exec(p.path) ? [Number(/^occurrences\[(\d+)\]/.exec(p.path)![1])] : [])));
    if (refusedAt.size > 0) d = { ...d, occurrences: d.occurrences.filter((_, i) => !refusedAt.has(i)) };
    const result = assessGamePatterns([...LOOPS, ...LESSONS], d, 'FINDINGS');
    if (!result.ok) return { state: 'NOT_ASSESSED', reason: 'SHAPE' };
    const a = result.assessment;
    const name = (key: string): string => built.names.get(key) ?? key;
    const partName = (key: string): string => (key === UNPLACED_PART ? UNPLACED_PART : (built.partNames.get(key) ?? key));

    const loops: FoundLoop[] = [];
    const seen = new Set<string>();
    let anyLoopUnknown = false;
    for (const [key] of built.names) {
        if (!['RESOURCE', 'ITEM', 'ABILITY'].includes(built.kinds.get(key)!)) continue;
        for (const move of USED) {
            const f = gameFinding(a, loopName(move), [key]);
            if (f.value === 'UNKNOWN') anyLoopUnknown = true;
            if (f.value !== 'TRUE') continue;
            const path = f.paths[0] ?? [key, key];
            const cycle = [...new Set(path)].sort().join(',');
            if (seen.has(cycle)) continue;
            seen.add(cycle);
            loops.push({ path: path.map(name) });
        }
    }
    const anyLoop = USED.map((m) => gameFinding(a, loopName(m)));
    const noLoopFound = loops.length === 0 && !anyLoopUnknown && anyLoop.every((f) => absenceMayBeWorded(f));

    const lessons: FoundLesson[] = [];
    const tested = new Set(d.occurrences.filter((o) => o.move === gameCode('TEST_A_SKILL')).flatMap((o) => (o.args.skill ? [o.args.skill] : [])));
    for (const skill of [...tested].sort((x, y) => Number(x.slice(1)) - Number(y.slice(1)))) {
        const findings = LESSONS.map((p) => gameFinding(a, p.name, [skill]));
        const hit = findings.find((f) => f.value === 'TRUE');
        if (hit && hit.value === 'TRUE') {
            const binding = Object.fromEntries(hit.witness.binding);
            lessons.push({ skill: name(skill), value: 'TRUE', taught: built.claimOf.get(binding[gameStepVar('taught')] ?? '') ?? null, tested: built.claimOf.get(binding[gameStepVar('tested')] ?? '') ?? null, partsNotRead: [] });
        } else if (findings.every((f) => absenceMayBeWorded(f))) {
            lessons.push({ skill: name(skill), value: 'NOT_FOUND', taught: null, tested: null, partsNotRead: [] });
        } else {
            const parts = [...new Set(findings.flatMap((f) => (f.value === 'UNKNOWN' ? f.parts : [])))].map(partName);
            lessons.push({ skill: name(skill), value: 'UNKNOWN', taught: null, tested: null, partsNotRead: parts });
        }
    }

    const keptIds = new Set(d.occurrences.map((o) => built.claimOf.get(o.key)!));
    const groups = GAME_MOVE_GROUPS.map((group) => ({ group, claimIds: input.claims.filter((c) => gameMoveOf(c.code)?.group === group).map((c) => c.id) })).filter((g) => g.claimIds.length > 0);
    return {
        state: 'ASSESSED',
        groups,
        loops,
        noLoopFound,
        lessons,
        leftOut: input.claims.filter((c) => !keptIds.has(c.id)).length,
        unplaced: d.parts.some((p) => p.key === UNPLACED_PART),
    };
}

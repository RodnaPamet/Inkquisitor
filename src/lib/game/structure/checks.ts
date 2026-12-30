/**
 * THE CHECKS (12.7): every finding about a game, from its graph, and for each check whether it was made, over how many
 * things, or why not. Pure: a function of what was read, so the same game gives the same answer.
 *
 * NOTHING IS SAID FOR A POPULATION OF NOUGHT (rule 6). A check over nothing, one that needs a start where none is marked,
 * one that needs an ending where none is, are NOT_ASSESSED with the reason, never "nothing found".
 *
 * A CUT READ SAYS LESS, NEVER MORE. A link not read may be the way in, the key's second place, or what spends the coin. So
 * past a bound no finding that rests on a link that is not there is made; what is written in the part that was read (a
 * broken condition, a number above a cap, quests that require each other) still is, and says it was made in part.
 */
import { conditionAtoms, unlinkedAtoms, type Condition } from '@/lib/bible/condition';
import type { StructureGame } from './game';
import { openersFor, structureGraph, type Locked, type StructureGraph } from './graph';
import { lockRings, restsOnNoSource, type Ring, type RingPart } from './locks';
import { pathTo, walk, walkFindings } from './walk';
import { STRUCTURE_FINDINGS, STRUCTURE_LOCK_STEPS_MAX, type StructureCheckView, type StructureDetail, type StructureFindingId, type StructureKind, type StructureReason } from './vocabulary';

export interface StructureFinding {
    finding: StructureFindingId;
    /** The entry it is about: for a way, the level it leads to; for a ring, the first entry on it. */
    entry: string;
    /** The way it is about, by its ends. */
    way: { fromId: string; toId: string } | null;
    detail: StructureDetail | null;
    /** The other entries it names. */
    others: string[];
    /** The levels from a start to here. */
    path: string[] | null;
    ring: RingPart[] | null;
    figures: { asked: number; cap: number } | null;
}

export interface StructureReport {
    checks: StructureCheckView[];
    findings: StructureFinding[];
    graph: StructureGraph;
}

/** The checks that say something is missing, a link or the condition that says how several openers combine: none is made over a cut read. */
const RESTS_ON_A_MISSING_LINK: ReadonlySet<StructureFindingId> = new Set([
    'UNREACHABLE',
    'DEAD_END',
    'TRAP',
    'LOCKED_BEHIND_ITSELF',
    'NOT_DECIDED',
    'SOURCE_NOT_SAID',
    'CONDITION_WITHOUT_LINK',
    'USED_NOWHERE',
    'SPENT_NEVER_MADE',
    'MADE_NEVER_SPENT',
]);
/** The checks a condition alone answers, so a game with no link may still be asked. */
const READS_NO_LINK: ReadonlySet<StructureFindingId> = new Set(['BROKEN_CONDITION', 'ABOVE_CAP', 'QUEST_RING']);

const finding = (id: StructureFindingId, entry: string, more: Partial<StructureFinding> = {}): StructureFinding => ({ finding: id, entry, way: null, detail: null, others: [], path: null, ring: null, figures: null, ...more });
const wayOf = (l: Locked) => (l.way ? { fromId: l.way.fromId, toId: l.way.toId } : null);
const conditionOf = (l: Locked): Condition | null => (l.lock.by === 'CONDITION' ? l.lock.needs : null);

export function checkStructure(game: StructureGame, maxLockSteps = STRUCTURE_LOCK_STEPS_MAX): StructureReport {
    const graph = structureGraph(game);
    const { places } = graph;
    const entries = [...graph.entries.values()];
    const ofKind = (...kinds: StructureKind[]) => entries.filter((e) => kinds.includes(e.kind));
    const locked = [...graph.ways, ...graph.quests];
    const conditions = locked.filter((l) => l.lock.by === 'CONDITION');
    // That a round runs through a mechanic is no link to any check here.
    const linkRead = graph.links.some((l) => l.type !== 'runs_through');
    const nameable = (id: string) => graph.entries.has(id) || graph.standing.has(id);
    const found = new Map<StructureFindingId, StructureFinding[]>(STRUCTURE_FINDINGS.map((id) => [id, []] as const));
    const add = (f: StructureFinding) => found.get(f.finding)!.push(f);
    // What opens an entry, read once for the entry however many ways to it have a condition.
    const openers = new Map<string, Set<string>>();
    const openersOf = (opened: string): Set<string> => {
        let set = openers.get(opened);
        if (!set) openers.set(opened, (set = openersFor(graph, opened)));
        return set;
    };

    // ─── What each check is made over, and why one is not made ───────────────────────────────────────────────────
    const askedOfCapped = conditions.filter((l) => conditionAtoms(conditionOf(l)!).some((a) => (graph.entries.get(a.id)?.cap ?? null) !== null)).length;
    const levels = places.places.length;
    const over: Record<StructureFindingId, number> = {
        UNREACHABLE: levels,
        DEAD_END: levels,
        TRAP: levels,
        LOCKED_BEHIND_ITSELF: graph.ways.filter((w) => w.lock.by === 'CONDITION' || w.lock.openers.length > 0).length,
        QUEST_RING: graph.quests.length,
        BROKEN_CONDITION: conditions.length,
        NOT_DECIDED: locked.length,
        SOURCE_NOT_SAID: ofKind('RESOURCE', 'ABILITY', 'ITEM', 'ENEMY', 'ENCOUNTER').length,
        CONDITION_WITHOUT_LINK: conditions.length,
        ABOVE_CAP: askedOfCapped,
        USED_NOWHERE: ofKind('ABILITY', 'ITEM', 'ENEMY').length,
        SPENT_NEVER_MADE: ofKind('RESOURCE').length,
        MADE_NEVER_SPENT: ofKind('RESOURCE').length,
    };
    const needsStart = (id: StructureFindingId) => id === 'UNREACHABLE' || id === 'DEAD_END' || id === 'TRAP' || id === 'LOCKED_BEHIND_ITSELF';
    const why = (id: StructureFindingId): StructureReason | null => {
        if (game.cut && RESTS_ON_A_MISSING_LINK.has(id)) return 'CUT';
        if (!linkRead && !READS_NO_LINK.has(id)) return 'NO_LINKS';
        if (over[id] === 0) return game.cut ? 'CUT' : 'NOTHING';
        if (needsStart(id) && places.starts.length === 0) return 'NO_START';
        return (id === 'DEAD_END' || id === 'TRAP') && places.endings.length === 0 ? 'NO_ENDING' : null;
    };
    const reasons = new Map(STRUCTURE_FINDINGS.map((id) => [id, why(id)] as const));
    const made = (id: StructureFindingId) => reasons.get(id) === null;

    // ─── The two walks ───────────────────────────────────────────────────────────────────────────────────────────
    if (made('UNREACHABLE')) {
        const walks = walk(places);
        const seen = walkFindings(places, walks);
        const named = (list: readonly number[]) => [...new Set(list)].map((i) => places.places[i]!);
        for (const i of seen.unreachable) {
            const id = places.places[i]!;
            const before = named(places.in[i]!);
            const opening = [...openersOf(id)];
            add(before.length > 0 ? finding('UNREACHABLE', id, { detail: 'ONLY_FROM_UNREACHED', others: before }) : opening.length > 0 ? finding('UNREACHABLE', id, { detail: 'OPENED_BUT_NO_WAY', others: opening }) : finding('UNREACHABLE', id));
        }
        const reached = (id: StructureFindingId, list: readonly number[]) => {
            if (made(id)) for (const i of list) add(finding(id, places.places[i]!, { path: named(pathTo(walks, i)) }));
        };
        reached('DEAD_END', seen.deadEnds);
        reached('TRAP', seen.traps);
    }

    // ─── The locks ───────────────────────────────────────────────────────────────────────────────────────────────
    // With no start marked, or a cut read, only what quests keep shut among themselves can still be said.
    if (made('QUEST_RING') || made('LOCKED_BEHIND_ITSELF')) {
        const { ways, quests, stopped } = lockRings(graph, { askWays: made('LOCKED_BEHIND_ITSELF'), onlyQuests: game.cut }, maxLockSteps);
        const say = (id: StructureFindingId, rings: readonly Ring[]) => {
            for (const ring of rings) add(finding(id, ring.parts.find((p) => p.entry !== null)!.entry!, { ring: ring.parts }));
        };
        say('LOCKED_BEHIND_ITSELF', ways);
        say('QUEST_RING', quests);
        if (stopped) for (const id of ['LOCKED_BEHIND_ITSELF', 'QUEST_RING'] as const) if (made(id)) reasons.set(id, 'STOPPED');
    }

    // ─── What is written, and what is not ────────────────────────────────────────────────────────────────────────
    const undecided = new Set<string>();
    for (const l of made('NOT_DECIDED') ? locked : []) {
        if (l.lock.by !== 'OPENERS' || l.lock.openers.length < 2 || undecided.has(l.opened)) continue;
        undecided.add(l.opened);
        add(finding('NOT_DECIDED', l.opened, { detail: 'SEVERAL_OPEN_IT', others: [...l.lock.openers] }));
    }
    if (made('NOT_DECIDED')) {
        const { rests, stopped } = restsOnNoSource(graph, maxLockSteps);
        // What was named before the steps ran out is right, and there may be more: the check says it was made in part.
        if (stopped) reasons.set('NOT_DECIDED', 'STOPPED');
        for (const { locked: l, things } of rests) {
            // What one link opens is said of the level, once, whichever way is taken to it; a condition is said of its way.
            if (l.lock.by === 'OPENERS') {
                if (undecided.has(l.opened)) continue;
                undecided.add(l.opened);
            }
            add(finding('NOT_DECIDED', l.opened, { way: l.lock.by === 'CONDITION' ? wayOf(l) : null, detail: 'NEEDS_NO_SOURCE', others: things }));
        }
    }
    for (const l of conditions) {
        const atoms = conditionAtoms(conditionOf(l)!);
        if (atoms.some((a) => !nameable(a.id))) add(finding('BROKEN_CONDITION', l.opened, { way: wayOf(l) }));
        const asked = new Map<string, number>();
        for (const a of atoms) if (graph.entries.get(a.id)?.kind === 'RESOURCE') asked.set(a.id, Math.max(asked.get(a.id) ?? 0, a.atLeast));
        for (const [id, atLeast] of asked) {
            const cap = graph.entries.get(id)!.cap;
            if (cap !== null && atLeast > cap) add(finding('ABOVE_CAP', l.opened, { way: wayOf(l), others: [id], figures: { asked: atLeast, cap } }));
        }
        if (!made('CONDITION_WITHOUT_LINK')) continue;
        // A level or a quest cannot open itself, so no link is missing where a condition names it. An entry of a kind this
        // version does not know cannot be shown, so it is not said here either.
        const unlinked = new Set(unlinkedAtoms(conditionOf(l)!, openersOf(l.opened)).flatMap((a) => (a.id !== l.opened && graph.entries.has(a.id) ? [a.id] : [])));
        if (unlinked.size > 0) add(finding('CONDITION_WITHOUT_LINK', l.opened, { way: wayOf(l), others: [...unlinked] }));
    }

    // ─── Things and where they come from and go ──────────────────────────────────────────────────────────────────
    if (!game.cut && linkRead) {
        const linked = new Set(graph.links.flatMap((l) => [l.fromId, l.toId]));
        const asked = new Set(conditions.flatMap((l) => conditionAtoms(conditionOf(l)!).map((a) => a.id)));
        for (const e of ofKind('ABILITY', 'ITEM', 'ENEMY', 'ENCOUNTER', 'RESOURCE')) {
            const spent = e.kind === 'RESOURCE' && [...graph.into(e.id, 'consumes'), ...graph.from(e.id, 'pays_for'), ...graph.from(e.id, 'converts_to')].length > 0;
            // One thing, one sentence: a thing used nowhere has no source either, and one spent and never made says so.
            if ((e.kind === 'ABILITY' || e.kind === 'ITEM' || e.kind === 'ENEMY') && !linked.has(e.id) && !asked.has(e.id)) add(finding('USED_NOWHERE', e.id));
            else if (graph.sourceless.has(e.id)) add(finding(spent ? 'SPENT_NEVER_MADE' : 'SOURCE_NOT_SAID', e.id));
            const made = e.kind === 'RESOURCE' && [...graph.into(e.id, 'produces'), ...graph.into(e.id, 'pays_out'), ...graph.from(e.id, 'earned_from'), ...graph.into(e.id, 'converts_to')].length > 0;
            if (made && !spent && !asked.has(e.id) && graph.from(e.id, 'opens').length === 0) add(finding('MADE_NEVER_SPENT', e.id));
        }
    }

    const nameOf = (id: string) => graph.entries.get(id)!.name;
    const findings = STRUCTURE_FINDINGS.flatMap((id) => found.get(id)!.sort((a, b) => compare(nameOf(a.entry), nameOf(b.entry)) || compare(a.entry, b.entry) || compare(a.way?.fromId ?? '', b.way?.fromId ?? '')));
    const checks = STRUCTURE_FINDINGS.map((id): StructureCheckView => {
        const reason = reasons.get(id)!;
        const partly = reason === 'STOPPED' || (game.cut && reason === null);
        return { id, state: partly ? 'PARTLY' : reason === null ? 'RAN' : 'NOT_ASSESSED', reason: reason ?? (game.cut ? 'CUT' : null), over: over[id], found: found.get(id)!.length };
    });
    return { checks, findings, graph };
}

function compare(a: string, b: string): number {
    return a < b ? -1 : a > b ? 1 : 0;
}

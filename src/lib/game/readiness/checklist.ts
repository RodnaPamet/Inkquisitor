/**
 * A GAME'S CHECKLIST (12.9, D74): each item as data, its id, its stage and a pure compute function over the read model
 * (`read-model.ts`). Every item is computed from stored data, never declared by the author; each is defined for authors
 * in `docs/user/how-to/game-readiness.md`, and a new item is added there too.
 *
 * RULE 6, ONE WAY: an item whose population is empty is NOT_ASSESSED with a reason, never DONE. A ratio is DONE only as
 * `total > 0 && done === total`, in one expression (`ratio`). A READ THAT WAS CUT is a reason too: an item that rests on
 * links says "not assessed" where not every link was read, since the one that was not read may be the one it asks for.
 * No item and no stage is ever turned into a percentage.
 *
 * WHAT IS CERTAIN (the last item): the findings of `CERTAIN_FINDINGS` and no other. Nothing the economy finds is.
 */
import type { GameCoreFieldsRead, GameLinkedRead, GameReadModel } from './read-model';
import {
    gameCountsOf,
    GAME_MISSING_SHOWN_MAX,
    GAME_STAGES,
    type GameItemId,
    type GameItemResult,
    type GameLack,
    type GameMissingEntry,
    type GameNotAssessedReason,
    type GameReadinessLink,
    type GameReadinessView,
    type GameStage,
} from './vocabulary';

type Computed = Omit<GameItemResult, 'id' | 'stage'>;

export interface GameItemDef {
    id: GameItemId;
    stage: GameStage;
    compute: (m: GameReadModel) => Computed;
}

type Missing = Computed['missing'];
const NOTHING: Missing = { entries: [], total: 0, cut: false };
const BIBLE: GameReadinessLink = { to: 'bible' };

function notAssessed(reason: GameNotAssessedReason, link: GameReadinessLink): Computed {
    return { status: 'NOT_ASSESSED', measure: null, reason, missing: { ...NOTHING, entries: [] }, link, subject: null };
}

function shown(all: readonly GameMissingEntry[], total: number): Missing {
    const entries = all.slice(0, GAME_MISSING_SHOWN_MAX);
    return { entries, total, cut: total > entries.length };
}

/** `done` of `total`, DONE only over a non-empty population with nothing left (rule 6 in the same expression). */
function ratio(done: number, total: number, missing: Missing, link: GameReadinessLink, subject: Computed['subject'] = null): Computed {
    const complete = total > 0 && done === total && missing.total === 0;
    return { status: complete ? 'DONE' : 'MISSING', measure: { kind: 'ratio', done, total }, reason: null, missing, link, subject };
}

function open(count: number, missing: Missing, link: GameReadinessLink): Computed {
    return { status: count === 0 ? 'DONE' : 'MISSING', measure: { kind: 'open', open: count }, reason: null, missing, link, subject: null };
}

const entry = (e: { id: string; kind: string; name: string }, lacks: GameLack[], missingFields = 0): GameMissingEntry => ({
    kind: 'ENTRY',
    id: e.id,
    entryKind: e.kind,
    name: e.name,
    lacks,
    missingFields,
    link: { to: 'element', elementId: e.id },
});

function coreFields(read: GameCoreFieldsRead, empty: GameNotAssessedReason, lack: GameLack = 'FIELDS'): Computed {
    if (!(read.elements > 0) || !(read.requiredTotal > 0)) return notAssessed(empty, BIBLE);
    return ratio(read.requiredFilled, read.requiredTotal, shown(read.incomplete.map((e) => entry(e, [lack], e.missingFields)), read.incompleteElements), BIBLE);
}

function linked(read: GameLinkedRead, empty: GameNotAssessedReason, lack: GameLack): Computed {
    if (!(read.total > 0)) return notAssessed(empty, BIBLE);
    return ratio(read.linked, read.total, shown(read.first.map((e) => entry(e, [lack])), read.total - read.linked), BIBLE);
}

function resourceFlows(m: GameReadModel): Computed {
    const s = m.structure;
    if (s.cut) return notAssessed('READ_CUT', { to: 'structure' });
    if (!(s.resources.total > 0)) return notAssessed('NO_RESOURCES', BIBLE);
    const entries = s.resources.first.map((r) => entry({ id: r.id, kind: 'RESOURCE', name: r.name }, r.lacks));
    return ratio(s.resources.total - s.resources.lacking, s.resources.total, shown(entries, s.resources.lacking), { to: 'structure' });
}

function startAndEnding(m: GameReadModel): Computed {
    const s = m.structure;
    if (s.cut) return notAssessed('READ_CUT', BIBLE);
    if (!(s.levels > 0)) return notAssessed('NO_LEVELS', BIBLE);
    const missing: GameMissingEntry[] = [];
    if (s.starts === 0) missing.push({ kind: 'FLOW_ROLE', role: 'start', link: BIBLE });
    if (s.endings === 0) missing.push({ kind: 'FLOW_ROLE', role: 'ending', link: BIBLE });
    return ratio(2 - missing.length, 2, shown(missing, missing.length), BIBLE);
}

function contradictions(m: GameReadModel): Computed {
    const link: GameReadinessLink = { to: 'continuity', section: 'contradictions' };
    if (!(m.facts.live > 0)) return notAssessed('NO_FACTS', link);
    return open(m.facts.contradictionsOpen, { ...NOTHING, entries: [] }, link);
}

function staleEntries(m: GameReadModel): Computed {
    const link: GameReadinessLink = { to: 'continuity', section: 'stale' };
    if (!(m.stale.population > 0)) return notAssessed('NOTHING_FROM_ANSWERS', link);
    const entries: GameMissingEntry[] = m.stale.firstStanding.map((f) => ({ kind: 'STALE', id: f.id, elementId: f.elementId, elementName: f.elementName, upstreamName: f.upstreamName, link: { to: 'element', elementId: f.elementId } }));
    return open(m.stale.standing, shown(entries, m.stale.standing), link);
}

function oneLevel(m: GameReadModel): Computed {
    if (m.slice.cut) return notAssessed('READ_CUT', BIBLE);
    const best = m.slice.best;
    if (!(m.slice.levels > 0) || best === null) return notAssessed('NO_LEVELS', BIBLE);
    const entries = best.lacking.map((e) => entry(e, e.lacks));
    return ratio(best.done, best.total, shown(entries, best.lacking.length), { to: 'element', elementId: best.id }, { id: best.id, name: best.name });
}

function structure(m: GameReadModel): Computed {
    const link: GameReadinessLink = { to: 'structure' };
    const s = m.structure;
    if (s.cut) return notAssessed('STRUCTURE_CUT', link);
    const found = s.certain.filter((c) => c.found > 0);
    if (found.length > 0) {
        const entries: GameMissingEntry[] = found.map((c) => ({ kind: 'FINDING', finding: c.id, count: c.found, link }));
        return open(found.reduce((n, c) => n + c.found, 0), shown(entries, entries.length), link);
    }
    const ran = s.certain.filter((c) => c.state === 'RAN').length;
    if (ran === 0) return notAssessed('STRUCTURE_NOT_MADE', link);
    // Nothing found by the checks that were made is said only when every one of them was made, in full.
    if (ran < s.certain.length) return notAssessed('STRUCTURE_PARTLY_MADE', link);
    return open(0, { ...NOTHING, entries: [] }, link);
}

export const GAME_CHECKLIST: readonly GameItemDef[] = [
    { id: 'concept.premise', stage: 'CONCEPT', compute: (m) => coreFields(m.premise, 'NO_PREMISE') },
    { id: 'concept.core_loop', stage: 'CONCEPT', compute: (m) => coreFields(m.coreLoop, 'NO_CORE_LOOP') },
    { id: 'systems.mechanics', stage: 'SYSTEMS', compute: (m) => coreFields(m.mechanics, 'NO_MECHANICS') },
    { id: 'systems.resource_flows', stage: 'SYSTEMS', compute: resourceFlows },
    { id: 'systems.contradictions', stage: 'SYSTEMS', compute: contradictions },
    { id: 'content.levels', stage: 'CONTENT', compute: (m) => coreFields(m.levels, 'NO_LEVELS') },
    { id: 'content.levels_set', stage: 'CONTENT', compute: (m) => linked(m.levelsSet, 'NO_LEVELS', 'SETTING') },
    { id: 'content.start_and_ending', stage: 'CONTENT', compute: startAndEnding },
    { id: 'content.quests', stage: 'CONTENT', compute: (m) => coreFields(m.quests, 'NO_QUESTS') },
    { id: 'content.shown_names', stage: 'CONTENT', compute: (m) => coreFields(m.shownNames, 'NOTHING_TO_NAME', 'SHOWN_NAME') },
    { id: 'production.assets', stage: 'PRODUCTION', compute: (m) => coreFields(m.assets, 'NO_ASSETS') },
    { id: 'production.shown_by_asset', stage: 'PRODUCTION', compute: (m) => linked(m.shownByAsset, 'NOTHING_TO_SHOW', 'ASSET') },
    { id: 'production.stale_entries', stage: 'PRODUCTION', compute: staleEntries },
    { id: 'slice.one_level', stage: 'VERTICAL_SLICE', compute: oneLevel },
    { id: 'slice.structure', stage: 'VERTICAL_SLICE', compute: structure },
];

/** The whole checklist of one game, from what was read of it. Pure. */
export function evaluateGameReadiness(m: GameReadModel): GameReadinessView {
    const results: GameItemResult[] = GAME_CHECKLIST.map((def) => ({ id: def.id, stage: def.stage, ...def.compute(m) }));
    return {
        bookId: m.bookId,
        stages: GAME_STAGES.map((stage) => {
            const items = results.filter((r) => r.stage === stage);
            return { stage, items, counts: gameCountsOf(items) };
        }),
        unknownKindEntries: m.unknownKindEntries,
    };
}

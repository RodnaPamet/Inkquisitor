/**
 * DOES IT HANG TOGETHER (12.7, D74): the structure checks over a game's bible as it stands, worked out when the page is
 * read. `bible.view`; a novel is the 404 a missing book is. It writes nothing, no audit row either: the answer is only
 * ever that of the rows it just read, so a change to the bible is in the next one.
 *
 * WHAT IS READ is ids, names, kinds, links, and seven fields (`flow_role`, `start_amount`, `cap`, `lost_on_failure`,
 * `needs`, and a link's `amount` and `chance`); no summary,
 * no other field and no other word of the author's is decrypted. Every read is bounded and asks for one more than it may
 * hold, so a cut is known, and the checks then say less (`src/lib/game/structure/checks.ts`). The number of statements is
 * the same for a small game and a large one, but for the entries conditions name, which are asked for a thousand at a time.
 *
 * ONE MOMENT, AND NO JOIN. The statements run in one `REPEATABLE READ` transaction, so a link is never read without the
 * entry it ends at because the author saved in between. The fields are asked for by the ids of what was just read, never
 * by a join to the entries: over a game written a minute ago, which the planner knows nothing of yet, that join looked at
 * every field of the workspace once for each link, and a game at the bounds outlasted its transaction.
 */
import type { WorkspaceRequestContext } from '@/app-layer/types';
import { assertPermission } from '@/app-layer/policies/permission.policy';
import { EconomyInput } from '@/app-layer/schemas/structure';
import { BibleElementRepository, BibleFieldRepository, BibleRelationFieldRepository, BibleRelationRepository } from '@/app-layer/repositories/bible.repository';
import { decodeFieldValue, type FieldValue } from '@/lib/bible/field-values';
import { isConditionValue } from '@/lib/bible/value-shape';
import { runInWorkspaceContext, type PrismaTx } from '@/lib/db/rls-middleware';
import { checkStructure } from '@/lib/game/structure/checks';
import { playEconomyInTurn } from '@/lib/game/economy-turn';
import { ECONOMY_FLOW_TYPES, ECONOMY_TIMES_DEFAULT, type EconomyView } from '@/lib/game/economy/vocabulary';
import type { StructureEntry, StructureGame, StructureLink } from '@/lib/game/structure/game';
import { structureGraph, type StructureGraph } from '@/lib/game/structure/graph';
import { structureView } from '@/lib/game/structure/view';
import { STRUCTURE_KINDS, STRUCTURE_LINK_TYPES, STRUCTURE_LINKS_MAX, STRUCTURE_PLACES_MAX, STRUCTURE_THINGS_MAX, type StructureKind, type StructureLinkType, type StructureView } from '@/lib/game/structure/vocabulary';
import { requireGame, unknownKindEntries } from './bible-common';
import { conditionEntries } from './condition-names';

const THING_KINDS = STRUCTURE_KINDS.filter((k) => k !== 'LEVEL');
const FIELD_KEYS = ['flow_role', 'start_amount', 'cap', 'lost_on_failure', 'needs'];
/** The kinds that hold one of them: the others' fields are not asked for. */
const FIELD_KINDS: ReadonlySet<string> = new Set(['LEVEL', 'RESOURCE', 'QUEST']);
/** The links whose figures the economy reads (12.7b): how many, and how often. */
const FLOW_TYPES: ReadonlySet<string> = new Set(ECONOMY_FLOW_TYPES);
const FLOW_KEYS = ['amount', 'chance'];
/** A game at the bounds is some forty thousand rows, each field opened: longer than the default allows on a busy day. */
const READ_TX_TIMEOUT_MS = 30_000;

const FLOW_ROLES: ReadonlySet<unknown> = new Set(['start', 'between', 'ending']);
const LOSSES: ReadonlySet<unknown> = new Set(['none', 'some', 'all']);
const amount = (value: unknown): number | null => (typeof value === 'number' ? value : null);

/**
 * The game as the checks read it. The caller has asked for the game. `unknownKinds` is how many of its entries are of a
 * kind this version does not know (12.2): a link the checks read that ends at one of those is a link they cannot follow,
 * so it counts as a link that was not read, and the checks say less. (12.9: the game's checklist reads it too, in its own
 * one moment, and asks `checkStructure` of it; never the economy.)
 */
export async function readStructureGame(db: PrismaTx, ctx: WorkspaceRequestContext, bookId: string, unknownKinds: number): Promise<StructureGame> {
    const ws = ctx.workspaceId;
    const places = await BibleElementRepository.refsOfKinds(db, ws, bookId, ['LEVEL'], STRUCTURE_PLACES_MAX + 1);
    const things = await BibleElementRepository.refsOfKinds(db, ws, bookId, THING_KINDS, STRUCTURE_THINGS_MAX + 1);
    const links = await BibleRelationRepository.endsOfTypes(db, ws, bookId, STRUCTURE_LINK_TYPES, STRUCTURE_LINKS_MAX + 1);
    const held = [...places.slice(0, STRUCTURE_PLACES_MAX), ...things.slice(0, STRUCTURE_THINGS_MAX)];
    const ways = links.slice(0, STRUCTURE_LINKS_MAX);
    const fields = await BibleFieldRepository.valuesOfKeys(db, ws, held.filter((e) => FIELD_KINDS.has(e.kind)).map((e) => e.id), FIELD_KEYS);
    const asked = await BibleRelationFieldRepository.valuesOfKeys(db, ws, ways.filter((l) => l.type === 'leads_to').map((l) => l.id), ['needs']);
    // The economy's figures, by the ids of the links just read and never by a join (the same rule, for the same reason).
    const figures = await BibleRelationFieldRepository.valuesOfKeys(db, ws, ways.filter((l) => FLOW_TYPES.has(l.type)).map((l) => l.id), FLOW_KEYS);

    const values = new Map<string, Map<string, FieldValue | null>>();
    for (const f of fields) {
        const held = values.get(f.elementId) ?? new Map<string, FieldValue | null>();
        values.set(f.elementId, held.set(f.key, decodeFieldValue(f.value)));
    }
    const needsOf = new Map(asked.map((f) => [f.relationId, decodeFieldValue(f.value)] as const));
    const said = new Map(figures.map((f) => [`${f.key} ${f.relationId}`, decodeFieldValue(f.value)] as const));
    const needs = (value: FieldValue | null | undefined) => (isConditionValue(value) ? value : null);
    const entries = held.map((e): StructureEntry => {
        const field = (key: string) => values.get(e.id)?.get(key);
        const role = field('flow_role');
        const loss = field('lost_on_failure');
        return {
            id: e.id,
            kind: e.kind as StructureKind,
            name: e.name,
            flowRole: e.kind === 'LEVEL' && FLOW_ROLES.has(role) ? (role as StructureEntry['flowRole']) : null,
            startAmount: e.kind === 'RESOURCE' ? amount(field('start_amount')) : null,
            cap: e.kind === 'RESOURCE' ? amount(field('cap')) : null,
            lostOnFailure: e.kind === 'RESOURCE' && LOSSES.has(loss) ? (loss as StructureEntry['lostOnFailure']) : null,
            needs: e.kind === 'QUEST' ? needs(field('needs')) : null,
        };
    });
    const read = ways.map((l): StructureLink => {
        const chance = amount(said.get(`chance ${l.id}`));
        return {
            id: l.id,
            type: l.type as StructureLinkType,
            fromId: l.fromElementId,
            toId: l.toElementId,
            needs: l.type === 'leads_to' ? needs(needsOf.get(l.id)) : null,
            amount: amount(said.get(`amount ${l.id}`)),
            // Stored with one figure after the point: whole tenths of a percent from here on.
            chance: chance === null ? null : Math.round(chance * 10),
        };
    });
    const standing = await conditionEntries(db, ctx, bookId, [...entries.map((e) => e.needs), ...read.map((l) => l.needs)].filter((c) => c !== null));
    const known = new Set(entries.map((e) => e.id));
    // The fields are those of what was read, all of them, so only the entries and the links can be cut.
    const pastABound = places.length > STRUCTURE_PLACES_MAX || things.length > STRUCTURE_THINGS_MAX || links.length > STRUCTURE_LINKS_MAX;
    const toUnknownKind = unknownKinds > 0 && read.some((l) => !known.has(l.fromId) || !known.has(l.toId));
    return { entries, links: read, standing: new Set(standing.map((e) => e.id)), cut: pastABound || toUnknownKind };
}

/** The page: what the checks found, and the economy with everything that is earned paying once a round. */
export interface GameStructureView extends StructureView {
    economy: EconomyView;
}

/** The game, read at one moment (see the header), and how many of its entries are of a kind this version does not know. */
async function readGame(ctx: WorkspaceRequestContext, bookId: string): Promise<{ game: StructureGame; unknown: number }> {
    return runInWorkspaceContext(
        ctx,
        async (db) => {
            const book = await requireGame(db, ctx, bookId);
            const unknown = await unknownKindEntries(db, ctx.workspaceId, book);
            return { game: await readStructureGame(db, ctx, book.id, unknown), unknown };
        },
        { timeout: READ_TX_TIMEOUT_MS, isolationLevel: 'RepeatableRead' },
    );
}

export async function getGameStructure(ctx: WorkspaceRequestContext, bookId: string): Promise<GameStructureView> {
    await assertPermission(ctx, 'bible.view');
    const { game, unknown } = await readGame(ctx, bookId);
    // Worked out once the transaction is over: no connection is held while it is.
    const report = checkStructure(game);
    return { ...structureView(report, unknown), economy: await economyOf(game, report.graph, ECONOMY_TIMES_DEFAULT) };
}

/**
 * The economy alone, for another number of times a round (the box on the page). It reads the game again, as the page
 * does (one moment, no join, a link to an entry of an unknown kind a cut), and keeps nothing.
 */
export async function getGameEconomy(ctx: WorkspaceRequestContext, bookId: string, raw: unknown): Promise<EconomyView> {
    await assertPermission(ctx, 'bible.view');
    const { times } = EconomyInput.parse(raw);
    const { game } = await readGame(ctx, bookId);
    return economyOf(game, structureGraph(game), times);
}

/** Played once the transaction is over, and in its turn: one game's rounds at a time in this process (`economy-turn.ts`). */
function economyOf(game: StructureGame, graph: StructureGraph, times: number): Promise<EconomyView> {
    return playEconomyInTurn(game, graph, times);
}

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
 */
import type { WorkspaceRequestContext } from '@/app-layer/types';
import { assertPermission } from '@/app-layer/policies/permission.policy';
import { EconomyInput } from '@/app-layer/schemas/structure';
import { BibleElementRepository, BibleFieldRepository, BibleRelationFieldRepository, BibleRelationRepository } from '@/app-layer/repositories/bible.repository';
import { decodeFieldValue, type FieldValue } from '@/lib/bible/field-values';
import { isConditionValue } from '@/lib/bible/value-shape';
import { runInWorkspaceContext, type PrismaTx } from '@/lib/db/rls-middleware';
import { checkStructure } from '@/lib/game/structure/checks';
import { checkEconomy } from '@/lib/game/economy/checks';
import { played } from '@/lib/game/economy/simulate';
import { economyView } from '@/lib/game/economy/view';
import { ECONOMY_FLOW_TYPES, ECONOMY_TIMES_DEFAULT, type EconomyView } from '@/lib/game/economy/vocabulary';
import type { StructureEntry, StructureGame, StructureLink } from '@/lib/game/structure/game';
import { structureGraph, type StructureGraph } from '@/lib/game/structure/graph';
import { structureView } from '@/lib/game/structure/view';
import { STRUCTURE_KINDS, STRUCTURE_LINK_TYPES, STRUCTURE_LINKS_MAX, STRUCTURE_PLACES_MAX, STRUCTURE_THINGS_MAX, type StructureKind, type StructureLinkType, type StructureView } from '@/lib/game/structure/vocabulary';
import { requireGame, unknownKindEntries } from './bible-common';
import { conditionEntries } from './condition-names';

const THING_KINDS = STRUCTURE_KINDS.filter((k) => k !== 'LEVEL');
const FIELD_KEYS = ['flow_role', 'start_amount', 'cap', 'lost_on_failure', 'needs'];
/** An entry holds three of them at the most (a resource: what the player starts with, the most there can be, what failing takes). */
const FIELDS_MAX = 3 * (STRUCTURE_PLACES_MAX + STRUCTURE_THINGS_MAX);

const LINK_KEYS = ['needs', 'amount', 'chance'];
/** A link holds two of them at the most (a reward: how many, and how often). */
const LINK_FIELDS_MAX = 2 * STRUCTURE_LINKS_MAX;

const FLOW_ROLES: ReadonlySet<unknown> = new Set(['start', 'between', 'ending']);
const LOSSES: ReadonlySet<unknown> = new Set(['none', 'some', 'all']);
const amount = (value: unknown): number | null => (typeof value === 'number' ? value : null);

/** The game as the checks read it. The caller has asked for the game. */
async function readStructureGame(db: PrismaTx, ctx: WorkspaceRequestContext, bookId: string): Promise<StructureGame> {
    const ws = ctx.workspaceId;
    const places = await BibleElementRepository.refsOfKinds(db, ws, bookId, ['LEVEL'], STRUCTURE_PLACES_MAX + 1);
    const things = await BibleElementRepository.refsOfKinds(db, ws, bookId, THING_KINDS, STRUCTURE_THINGS_MAX + 1);
    const links = await BibleRelationRepository.endsOfTypes(db, ws, bookId, STRUCTURE_LINK_TYPES, STRUCTURE_LINKS_MAX + 1);
    const fields = await BibleFieldRepository.listOfKeys(db, ws, bookId, ['LEVEL', 'RESOURCE', 'QUEST'], FIELD_KEYS, FIELDS_MAX + 1);
    const asked = await BibleRelationFieldRepository.listOfKeys(db, ws, bookId, ['leads_to', ...ECONOMY_FLOW_TYPES], LINK_KEYS, LINK_FIELDS_MAX + 1);

    const values = new Map<string, Map<string, FieldValue | null>>();
    for (const f of fields) {
        const held = values.get(f.elementId) ?? new Map<string, FieldValue | null>();
        values.set(f.elementId, held.set(f.key, decodeFieldValue(f.value)));
    }
    const said = new Map(asked.map((f) => [`${f.key} ${f.relationId}`, decodeFieldValue(f.value)] as const));
    const needs = (value: FieldValue | null | undefined) => (isConditionValue(value) ? value : null);
    const entries = [...places.slice(0, STRUCTURE_PLACES_MAX), ...things.slice(0, STRUCTURE_THINGS_MAX)].map((e): StructureEntry => {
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
    const read = links.slice(0, STRUCTURE_LINKS_MAX).map((l): StructureLink => {
        const chance = amount(said.get(`chance ${l.id}`));
        return {
            id: l.id,
            type: l.type as StructureLinkType,
            fromId: l.fromElementId,
            toId: l.toElementId,
            needs: l.type === 'leads_to' ? needs(said.get(`needs ${l.id}`)) : null,
            amount: amount(said.get(`amount ${l.id}`)),
            // Stored with one figure after the point: whole tenths of a percent from here on.
            chance: chance === null ? null : Math.round(chance * 10),
        };
    });
    const standing = await conditionEntries(db, ctx, bookId, [...entries.map((e) => e.needs), ...read.map((l) => l.needs)].filter((c) => c !== null));
    return {
        entries,
        links: read,
        standing: new Set(standing.map((e) => e.id)),
        cut: places.length > STRUCTURE_PLACES_MAX || things.length > STRUCTURE_THINGS_MAX || links.length > STRUCTURE_LINKS_MAX || fields.length > FIELDS_MAX || asked.length > LINK_FIELDS_MAX,
    };
}

/** The page: what the checks found, and the economy with everything that is earned paying once a round. */
export interface GameStructureView extends StructureView {
    economy: EconomyView;
}

export async function getGameStructure(ctx: WorkspaceRequestContext, bookId: string): Promise<GameStructureView> {
    await assertPermission(ctx, 'bible.view');
    const { game, unknown } = await runInWorkspaceContext(ctx, async (db) => {
        const book = await requireGame(db, ctx, bookId);
        return { game: await readStructureGame(db, ctx, book.id), unknown: await unknownKindEntries(db, ctx.workspaceId, book) };
    });
    // Worked out once the transaction is over: no connection is held while it is.
    const report = checkStructure(game);
    return { ...structureView(report, unknown), economy: await economyOf(game, report.graph, ECONOMY_TIMES_DEFAULT) };
}

/** The economy alone, for another number of times a round (the box on the page). It reads the game again, and keeps nothing. */
export async function getGameEconomy(ctx: WorkspaceRequestContext, bookId: string, raw: unknown): Promise<EconomyView> {
    await assertPermission(ctx, 'bible.view');
    const { times } = EconomyInput.parse(raw);
    const game = await runInWorkspaceContext(ctx, async (db) => readStructureGame(db, ctx, (await requireGame(db, ctx, bookId)).id));
    return economyOf(game, structureGraph(game), times);
}

async function economyOf(game: StructureGame, graph: StructureGraph, times: number): Promise<EconomyView> {
    return economyView(await played(checkEconomy(game, graph, { times })), times);
}

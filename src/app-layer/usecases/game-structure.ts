/**
 * DOES IT HANG TOGETHER (12.7, D74): the structure checks over a game's bible as it stands, worked out when the page is
 * read. `bible.view`; a novel is the 404 a missing book is. It writes nothing, no audit row either: the answer is only
 * ever that of the rows it just read, so a change to the bible is in the next one.
 *
 * WHAT IS READ is ids, names, kinds, links, and four fields (`flow_role`, `start_amount`, `cap`, `needs`); no summary,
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
import { BibleElementRepository, BibleFieldRepository, BibleRelationFieldRepository, BibleRelationRepository } from '@/app-layer/repositories/bible.repository';
import { decodeFieldValue, type FieldValue } from '@/lib/bible/field-values';
import { isConditionValue } from '@/lib/bible/value-shape';
import { runInWorkspaceContext, type PrismaTx } from '@/lib/db/rls-middleware';
import { checkStructure } from '@/lib/game/structure/checks';
import type { StructureEntry, StructureGame } from '@/lib/game/structure/game';
import { structureView } from '@/lib/game/structure/view';
import { STRUCTURE_KINDS, STRUCTURE_LINK_TYPES, STRUCTURE_LINKS_MAX, STRUCTURE_PLACES_MAX, STRUCTURE_THINGS_MAX, type StructureKind, type StructureLinkType, type StructureView } from '@/lib/game/structure/vocabulary';
import { requireGame, unknownKindEntries } from './bible-common';
import { conditionEntries } from './condition-names';

const THING_KINDS = STRUCTURE_KINDS.filter((k) => k !== 'LEVEL');
const FIELD_KEYS = ['flow_role', 'start_amount', 'cap', 'needs'];
/** The kinds that hold one of them: the others' fields are not asked for. */
const FIELD_KINDS: ReadonlySet<string> = new Set(['LEVEL', 'RESOURCE', 'QUEST']);
/** A game at the bounds is some forty thousand rows, each field opened: longer than the default allows on a busy day. */
const READ_TX_TIMEOUT_MS = 30_000;

const FLOW_ROLES: ReadonlySet<unknown> = new Set(['start', 'between', 'ending']);
const amount = (value: unknown): number | null => (typeof value === 'number' ? value : null);

/**
 * The game as the checks read it. The caller has asked for the game. `unknownKinds` is how many of its entries are of a
 * kind this version does not know (12.2): a link the checks read that ends at one of those is a link they cannot follow,
 * so it counts as a link that was not read, and the checks say less.
 */
async function readStructureGame(db: PrismaTx, ctx: WorkspaceRequestContext, bookId: string, unknownKinds: number): Promise<StructureGame> {
    const ws = ctx.workspaceId;
    const places = await BibleElementRepository.refsOfKinds(db, ws, bookId, ['LEVEL'], STRUCTURE_PLACES_MAX + 1);
    const things = await BibleElementRepository.refsOfKinds(db, ws, bookId, THING_KINDS, STRUCTURE_THINGS_MAX + 1);
    const links = await BibleRelationRepository.endsOfTypes(db, ws, bookId, STRUCTURE_LINK_TYPES, STRUCTURE_LINKS_MAX + 1);
    const held = [...places.slice(0, STRUCTURE_PLACES_MAX), ...things.slice(0, STRUCTURE_THINGS_MAX)];
    const ways = links.slice(0, STRUCTURE_LINKS_MAX);
    const fields = await BibleFieldRepository.valuesOfKeys(db, ws, held.filter((e) => FIELD_KINDS.has(e.kind)).map((e) => e.id), FIELD_KEYS);
    const asked = await BibleRelationFieldRepository.valuesOfKeys(db, ws, ways.filter((l) => l.type === 'leads_to').map((l) => l.id), ['needs']);

    const values = new Map<string, Map<string, FieldValue | null>>();
    for (const f of fields) {
        const held = values.get(f.elementId) ?? new Map<string, FieldValue | null>();
        values.set(f.elementId, held.set(f.key, decodeFieldValue(f.value)));
    }
    const needsOf = new Map(asked.map((f) => [f.relationId, decodeFieldValue(f.value)] as const));
    const needs = (value: FieldValue | null | undefined) => (isConditionValue(value) ? value : null);
    const entries = held.map((e): StructureEntry => {
        const field = (key: string) => values.get(e.id)?.get(key);
        const role = field('flow_role');
        return {
            id: e.id,
            kind: e.kind as StructureKind,
            name: e.name,
            flowRole: e.kind === 'LEVEL' && FLOW_ROLES.has(role) ? (role as StructureEntry['flowRole']) : null,
            startAmount: e.kind === 'RESOURCE' ? amount(field('start_amount')) : null,
            cap: e.kind === 'RESOURCE' ? amount(field('cap')) : null,
            needs: e.kind === 'QUEST' ? needs(field('needs')) : null,
        };
    });
    const read = ways.map((l) => ({ id: l.id, type: l.type as StructureLinkType, fromId: l.fromElementId, toId: l.toElementId, needs: l.type === 'leads_to' ? needs(needsOf.get(l.id)) : null }));
    const standing = await conditionEntries(db, ctx, bookId, [...entries.map((e) => e.needs), ...read.map((l) => l.needs)].filter((c) => c !== null));
    const known = new Set(entries.map((e) => e.id));
    // The fields are those of what was read, all of them, so only the entries and the links can be cut.
    const pastABound = places.length > STRUCTURE_PLACES_MAX || things.length > STRUCTURE_THINGS_MAX || links.length > STRUCTURE_LINKS_MAX;
    const toUnknownKind = unknownKinds > 0 && read.some((l) => !known.has(l.fromId) || !known.has(l.toId));
    return { entries, links: read, standing: new Set(standing.map((e) => e.id)), cut: pastABound || toUnknownKind };
}

export async function getGameStructure(ctx: WorkspaceRequestContext, bookId: string): Promise<StructureView> {
    await assertPermission(ctx, 'bible.view');
    const { game, unknown } = await runInWorkspaceContext(
        ctx,
        async (db) => {
            const book = await requireGame(db, ctx, bookId);
            const unknown = await unknownKindEntries(db, ctx.workspaceId, book);
            return { game: await readStructureGame(db, ctx, book.id, unknown), unknown };
        },
        { timeout: READ_TX_TIMEOUT_MS, isolationLevel: 'RepeatableRead' },
    );
    // Worked out once the transaction is over: no connection is held while it is.
    return structureView(checkStructure(game), unknown);
}

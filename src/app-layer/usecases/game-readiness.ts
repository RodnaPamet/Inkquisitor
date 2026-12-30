/**
 * A GAME'S CHECKLIST (12.9, D74). The read side of the game's Readiness page.
 *
 *   getGameReadiness   `bible.view`. The game is read in ONE transaction, at one moment (RepeatableRead: an item about a
 *                      level and the items about what is in it are of the same save), of bounded reads whose number does
 *                      not grow with the game: counts and filled fields by aggregate, the first entries a list shows, the
 *                      structure checks' own read (12.7, `readStructureGame`, called and never rewritten) and the slice's
 *                      ids, states and links. Then the pure checklist (`src/lib/game/readiness/checklist.ts`) decides
 *                      every item, once the transaction is over.
 *
 * COMPUTED ON READ, NEVER STORED, NEVER CACHED (6.H item 4, kept for a game): there is no readiness table, column or memo,
 * so settling the last entry of the slice is in the next read. `tests/guards/readiness-never-cached.test.ts` holds this
 * file and its folder to that. A project that is not a game is the same 404 as a missing one (`requireGame`); a book's
 * checklist is `getBookReadiness`, untouched.
 *
 * NO MODEL IS CALLED, and nothing encrypted is read but the few field values the structure checks decide by.
 */
import type { WorkspaceRequestContext } from '@/app-layer/types';
import { assertPermission } from '@/app-layer/policies/permission.policy';
import { ContinuityFactRepository } from '@/app-layer/repositories/continuity.repository';
import { FactProposalRepository } from '@/app-layer/repositories/fact-layer.repository';
import { GameReadinessRepository } from '@/app-layer/repositories/game-readiness.repository';
import { ReadinessRepository } from '@/app-layer/repositories/readiness.repository';
import { runInWorkspaceContext } from '@/lib/db/rls-middleware';
import type { ShippedKind } from '@/lib/bible/kinds';
import { checkStructure } from '@/lib/game/structure/checks';
import { evaluateGameReadiness } from '@/lib/game/readiness/checklist';
import { sliceRead, structureRead, SLICE_KINDS, SLICE_LINK_TYPES, type GameReadModel } from '@/lib/game/readiness/read-model';
import { GAME_MISSING_SHOWN_MAX, SLICE_ENTRIES_MAX, SLICE_LINKS_MAX, type GameReadinessView } from '@/lib/game/readiness/vocabulary';
import { requireGame, unknownKindEntries } from './bible-common';
import { readStructureGame } from './game-structure';
import { coreFieldsRead, requiredFieldsOf } from './readiness';

/** A game at the bounds is some forty thousand rows: longer than the default allows on a busy day (the structure page's own). */
const READ_TX_TIMEOUT_MS = 30_000;

/** The kinds whose `shown_name` the checklist asks for: what a player meets by name. */
const NAMED_KINDS = ['ITEM', 'ABILITY', 'ENEMY', 'LEVEL', 'QUEST'] as const satisfies readonly ShippedKind[];
/** The kinds an asset must show. */
const SHOWN_KINDS = ['ITEM', 'ENEMY', 'LEVEL'] as const satisfies readonly ShippedKind[];

export async function getGameReadiness(ctx: WorkspaceRequestContext, bookId: string): Promise<GameReadinessView> {
    await assertPermission(ctx, 'bible.view');
    const read = await runInWorkspaceContext(
        ctx,
        async (db) => {
            const book = await requireGame(db, ctx, bookId);
            const ws = ctx.workspaceId;
            const shown = GAME_MISSING_SHOWN_MAX;
            const core = async (kinds: readonly ShippedKind[]) => {
                const required = requiredFieldsOf(kinds);
                return coreFieldsRead(await ReadinessRepository.coreFields(db, ws, bookId, required, shown), required);
            };
            const names = NAMED_KINDS.map((kind) => ({ kind, key: 'shown_name' }));
            const unknown = await unknownKindEntries(db, ws, book);
            const premise = await core(['PREMISE']);
            const coreLoop = await core(['CORE_LOOP']);
            const mechanics = await core(['MECHANIC']);
            const levels = await core(['LEVEL']);
            const quests = await core(['QUEST']);
            const assets = await core(['ASSET']);
            const shownNames = coreFieldsRead(await ReadinessRepository.coreFields(db, ws, bookId, names, shown), names);
            const levelsSet = await GameReadinessRepository.linked(db, ws, bookId, ['LEVEL'], 'set_in', shown);
            const shownByAsset = await GameReadinessRepository.linked(db, ws, bookId, SHOWN_KINDS, 'shown_by', shown);
            const liveFacts = await ContinuityFactRepository.countLiveBibleFacts(db, ws, bookId);
            const pending = await FactProposalRepository.countPendingByReason(db, ws, bookId);
            const stale = await ReadinessRepository.stale(db, ws, bookId, shown);
            const game = await readStructureGame(db, ctx, bookId, unknown);
            const sliceEntries = await GameReadinessRepository.sliceEntries(db, ws, bookId, SLICE_KINDS, SLICE_ENTRIES_MAX + 1);
            const sliceLinks = await GameReadinessRepository.sliceLinks(db, ws, bookId, SLICE_LINK_TYPES, SLICE_LINKS_MAX + 1);
            return { unknown, premise, coreLoop, mechanics, levels, quests, assets, shownNames, levelsSet, shownByAsset, liveFacts, pending, stale, game, sliceEntries, sliceLinks };
        },
        { timeout: READ_TX_TIMEOUT_MS, isolationLevel: 'RepeatableRead' },
    );

    // Worked out once the transaction is over: no connection is held while it is.
    const entries = read.sliceEntries.slice(0, SLICE_ENTRIES_MAX);
    const held = new Set(entries.map((e) => e.id));
    const links = read.sliceLinks.slice(0, SLICE_LINKS_MAX);
    // A link the slice reads that ends at an entry it did not read (of a kind this version does not know, 12.2, or past
    // the bound) is a link it cannot follow: the item says less, as the structure checks do.
    const sliceCut = read.sliceEntries.length > SLICE_ENTRIES_MAX || read.sliceLinks.length > SLICE_LINKS_MAX || (read.unknown > 0 && links.some((l) => !held.has(l.fromElementId) || (l.type !== 'shown_by' && !held.has(l.toElementId))));
    const model: GameReadModel = {
        bookId,
        premise: read.premise,
        coreLoop: read.coreLoop,
        mechanics: read.mechanics,
        levels: read.levels,
        quests: read.quests,
        assets: read.assets,
        shownNames: read.shownNames,
        levelsSet: read.levelsSet,
        shownByAsset: read.shownByAsset,
        facts: { live: read.liveFacts, contradictionsOpen: read.pending.contradicted },
        stale: { population: read.stale.population, standing: read.stale.standing, firstStanding: read.stale.first },
        structure: structureRead(read.game, checkStructure(read.game), GAME_MISSING_SHOWN_MAX),
        slice: sliceRead(entries, links, sliceCut),
        unknownKindEntries: read.unknown,
    };
    return evaluateGameReadiness(model);
}

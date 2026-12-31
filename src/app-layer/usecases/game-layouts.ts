/**
 * A LEVEL'S LAYOUT (Phase 14.3, D77): what the Layout tab reads and saves.
 *
 *   getLevelLayout      the newest layout of one level, and what the bible says of that level now
 *   startLevelLayout    the first one, made from the bible by code; or the one there is, brought up to date with it
 *   saveLevelLayout     what the author changed: rows, rules, pins and the seed
 *   decideLayoutPin     one place somebody gave a thing by hand in a tool: it becomes the pin, or it is dropped
 *
 * Every save works out where things stand and keeps the answer as the level's next number (`GameDocument`, append-only). It
 * writes nothing into the bible. READING is `bible.view` and saving `bible.edit`, both the 404 of a page that does not exist
 * while the tools are not offered here, for a novel, and for an entry that is no level.
 *
 * THREE STEPS: read (one moment of the whole game), solve with NO TRANSACTION OPEN, store. The store takes the writability
 * seam first, then the documents' lock, and refuses a layout made over a number that is not the newest any more; the trail is
 * last. What the bible said was read before the solving, so a save of the bible in between shows as "out of date" next time,
 * which is what it is.
 */
import type { z } from 'zod';
import { assertPermission } from '@/app-layer/policies/permission.policy';
import { GameAssetRepository, type GameAssetRow } from '@/app-layer/repositories/game-asset.repository';
import { GameDocumentRepository } from '@/app-layer/repositories/tools.repository';
import { LayoutPinInput, LayoutSaveInput, LayoutStartInput } from '@/app-layer/schemas/layouts';
import type { WorkspaceRequestContext } from '@/app-layer/types';
import { conditionSentence, isCondition } from '@/lib/bible/condition';
import type { ShippedKind } from '@/lib/bible/kinds';
import { runInWorkspaceContext } from '@/lib/db/rls-middleware';
import { ConflictError, NotFoundError, ValidationError } from '@/lib/errors/types';
import { ASSETS_PER_GAME_LISTED_MAX } from '@/lib/game/asset/vocabulary';
import { layoutProblems, type LayoutProblem } from '@/lib/game/layout/check';
import { layoutDiff, sameLayout } from '@/lib/game/layout/diff';
import { decideProposedPin, tidied } from '@/lib/game/layout/edit';
import { LAYOUT_FORMAT, LAYOUT_FORMAT_VERSION, partOf, roomPartOf, type LayoutPart, type LevelLayout, type MarkerType } from '@/lib/game/layout/schema';
import { LAYOUT_SOLVER_VERSION, solveLayout } from '@/lib/game/layout/solve';
import { broughtUpToDate, inputSha256, isOfTheStart, isRoomSize, levelFacts, markersOf, roomSizeOf, sizeOf, startOf, type AssetFact, type LevelFacts, type LevelSize } from '@/lib/game/layout/start';
import { layoutText, readLayout } from '@/lib/game/layout/storage';
import type { GameSnapshot } from '@/lib/game/snapshot';
import { buildGameSpec, serialiseGameSpec, specSha256 } from '@/lib/game/spec/build';
import type { GameSpec } from '@/lib/game/spec/schema';
import { OUR_FRAME } from '@/lib/game/transform';
import { assertToolsOffered, writeTrail } from './agent-run-common';
import { requireElement, requireGame } from './bible-common';
import { requireWritableGame } from './book-writability';
import { documentConflict, storeGameDocumentInTx } from './game-documents';
import { readGameSnapshot } from './game-snapshot';

/** A whole game read and decrypted, as the exporter reads one. */
const READ_TX_TIMEOUT_MS = 30_000;
/** The seed of a level nobody has asked another arrangement of. */
const FIRST_SEED = 1;

// ─── What a reader is handed ───────────────────────────────────────

/** One thing of the bible a marker of this level may stand for. */
export interface LayoutSubject {
    readonly type: MarkerType;
    readonly elementId: string;
    readonly relationId: string | null;
    readonly name: string;
    readonly kind: ShippedKind;
    readonly amount: number | null;
    /** What a door needs, in words; null for one that is open, or is no door. */
    readonly needs: string | null;
}
export interface LayoutAsset {
    readonly assetId: string;
    readonly key: string;
    /** Its entry's name. */
    readonly name: string;
    /** Null: the entry gives no height, so its model cannot be put anywhere yet. */
    readonly heightMetres: number | null;
    /** The entries it is the model of, among this level's. */
    readonly modelOf: readonly string[];
}
export interface LevelLayoutView {
    readonly levelId: string;
    /** 0: none yet. */
    readonly number: number;
    /** The stored one, which a build names; null with none. */
    readonly documentId: string | null;
    /** Null with a `number`: this version of the application cannot read the stored one. */
    readonly layout: LevelLayout | null;
    /** The level's size as its entry gives it, and whether a room can be made of it. */
    readonly size: LevelFacts['size'];
    readonly sizeUsable: boolean;
    readonly subjects: readonly LayoutSubject[];
    /** The names of every entry a marker names; one that is not here was deleted. */
    readonly names: Readonly<Record<string, string>>;
    readonly assets: readonly LayoutAsset[];
    /** The level, a link or an asset of it says something else since. Null with no layout. */
    readonly outOfDate: boolean | null;
    /** What bringing it up to date would do; null when it is not out of date, or its room has no size to be brought to. */
    readonly update: { readonly added: readonly LayoutSubject[]; readonly removed: readonly string[]; readonly resized: boolean } | null;
}

// ─── Reading ───────────────────────────────────────────────────────

interface Inputs {
    readonly snapshot: GameSnapshot;
    readonly spec: GameSpec;
    readonly facts: LevelFacts;
    readonly assets: readonly GameAssetRow[];
    readonly heights: readonly AssetFact[];
    readonly number: number;
    readonly documentId: string | null;
    readonly layout: LevelLayout | null;
}

async function readInputs(ctx: WorkspaceRequestContext, bookId: string, levelId: string): Promise<Inputs> {
    return runInWorkspaceContext(
        ctx,
        async (db) => {
            const book = await requireGame(db, ctx, bookId);
            const level = await requireElement(db, ctx, bookId, levelId);
            if (level.kind !== 'LEVEL') throw new NotFoundError('Element not found.');
            const snapshot = await readGameSnapshot(db, ctx, book);
            const stored = await GameDocumentRepository.newestWithBody(db, ctx.workspaceId, bookId, 'LAYOUT', levelId);
            const assets = await GameAssetRepository.list(db, ctx.workspaceId, bookId, ASSETS_PER_GAME_LISTED_MAX);
            const spec = buildGameSpec(snapshot, { language: 'en', detail: 'DATA_ONLY' });
            const height = new Map(spec.rows.filter((r) => r.kind === 'ASSET').map((r) => [r.id, r.fields.height_metres as { n: number } | null] as const));
            const heights = assets.map((a): AssetFact => ({ assetId: a.id, heightMetres: (a.elementId && height.get(a.elementId)?.n) || null }));
            return { snapshot, spec, facts: levelFacts(spec, levelId)!, assets, heights, number: stored?.number ?? 0, documentId: stored?.id ?? null, layout: stored && readLayout(stored.body) };
        },
        { timeout: READ_TX_TIMEOUT_MS, isolationLevel: 'RepeatableRead' },
    );
}

function viewOf({ snapshot, spec, facts, assets, heights, number, documentId, layout }: Inputs): LevelLayoutView {
    const entries = new Map(snapshot.entries.map((e) => [e.id, e] as const));
    const names = new Map(snapshot.entries.map((e) => [e.id, e.name] as const));
    const subject = (m: LevelFacts['markers'][number]): LayoutSubject => {
        const { name, kind } = entries.get(m.elementId)!;
        return { type: m.type, elementId: m.elementId, relationId: m.relationId, name, kind, amount: m.amount, needs: isCondition(m.needs) ? conditionSentence(m.needs, names) : null };
    };
    const subjects = facts.markers.map(subject);
    const here = new Set(subjects.map((s) => s.elementId));
    const modelsOf = new Map<string, string[]>();
    for (const l of spec.links) {
        const [asset, of] = l.type === 'shown_by' ? [l.to, l.from] : l.type === 'depicts' ? [l.from, l.to] : [null, null];
        if (asset && here.has(of)) modelsOf.set(asset, [...(modelsOf.get(asset) ?? []), of]);
    }
    const outOfDate = layout && inputSha256(partOf(layout), facts, heights) !== layout.solver.inputSha256;
    const next = layout && outOfDate ? upToDate(layout, { facts, heights }, undefined) : null;
    let update: LevelLayoutView['update'] = null;
    if (layout && next) {
        const { added, removed, changed } = layoutDiff(layout, next);
        update = { added: next.markers.filter((m) => added.includes(m.id)).flatMap((m) => subjects.filter((s) => s.elementId === m.elementId && s.relationId === m.relationId)), removed, resized: changed.length > 0 };
    }
    const named = new Set((layout?.markers ?? []).flatMap((m) => (m.elementId ? [m.elementId] : [])));
    return {
        levelId: facts.levelId,
        number,
        documentId,
        layout,
        size: facts.size,
        sizeUsable: sizeOf(facts) !== null,
        subjects,
        names: Object.fromEntries([...named].flatMap((id) => (names.has(id) ? [[id, names.get(id)!]] : []))),
        assets: assets.flatMap((a, i) => {
            const used = layout?.pieces.some((p) => 'assetId' in p.what && p.what.assetId === a.id) ?? false;
            const modelOf = a.state === 'RETIRED' || !a.elementId ? [] : (modelsOf.get(a.elementId) ?? []);
            return used || modelOf.length > 0 ? [{ assetId: a.id, key: a.key, name: (a.elementId && names.get(a.elementId)) || a.key, heightMetres: heights[i].heightMetres, modelOf }] : [];
        }),
        outOfDate,
        update,
    };
}

export async function getLevelLayout(ctx: WorkspaceRequestContext, bookId: string, levelId: string): Promise<LevelLayoutView> {
    assertToolsOffered();
    await assertPermission(ctx, 'bible.view');
    return viewOf(await readInputs(ctx, bookId, levelId));
}

// ─── Saving ────────────────────────────────────────────────────────

const refused = (problems: readonly LayoutProblem[]): ValidationError => new ValidationError('This layout cannot be worked out as it is.', { reason: 'LAYOUT_REFUSED', problems });

/** The same layout over what the bible says now; null when no size is known for its room. */
function upToDate(layout: LayoutPart | LevelLayout, { facts, heights }: Pick<Inputs, 'facts' | 'heights'>, typed: LevelSize | undefined): Pick<LayoutPart, 'pieces' | 'markers' | 'rules'> | null {
    const size = sizeOf(facts) ?? typed ?? roomSizeOf(layout);
    return size && broughtUpToDate(layout, facts, size, heights);
}

/** Work it out, and keep it as the next number. A layout that would be the one there is writes nothing. */
async function solveAndStore(ctx: WorkspaceRequestContext, bookId: string, levelId: string, inputs: Inputs, wanted: LayoutPart): Promise<LevelLayoutView> {
    const part = tidied(wanted);
    const problems = layoutProblems(part);
    if (problems.length > 0) throw refused(problems);
    const { pieces, markers, state, unmet } = solveLayout(part);
    const layout: LevelLayout = {
        format: LAYOUT_FORMAT,
        formatVersion: LAYOUT_FORMAT_VERSION,
        bookId,
        levelId,
        layoutNumber: inputs.number + 1,
        specSha256: specSha256(serialiseGameSpec(inputs.spec)),
        frame: OUR_FRAME,
        pieces,
        markers,
        rules: part.rules,
        solver: { version: LAYOUT_SOLVER_VERSION, seed: part.seed, inputSha256: inputSha256(part, inputs.facts, inputs.heights), state, unmet },
    };
    const before = inputs.layout;
    if (before && sameLayout(partOf(before), partOf(layout)) && before.solver.inputSha256 === layout.solver.inputSha256 && before.solver.version === LAYOUT_SOLVER_VERSION) return viewOf(inputs);

    const documentId = await runInWorkspaceContext(ctx, async (db) => {
        await requireWritableGame(db, ctx, bookId);
        await requireElement(db, ctx, bookId, levelId);
        const { document } = await storeGameDocumentInTx(db, ctx.workspaceId, bookId, { kind: 'LAYOUT', levelElementId: levelId, formatVersion: LAYOUT_FORMAT_VERSION, body: layoutText(layout), baseNumber: inputs.number });
        const details = { bookId, levelId, number: document.number, state, pieces: pieces.length, markers: markers.length, rules: part.rules.length, unmet: unmet.length };
        await writeTrail(db, ctx, [{ action: 'GAME_LAYOUT_SAVED', entityType: 'GameDocument', entityId: document.id, details }]);
        return document.id;
    });
    return viewOf({ ...inputs, number: layout.layoutNumber, documentId, layout });
}

/** The gates and the read every save begins with. A page that read an older number is refused before anything is worked out. */
async function toChange<S extends z.ZodType<{ baseNumber: number }>>(ctx: WorkspaceRequestContext, bookId: string, levelId: string, schema: S, input: unknown): Promise<{ asked: z.output<S>; inputs: Inputs }> {
    assertToolsOffered();
    await assertPermission(ctx, 'bible.edit');
    const asked = schema.parse(input);
    const inputs = await readInputs(ctx, bookId, levelId);
    if (asked.baseNumber !== inputs.number) throw documentConflict(inputs.number, asked.baseNumber);
    return { asked, inputs };
}
function requireLayout({ layout }: Inputs): LevelLayout {
    if (!layout) throw new ConflictError('This level has no layout yet.', { reason: 'LAYOUT_NOT_STARTED' });
    return layout;
}

export async function startLevelLayout(ctx: WorkspaceRequestContext, bookId: string, levelId: string, input: unknown): Promise<LevelLayoutView> {
    const { asked, inputs } = await toChange(ctx, bookId, levelId, LayoutStartInput, input);
    if (asked.size && !isRoomSize(asked.size)) throw new ValidationError('A level of that size cannot be laid out here.', { reason: 'LEVEL_SIZE_OUT_OF_RANGE' });
    const size = sizeOf(inputs.facts) ?? asked.size;
    const rows = inputs.layout ? upToDate(inputs.layout, inputs, asked.size) : size && startOf(inputs.facts, size);
    // Never a size of our own choosing: the page offers one, and the author presses it.
    if (!rows) throw new ValidationError('This level has no size yet.', { reason: 'LEVEL_SIZE_MISSING' });
    return solveAndStore(ctx, bookId, levelId, inputs, { ...rows, seed: inputs.layout?.solver.seed ?? FIRST_SEED });
}

/**
 * What an author may name in a layout: an entry or a link of THIS level, an asset of this game, and whatever the stored
 * layout named already (its entry may be gone; saving the rest must still work). A row the start made stays what it is.
 */
function assertNamesKnown(part: LayoutPart, inputs: Inputs, held: LevelLayout): void {
    const subjects = new Set(inputs.facts.markers.map((m) => `${m.elementId} ${m.relationId}`));
    const doors = new Set(inputs.facts.markers.filter((m) => m.type === 'EXIT').map((m) => m.relationId));
    const assets = new Set(inputs.assets.map((a) => a.id));
    const was = new Map([...held.pieces, ...held.markers].map((t) => [t.id, t] as const));
    const started = new Map(markersOf(inputs.facts).map((m) => [m.id, m] as const));
    const wrong = [
        ...part.pieces.filter((p) => {
            const before = was.get(p.id);
            if (roomPartOf(p.id)) return !before || !('what' in before) || JSON.stringify([before.what, before.size]) !== JSON.stringify([p.what, p.size]);
            if (isOfTheStart(p.id)) return true;
            return 'assetId' in p.what && !assets.has(p.what.assetId) && !(before && 'what' in before && JSON.stringify(before.what) === JSON.stringify(p.what));
        }),
        ...part.markers.filter((m) => {
            const same = [was.get(m.id), started.get(m.id)].some((b) => b && 'type' in b && b.type === m.type && b.elementId === m.elementId && b.relationId === m.relationId);
            if (same) return false;
            if (isOfTheStart(m.id)) return true;
            if (m.type === 'EXIT') return !doors.has(m.relationId) || !subjects.has(`${m.elementId} ${m.relationId}`);
            return !(m.elementId === null && m.relationId === null) && !subjects.has(`${m.elementId} ${m.relationId}`);
        }),
    ];
    if (wrong.length > 0) throw new ValidationError('This layout names something that is not in this level.', { reason: 'LAYOUT_NAMES_UNKNOWN', ids: wrong.slice(0, 50).map((t) => t.id) });
}

export async function saveLevelLayout(ctx: WorkspaceRequestContext, bookId: string, levelId: string, input: unknown): Promise<LevelLayoutView> {
    const { asked, inputs } = await toChange(ctx, bookId, levelId, LayoutSaveInput, input);
    const held = requireLayout(inputs);
    const proposed = new Map([...held.pieces, ...held.markers].map((t) => [t.id, t.proposedPin] as const));
    const kept = <T extends { id: string }>(t: T) => ({ ...t, solved: null, proposedPin: proposed.get(t.id) ?? null });
    const part: LayoutPart = { pieces: asked.pieces.map(kept), markers: asked.markers.map(kept), rules: asked.rules, seed: asked.seed };
    assertNamesKnown(part, inputs, held);
    return solveAndStore(ctx, bookId, levelId, inputs, part);
}

export async function decideLayoutPin(ctx: WorkspaceRequestContext, bookId: string, levelId: string, input: unknown): Promise<LevelLayoutView> {
    const { asked, inputs } = await toChange(ctx, bookId, levelId, LayoutPinInput, input);
    const part = decideProposedPin(partOf(requireLayout(inputs)), asked.id, asked.decision);
    if (!part) throw new NotFoundError('No place is proposed for that.');
    return solveAndStore(ctx, bookId, levelId, inputs, part);
}

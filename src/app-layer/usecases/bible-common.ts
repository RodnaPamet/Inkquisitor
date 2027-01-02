/**
 * What the bible usecases share (Phase 1.1): finding a book or element in the
 * caller's workspace, sanitising plain author text, writing a batch of field
 * values, and recording a version.
 *
 * Not a public usecase module: every function here runs inside a transaction
 * a usecase opened with `runInWorkspaceContext` after asking its permission.
 *
 * THE VERSIONED SAVE. Every save of an element or its fields runs, in ONE
 * transaction:
 *
 *   1. `BibleElementRepository.lock(elementId)` — a transaction-scoped
 *      advisory lock, so two saves of one element queue rather than
 *      interleave;
 *   2. the change itself;
 *   3. `recordVersion` — read the element and every field back (inside the
 *      same transaction, so the snapshot is exactly what was committed),
 *      serialise the snapshot, and append version `latest + 1`.
 *
 * Because the number is read under the lock, concurrent saves take distinct,
 * consecutive numbers; the (elementId, versionNumber) unique index is the
 * backstop. A save that would change nothing writes nothing and records no
 * version.
 */
import type { BibleElementKind } from '@prisma/client';
import type { WorkspaceRequestContext } from '@/app-layer/types';
import { BookRepository } from '@/app-layer/repositories/book.repository';
import { assertBookInScope } from '@/app-layer/policies/book-scope.policy';
import { BibleElementRepository, BibleFieldRepository, BibleVersionRepository } from '@/app-layer/repositories/bible.repository';
import type { PrismaTx } from '@/lib/db/rls-middleware';
import { ConflictError, NotFoundError, ValidationError } from '@/lib/errors/types';
import { decodeFieldValue, encodeFieldValue, normaliseFieldValue, sameFieldValue, type FieldValue, type FieldValueRefusal } from '@/lib/bible/field-values';
import type { BibleVersionSource } from '@/lib/bible/kinds';
import { isGameKind, kindsForMedium, mediumOf } from '@/lib/bible/kinds';
import { buildSnapshot, serialiseSnapshot } from '@/lib/bible/snapshot';
import { getFieldDef, getTemplate } from '@/lib/bible/templates';
import { slugCandidates } from '@/lib/bible/slug';
import { plainBlock, plainLine } from '@/lib/bible/text';
import { CHANGE_SUMMARY_MAX, CUSTOM_LABEL_MAX } from '@/app-layer/schemas/bible';
import { assertConditionEntries } from './condition-names';

// ─── Lookups ────────────────────────────────────────────────────────

export async function requireBook(db: PrismaTx, ctx: WorkspaceRequestContext, bookId: string) {
    // Phase 7.3 (D46): a collaborator reaches only its granted books; another is the 404 a missing book gets.
    assertBookInScope(ctx, bookId);
    const book = await BookRepository.find(db, ctx.workspaceId, bookId);
    if (!book) throw new NotFoundError('Book not found.');
    return book;
}

/**
 * `requireBook` for what a game does not have (12.1, D74): the Readiness checklist, the submission materials, the
 * manuscript import, the prose checks, an EPUB's cover. A game answers the 404 a book that is not there gets, so the
 * route says nothing a missing page would not. The write's twin is `requireWritableNovel` (`book-writability.ts`).
 */
export async function requireNovel(db: PrismaTx, ctx: WorkspaceRequestContext, bookId: string) {
    const book = await requireBook(db, ctx, bookId);
    if (mediumOf(book.medium) !== 'BOOK') throw new NotFoundError('Book not found.');
    return book;
}

/** `requireBook` for what only a game has (13.2, D77: the engine folders and their runs). A novel answers the 404 a missing book gets. */
export async function requireGame(db: PrismaTx, ctx: WorkspaceRequestContext, bookId: string) {
    const book = await requireBook(db, ctx, bookId);
    if (mediumOf(book.medium) !== 'GAME') throw new NotFoundError('Book not found.');
    return book;
}

/** Why a tool that reads a whole bible with a model is refused for a game (12.4): its prompt was only ever judged over a novel's kinds. */
export const NOT_FOR_GAMES_YET = 'NOT_FOR_GAMES_YET';

/**
 * 409 for a game, before anything is estimated, asked of the plan, charged or written (12.4): the stress test and the
 * gap hunt. Subphase 12.10 judges each over a game and takes its refusal away.
 */
export function assertNotGameYet(book: { medium: string }): void {
    if (mediumOf(book.medium) === 'GAME') throw notForGamesYet();
}

/** 409 for a research scope that names one of a game's own entries (12.4): a brief about a game is about its story until 12.10. */
export function assertStoryKindsOnly(kinds: Iterable<string>): void {
    for (const kind of kinds) if (isGameKind(kind)) throw notForGamesYet(kind);
}

function notForGamesYet(kind?: string): ConflictError {
    return new ConflictError('This is not available for a game yet.', { reason: NOT_FOR_GAMES_YET, ...(kind ? { kind } : {}) });
}

export async function requireElement(db: PrismaTx, ctx: WorkspaceRequestContext, bookId: string, elementId: string) {
    assertBookInScope(ctx, bookId);
    const element = await BibleElementRepository.find(db, ctx.workspaceId, bookId, elementId);
    if (!element) {
        // 12.2: the entry is there, of a kind this version has no template for: the same 404 with the reason named, so a
        // page can say what it left out (`loadElementPage`).
        const unknown = await BibleElementRepository.isOfUnknownKind(db, ctx.workspaceId, bookId, elementId);
        throw unknown ? new NotFoundError('Element not found.', KIND_NOT_KNOWN) : new NotFoundError('Element not found.');
    }
    return element;
}

/** An entry (or a link to one) of a kind this version does not know (12.2, D74). */
export const KIND_NOT_KNOWN = { reason: 'KIND_NOT_KNOWN' } as const;

export function isKindNotKnown(err: unknown): boolean {
    return err instanceof NotFoundError && (err.details as { reason?: string } | undefined)?.reason === KIND_NOT_KNOWN.reason;
}

/**
 * How many of a project's entries a reader left out because this version does not know their kind (12.2), for the one
 * line every reader shows. A novel holds none (the trigger `bible_element_kind_in_medium` refuses one from every
 * role), so nothing is asked for it and a novel's pages send the statements they sent before.
 */
export async function unknownKindEntries(db: PrismaTx, workspaceId: string, book: { id: string; medium: string }): Promise<number> {
    return mediumOf(book.medium) === 'GAME' ? BibleElementRepository.countUnknownKinds(db, workspaceId, book.id) : 0;
}

/**
 * The elements a bounded read holds (12.2). A NOVEL's read is `listForInterview` as it always was, to the character. A
 * game's is a fair share per kind (`listFairByKind`), over the `kinds` the caller can read: one long list, a game's
 * assets, must not fill the bound before a character is reached. `cut` says how many of each kind a game's read left
 * out; a novel's read never counted them, and answers none.
 */
export async function readElementsUnderCap(
    db: PrismaTx,
    workspaceId: string,
    book: { id: string; medium: string },
    /** `askOneMore` false: the caller's novel read never asked for one past its bound, so a cut of it is not known (`truncated` false). */
    options: { kind?: BibleElementKind; kinds: readonly BibleElementKind[]; cap: number; askOneMore?: boolean },
): Promise<{ rows: Awaited<ReturnType<typeof BibleElementRepository.listForInterview>>; truncated: boolean; cut: Array<{ kind: BibleElementKind; left: number }> }> {
    if (mediumOf(book.medium) === 'GAME') {
        const kinds = options.kind ? options.kinds.filter((k) => k === options.kind) : options.kinds;
        return BibleElementRepository.listFairByKind(db, workspaceId, book.id, kinds, options.cap);
    }
    const rows = await BibleElementRepository.listForInterview(db, workspaceId, book.id, { kind: options.kind, take: options.askOneMore === false ? options.cap : options.cap + 1 });
    return { rows: rows.slice(0, options.cap), truncated: rows.length > options.cap, cut: [] };
}

/** `readElementsUnderCap` for the names a fact is linked by (`listNamesForLinking`): at most `take`, one of them past the caller's bound when it was cut. */
export async function readNamesUnderCap(db: PrismaTx, workspaceId: string, book: { id: string; medium: string }, take: number): Promise<Array<{ id: string; name: string }>> {
    const medium = mediumOf(book.medium);
    return medium === 'GAME' ? BibleElementRepository.listFairNames(db, workspaceId, book.id, kindsForMedium(medium), take) : BibleElementRepository.listNamesForLinking(db, workspaceId, book.id, take);
}

/** A Prisma unique-constraint violation (P2002), told apart without importing the runtime. */
export function isUniqueViolation(err: unknown): boolean {
    return typeof err === 'object' && err !== null && (err as { code?: unknown }).code === 'P2002';
}

/** A Prisma foreign-key violation (P2003): a row the write references was deleted by a transaction that committed meanwhile. */
export function isForeignKeyViolation(err: unknown): boolean {
    return typeof err === 'object' && err !== null && (err as { code?: unknown }).code === 'P2003';
}

export const SLUG_TAKEN = { reason: 'SLUG_TAKEN' } as const;

export function slugConflict(): ConflictError {
    return new ConflictError('Another element of this book already uses that slug.', SLUG_TAKEN);
}

/** Candidates checked per query when deriving a slug. */
const SLUG_CANDIDATE_BATCH = 50;
/** Batches tried before giving up (2,500 elements of one name in one book). */
const SLUG_CANDIDATE_BATCHES = 50;
/**
 * Attempts at a create whose slug was DERIVED. Two creates of one name read
 * the same free slug and the second insert breaks the unique index; it is
 * retried in a fresh transaction, which reads the slug the first one took and
 * moves on. Each retry is lost to a concurrent create of the same name, so
 * this bounds how many may race at once before one is refused.
 */
export const DERIVED_SLUG_ATTEMPTS = 8;

/** The first free candidate slug for `base` in the book, asked by the candidates themselves. */
export async function freeSlug(db: PrismaTx, ctx: WorkspaceRequestContext, bookId: string, base: string): Promise<string> {
    for (let batch = 0; batch < SLUG_CANDIDATE_BATCHES; batch++) {
        const candidates = slugCandidates(base, 1 + batch * SLUG_CANDIDATE_BATCH, SLUG_CANDIDATE_BATCH);
        const taken = await BibleElementRepository.slugsTaken(db, ctx.workspaceId, bookId, candidates);
        const free = candidates.find((c) => !taken.has(c));
        if (free) return free;
    }
    throw slugConflict();
}

// ─── Plain text ─────────────────────────────────────────────────────

/** A required one-line value: sanitised, then non-empty and within `max`. */
export function requiredLine(input: string, max: number, what: string): string {
    const value = plainLine(input);
    if (value.length === 0) throw new ValidationError(`${what} is empty.`, { reason: 'EMPTY', field: what });
    if (value.length > max) throw new ValidationError(`${what} is too long.`, { reason: 'TOO_LONG', field: what });
    return value;
}

/** An optional one-line value: `undefined` leaves it, `null` or blank clears it. */
export function optionalLine(input: string | null | undefined, max: number, what: string): string | null | undefined {
    if (input === undefined) return undefined;
    if (input === null) return null;
    const value = plainLine(input);
    if (value.length > max) throw new ValidationError(`${what} is too long.`, { reason: 'TOO_LONG', field: what });
    return value.length === 0 ? null : value;
}

/** An optional multi-line value (paragraphs kept): `undefined` leaves it, `null` or blank clears it. */
export function optionalBlock(input: string | null | undefined, max: number, what: string): string | null | undefined {
    if (input === undefined) return undefined;
    if (input === null) return null;
    const value = plainBlock(input);
    if (value.length > max) throw new ValidationError(`${what} is too long.`, { reason: 'TOO_LONG', field: what });
    return value.length === 0 ? null : value;
}

/** The CUSTOM label rule: required (and sanitised) for CUSTOM, absent for every other kind. */
export function customLabelFor(kind: BibleElementKind, input: string | null | undefined): string | null {
    if (kind !== 'CUSTOM') {
        if (input !== undefined && input !== null && input !== '') {
            throw new ValidationError('Only a custom element carries a label of its own.', { reason: 'CUSTOM_LABEL_NOT_ALLOWED' });
        }
        return null;
    }
    if (input === undefined || input === null) throw new ValidationError('A custom element needs a label.', { reason: 'CUSTOM_LABEL_REQUIRED' });
    return requiredLine(input, CUSTOM_LABEL_MAX, 'Custom label');
}

// ─── Fields ─────────────────────────────────────────────────────────

export interface FieldEntry {
    key: string;
    value: unknown;
}

export interface FieldRefusal {
    key: string;
    reason: FieldValueRefusal | 'UNKNOWN_FIELD' | 'DUPLICATE_FIELD';
}

/**
 * Check a batch of field values against the kind's template WITHOUT writing:
 * every refusal at once, so the author sees them all. Returns the normalised
 * (sanitised) values by key.
 */
export function normaliseFieldEntries(kind: BibleElementKind, entries: readonly FieldEntry[]): Map<string, FieldValue | null> {
    const refusals: FieldRefusal[] = [];
    const out = new Map<string, FieldValue | null>();
    for (const entry of entries) {
        const def = getFieldDef(kind, entry.key);
        if (!def) {
            refusals.push({ key: entry.key, reason: 'UNKNOWN_FIELD' });
            continue;
        }
        if (out.has(entry.key)) {
            refusals.push({ key: entry.key, reason: 'DUPLICATE_FIELD' });
            continue;
        }
        const result = normaliseFieldValue(def, entry.value);
        if (!result.ok) refusals.push({ key: entry.key, reason: result.reason });
        else out.set(entry.key, result.value);
    }
    if (refusals.length > 0) throw new ValidationError('Some field values were refused.', { reason: 'FIELD_VALUES_REFUSED', fields: refusals });
    return out;
}

/** The element's stored fields, decoded, by key. */
export async function readFieldValues(db: PrismaTx, ctx: Pick<WorkspaceRequestContext, 'workspaceId'>, elementId: string): Promise<Map<string, FieldValue>> {
    const rows = await BibleFieldRepository.listForElement(db, ctx.workspaceId, elementId);
    return new Map(rows.map((r) => [r.key, decodeFieldValue(r.value)]));
}

/**
 * Write a batch of field values (sanitised by `normaliseFieldEntries`): set
 * each changed one, delete each cleared one, leave the rest. Returns the keys
 * that changed. A condition (12.3) is also held to the entries of this project
 * here, where they can be read (`assertConditionEntries`): `kept` are the
 * values a restore or an import brings back, whose deleted entries stand.
 */
export async function writeFieldValues(
    db: PrismaTx,
    ctx: WorkspaceRequestContext,
    element: { id: string; kind: BibleElementKind },
    entries: readonly FieldEntry[],
    options: { kept?: ReadonlyMap<string, FieldValue> } = {},
): Promise<string[]> {
    const next = normaliseFieldEntries(element.kind, entries);
    const current = await readFieldValues(db, ctx, element.id);
    await assertConditionEntries(db, ctx, () => bookIdOf(db, ctx, element.id), next, current, options.kept);
    const changed: string[] = [];
    const cleared: string[] = [];
    for (const [key, value] of next) {
        const before = current.get(key) ?? null;
        if (sameFieldValue(before, value)) continue;
        changed.push(key);
        if (value === null) {
            cleared.push(key);
        } else {
            const order = getFieldDef(element.kind, key)?.order ?? 1;
            await BibleFieldRepository.upsert(db, ctx.workspaceId, element.id, { key, value: encodeFieldValue(value), order });
        }
    }
    await BibleFieldRepository.removeKeys(db, ctx.workspaceId, element.id, cleared);
    return changed;
}

async function bookIdOf(db: PrismaTx, ctx: WorkspaceRequestContext, elementId: string): Promise<string> {
    const element = await BibleElementRepository.findInWorkspace(db, ctx.workspaceId, elementId);
    if (!element) throw new NotFoundError('Element not found.');
    return element.bookId;
}

/** Every template field of the kind, in template order, with its value (null when empty). */
export function fieldViews(kind: BibleElementKind, values: ReadonlyMap<string, FieldValue>) {
    return getTemplate(kind).fields.map((f) => ({
        key: f.key,
        label: f.label,
        type: f.type,
        required: f.required,
        order: f.order,
        value: values.get(f.key) ?? null,
    }));
}

// ─── Versions ───────────────────────────────────────────────────────

/**
 * The optimistic check (Phase 1.H): a save names the version its edit is
 * based on, and is refused when the element has moved past it — someone else
 * saved in between, and applying this edit would overwrite theirs unseen.
 * Called UNDER the element's lock (`BibleElementRepository.lock`), so the
 * latest number cannot move between this check and the save's own version.
 * Answered 409 `VERSION_CONFLICT` with the version the element is now at;
 * nothing is written. Every request that saves an element names its base
 * (`BaseVersionInput` is required), so there is no unchecked path.
 */
export async function assertBaseVersion(db: PrismaTx, ctx: WorkspaceRequestContext, elementId: string, baseVersion: number): Promise<void> {
    const currentVersion = await BibleVersionRepository.latestNumber(db, ctx.workspaceId, elementId);
    if (currentVersion !== baseVersion) {
        throw new ConflictError('This element was saved by someone else since your edit began.', { reason: 'VERSION_CONFLICT', currentVersion, baseVersion });
    }
}

export interface VersionMeta {
    source: BibleVersionSource;
    /** The author's words, sanitised here; or the product's own (a restore). */
    changeSummary?: string | null;
    restoredFromVersion?: number | null;
    /**
     * The answers an INTERVIEW version is drawn from (Phase 2.5, rule 1):
     * required, and non-empty, exactly when `source` is INTERVIEW (the
     * database's CHECK `BibleEntryVersion_interview_names_answers` holds the
     * same). Written with the version, never after.
     */
    sourceAnswerIds?: readonly string[];
    /**
     * The research findings a RESEARCH version is drawn from (Phase 2.6, rule
     * 1): required, and non-empty, exactly when `source` is RESEARCH (CHECK
     * `BibleEntryVersion_research_names_findings`); and the research proposal
     * it accepted, if any (a finding kept as a research note names none).
     */
    sourceFindingIds?: readonly string[];
    sourceResearchProposalId?: string | null;
    /** The save moved the element in its story order (Phase 3.2): the history words it from this. */
    movedInOrder?: boolean;
    /**
     * The scene a MANUSCRIPT version came from (Phase 5.3, D35: the author's own save of a field opened prefilled from
     * a draft mismatch): required exactly when `source` is MANUSCRIPT (CHECK `BibleEntryVersion_manuscript_names_scene`).
     */
    sourceSceneId?: string | null;
    /**
     * The plan step and pattern pin a PATTERN version came from (Phase 8.4, D55: an accepted structure proposal of a
     * story plan): required exactly when `source` is PATTERN (CHECK `BibleEntryVersion_pattern_names_step`; a trigger
     * holds the step to the version's book). Only `pattern-proposals.ts` writes one (its guard).
     */
    sourcePattern?: { readonly stepId: string; readonly pin: string } | null;
}

/**
 * Append the element's next version: a snapshot of the element and every
 * field as they now stand in this transaction. The caller holds the
 * element's lock (`BibleElementRepository.lock`).
 */
export async function recordVersion(db: PrismaTx, ctx: WorkspaceRequestContext, bookId: string, elementId: string, meta: VersionMeta) {
    const element = await requireElement(db, ctx, bookId, elementId);
    const values = await readFieldValues(db, ctx, elementId);
    const snapshot = buildSnapshot({
        element: {
            kind: element.kind,
            name: element.name,
            slug: element.slug,
            status: element.status,
            summary: element.summary,
            customLabel: element.customLabel,
            orderRank: element.orderRank,
        },
        fields: [...values].map(([key, value]) => ({ key, value, order: getFieldDef(element.kind, key)?.order ?? 0 })),
    });
    const sourceAnswerIds = [...new Set(meta.sourceAnswerIds ?? [])];
    if ((meta.source === 'INTERVIEW') !== (sourceAnswerIds.length > 0)) {
        throw new ValidationError('An interview version names the answers it is drawn from, and only an interview version does.', { reason: 'VERSION_SOURCE_ANSWERS' });
    }
    const sourceFindingIds = [...new Set(meta.sourceFindingIds ?? [])];
    if ((meta.source === 'RESEARCH') !== (sourceFindingIds.length > 0) || (meta.sourceResearchProposalId && meta.source !== 'RESEARCH')) {
        throw new ValidationError('A research version names the findings it is drawn from, and only a research version does.', { reason: 'VERSION_SOURCE_FINDINGS' });
    }
    if ((meta.source === 'MANUSCRIPT') !== !!meta.sourceSceneId) {
        throw new ValidationError('A manuscript version names the scene it came from, and only a manuscript version does.', { reason: 'VERSION_SOURCE_SCENE' });
    }
    // Phase 8.4 (D55): a PATTERN version names its plan step and pin, and only it does.
    if ((meta.source === 'PATTERN') !== !!meta.sourcePattern) {
        throw new ValidationError('A story plan version names the step and pattern it came from, and only a story plan version does.', { reason: 'VERSION_SOURCE_PATTERN' });
    }
    const versionNumber = (await BibleVersionRepository.latestNumber(db, ctx.workspaceId, elementId)) + 1;
    return BibleVersionRepository.create(db, ctx.workspaceId, {
        bookId,
        elementId,
        versionNumber,
        snapshot: serialiseSnapshot(snapshot),
        changeSummary: optionalBlock(meta.changeSummary, CHANGE_SUMMARY_MAX, 'Change summary') ?? null,
        source: meta.source,
        restoredFromVersion: meta.restoredFromVersion ?? null,
        authorId: ctx.userId,
        sourceAnswerIds,
        sourceFindingIds,
        sourceResearchProposalId: meta.sourceResearchProposalId ?? null,
        movedInOrder: meta.movedInOrder ?? false,
        sourceSceneId: meta.sourceSceneId ?? null,
        sourcePatternStepId: meta.sourcePattern?.stepId ?? null,
        sourcePatternPin: meta.sourcePattern?.pin ?? null,
    });
}

/**
 * A BOOK'S READINESS (Phase 6.1, D38). `bible.view` reads; `bible.edit` chooses the publishing path.
 *
 *   getBookReadiness    the read model in ONE transaction of bounded reads — counts and ids by aggregate, the book's
 *                       scenes by place, and author text decrypted only where it is shown (the first few titles a
 *                       list names, and a scene's text only when its prose check must be compared by the text's keyed
 *                       hash) — then the pure checklist (`evaluateReadiness`). The number of statements does not grow
 *                       with the book (`readiness-load.test.ts`). NOTHING IS STORED OR CACHED: every read computes
 *                       readiness from the rows as they stand, so a change is reflected by the next read (roadmap 6.H
 *                       item 4; `readiness.test.ts` holds it).
 *   setPublishingPath   the book's path — TRADITIONAL, SELF_PUBLISHING or null (not chosen: both final checklists show)
 *                       — changeable at any time, audited with the value only. Audit last.
 *
 * Nothing here calls a model, writes the bible or the manuscript, or logs a title.
 */
import type { WorkspaceRequestContext } from '@/app-layer/types';
import { logEvent } from '@/app-layer/events/audit';
import { assertPermission } from '@/app-layer/policies/permission.policy';
import { BookRepository } from '@/app-layer/repositories/book.repository';
import { ContinuityFactRepository } from '@/app-layer/repositories/continuity.repository';
import { DraftMismatchRepository, SceneDraftReadRepository } from '@/app-layer/repositories/draft-facts.repository';
import { FactProposalRepository } from '@/app-layer/repositories/fact-layer.repository';
import { AuthorBioVersionRepository, MaterialVersionRepository } from '@/app-layer/repositories/materials.repository';
import { ProseCheckRepository } from '@/app-layer/repositories/prose-check.repository';
import { ReadinessRepository, type CoreFieldRows, type SceneFactRow } from '@/app-layer/repositories/readiness.repository';
import { PublishingPathInput } from '@/app-layer/schemas/readiness';
import { runInWorkspaceContext } from '@/lib/db/rls-middleware';
import { NotFoundError, ValidationError } from '@/lib/errors/types';
import type { BibleKind } from '@/lib/bible/kinds';
import { getTemplate } from '@/lib/bible/templates';
import { compareRanks } from '@/lib/bible/story-order';
import { OPEN_DRAFT_STATUSES } from '@/lib/draft-facts/vocabulary';
import { SCENES_PER_MANUSCRIPT_MAX } from '@/lib/manuscript/vocabulary';
import { proseConfigKey, proseTextKey } from '@/lib/prose-checks/keys';
import { PROSE_RULE_IDS, PROSE_RULES_VERSION, proseRuleShown } from '@/lib/prose-checks/vocabulary';
import { evaluateReadiness, sceneIdsListed } from '@/lib/readiness/checklist';
import type { CoreFieldsRead, ReadinessReadModel, SceneRead } from '@/lib/readiness/read-model';
import { decodeMaterialContent } from '@/lib/materials/storage';
import { MATERIAL_QUESTIONS, type MaterialItem, type MaterialKind } from '@/lib/materials/vocabulary';
import {
    READINESS_MISSING_SHOWN_MAX,
    READINESS_PROSE_TEXT_BYTES_MAX,
    SUBMISSION_MATERIAL_KINDS,
    type BookReadinessView,
    type MaterialCurrency,
    type PublishingPath,
    type SubmissionMaterialKind,
} from '@/lib/readiness/vocabulary';
import { requireNovel } from './bible-common';
import { readBookCheckSetup } from './prose-check-setup';
import { requireWritableNovel } from './book-writability';

/** The kinds whose required fields the Concept and Outline items read (D38: the premise; characters, settings, beats). */
export const CONCEPT_KINDS: readonly BibleKind[] = ['PREMISE'];
export const OUTLINE_KINDS: readonly BibleKind[] = ['CHARACTER', 'SETTING', 'PLOT_BEAT'];

/** The required (core) field keys of these kinds' templates, as (kind, key) pairs. */
export function requiredFieldsOf(kinds: readonly BibleKind[]): Array<{ kind: string; key: string }> {
    return kinds.flatMap((kind) =>
        getTemplate(kind)
            .fields.filter((f) => f.required)
            .map((f) => ({ kind, key: f.key })),
    );
}

export function coreFieldsRead(rows: CoreFieldRows, required: ReadonlyArray<{ kind: string; key: string }>): CoreFieldsRead {
    const perKind = new Map<string, number>();
    for (const r of required) perKind.set(r.kind, (perKind.get(r.kind) ?? 0) + 1);
    return {
        elements: rows.byKind.reduce((n, k) => n + k.elements, 0),
        requiredTotal: rows.byKind.reduce((n, k) => n + k.elements * (perKind.get(k.kind) ?? 0), 0),
        requiredFilled: rows.byKind.reduce((n, k) => n + k.filled, 0),
        incompleteElements: rows.incompleteCount,
        incomplete: rows.incomplete.map((e) => ({ id: e.id, kind: e.kind, name: e.name, missingFields: (perKind.get(e.kind) ?? 0) - e.filled })),
    };
}

/** Material questions there are at most (a book's, and the bio's): the bound of a latest-answer read. */
const MATERIAL_QUESTION_KEYS_MAX = Object.values(MATERIAL_QUESTIONS).reduce((n, qs) => n + qs.length, 0);

/**
 * A material's newest version against what it cites (6.H-a, #91): CURRENT while every answer it cites is still its
 * question's latest revision and every fact it cites is live; OUTDATED otherwise. A sentence the author wrote cites
 * nothing, so an edited version is as current as the sentences it kept. (A book detail it cites — the title, the
 * logline — has no history to compare against, and is not counted.)
 */
export function materialCurrency(items: readonly MaterialItem[], currentAnswers: ReadonlySet<string>, liveFacts: ReadonlySet<string>): MaterialCurrency {
    for (const item of items)
        for (const s of item.sources) {
            if (s.type === 'ANSWER' && !currentAnswers.has(s.id)) return 'OUTDATED';
            if (s.type === 'FACT' && !liveFacts.has(s.id)) return 'OUTDATED';
        }
    return 'CURRENT';
}

/** The submission materials' currency (6.H-a, #91): each kind's newest version, read and compared in a few statements. */
async function readMaterials(db: Parameters<Parameters<typeof runInWorkspaceContext>[1]>[0], ctx: WorkspaceRequestContext, bookId: string): Promise<ReadinessReadModel['materials']> {
    const versions = await MaterialVersionRepository.latestOfEach(db, ctx.workspaceId, bookId);
    // A-75: the bio is the workspace's (`workspace.shared`), read only for a reader who may read it anywhere else — a
    // collaborator is told nothing of it, not its version, its currency, or that it exists (it moves no other item).
    const bioShared = ctx.permissions.workspace.shared;
    const bio = bioShared ? await AuthorBioVersionRepository.latest(db, ctx.workspaceId) : null;
    const decoded = new Map<MaterialKind, { items: MaterialItem[]; versionNumber: number }>();
    for (const v of versions) decoded.set(v.kind as MaterialKind, { items: decodeMaterialContent(v.kind as MaterialKind, v.content), versionNumber: v.versionNumber });
    if (bio) decoded.set('AUTHOR_BIO', { items: decodeMaterialContent('AUTHOR_BIO', bio.content), versionNumber: bio.versionNumber });
    const answers = new Set([
        ...(await ReadinessRepository.latestMaterialAnswerIds(db, ctx.workspaceId, bookId, MATERIAL_QUESTION_KEYS_MAX)),
        ...(bio ? await ReadinessRepository.latestBioAnswerIds(db, ctx.workspaceId, MATERIAL_QUESTION_KEYS_MAX) : []),
    ]);
    const cited = [...new Set([...decoded.values()].flatMap((d) => d.items.flatMap((i) => i.sources.filter((s) => s.type === 'FACT').map((s) => s.id))))];
    const live = new Set(await ReadinessRepository.liveFactIds(db, ctx.workspaceId, bookId, cited));
    const byKind = {} as ReadinessReadModel['materials']['byKind'];
    for (const kind of SUBMISSION_MATERIAL_KINDS as SubmissionMaterialKind[]) {
        const d = decoded.get(kind);
        byKind[kind] = d ? { state: materialCurrency(d.items, answers, live), versionNumber: d.versionNumber } : { state: 'NONE', versionNumber: 0 };
    }
    return { any: decoded.size > 0, byKind, bioShared };
}

function sceneOrder(a: SceneFactRow, b: SceneFactRow): number {
    return compareRanks(a.partRank, b.partRank) || compareRanks(a.chapterRank, b.chapterRank) || compareRanks(a.sceneRank, b.sceneRank) || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0);
}

/** The book's readiness (the header). */
export async function getBookReadiness(ctx: WorkspaceRequestContext, bookId: string): Promise<BookReadinessView> {
    await assertPermission(ctx, 'bible.view');
    return runInWorkspaceContext(ctx, async (db) => {
        const live = await requireNovel(db, ctx, bookId);
        const book = await ReadinessRepository.book(db, ctx.workspaceId, bookId);
        if (!book) throw new NotFoundError('Book not found.');

        const premiseRequired = requiredFieldsOf(CONCEPT_KINDS);
        const outlineRequired = requiredFieldsOf(OUTLINE_KINDS);
        const premise = coreFieldsRead(await ReadinessRepository.coreFields(db, ctx.workspaceId, bookId, premiseRequired, READINESS_MISSING_SHOWN_MAX), premiseRequired);
        const outline = coreFieldsRead(await ReadinessRepository.coreFields(db, ctx.workspaceId, bookId, outlineRequired, READINESS_MISSING_SHOWN_MAX), outlineRequired);
        const beats = await ReadinessRepository.beats(db, ctx.workspaceId, bookId, READINESS_MISSING_SHOWN_MAX);
        const liveFacts = await ContinuityFactRepository.countLiveBibleFacts(db, ctx.workspaceId, bookId);
        const pending = await FactProposalRepository.countPendingByReason(db, ctx.workspaceId, bookId);

        // ─── The scenes, in manuscript order (ranks compared in code) ───────────────────────────────────────────
        const factRows = (await ReadinessRepository.sceneFacts(db, ctx.workspaceId, bookId, SCENES_PER_MANUSCRIPT_MAX)).sort(sceneOrder);
        const words = await ReadinessRepository.words(db, ctx.workspaceId, bookId);

        // ─── Prose checks: is each scene's check current (5.2's CHECKED), and what notes stand on it ────────────
        const setup = await readBookCheckSetup(db, ctx.workspaceId, bookId);
        const settings = await ProseCheckRepository.findSettings(db, ctx.workspaceId, bookId);
        const shownUnder = { alexEnabled: setup.alexEnabled, rulesOff: settings?.rulesOff ?? [], rulesOn: settings?.rulesOn ?? [] };
        const shownRules = PROSE_RULE_IDS.filter((r) => proseRuleShown(r, shownUnder));
        const configKeys = new Map<string, string>();
        const configKeyOf = (partId: string): string => {
            let key = configKeys.get(partId);
            if (key === undefined) configKeys.set(partId, (key = proseConfigKey(ctx.workspaceId, setup.sheetFor(partId), setup.alexEnabled)));
            return key;
        };
        // A check whose rules and configuration are current stands while the scene's text is the one it read: a scene
        // not saved since (the same revision) is; one saved since (a details-only save leaves the text) is compared by
        // the text's keyed hash, its text decrypted within one byte bound, the rest left uncompared and named.
        const configCurrent = (r: SceneFactRow) => r.checkTextKey !== null && r.checkRulesVersion === PROSE_RULES_VERSION && r.checkConfigKey === configKeyOf(r.partId);
        const toCompare: string[] = [];
        let bytes = 0;
        let compareCut = false;
        for (const r of factRows) {
            if (!configCurrent(r) || r.checkRevision === r.revision) continue;
            if (bytes + r.textBytes > READINESS_PROSE_TEXT_BYTES_MAX) {
                compareCut = true;
                continue;
            }
            bytes += r.textBytes;
            toCompare.push(r.id);
        }
        const checkKeyOf = new Map(factRows.map((r) => [r.id, r.checkTextKey] as const));
        const compared = new Map<string, boolean>();
        for (const s of await ReadinessRepository.scenesTextFor(db, ctx.workspaceId, bookId, toCompare)) compared.set(s.id, proseTextKey(ctx.workspaceId, s.text) === checkKeyOf.get(s.id));
        const notes = await ReadinessRepository.proseNotesByScene(db, ctx.workspaceId, bookId, shownRules);

        const scenes: SceneRead[] = factRows.map((r, i) => {
            const current = configCurrent(r);
            const sameRevision = current && r.checkRevision === r.revision;
            const proseChecked = sameRevision || (current && compared.get(r.id) === true);
            const proseUncompared = current && !sameRevision && !compared.has(r.id);
            return {
                id: r.id,
                position: i + 1,
                title: null,
                hasPov: r.hasPov,
                hasOutcome: r.hasOutcome,
                words: r.wordCount,
                proseChecked,
                proseUncompared,
                proseNotes: proseChecked ? (notes.get(r.id) ?? 0) : 0,
                proseMore: proseChecked && r.checkMore === true,
            };
        });
        // Titles only of the scenes the lists show (one statement), decrypted there and nowhere else.
        const titles = new Map((await ReadinessRepository.sceneTitlesFor(db, ctx.workspaceId, bookId, sceneIdsListed(scenes))).map((s) => [s.id, s.title] as const));
        for (const s of scenes) s.title = titles.get(s.id) ?? null;

        // ─── The draft held against the bible, the threads, propagation debt ─────────────────────────────────────
        const reading = await SceneDraftReadRepository.progressForBook(db, ctx.workspaceId, bookId);
        const openMismatches = await DraftMismatchRepository.countForBook(db, ctx.workspaceId, bookId, OPEN_DRAFT_STATUSES);
        const threads = await ReadinessRepository.threads(db, ctx.workspaceId, bookId, READINESS_MISSING_SHOWN_MAX);
        const stale = await ReadinessRepository.stale(db, ctx.workspaceId, bookId, READINESS_MISSING_SHOWN_MAX);

        const model: ReadinessReadModel = {
            book: { id: bookId, hasLogline: book.hasLogline, genre: book.genre, audience: book.audience, path: book.publishingPath },
            premise,
            outline,
            beats: { total: beats.total, unplaced: beats.unplaced, firstUnplaced: beats.first },
            facts: { live: liveFacts, contradictionsOpen: pending.contradicted },
            scenes,
            words,
            draftReading: { scenesWithText: reading.withText, read: reading.read, waiting: reading.waiting, passedOver: reading.passedOver, openMismatches },
            threads: {
                total: threads.total,
                handled: threads.handled,
                unhandled: threads.total - threads.handled,
                firstUnhandled: threads.first.map((t) => ({ id: t.id, kind: t.kind === 'CLUE' ? 'CLUE' : 'PROMISE', title: t.title, state: t.state })),
            },
            stale: { population: stale.population, standing: stale.standing, firstStanding: stale.first },
            proseCompareCut: compareCut,
            materials: await readMaterials(db, ctx, bookId),
        };
        return evaluateReadiness(model, { logline: live.logline, genre: live.genre, audience: live.audience, penName: live.penName, version: live.version });
    });
}

/** Choose the book's publishing path, or clear it (`bible.edit`): which final checklist the Readiness page reads. */
export async function setPublishingPath(ctx: WorkspaceRequestContext, bookId: string, input: unknown): Promise<{ path: PublishingPath | null }> {
    await assertPermission(ctx, 'bible.edit');
    return runInWorkspaceContext(ctx, async (db) => {
        // The book first: a deleted book answers 404 whatever the body says.
        await requireWritableNovel(db, ctx, bookId);
        const parsed = PublishingPathInput.safeParse(input);
        if (!parsed.success) throw new ValidationError('That is not a publishing path.', { reason: 'PATH_INVALID' });
        const before = await ReadinessRepository.book(db, ctx.workspaceId, bookId);
        const path = parsed.data.path;
        if (!(await BookRepository.setPublishingPath(db, ctx.workspaceId, bookId, path))) throw new NotFoundError('Book not found.');
        // A save that changes nothing is not an event. Audit last, with the value only.
        if ((before?.publishingPath ?? null) !== path) {
            await logEvent(ctx, { action: 'BOOK_PUBLISHING_PATH_SET', entityType: 'Book', entityId: bookId, details: { bookId, path } }, { db });
        }
        return { path };
    });
}

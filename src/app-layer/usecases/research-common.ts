/**
 * What the research usecases share (Phase 2.6): the brief lookup, the book's
 * stored text the egress check indexes, and the scope a run's fit step reads.
 *
 * The BOOK TEXT INDEX is built from all of the author's stored words about the
 * book — its title and logline, every element's name, custom label, summary and
 * stored field values, every relation's note and fields (Phase 3.3), the
 * registries' threads (title, note, the reason one was dropped), the maps'
 * freeform layer (every shape's name, label and text: sticky notes, loose text,
 * frames, arrow labels), the book's overrides of series facts, and (Phase 5.1)
 * the manuscript: every part's, chapter's and scene's title, every scene's
 * text, story time and note, and every scene's card (Phase 5.3) — a deleted
 * part, chapter or scene, and its card, until the purge takes it, so a brief
 * can quote neither the bible nor the manuscript (D9). Then, by the owner's
 * decision 3 of 2026-12-22, the author's other words: the interview answers
 * (every ANSWERED revision's text, a pick's note included: a re-answer is
 * possible only while its round is open, at most `ANSWER_REVISIONS_MAX`, so
 * the revisions are not a growing history) and the submission materials as
 * they stand (each material question's latest answer, each material's newest
 * version, drafted items and the author's edits alike, every query letter
 * variant's personal line, and the workspace's author bio: its latest answers
 * and newest version). Decrypted inside the workspace's context, held in
 * memory for the request or the run, and never stored or logged.
 *
 * THE BIO IS READ ONLY FOR A FULL MEMBER (`workspace.shared`). It is the
 * workspace's, not a book's, and a collaborator is shown neither the bio nor
 * whether one exists (A-76, Phase 7.3's D46): if a co-author's brief were held
 * to it, a refusal would tell them that a bio exists and holds the phrase. A
 * collaborator cannot quote what the product never shows them, so their briefs
 * are checked against the book's text and the book's materials alone. A run
 * reads with its requester's context (`memberContext`), so the same holds when
 * it runs.
 *
 * THE BOUND is unchanged: past any read's bound (`BOOK_INDEX_ELEMENTS_MAX`
 * elements, `BOOK_INDEX_RELATIONS_MAX` relations, `MANUSCRIPT_INDEX_SCENES_MAX`
 * scenes, `BOOK_INDEX_ANSWERS_MAX` answers and the bounds below) or the
 * index's character bound (`INDEX_TEXT_MAX_CHARS`) the index is marked
 * incomplete and the egress check refuses every text, rather than vouching for
 * text it never read. The bible and the manuscript are read FIRST; the answers
 * and the materials are read after them, a page at a time, and only while the
 * characters read so far leave room, so a book past the bound is not read
 * further (its index is incomplete whatever comes next). What a book adds, by
 * the stored bounds: an answer is at most 4,000 characters (detail 5; 300 to
 * 1,500 at the lower details); the materials at their bounds are about 256,000
 * characters (their newest versions 88,200, their answers 96,000, fifty
 * variants 50,000, the bio 22,000). A book with a 150,000-word manuscript
 * (about 900,000 characters) and a large bible keeps room for several thousand
 * answers of a few hundred characters; an author who answers many thousands of
 * questions at length passes it, and then every brief of that book is refused
 * until the index's bound is raised.
 *
 * NOT INDEXED, on purpose: the history (every version's snapshot, a material's
 * earlier answers and versions: the text as it stands is what a brief can
 * quote, and a history that grows with every save would pass the index's
 * character bound and refuse every brief), research's own rows (where facts
 * came from, as the web addresses in the bible are), text the model wrote from
 * what is indexed (questions, proposals, facts, summaries), other people's
 * words (comments, a collaborator's question for the author) and the source
 * library's chunks (third-party text: the files the author reads from, not the
 * author's own words), the last two by the owner's decision 3.
 * `tests/guards/research-egress-index-coverage.test.ts` holds every encrypted
 * model to one side of that line.
 *
 * THE FIT STEP'S SCENES (Phase 5.1, `fitScenesOf`): the brief's scoped
 * chapters' scenes and its scoped scenes, in manuscript order, at most
 * `FIT_SCENES_MAX` (the rest counted, `scenesCut`), each with an opening
 * excerpt of its text. They reach the fit call only, never the gather request.
 */
import { PLANS_PER_BOOK_MAX, RecombinationPlanRepository } from '@/app-layer/repositories/recombination-plan.repository';
import type { WorkspaceRequestContext } from '@/app-layer/types';
import { BibleElementRepository, BibleFieldRepository, BibleRelationFieldRepository, BibleRelationRepository } from '@/app-layer/repositories/bible.repository';
import { BookRepository } from '@/app-layer/repositories/book.repository';
import { AnswerRepository } from '@/app-layer/repositories/interview.repository';
import {
    AuthorBioAnswerRepository,
    AuthorBioVersionRepository,
    MaterialAnswerRepository,
    MaterialVersionRepository,
    QueryLetterVariantRepository,
} from '@/app-layer/repositories/materials.repository';
import { AgentRunRepository } from '@/app-layer/repositories/tools.repository';
import { StoryThreadRepository } from '@/app-layer/repositories/continuity.repository';
import { GameMilestoneRepository } from '@/app-layer/repositories/game-readiness.repository';
import { MILESTONES_PER_GAME_MAX } from '@/lib/game/readiness/vocabulary';
import { ResearchBriefRepository } from '@/app-layer/repositories/research.repository';
import { SceneCardRepository } from '@/app-layer/repositories/scene-card.repository';
import { StoryFactOverrideRepository } from '@/app-layer/repositories/source.repository';
import { StoryMapRepository } from '@/app-layer/repositories/story-map.repository';
import { parseStoredFreeform } from '@/lib/canvas/freeform';
import { freeformIndexTexts } from '@/lib/canvas/freeform-text';
import { THREADS_PER_BOOK_MAX } from '@/lib/continuity/vocabulary';
import type { PrismaTx } from '@/lib/db/rls-middleware';
import { NotFoundError, ValidationError } from '@/lib/errors/types';
import { decodeFieldValue, type FieldValue } from '@/lib/bible/field-values';
import { getFieldDef, getRelationFieldDef, getTemplate } from '@/lib/bible/templates';
import type { FieldDef } from '@/lib/bible/template-schema';
import type { EntryNames } from '@/lib/bible/condition';
import { typedValueText } from '@/lib/bible/value-text';
import { isGameKind, isShippedKind } from '@/lib/bible/kinds';
import { valueAsText } from '@/lib/enrichment/validate';
import { buildBookTextIndexYielding, INDEX_TEXT_MAX_CHARS, outgoingTextRefusal, type BookTextIndex } from '@/lib/research/query-egress';
import type { ScopeElementInput } from '@/lib/research/run';
import { requireBook } from './bible-common';
import { ManuscriptChapterRepository, ManuscriptPartRepository, ManuscriptRepository, ManuscriptSceneRepository } from '@/app-layer/repositories/manuscript.repository';
import { compareRanks } from '@/lib/bible/story-order';
import { scenePlainText } from '@/lib/manuscript/scene-html';
import { CHAPTERS_PER_MANUSCRIPT_MAX, PARTS_PER_MANUSCRIPT_MAX, SCENES_PER_MANUSCRIPT_MAX } from '@/lib/manuscript/vocabulary';
import { truncateGraphemes } from '@/lib/text/truncate';
import { decodeMaterialContent } from '@/lib/materials/storage';
import { MATERIAL_ITEMS_MAX, MATERIAL_KINDS, QUERY_VARIANTS_MAX, type MaterialKind } from '@/lib/materials/vocabulary';
import type { FitSceneInput } from '@/lib/research/run';

/** Elements indexed at most; past it the index is incomplete (fail closed). */
export const BOOK_INDEX_ELEMENTS_MAX = 2_000;
/** Relations (their notes) indexed at most; past it the index is incomplete (fail closed). */
export const BOOK_INDEX_RELATIONS_MAX = 10_000;
/** Stored fields read per element. */
export const FIELDS_PER_ELEMENT = 50;
/** Related elements a run's fit step reads at most. */
export const RELATED_ELEMENTS_MAX = 24;
/** Manuscript scenes indexed at most (every scene a manuscript can hold); past it the index is incomplete (fail closed). */
export const MANUSCRIPT_INDEX_SCENES_MAX = SCENES_PER_MANUSCRIPT_MAX;
/** Scenes a run's fit step is shown at most (Phase 5.1). */
export const FIT_SCENES_MAX = 24;
/** The opening of a scene's text the fit step is shown, characters (cut at a word). */
export const SCENE_EXCERPT_CHARS = 600;
/** Relations of one scope element read. */
const RELATIONS_PER_ELEMENT = 100;
/** A relation's stored field rows indexed at most (a type declares four; past it, for any relation, the index is incomplete). */
export const RELATION_FIELD_ROWS_MAX = 50;
/** Relations whose fields one statement reads. */
const RELATION_FIELDS_BATCH = 1_000;
/** Parts and chapters indexed at most, a deleted one's title included until its purge: every one a manuscript can hold, twice over. */
export const BOOK_INDEX_PARTS_MAX = 2 * PARTS_PER_MANUSCRIPT_MAX;
export const BOOK_INDEX_CHAPTERS_MAX = 2 * CHAPTERS_PER_MANUSCRIPT_MAX;
/** Threads indexed at most: every one a book can hold, twice over (a concurrent add may pass the hold by a few). */
export const BOOK_INDEX_THREADS_MAX = 2 * THREADS_PER_BOOK_MAX;
/** A book's overrides of series facts indexed at most. */
export const BOOK_INDEX_OVERRIDES_MAX = 10_000;
/**
 * A book's ANSWERED answer rows that carry words (a text, or a pick's note) indexed at most (owner decision 3,
 * 2026-12-22); past it the index is incomplete (fail closed). A pick or a scale given with no note is not read and does
 * not count. Far past what the character bound lets through at any realistic answer length: the characters bind first.
 */
export const BOOK_INDEX_ANSWERS_MAX = 50_000;
/** Answer rows one statement reads (their text decrypted). */
export const BOOK_INDEX_ANSWER_PAGE = 1_000;
/** Query letter variants indexed at most: every one a book can hold, twice over (a concurrent add may pass the hold by a few). */
export const BOOK_INDEX_VARIANTS_MAX = 2 * QUERY_VARIANTS_MAX;
/** A game's runs whose goal (the author's own words, 13.2) is indexed at most; past it the index is incomplete. */
export const BOOK_INDEX_GOALS_MAX = 10_000;

export async function requireBrief(db: PrismaTx, ctx: WorkspaceRequestContext, bookId: string, briefId: string) {
    await requireBook(db, ctx, bookId);
    const brief = await ResearchBriefRepository.find(db, ctx.workspaceId, bookId, briefId);
    if (!brief) throw new NotFoundError('Research brief not found.');
    return brief;
}

export interface BookTextRead {
    readonly index: BookTextIndex;
    /** Element id → its row, values decoded (the scope is read from here). */
    readonly elements: ReadonlyMap<string, { id: string; kind: ScopeElementInput['kind']; name: string; summary: string | null; stored: Map<string, FieldValue> }>;
    readonly names: readonly string[];
    /** Every entry read, by id: what a condition is worded with (12.3). */
    readonly entryNames: EntryNames;
}

/** Read the book's stored text, and index it for the egress check. */
export async function readBookText(db: PrismaTx, ctx: WorkspaceRequestContext, bookId: string): Promise<BookTextRead> {
    const book = await BookRepository.find(db, ctx.workspaceId, bookId);
    if (!book) throw new NotFoundError('Book not found.');
    const rows = await BibleElementRepository.listForExport(db, ctx.workspaceId, bookId, BOOK_INDEX_ELEMENTS_MAX + 1, { everyKind: true });
    const kept = rows.slice(0, BOOK_INDEX_ELEMENTS_MAX);
    const elements = new Map<string, { id: string; kind: ScopeElementInput['kind']; name: string; summary: string | null; stored: Map<string, FieldValue> }>();
    for (const r of kept) elements.set(r.id, { id: r.id, kind: r.kind, name: r.name, summary: r.summary, stored: new Map() });
    for (const f of await BibleFieldRepository.listForElements(db, ctx.workspaceId, [...elements.keys()], FIELDS_PER_ELEMENT)) {
        elements.get(f.elementId)?.stored.set(f.key, decodeFieldValue(f.value));
    }
    // 12.3: a condition is indexed as the sentence a page shows, by the names its entries have in this read.
    const entryNames: EntryNames = new Map([...elements.values()].map((e) => [e.id, e.name] as const));
    const texts: string[] = [book.title];
    if (book.logline) texts.push(book.logline);
    for (const r of kept) if (r.customLabel) texts.push(r.customLabel);
    const relations = await BibleRelationRepository.listForBook(db, ctx.workspaceId, bookId, BOOK_INDEX_RELATIONS_MAX + 1);
    const keptRelations = relations.slice(0, BOOK_INDEX_RELATIONS_MAX);
    for (const r of keptRelations) if (r.note) texts.push(r.note);
    // Phase 3.3: a relation's own fields, read as word search reads them (D9 covers them as it covers an element's).
    let relationFieldsCut = false;
    const relationOf = new Map(keptRelations.map((r) => [r.id, r] as const));
    for (let i = 0; i < keptRelations.length; i += RELATION_FIELDS_BATCH) {
        const batch = keptRelations.slice(i, i + RELATION_FIELDS_BATCH).map((r) => r.id);
        const bound = batch.length * RELATION_FIELD_ROWS_MAX;
        const rows_ = await BibleRelationFieldRepository.listValuesForRelations(db, ctx.workspaceId, batch, bound + 1);
        if (rows_.length > bound) relationFieldsCut = true;
        for (const f of rows_.slice(0, bound)) {
            const relation = relationOf.get(f.relationId);
            const fromKind = relation ? elements.get(relation.fromElementId)?.kind : undefined;
            const def = relation && fromKind ? getRelationFieldDef(fromKind, relation.type, f.key) : undefined;
            texts.push(storedValueText(def, decodeFieldValue(f.value), entryNames));
        }
    }
    for (const e of elements.values()) {
        texts.push(e.name);
        if (e.summary) texts.push(e.summary);
        for (const [key, value] of e.stored) texts.push(storedValueText(getFieldDef(e.kind, key), value, entryNames));
    }
    // The registries' threads, the maps' sticky notes and the book's overrides of series facts: the author's words too.
    const threads = await StoryThreadRepository.list(db, ctx.workspaceId, bookId, BOOK_INDEX_THREADS_MAX + 1);
    for (const t of threads.slice(0, BOOK_INDEX_THREADS_MAX)) for (const v of [t.title, t.note, t.dropReason]) if (v) texts.push(v);
    for (const m of await StoryMapRepository.listForBook(db, ctx.workspaceId, bookId)) {
        // Every shape's name, label and text (a frame's title, an arrow's label too), not only the sticky notes (A-30).
        for (const record of parseStoredFreeform(m.freeformJson)) texts.push(...freeformIndexTexts(record));
    }
    // 12.9: a game's milestones, each a title of the author's (a game holds at most MILESTONES_PER_GAME_MAX, by its writer).
    for (const m of await GameMilestoneRepository.list(db, ctx.workspaceId, bookId, MILESTONES_PER_GAME_MAX)) texts.push(m.title);
    // 8.3: the book's story plans, each a title and notes of the author's (at most PLANS_PER_BOOK_MAX, by their writer).
    for (const p of (await RecombinationPlanRepository.list(db, ctx.workspaceId, bookId)).slice(0, PLANS_PER_BOOK_MAX)) for (const v of [p.planTitle, p.planNotes]) if (v) texts.push(v);
    const overrides = await StoryFactOverrideRepository.listTextsForIndex(db, ctx.workspaceId, bookId, BOOK_INDEX_OVERRIDES_MAX + 1);
    for (const o of overrides.slice(0, BOOK_INDEX_OVERRIDES_MAX)) texts.push(o.text);
    // Phase 5.1: the manuscript, so a brief quoting the prose is refused as one quoting the bible is (D9). A deleted
    // part, chapter or scene (and its card) is still stored until its purge, so it is read too.
    const parts = await ManuscriptPartRepository.listTitlesForIndex(db, ctx.workspaceId, bookId, BOOK_INDEX_PARTS_MAX + 1);
    const chapters = await ManuscriptChapterRepository.listTitlesForIndex(db, ctx.workspaceId, bookId, BOOK_INDEX_CHAPTERS_MAX + 1);
    for (const r of [...parts.slice(0, BOOK_INDEX_PARTS_MAX), ...chapters.slice(0, BOOK_INDEX_CHAPTERS_MAX)]) if (r.title) texts.push(r.title);
    const scenes = await ManuscriptSceneRepository.listTextForIndex(db, ctx.workspaceId, bookId, MANUSCRIPT_INDEX_SCENES_MAX + 1);
    for (const s of scenes.slice(0, MANUSCRIPT_INDEX_SCENES_MAX)) {
        for (const t of [s.title, s.storyTime, s.note]) if (t) texts.push(t);
        if (s.text) texts.push(scenePlainText(s.text));
    }
    // Phase 5.3: every scene's card (one a scene, so its bound is the scenes').
    const cards = await SceneCardRepository.listFieldsForIndex(db, ctx.workspaceId, bookId, MANUSCRIPT_INDEX_SCENES_MAX + 1);
    for (const c of cards.slice(0, MANUSCRIPT_INDEX_SCENES_MAX)) for (const v of [c.goal, c.conflict, c.outcome, c.change]) if (v) texts.push(v);
    // Owner decision 3 (2026-12-22): the author's other words, after the bible and the manuscript, while there is room.
    const words = await readAuthorWords(db, ctx, bookId, texts);
    // Built a piece at a time with turns of the event loop between (interview-1): a book near the bound is seconds of
    // work in a script written without spaces, which must not be one span on the request's thread or the worker's.
    const index = await buildBookTextIndexYielding(texts);
    const cut =
        words.cut ||
        rows.length > BOOK_INDEX_ELEMENTS_MAX ||
        relations.length > BOOK_INDEX_RELATIONS_MAX ||
        relationFieldsCut ||
        threads.length > BOOK_INDEX_THREADS_MAX ||
        overrides.length > BOOK_INDEX_OVERRIDES_MAX ||
        parts.length > BOOK_INDEX_PARTS_MAX ||
        chapters.length > BOOK_INDEX_CHAPTERS_MAX ||
        scenes.length > MANUSCRIPT_INDEX_SCENES_MAX ||
        cards.length > MANUSCRIPT_INDEX_SCENES_MAX;
    // 12.2: an entry of a kind this version does not know was indexed, and is no scope, no related entry and no name it can use.
    const known = new Map([...elements].filter(([, e]) => isShippedKind(e.kind)));
    return { index: cut ? { ...index, incomplete: true } : index, elements: known, names: kept.filter((r) => isShippedKind(r.kind) && !isGameKind(r.kind)).map((r) => r.name), entryNames };
}

/**
 * The interview answers and the submission materials, appended to `texts` (owner decision 3, 2026-12-22; the header
 * says what is read). Nothing more is read once the characters in `texts` pass the index's bound: the index is then
 * incomplete whatever follows (`buildBookTextIndexYielding` says so), and reading on would only hold more text in memory.
 * `cut` is a read's own bound passed (answers, variants).
 */
async function readAuthorWords(db: PrismaTx, ctx: WorkspaceRequestContext, bookId: string, texts: string[]): Promise<{ cut: boolean }> {
    let used = texts.reduce((n, t) => n + t.length, 0);
    const full = () => used > INDEX_TEXT_MAX_CHARS;
    const add = (t: string | null | undefined) => {
        if (!t) return;
        texts.push(t);
        used += t.length;
    };
    // Every ANSWERED revision's text (a pick's note included), a page at a time.
    let answersRead = 0;
    let after: string | null = null;
    while (!full()) {
        // One past the bound in all, so a book holding more says so rather than being read in part.
        const take = Math.min(BOOK_INDEX_ANSWER_PAGE, BOOK_INDEX_ANSWERS_MAX + 1 - answersRead);
        const page = await AnswerRepository.pageTextsForIndex(db, ctx.workspaceId, bookId, after, take);
        answersRead += page.length;
        if (answersRead > BOOK_INDEX_ANSWERS_MAX) return { cut: true };
        for (const a of page) add(a.text);
        if (page.length < take) break;
        after = page[page.length - 1].id;
    }
    if (full()) return { cut: false };
    // The book's submission materials as they stand: each question's latest answer, each material's newest version.
    for (const a of await MaterialAnswerRepository.latest(db, ctx.workspaceId, bookId)) add(a.text);
    for (const v of await MaterialVersionRepository.latestOfEach(db, ctx.workspaceId, bookId)) for (const item of decodeMaterialContent(materialKindOf(v.kind), v.content)) add(item.text);
    const variants = await QueryLetterVariantRepository.list(db, ctx.workspaceId, bookId, BOOK_INDEX_VARIANTS_MAX + 1);
    for (const v of variants.slice(0, BOOK_INDEX_VARIANTS_MAX)) add(v.personalLine);
    if (variants.length > BOOK_INDEX_VARIANTS_MAX) return { cut: true };
    // 13.2: what the author asked of the runs on a game's engine project.
    if (full()) return { cut: false };
    const goals = await AgentRunRepository.goalsForIndex(db, ctx.workspaceId, bookId, BOOK_INDEX_GOALS_MAX + 1);
    if (goals.length > BOOK_INDEX_GOALS_MAX) return { cut: true };
    for (const r of goals) add(r.goal);
    // The workspace's author bio, a submission material too: its latest answers and newest version. Read only for a
    // full member (`workspace.shared`): a collaborator is never shown the bio, nor told by a refusal that one exists.
    if (full() || !ctx.permissions.workspace.shared) return { cut: false };
    for (const a of await AuthorBioAnswerRepository.latest(db, ctx.workspaceId)) add(a.text);
    const bio = await AuthorBioVersionRepository.latest(db, ctx.workspaceId);
    if (bio) for (const item of decodeMaterialContent('AUTHOR_BIO', bio.content)) add(item.text);
    return { cut: false };
}

/** The kind whose versions may hold the most items. */
const WIDEST_KIND = MATERIAL_KINDS.reduce((a, b) => (MATERIAL_ITEMS_MAX[b] > MATERIAL_ITEMS_MAX[a] ? b : a));

/** A stored version's kind as the decoder reads it (the kind sets only its item bound); one this build does not know reads as the widest, so no item is dropped. */
function materialKindOf(kind: string): MaterialKind {
    return (MATERIAL_KINDS as readonly string[]).includes(kind) ? (kind as MaterialKind) : WIDEST_KIND;
}

/** A stored field value as the index reads it: by its template's type, else (a key the template no longer declares) as text. */
function storedValueText(def: FieldDef | undefined, value: FieldValue, names: EntryNames): string {
    const typed = typedValueText(def, value, names);
    if (typed !== null) return typed;
    return def ? valueAsText(def, value) : Array.isArray(value) ? value.join('\n') : String(value);
}

/**
 * Refuse a brief whose question, purpose or a URL quotes the book's stored text (D9): 422 BRIEF_QUOTES_BIBLE, naming
 * which part and the check (`check`). A book past the index's bound (`check: INDEX_INCOMPLETE`) refuses every brief,
 * whatever it says, so its message says that rather than asking for a rephrasing that cannot help; the page words it
 * from `check` too.
 */
export function assertBriefLeavesNoBookText(brief: { question: string; purpose: string; urls: readonly string[] }, index: BookTextIndex): void {
    const parts: Array<[string, string]> = [['question', brief.question], ['purpose', brief.purpose], ...brief.urls.map((u, i) => [`url.${i + 1}`, u] as [string, string])];
    for (const [part, text] of parts) {
        const refusal = outgoingTextRefusal(text, index);
        if (!refusal) continue;
        const message =
            refusal === 'INDEX_INCOMPLETE'
                ? 'This book holds more text than a brief can be checked against, so no brief can be sent from it; rephrasing will not change that.'
                : 'The brief repeats text from your book; research queries never carry it. Rephrase it in your own words.';
        throw new ValidationError(message, { reason: 'BRIEF_QUOTES_BIBLE', part, check: refusal });
    }
}

/** The scope a run's fit step reads: the brief's elements in full, then the elements related to them (summary and filled keys only). */
export async function scopeOf(db: PrismaTx, ctx: WorkspaceRequestContext, bookId: string, scopeIds: readonly string[], book: BookTextRead): Promise<ScopeElementInput[]> {
    const scope = scopeIds.map((id) => book.elements.get(id)).filter((e): e is NonNullable<typeof e> => e !== undefined);
    const out: ScopeElementInput[] = scope.map((e) => ({ elementId: e.id, kind: e.kind, name: e.name, summary: e.summary, role: 'scope', fields: getTemplate(e.kind).fields, stored: e.stored }));
    const seen = new Set(scope.map((e) => e.id));
    for (const e of scope) {
        for (const r of await BibleRelationRepository.listForElement(db, ctx.workspaceId, bookId, e.id, RELATIONS_PER_ELEMENT)) {
            const other = r.from.id === e.id ? r.to.id : r.from.id;
            if (seen.has(other) || out.length >= scope.length + RELATED_ELEMENTS_MAX) continue;
            const rel = book.elements.get(other);
            // 12.4: one of a game's own entries is not shown to the fit step until 12.10 judges it over a game.
            if (!rel || isGameKind(rel.kind)) continue;
            seen.add(other);
            out.push({ elementId: rel.id, kind: rel.kind, name: rel.name, summary: rel.summary, role: 'related', fields: getTemplate(rel.kind).fields, stored: rel.stored });
        }
    }
    return out;
}

/** The opening of a scene's plain text, cut at a word (and between grapheme clusters). */
export function sceneExcerpt(text: string): string {
    const plain = scenePlainText(text).replace(/\s+/g, ' ').trim();
    if (plain.length <= SCENE_EXCERPT_CHARS) return plain;
    const cut = truncateGraphemes(plain, SCENE_EXCERPT_CHARS, '');
    const space = cut.lastIndexOf(' ');
    return `${space > SCENE_EXCERPT_CHARS / 2 ? cut.slice(0, space) : cut}…`;
}

/**
 * The scenes a run's fit step is shown (Phase 5.1): every scene of the brief's
 * chapters, then its named scenes, in manuscript order, de-duplicated, at most
 * `FIT_SCENES_MAX` (the rest counted). A chapter or scene since deleted is
 * left out.
 */
export async function fitScenesOf(
    db: PrismaTx,
    ctx: WorkspaceRequestContext,
    bookId: string,
    scope: { chapterIds: readonly string[]; sceneIds: readonly string[] },
    book: BookTextRead,
): Promise<{ scenes: FitSceneInput[]; cut: number }> {
    if (scope.chapterIds.length === 0 && scope.sceneIds.length === 0) return { scenes: [], cut: 0 };
    if (!(await ManuscriptRepository.find(db, ctx.workspaceId, bookId))) return { scenes: [], cut: 0 };
    const parts = new Map((await ManuscriptPartRepository.list(db, ctx.workspaceId, bookId, PARTS_PER_MANUSCRIPT_MAX + 1)).map((p) => [p.id, p.rank] as const));
    const chapters = new Map((await ManuscriptChapterRepository.list(db, ctx.workspaceId, bookId, CHAPTERS_PER_MANUSCRIPT_MAX + 1)).map((c) => [c.id, c] as const));
    const inChapters = await ManuscriptSceneRepository.listForChapters(db, ctx.workspaceId, bookId, scope.chapterIds, SCENES_PER_MANUSCRIPT_MAX + 1);
    const named = await ManuscriptSceneRepository.findOutline(db, ctx.workspaceId, bookId, scope.sceneIds);
    const all = new Map([...inChapters, ...named].map((s) => [s.id, s] as const));
    const ordered = [...all.values()].sort((a, b) => {
        const ca = chapters.get(a.chapterId);
        const cb = chapters.get(b.chapterId);
        return compareRanks(parts.get(ca?.partId ?? '') ?? '', parts.get(cb?.partId ?? '') ?? '') || compareRanks(ca?.rank ?? '', cb?.rank ?? '') || compareRanks(a.rank, b.rank);
    });
    const shown = ordered.slice(0, FIT_SCENES_MAX);
    const full = new Map((await ManuscriptSceneRepository.findFull(db, ctx.workspaceId, bookId, shown.map((s) => s.id))).map((s) => [s.id, s] as const));
    const nameOf = (id: string | null) => (id ? (book.elements.get(id)?.name ?? null) : null);
    const scenes: FitSceneInput[] = [];
    for (const s of shown) {
        const row = full.get(s.id);
        if (!row) continue;
        scenes.push({
            sceneRef: `s${scenes.length + 1}`,
            sceneId: row.id,
            title: row.title,
            chapterTitle: chapters.get(row.chapterId)?.title ?? null,
            pov: nameOf(row.povElementId),
            setting: nameOf(row.settingElementId),
            storyTime: row.storyTime,
            excerpt: sceneExcerpt(row.text),
        });
    }
    return { scenes, cut: ordered.length - shown.length };
}

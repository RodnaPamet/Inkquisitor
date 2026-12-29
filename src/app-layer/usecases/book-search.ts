/**
 * Word search within one book (Phase 3.4, decision D21: "option A", decrypt
 * and scan).
 *
 * THE DESIGN. Nothing new is stored: no token table, no tsvector, no blind
 * index, no cache that outlives the request. Each search reads the book's
 * bible inside the workspace's own context (`runInWorkspaceContext`, so the
 * encryption extension decrypts it and row-level security bounds it), turns
 * every source into plain text (`src/lib/search/plain-text.ts`), and ranks
 * it in memory (`src/lib/search/rank.ts`) after the transaction has closed,
 * so the connection is not held while words are counted. A blind index
 * (option B) is deferred.
 *
 * WHAT IS SEARCHED, per element: its name, custom label and summary, every
 * stored field of every template type (rich text through the HTML reader, a
 * list's items, a choice's label; a scale is a number and is not text) and
 * the notes of its relations (a note belongs to both of its ends) and, since
 * Phase 3.3 (D24), its relations' fields, from both ends too; and the
 * book itself: its title and logline; and, since Phase 5.H-a (D33 addendum A),
 * every live manuscript scene's title, text and note (`readSceneDocuments`), and since the D36 addendum
 * (decision C) its card's goal, conflict, outcome and what changed.
 * Interview answers and research are not searched yet (the 3.4 note lists
 * them as later candidates). An element
 * belongs to one book, so a term from another book, or another workspace,
 * can never match; a deleted book is not found (`requireBook`), and a deleted
 * element has no rows left to read.
 *
 * BOUNDS (`src/lib/search/vocabulary.ts`). At most `SEARCH_ELEMENTS_MAX`
 * elements, by name, and `SEARCH_RELATIONS_MAX` relations are read; every
 * encrypted text — summaries, fields, relation notes and relation fields
 * (Phase 3.H) — is read and decrypted `SEARCH_FIELD_READ_CHUNK` elements and
 * at most `SEARCH_FIELD_READ_BYTES` stored bytes at a time (sized from the
 * values' lengths before any is read; a relation's text is read once, with
 * the first of its ends), and
 * reading stops once `SEARCH_TEXT_MAX_CHARS` of plain text are in hand.
 * Whichever cut the read is named in `coverage`, and `truncated` says when
 * more results matched than `SEARCH_RESULTS_MAX`.
 *
 * PRIVACY (rule 4). The query and the snippets are author text: neither is
 * logged, traced, reported or audited here, and the route takes the query in
 * a POST body so it is never part of a URL
 * (`tests/integration/privacy-sinks.test.ts` plants one). `bible.view` reads.
 */
import type { WorkspaceRequestContext } from '@/app-layer/types';
import { assertPermission } from '@/app-layer/policies/permission.policy';
import { BibleElementRepository, BibleFieldRepository, BibleRelationFieldRepository, BibleRelationRepository } from '@/app-layer/repositories/bible.repository';
import { ManuscriptChapterRepository, ManuscriptSceneRepository } from '@/app-layer/repositories/manuscript.repository';
import { BookSearchRequest } from '@/app-layer/schemas/search';
import { runInWorkspaceContext, type PrismaTx } from '@/lib/db/rls-middleware';
import { ValidationError } from '@/lib/errors/types';
import { decodeFieldValue } from '@/lib/bible/field-values';
import { isShippedKind, kindsForMedium, mediumOf, type BibleKind, type ProjectMedium } from '@/lib/bible/kinds';
import { RELATION_FIELDS_MAX } from '@/lib/bible/template-schema';
import { getFieldDef, getRelationFieldDef, getTemplate } from '@/lib/bible/templates';
import { createAnalyzer, SEARCH_ANALYZER_VERSION, type Analyzer, type SearchLanguage } from '@/lib/search/analyse';
import { HtmlTextReader, tidyPlainText } from '@/lib/search/plain-text';
import { storedValuePlainText } from '@/lib/search/value-plain-text';
import { parseQuery } from '@/lib/search/query';
import { rankDocuments, type SearchDocument, type SearchSource, type SearchWork } from '@/lib/search/rank';
import {
    SEARCH_ELEMENTS_MAX,
    SEARCH_FIELD_READ_BYTES,
    SEARCH_FIELD_READ_CHUNK,
    SEARCH_FIELDS_PER_ELEMENT,
    SEARCH_RELATIONS_MAX,
    SEARCH_RESULTS_MAX,
    SEARCH_SCENE_CARD_FIELDS,
    SEARCH_SCENE_READ_BYTES,
    SEARCH_SCENE_TEXT_MAX_CHARS,
    SEARCH_SCENES_MAX,
    SEARCH_TEXT_MAX_CHARS,
    type BookSearchView,
    type SearchCoverageCut,
    type SearchCoverageView,
    type SearchQueryRefusal,
} from '@/lib/search/vocabulary';
import { requireBook } from './bible-common';
import { conditionNames } from './condition-names';
import { typedValueText } from '@/lib/bible/value-text';

const REFUSAL_MESSAGES: Record<SearchQueryRefusal, string> = {
    QUERY_TOO_LONG: 'The search is too long.',
    QUERY_TOO_MANY_TERMS: 'The search has too many words.',
    QUERY_TOO_MANY_PHRASES: 'The search has too many quoted phrases.',
};

/**
 * The language a book is analysed in. `Book` carries no language yet, so
 * every book is English (decision D12); when it gains one, a book in any
 * other language matches surface forms with no stemming (`'other'`).
 */
export function searchLanguageOf(language: string | null | undefined): SearchLanguage {
    return language === undefined || language === null || language.toLowerCase().startsWith('en') ? 'en' : 'other';
}

/**
 * Field keys that hold no searchable text in ANY template of the project's
 * medium that declares them (scales: a number from 1 to 5). Their values are
 * not read, so not decrypted. A key that is a scale in one template and text
 * in another is read.
 */
function nonTextFieldKeysOf(medium: ProjectMedium): readonly string[] {
    const types = new Map<string, Set<string>>();
    for (const kind of kindsForMedium(medium)) for (const f of getTemplate(kind).fields) types.set(f.key, (types.get(f.key) ?? new Set()).add(f.type));
    return [...types].filter(([, t]) => t.size === 1 && t.has('scale')).map(([key]) => key).sort();
}

export const NON_TEXT_FIELD_KEYS: Readonly<Record<ProjectMedium, readonly string[]>> = { BOOK: nonTextFieldKeysOf('BOOK'), GAME: nonTextFieldKeysOf('GAME') };

/** A relation's note or one of its fields, sized and not yet read: what an end's search document will carry. */
export interface RelationRef {
    ref: string;
    kind: 'relationNote' | 'relationField';
    relationId: string;
    key: string | null;
    bytes: number;
    fromElementId: string;
    toElementId: string;
    type: string | null;
    fromKind: BibleKind | null;
}

/**
 * Each searched element's relation refs (a note or field of a relation it is an end of), in `refs` order: a relation
 * between two different elements is listed under both, a self relation once, an end outside `searched` under neither.
 * LINEAR in the refs (#55 item 3): each ref is appended to its ends' lists in place. Copying an end's whole list for
 * every ref added made an element with thousands of relations cost the square of their number.
 */
export function relationRefsByEnd<R extends Pick<RelationRef, 'fromElementId' | 'toElementId'>>(refs: readonly R[], searched: ReadonlyMap<string, unknown>): Map<string, R[]> {
    const byEnd = new Map<string, R[]>();
    const add = (end: string, r: R) => {
        if (!searched.has(end)) return;
        const list = byEnd.get(end);
        if (list) list.push(r);
        else byEnd.set(end, [r]);
    };
    for (const r of refs) {
        add(r.fromElementId, r);
        if (r.toElementId !== r.fromElementId) add(r.toElementId, r);
    }
    return byEnd;
}

/** The book read as search documents, with what the read covered. */
export interface BookSearchDocuments {
    documents: SearchDocument[];
    coverage: SearchCoverageView;
}

/** The read bounds (`vocabulary.ts`); a test passes smaller ones to cross them with a small book. */
export interface SearchReadLimits {
    elements: number;
    relations: number;
    fieldChunk: number;
    /** Stored field bytes read per query (a chunk ends before the element that would pass it). */
    fieldChunkBytes: number;
    textChars: number;
    /** Phase 5.H-a: scenes read at most, stored scene bytes read per query, and the scenes' own plain-text budget. */
    scenes: number;
    sceneChunkBytes: number;
    sceneTextChars: number;
}

export const SEARCH_READ_LIMITS: SearchReadLimits = {
    elements: SEARCH_ELEMENTS_MAX,
    relations: SEARCH_RELATIONS_MAX,
    fieldChunk: SEARCH_FIELD_READ_CHUNK,
    fieldChunkBytes: SEARCH_FIELD_READ_BYTES,
    textChars: SEARCH_TEXT_MAX_CHARS,
    scenes: SEARCH_SCENES_MAX,
    sceneChunkBytes: SEARCH_SCENE_READ_BYTES,
    sceneTextChars: SEARCH_SCENE_TEXT_MAX_CHARS,
};

/** Read and decrypt the book's searchable text as plain-text documents, within the bounds. */
export async function readSearchDocuments(
    db: PrismaTx,
    ctx: WorkspaceRequestContext,
    book: { id: string; title: string; logline: string | null; medium: string },
    limits: SearchReadLimits = SEARCH_READ_LIMITS,
): Promise<BookSearchDocuments> {
    const nonText = NON_TEXT_FIELD_KEYS[mediumOf(book.medium)];
    let budget = limits.textChars;
    let cut: SearchCoverageCut | null = null;
    const take = (text: string): string => {
        budget -= text.length;
        return text;
    };

    const bookSources: SearchSource[] = [{ kind: 'title', text: take(tidyPlainText(book.title)) }];
    if (book.logline) bookSources.push({ kind: 'logline', text: take(tidyPlainText(book.logline)) });
    const documents: SearchDocument[] = [{ kind: 'book', elementId: null, elementKind: null, name: book.title, customLabel: null, sources: bookSources }];

    const counts = await BibleElementRepository.countByKind(db, ctx.workspaceId, book.id);
    // 12.2: an entry of a kind this version does not know is not searched, and is counted apart.
    const unknownKindEntries = [...counts].reduce((n, [kind, c]) => (isShippedKind(kind) ? n : n + c), 0);
    const elementCount = [...counts.values()].reduce((n, c) => n + c, 0) - unknownKindEntries;
    const unknownIds = unknownKindEntries > 0 ? await BibleElementRepository.idsOfUnknownKinds(db, ctx.workspaceId, book.id, unknownKindEntries) : new Set<string>();
    const readable = (r: { fromElementId: string; toElementId: string }) => !unknownIds.has(r.fromElementId) && !unknownIds.has(r.toElementId);
    const rows = await BibleElementRepository.listForSearch(db, ctx.workspaceId, book.id, limits.elements + 1);
    if (rows.length > limits.elements) cut = 'ELEMENTS_CAP';
    const elements = rows.slice(0, limits.elements);
    const names = new Map(elements.map((e) => [e.id, e.name]));

    // What is ENCRYPTED and long — summaries, relation notes, relation fields and fields — is sized first (stored
    // bytes, nothing decrypted) and decrypted a chunk at a time with the fields (Phase 3.H, issue #48 item 1): read
    // whole up front, 2,001 summaries and 10,001 notes alone could be some 30 million characters, past the budget.
    const relationRefs: RelationRef[] = [];
    const notes = await BibleRelationRepository.noteBytesForBook(db, ctx.workspaceId, book.id, limits.relations + 1);
    if (notes.length > limits.relations) cut ??= 'RELATIONS_CAP';
    for (const n of notes.slice(0, limits.relations)) {
        if (readable(n) && (names.has(n.fromElementId) || names.has(n.toElementId))) relationRefs.push({ ref: `note:${n.id}`, kind: 'relationNote', relationId: n.id, key: null, bytes: n.bytes, fromElementId: n.fromElementId, toElementId: n.toElementId, type: null, fromKind: null });
    }
    // Phase 3.3: the relations' fields (D24), read like the notes — from both ends, the relation cap applying to them too.
    const fieldCap = limits.relations * RELATION_FIELDS_MAX;
    const relationFields = await BibleRelationFieldRepository.bytesForBookSearch(db, ctx.workspaceId, book.id, fieldCap + 1);
    if (relationFields.length > fieldCap) cut ??= 'RELATIONS_CAP';
    for (const f of relationFields.slice(0, fieldCap)) {
        if (readable(f) && (names.has(f.fromElementId) || names.has(f.toElementId))) {
            relationRefs.push({ ref: `field:${f.relationId}:${f.key}`, kind: 'relationField', relationId: f.relationId, key: f.key, bytes: f.bytes, fromElementId: f.fromElementId, toElementId: f.toElementId, type: f.type, fromKind: f.fromKind as BibleKind });
        }
    }
    const refsOf = relationRefsByEnd(relationRefs, names);
    const ids = elements.map((e) => e.id);
    const fieldBytes = await BibleFieldRepository.storedBytesForSearch(db, ctx.workspaceId, ids, nonText);
    const summaryBytes = await BibleElementRepository.summaryBytesForSearch(db, ctx.workspaceId, ids);

    const html = new HtmlTextReader();
    // A relation's text once read (it belongs to both of its ends), by ref.
    const relationText = new Map<string, string>();
    // Each chunk is at most `fieldChunk` elements AND `fieldChunkBytes` stored bytes (one element alone may pass
    // it): its summaries, fields and the relation notes and fields not read yet, all sized before any is read. A
    // chunk is decrypted whole before the text budget can stop the read, so the bytes bound is what bounds the
    // memory one search holds.
    let searched = 0;
    for (let i = 0; i < elements.length && budget > 0; ) {
        const start = i;
        let bytes = 0;
        const scheduled = new Set<string>();
        // The refs this chunk reads, as they are scheduled (never a filter of every ref for each chunk).
        const due: RelationRef[] = [];
        while (i < elements.length && (i === start || i - start < limits.fieldChunk)) {
            const id = elements[i].id;
            const pending = (refsOf.get(id) ?? []).filter((r) => !relationText.has(r.ref) && !scheduled.has(r.ref));
            const b = (fieldBytes.get(id) ?? 0) + (summaryBytes.get(id) ?? 0) + pending.reduce((n, r) => n + r.bytes, 0);
            if (i > start && bytes + b > limits.fieldChunkBytes) break;
            bytes += b;
            for (const r of pending) {
                scheduled.add(r.ref);
                due.push(r);
            }
            i++;
        }
        const chunk = elements.slice(start, i);
        const chunkIds = chunk.map((e) => e.id);
        const withFields = chunkIds.filter((id) => (fieldBytes.get(id) ?? 0) > 0);
        const fields = withFields.length === 0 ? [] : await BibleFieldRepository.listForSearch(db, ctx.workspaceId, withFields, SEARCH_FIELDS_PER_ELEMENT, nonText);
        const fieldsOf = new Map<string, Array<(typeof fields)[number]>>();
        for (const f of fields) {
            const list = fieldsOf.get(f.elementId);
            if (list) list.push(f);
            else fieldsOf.set(f.elementId, [f]);
        }
        const summaries = new Map(
            (await BibleElementRepository.summariesForSearch(db, ctx.workspaceId, book.id, chunkIds.filter((id) => summaryBytes.has(id)))).map((r) => [r.id, r.summary] as const),
        );
        for (const n of await BibleRelationRepository.notesByIds(db, ctx.workspaceId, book.id, due.filter((r) => r.kind === 'relationNote').map((r) => r.relationId))) {
            relationText.set(`note:${n.id}`, n.note ? tidyPlainText(n.note) : '');
        }
        const dueFields = due.filter((r) => r.kind === 'relationField');
        const fieldRefs = new Map(dueFields.map((r) => [r.ref, r] as const));
        const relationValues = (await BibleRelationFieldRepository.valuesForSearch(db, ctx.workspaceId, [...new Set(dueFields.map((r) => r.relationId))], RELATION_FIELDS_MAX)).map((f) => ({ ...f, value: decodeFieldValue(f.value) }));
        const valuesOf = new Map(chunk.map((e) => [e.id, (fieldsOf.get(e.id) ?? []).map((f) => ({ key: f.key, value: decodeFieldValue(f.value) }))] as const));
        // 12.3: the entries this chunk's conditions name, read only when it holds one (their own rows, so an entry past the search's bound is still named).
        const entryNames = await conditionNames(db, ctx, book.id, [...relationValues, ...[...valuesOf.values()].flat()].map((f) => f.value));
        for (const f of relationValues) {
            const r = fieldRefs.get(`field:${f.relationId}:${f.key}`);
            if (!r) continue;
            const def = getRelationFieldDef(r.fromKind!, r.type!, f.key);
            const value = f.value;
            relationText.set(r.ref, def ? storedValuePlainText(def, value, html, entryNames) : tidyPlainText(typeof value === 'string' ? value : ''));
        }
        for (const e of chunk) {
            if (budget <= 0) break;
            const kind = e.kind as BibleKind;
            const sources: SearchSource[] = [{ kind: 'name', text: take(tidyPlainText(e.name)) }];
            if (e.customLabel) sources.push({ kind: 'label', text: take(tidyPlainText(e.customLabel)) });
            const summary = summaries.get(e.id);
            if (summary) sources.push({ kind: 'summary', text: take(tidyPlainText(summary)) });
            for (const f of valuesOf.get(e.id) ?? []) {
                const def = getFieldDef(kind, f.key);
                const value = f.value;
                const text = def ? storedValuePlainText(def, value, html, entryNames) : tidyPlainText(typedValueText(undefined, value, entryNames) ?? (Array.isArray(value) ? value.join('\n') : String(value)));
                if (text !== '') sources.push({ kind: 'field', text: take(text), fieldKey: f.key, fieldLabel: def?.label ?? null });
            }
            // Its relations' notes, then their fields (both ends hold them), in the order they were sized.
            const refs = refsOf.get(e.id) ?? [];
            for (const r of [...refs.filter((x) => x.kind === 'relationNote'), ...refs.filter((x) => x.kind === 'relationField')]) {
                const text = relationText.get(r.ref) ?? '';
                if (text === '') continue;
                const other = r.fromElementId === e.id ? r.toElementId : r.fromElementId;
                const otherElementName = names.get(other) ?? null;
                if (r.kind === 'relationNote') sources.push({ kind: 'relationNote', text: take(text), otherElementName });
                else sources.push({ kind: 'relationField', text: take(text), fieldKey: r.key, fieldLabel: getRelationFieldDef(r.fromKind!, r.type!, r.key!)?.label ?? null, otherElementName });
            }
            documents.push({ kind: 'element', elementId: e.id, elementKind: e.kind, name: e.name, customLabel: e.customLabel, sources });
            searched++;
        }
    }
    if (searched < elements.length) cut ??= 'TEXT_BUDGET';

    const scenes = await readSceneDocuments(db, ctx, book.id, limits, html);
    documents.push(...scenes.documents);
    cut ??= scenes.cut;
    return {
        documents,
        coverage: {
            elements: elementCount,
            searchedElements: searched,
            scenes: scenes.count,
            searchedScenes: scenes.searched,
            ...(unknownKindEntries > 0 ? { unknownKindEntries } : {}),
            complete: cut === null && unknownKindEntries === 0 && searched === elementCount && scenes.searched === scenes.count,
            cut,
        },
    };
}

/**
 * THE MANUSCRIPT'S SCENES (Phase 5.H-a, D33 addendum A), read as the bible is: option A, decrypt and scan, nothing
 * stored. Each LIVE scene (a deleted one is not searched, issue #71) is a document of its title, its text, its note and
 * its card's four fields (the D36 addendum, decision C: a `sceneCard` source each, its `fieldKey` the card field, so
 * the result opens the scene on its Card tab). The text is 3.4's HTML
 * reader over the stored HTML — the very plain text the editor rebuilds from its document (`sceneProseText`, 5.2) — so
 * a snippet's offsets open the editor at the match. Scenes are sized by stored bytes first and decrypted a chunk of at
 * most `sceneChunkBytes` at a time, under their own text budget, and every cut is named.
 */
async function readSceneDocuments(
    db: PrismaTx,
    ctx: WorkspaceRequestContext,
    bookId: string,
    limits: SearchReadLimits,
    html: HtmlTextReader,
): Promise<{ documents: SearchDocument[]; count: number; searched: number; cut: SearchCoverageCut | null }> {
    const count = await ManuscriptSceneRepository.count(db, ctx.workspaceId, bookId);
    if (count === 0) return { documents: [], count: 0, searched: 0, cut: null };
    const sized = await ManuscriptSceneRepository.storedBytesForSearch(db, ctx.workspaceId, bookId, limits.scenes + 1);
    let cut: SearchCoverageCut | null = sized.length > limits.scenes ? 'SCENES_CAP' : null;
    const rows = sized.slice(0, limits.scenes);
    const chapterTitles = new Map(
        (await ManuscriptChapterRepository.findByIds(db, ctx.workspaceId, bookId, [...new Set(rows.map((r) => r.chapterId))])).map((c) => [c.id, c.title] as const),
    );
    let budget = limits.sceneTextChars;
    const documents: SearchDocument[] = [];
    let searched = 0;
    for (let i = 0; i < rows.length && budget > 0; ) {
        const start = i;
        let bytes = 0;
        while (i < rows.length && (i === start || bytes + rows[i].bytes <= limits.sceneChunkBytes)) {
            bytes += rows[i].bytes;
            i++;
        }
        const chunk = rows.slice(start, i);
        const texts = new Map((await ManuscriptSceneRepository.textsForSearch(db, ctx.workspaceId, bookId, chunk.map((r) => r.id))).map((t) => [t.id, t] as const));
        for (const r of chunk) {
            if (budget <= 0) break;
            const t = texts.get(r.id);
            if (!t) continue; // deleted between the sizing and the read: not a scene any more
            const sources: SearchSource[] = [];
            if (t.title) sources.push({ kind: 'sceneTitle', text: tidyPlainText(t.title) });
            const text = t.text === '' ? '' : html.read(t.text);
            if (text !== '') sources.push({ kind: 'sceneText', text });
            if (t.note) sources.push({ kind: 'sceneNote', text: tidyPlainText(t.note) });
            for (const key of SEARCH_SCENE_CARD_FIELDS) {
                const value = t.card?.[key];
                if (value) sources.push({ kind: 'sceneCard', text: tidyPlainText(value), fieldKey: key, fieldLabel: null });
            }
            budget -= sources.reduce((n, src) => n + src.text.length, 0);
            documents.push({ kind: 'scene', elementId: null, sceneId: r.id, chapterTitle: chapterTitles.get(r.chapterId) ?? null, elementKind: null, name: t.title ?? '', customLabel: null, sources });
            searched++;
        }
    }
    if (searched < rows.length) cut ??= 'SCENE_TEXT_BUDGET';
    return { documents, count, searched, cut };
}

export interface BookSearchOptions {
    /** The analyzer to use (tests read its counted work); a fresh English one by default. */
    analyzer?: Analyzer;
    /** Told the counted work of the ranking (the performance test). */
    onWork?: (work: SearchWork) => void;
    /** Smaller read bounds (tests only; the defaults are `SEARCH_READ_LIMITS`). */
    limits?: SearchReadLimits;
}

/** Search one book for words (`bible.view`). */
export async function searchBook(ctx: WorkspaceRequestContext, bookId: string, input: unknown, options: BookSearchOptions = {}): Promise<BookSearchView> {
    await assertPermission(ctx, 'bible.view');
    const { q } = BookSearchRequest.parse(input);
    const read = await runInWorkspaceContext(ctx, async (db) => {
        const book = await requireBook(db, ctx, bookId);
        // `Book` has no language column yet: every book reads as English (D12).
        const analyzer = options.analyzer ?? createAnalyzer(searchLanguageOf(null));
        const parsed = parseQuery(q, analyzer);
        if (!parsed.ok) throw new ValidationError(REFUSAL_MESSAGES[parsed.reason], { reason: parsed.reason });
        if (parsed.query.empty) return { analyzer, query: parsed.query, documents: null };
        return { analyzer, query: parsed.query, documents: await readSearchDocuments(db, ctx, book, options.limits) };
    });
    const { analyzer, query, documents } = read;
    if (documents === null) {
        return {
            emptyQuery: true,
            hits: [],
            totalHits: 0,
            truncated: false,
            coverage: { elements: 0, searchedElements: 0, scenes: 0, searchedScenes: 0, complete: false, cut: null },
            language: analyzer.language,
            analyzerVersion: SEARCH_ANALYZER_VERSION,
        };
    }
    const ranked = rankDocuments(documents.documents, query, analyzer, { limit: SEARCH_RESULTS_MAX });
    options.onWork?.(ranked.work);
    return {
        emptyQuery: false,
        hits: ranked.hits,
        totalHits: ranked.totalHits,
        truncated: ranked.truncated,
        coverage: documents.coverage,
        language: analyzer.language,
        analyzerVersion: SEARCH_ANALYZER_VERSION,
    };
}

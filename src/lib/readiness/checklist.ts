/**
 * THE CHECKLISTS (Phase 6.1, D38): each readiness item as data — its id, its stage, the paths it belongs to and a pure
 * compute function over the read model (`read-model.ts`). Every item is computed from stored data, never declared by
 * the author; the definitions are written out for authors in `docs/user/readiness.md` (a new item is added there too).
 *
 * RULE 6, ONE WAY: an item whose population is empty — no scenes, no threads, no facts, no entries of the kinds it
 * reads — is NOT_ASSESSED with a reason, never DONE. A ratio item is DONE only as `total > 0 && done === total`, in one
 * expression (`ratio`); an "open" item is DONE only when its population is non-empty and nothing is open. No item and
 * no stage is ever turned into a percentage.
 *
 * What is missing is listed by entry (the first `READINESS_MISSING_SHOWN_MAX`, the exact total, the cut named), each
 * entry linked to the place that closes it.
 */
import type { CoreFieldsRead, ReadinessReadModel, SceneRead } from './read-model';
import { resolveWordRange } from './genre-ranges';
import {
    countsOf,
    READINESS_MISSING_SHOWN_MAX,
    type BookReadinessView,
    type ItemMeasure,
    type MissingEntry,
    type NotAssessedReason,
    type PublishingPath,
    type ReadinessItemId,
    type ReadinessItemResult,
    type ReadinessLink,
    type ReadinessStage,
    type WorkingStage,
    PUBLISHING_PATHS,
    SUBMISSION_MATERIALS,
    type SubmissionMaterialKind,
    WORKING_STAGES,
} from './vocabulary';

type Computed = Omit<ReadinessItemResult, 'id' | 'stage'>;

export interface ReadinessItemDef {
    id: ReadinessItemId;
    stage: ReadinessStage;
    /** The publishing paths whose final checklist holds it; `ALL` for the working stages. */
    paths: 'ALL' | readonly PublishingPath[];
    compute: (m: ReadinessReadModel) => Computed;
}

const NO_MISSING = { entries: [], total: 0, cut: false } as const;

function notAssessed(reason: NotAssessedReason, link: ReadinessLink, readCut = false): Computed {
    return { status: 'NOT_ASSESSED', measure: null, reason, missing: { ...NO_MISSING, entries: [] }, link, readCut };
}

function shown<T>(all: readonly T[], total: number): { entries: T[]; total: number; cut: boolean } {
    const entries = all.slice(0, READINESS_MISSING_SHOWN_MAX);
    return { entries, total, cut: total > entries.length };
}

/** `done` of `total`, DONE only over a non-empty population with nothing left (rule 6 in the same expression). */
function ratio(done: number, total: number, missing: { entries: MissingEntry[]; total: number; cut: boolean }, link: ReadinessLink, readCut = false): Computed {
    const complete = total > 0 && done === total && missing.total === 0;
    return { status: complete ? 'DONE' : 'MISSING', measure: { kind: 'ratio', done, total }, reason: null, missing, link, readCut };
}

function open(count: number, missing: { entries: MissingEntry[]; total: number; cut: boolean }, link: ReadinessLink): Computed {
    return { status: count === 0 ? 'DONE' : 'MISSING', measure: { kind: 'open', open: count }, reason: null, missing, link, readCut: false };
}

function coreFields(read: CoreFieldsRead, empty: NotAssessedReason): Computed {
    if (!(read.elements > 0) || !(read.requiredTotal > 0)) return notAssessed(empty, { to: 'book' });
    const entries: MissingEntry[] = read.incomplete.map((e) => ({ kind: 'ELEMENT', id: e.id, elementKind: e.kind, name: e.name, missingFields: e.missingFields, link: { to: 'element', elementId: e.id } }));
    return ratio(read.requiredFilled, read.requiredTotal, shown(entries, read.incompleteElements), { to: 'book' });
}

function sceneEntry(s: SceneRead, lacks: Extract<MissingEntry, { kind: 'SCENE' }>['lacks'], link: ReadinessLink): MissingEntry {
    return { kind: 'SCENE', id: s.id, position: s.position, title: s.title, lacks, notes: lacks.includes('NOTES') ? s.proseNotes : 0, link };
}

/** Scenes lacking a POV or an outcome, in manuscript order. */
export function scenesWithoutPovOrOutcome(scenes: readonly SceneRead[]): SceneRead[] {
    return scenes.filter((s) => !s.hasPov || !s.hasOutcome);
}

/** Scenes with no words, in manuscript order. */
export function emptyScenes(scenes: readonly SceneRead[]): SceneRead[] {
    return scenes.filter((s) => !(s.words > 0));
}

/**
 * Scenes whose prose is not reviewed: no current check, notes still standing (decision 3 of D38), or a check cut at a
 * bound with more of the scene to check (6.H-a, #83: its later batches were never shown, so the scene is not reviewed).
 */
export function scenesNotReviewed(scenes: readonly SceneRead[]): SceneRead[] {
    return scenes.filter((s) => !s.proseChecked || s.proseNotes > 0 || s.proseMore);
}

/** What a not-reviewed scene lacks: its check, or the notes left and the batches still to come. */
function proseLacks(s: SceneRead): Array<'NOT_CHECKED' | 'NOTES' | 'MORE_NOTES'> {
    if (!s.proseChecked) return ['NOT_CHECKED'];
    return [...(s.proseNotes > 0 ? ['NOTES' as const] : []), ...(s.proseMore ? ['MORE_NOTES' as const] : [])];
}

/** The scenes any item lists (the first shown of each): the only ones whose titles are decrypted. */
export function sceneIdsListed(scenes: readonly SceneRead[]): string[] {
    const ids = new Set<string>();
    for (const list of [scenesWithoutPovOrOutcome(scenes), emptyScenes(scenes), scenesNotReviewed(scenes)]) for (const s of list.slice(0, READINESS_MISSING_SHOWN_MAX)) ids.add(s.id);
    return [...ids];
}

function wordCount(m: ReadinessReadModel): Computed {
    if (!(m.scenes.length > 0)) return notAssessed('NO_SCENES', { to: 'manuscript' });
    if (!(m.words > 0)) return notAssessed('NO_WORDS', { to: 'manuscript' });
    const resolved = resolveWordRange(m.book.genre, m.book.audience);
    if (resolved.status !== 'RANGE') return notAssessed(resolved.reason, { to: 'bookDetails' });
    const { range } = resolved;
    const position = m.words < range.minWords ? 'BELOW' : m.words > range.maxWords ? 'ABOVE' : 'WITHIN';
    const measure: ItemMeasure = { kind: 'words', words: m.words, range, position };
    return { status: position === 'WITHIN' ? 'DONE' : 'MISSING', measure, reason: null, missing: { ...NO_MISSING, entries: [] }, link: { to: 'manuscript' }, readCut: false };
}

function logline(m: ReadinessReadModel): Computed {
    const entries: MissingEntry[] = m.book.hasLogline ? [] : [{ kind: 'BOOK_FIELD', key: 'logline', link: { to: 'bookDetails' } }];
    return ratio(m.book.hasLogline ? 1 : 0, 1, shown(entries, entries.length), { to: 'bookDetails' });
}

function noEmptyScenes(m: ReadinessReadModel): Computed {
    if (!(m.scenes.length > 0)) return notAssessed('NO_SCENES', { to: 'manuscript' });
    const empty = emptyScenes(m.scenes);
    return ratio(m.scenes.length - empty.length, m.scenes.length, shown(empty.map((s) => sceneEntry(s, ['TEXT'], { to: 'scene', sceneId: s.id })), empty.length), { to: 'manuscript' });
}

const filled = (v: string | null): boolean => v !== null && v.trim() !== '';

export const READINESS_CHECKLIST: readonly ReadinessItemDef[] = Object.freeze([
    // ─── Concept ──────────────────────────────────────────────────────────────────────────────────────────────
    { id: 'concept.logline', stage: 'CONCEPT', paths: 'ALL', compute: logline },
    {
        id: 'concept.genre_audience',
        stage: 'CONCEPT',
        paths: 'ALL',
        compute: (m) => {
            const entries: MissingEntry[] = [];
            if (!filled(m.book.genre)) entries.push({ kind: 'BOOK_FIELD', key: 'genre', link: { to: 'bookDetails' } });
            if (!filled(m.book.audience)) entries.push({ kind: 'BOOK_FIELD', key: 'audience', link: { to: 'bookDetails' } });
            return ratio(2 - entries.length, 2, shown(entries, entries.length), { to: 'bookDetails' });
        },
    },
    { id: 'concept.premise', stage: 'CONCEPT', paths: 'ALL', compute: (m) => coreFields(m.premise, 'NO_PREMISE') },
    // ─── Outline ──────────────────────────────────────────────────────────────────────────────────────────────
    { id: 'outline.core_fields', stage: 'OUTLINE', paths: 'ALL', compute: (m) => coreFields(m.outline, 'NO_OUTLINE_ELEMENTS') },
    {
        id: 'outline.beats_placed',
        stage: 'OUTLINE',
        paths: 'ALL',
        compute: (m) => {
            if (!(m.beats.total > 0)) return notAssessed('NO_BEATS', { to: 'plotMap' });
            const entries: MissingEntry[] = m.beats.firstUnplaced.map((b) => ({ kind: 'BEAT', id: b.id, name: b.name, link: { to: 'element', elementId: b.id } }));
            return ratio(m.beats.total - m.beats.unplaced, m.beats.total, shown(entries, m.beats.unplaced), { to: 'plotMap' });
        },
    },
    {
        id: 'outline.contradictions',
        stage: 'OUTLINE',
        paths: 'ALL',
        compute: (m) => {
            const link: ReadinessLink = { to: 'continuity', section: 'contradictions' };
            if (!(m.facts.live > 0)) return notAssessed('NO_FACTS', link);
            return open(m.facts.contradictionsOpen, { entries: [], total: m.facts.contradictionsOpen, cut: false }, link);
        },
    },
    // ─── Draft ────────────────────────────────────────────────────────────────────────────────────────────────
    {
        id: 'draft.scenes_pov_outcome',
        stage: 'DRAFT',
        paths: 'ALL',
        compute: (m) => {
            if (!(m.scenes.length > 0)) return notAssessed('NO_SCENES', { to: 'manuscript' });
            const lacking = scenesWithoutPovOrOutcome(m.scenes);
            const entries = lacking.map((s) => {
                const lacks: Array<'POV' | 'OUTCOME'> = [...(s.hasPov ? [] : ['POV' as const]), ...(s.hasOutcome ? [] : ['OUTCOME' as const])];
                // A missing outcome is closed on the scene's Card tab; a missing POV in the editor's details.
                return sceneEntry(s, lacks, s.hasOutcome ? { to: 'scene', sceneId: s.id } : { to: 'sceneCard', sceneId: s.id });
            });
            return ratio(m.scenes.length - lacking.length, m.scenes.length, shown(entries, lacking.length), { to: 'manuscript' });
        },
    },
    { id: 'draft.word_count', stage: 'DRAFT', paths: 'ALL', compute: wordCount },
    // ─── Revision ─────────────────────────────────────────────────────────────────────────────────────────────
    {
        id: 'revision.draft_mismatches',
        stage: 'REVISION',
        paths: 'ALL',
        compute: (m) => {
            const link: ReadinessLink = { to: 'continuity', section: 'draft' };
            const r = m.draftReading;
            if (r.openMismatches > 0) return open(r.openMismatches, { entries: [], total: r.openMismatches, cut: false }, link);
            if (!(r.scenesWithText > 0)) return notAssessed('NO_WORDS', link);
            if (!(r.read > 0)) return notAssessed('DRAFT_NOT_READ', link);
            // Every scene with words read, asserted directly: a scene in none of the counts is not read either.
            if (r.waiting > 0 || r.passedOver > 0 || r.read < r.scenesWithText) return notAssessed('DRAFT_READING_INCOMPLETE', link);
            return open(0, { entries: [], total: 0, cut: false }, link);
        },
    },
    {
        id: 'revision.threads',
        stage: 'REVISION',
        paths: 'ALL',
        compute: (m) => {
            const link: ReadinessLink = { to: 'continuity', section: 'threads' };
            if (!(m.threads.total > 0)) return notAssessed('NO_THREADS', link);
            const entries: MissingEntry[] = m.threads.firstUnhandled.map((t) => ({ kind: 'THREAD', id: t.id, threadKind: t.kind, title: t.title, state: t.state, link }));
            return ratio(m.threads.handled, m.threads.total, shown(entries, m.threads.unhandled), link);
        },
    },
    {
        id: 'revision.prose_checks',
        stage: 'REVISION',
        paths: 'ALL',
        compute: (m) => {
            if (!(m.scenes.length > 0)) return notAssessed('NO_SCENES', { to: 'manuscript' });
            // A scene whose text could not be compared within the read's bound is neither reviewed nor shown as not
            // reviewed: when it is the only thing between the book and DONE, the item says it could not assess.
            const compared = m.scenes.filter((s) => !s.proseUncompared);
            const notReviewed = scenesNotReviewed(compared);
            if (notReviewed.length === 0 && compared.length < m.scenes.length) return notAssessed('PROSE_COMPARE_CUT', { to: 'manuscript' }, true);
            const entries = notReviewed.map((s) => sceneEntry(s, proseLacks(s), { to: 'scene', sceneId: s.id }));
            return ratio(compared.length - notReviewed.length, m.scenes.length, shown(entries, notReviewed.length), { to: 'manuscript' }, m.proseCompareCut);
        },
    },
    {
        id: 'revision.stale_entries',
        stage: 'REVISION',
        paths: 'ALL',
        compute: (m) => {
            const link: ReadinessLink = { to: 'continuity', section: 'stale' };
            if (!(m.stale.population > 0)) return notAssessed('NOTHING_FROM_ANSWERS', link);
            const entries: MissingEntry[] = m.stale.firstStanding.map((f) => ({ kind: 'STALE', id: f.id, elementId: f.elementId, elementName: f.elementName, upstreamName: f.upstreamName, link: { to: 'element', elementId: f.elementId } }));
            return open(m.stale.standing, shown(entries, m.stale.standing), link);
        },
    },
    // ─── Submission (each path's final checklist) ────────────────────────────────────────────────────────────
    { id: 'submission.word_count', stage: 'SUBMISSION', paths: ['TRADITIONAL', 'SELF_PUBLISHING'], compute: wordCount },
    { id: 'submission.logline', stage: 'SUBMISSION', paths: ['TRADITIONAL'], compute: logline },
    { id: 'submission.no_empty_scenes', stage: 'SUBMISSION', paths: ['TRADITIONAL', 'SELF_PUBLISHING'], compute: noEmptyScenes },
    // Phase 6.H-a (#91): each material a path submits with, linked to its card on the Materials page.
    materialItem('submission.synopsis', 'SYNOPSIS'),
    materialItem('submission.query_letter', 'QUERY_LETTER'),
    materialItem('submission.comparable_titles', 'COMPARABLE_TITLES'),
    materialItem('submission.blurb', 'BLURB'),
    materialItem('submission.store_description', 'STORE_DESCRIPTION'),
    materialItem('submission.keywords', 'KEYWORDS'),
    materialItem('submission.author_bio', 'AUTHOR_BIO'),
]);

/**
 * One material's item (6.H-a, #91): DONE when its newest version is CURRENT; MISSING when it has none or its newest
 * cites an answer or fact that has changed since (one entry naming which); NOT_ASSESSED `NO_MATERIALS` while the book
 * holds no material version at all and the workspace no author bio (rule 6: nothing drafted is not "checked"). The bio's
 * item reads NOT_ASSESSED `BIO_NOT_SHARED` for a reader who may not read the bio (a collaborator, A-75).
 */
function materialItem(id: ReadinessItemId, material: SubmissionMaterialKind): ReadinessItemDef {
    return {
        id,
        stage: 'SUBMISSION',
        paths: SUBMISSION_MATERIALS[material],
        compute: (m) => {
            const link: ReadinessLink = { to: 'material', material };
            // A-75: the bio is the workspace's; a reader who may not read it learns nothing of it here either.
            if (material === 'AUTHOR_BIO' && !m.materials.bioShared) return notAssessed('BIO_NOT_SHARED', link);
            if (!m.materials.any) return notAssessed('NO_MATERIALS', link);
            const { state, versionNumber } = m.materials.byKind[material];
            const measure: ItemMeasure = { kind: 'material', state, versionNumber };
            if (state === 'CURRENT') return { status: 'DONE', measure, reason: null, missing: { entries: [], total: 0, cut: false }, link, readCut: false };
            return { status: 'MISSING', measure, reason: null, missing: { entries: [{ kind: 'MATERIAL', material, state, link }], total: 1, cut: false }, link, readCut: false };
        },
    };
}

function run(def: ReadinessItemDef, m: ReadinessReadModel): ReadinessItemResult {
    return { id: def.id, stage: def.stage, ...def.compute(m) };
}

/** The final checklist of one path: the SUBMISSION items it holds, in order. */
export function submissionItemsFor(path: PublishingPath): ReadinessItemDef[] {
    return READINESS_CHECKLIST.filter((d) => d.stage === 'SUBMISSION' && d.paths !== 'ALL' && d.paths.includes(path));
}

/**
 * The book's readiness from its read model: every working stage's items, and the final checklist of the chosen path —
 * or, while no path is chosen, of BOTH, side by side (D38). Pure; computed on every read.
 */
export function evaluateReadiness(m: ReadinessReadModel, details: BookReadinessView['details']): BookReadinessView {
    const stages = WORKING_STAGES.map((stage: WorkingStage) => {
        const items = READINESS_CHECKLIST.filter((d) => d.stage === stage).map((d) => run(d, m));
        return { stage, items, counts: countsOf(items) };
    });
    const paths: readonly PublishingPath[] = m.book.path ? [m.book.path] : PUBLISHING_PATHS;
    const submission = paths.map((path) => {
        const items = submissionItemsFor(path).map((d) => run(d, m));
        return { path, items, counts: countsOf(items) };
    });
    return { bookId: m.book.id, path: m.book.path, stages, submission, details };
}

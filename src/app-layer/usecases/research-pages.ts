/**
 * What the Research page reads (Phase 2.6): the book's briefs with their
 * latest run, and one run's review — every query and fetch URL it sent (D15),
 * its findings with their quoted sources, its proposals beside the current
 * state of what each targets. `bible.view`
 * reads (every member reads the bible and its research); what the viewer may
 * do is the page's `canEdit`, decided on the server.
 *
 * A run reads through `effectiveRunState`: a RUNNING (or QUEUED) run whose
 * worker died reads FAILED `CLAIM_EXPIRED` (2.5's pattern for stale runs), so
 * the page never shows "researching" for ever, and the brief may be run again.
 */
import type { BibleElementKind } from '@prisma/client';
import type { WorkspaceRequestContext } from '@/app-layer/types';
import { assertPermission } from '@/app-layer/policies/permission.policy';
import { BibleElementRepository, BibleFieldRepository, BibleVersionRepository } from '@/app-layer/repositories/bible.repository';
import {
    ResearchBriefRepository,
    ResearchEgressRepository,
    ResearchFindingRepository,
    ResearchProposalRepository,
    ResearchRunRepository,
    ResearchSourceRepository,
    type ResearchBriefRow,
    type ResearchRunRow,
} from '@/app-layer/repositories/research.repository';
import { ResearchIdParam, SOURCES_PER_BRIEF_MAX } from '@/app-layer/schemas/research';
import { runInWorkspaceContext } from '@/lib/db/rls-middleware';
import { NotFoundError } from '@/lib/errors/types';
import { decodeFieldValue, type FieldValue } from '@/lib/bible/field-values';
import { BOOK_KINDS, mediumOf } from '@/lib/bible/kinds';
import type { FieldDef } from '@/lib/bible/template-schema';
import { getFieldDef } from '@/lib/bible/templates';
import { decodeResearchValue, decodeSourceUrls } from '@/lib/research/storage';
import type { ProposalStatus } from '@/lib/enrichment/vocabulary';
import { EMPTY_PROGRESS, effectiveRunState, RESEARCH_EGRESS_PER_RUN_MAX, runHasResults, type EgressTool, type ResearchOutcome, type ResearchRunStatus, type RunProgress } from '@/lib/research/vocabulary';
import { requireBook } from './bible-common';
import { ManuscriptChapterRepository, ManuscriptSceneRepository } from '@/app-layer/repositories/manuscript.repository';
import { getManuscriptOutline } from './manuscript';
import { listElements } from './bible-elements';
import { getBook } from './books';

/** Briefs a page lists at most (it reads one more to say it was cut). */
export const BRIEFS_LISTED_MAX = 50;
const FINDINGS_READ_MAX = 40;
const PROPOSALS_READ_MAX = 80;
const FIELDS_PER_ELEMENT = 50;

export interface RunView {
    id: string;
    briefId: string;
    status: ResearchRunStatus;
    outcome: ResearchOutcome | null;
    depth: string;
    progress: RunProgress;
    spentMicroUsd: number;
    createdAt: string;
    finishedAt: string | null;
    /** Counts and codes only. */
    metrics: {
        searches: number;
        fetches: number;
        sourcesRead: number;
        findingsDrafted: number;
        findingsKept: number;
        proposalsKept: number;
        findingRefusals: Record<string, number>;
        fitRefusals: Record<string, number>;
        reviewRequired: boolean;
        errorCode: string | null;
        /** D15: queries and URLs listed on the run, and those past the list's bound. */
        egressListed: number;
        egressUnlisted: number;
    };
}

export interface BriefView {
    id: string;
    question: string;
    purpose: string;
    depth: string;
    status: string;
    urls: string[];
    scope: Array<{ id: string; name: string; kind: BibleElementKind }>;
    /** Phase 5.1: the manuscript chapters and scenes it is for (titles; null is untitled). */
    chapters: Array<{ id: string; title: string | null }>;
    scenes: Array<{ id: string; title: string | null }>;
    sources: Array<{ id: string; filename: string; byteLength: number }>;
    createdAt: string;
    latestRun: RunView | null;
}

export interface FindingView {
    id: string;
    ref: string;
    claim: string;
    summary: string;
    confidence: string;
    noFitReason: string | null;
    keptElementId: string | null;
    citations: Array<{ id: string; kind: 'URL' | 'UPLOAD'; url: string | null; title: string | null; quotedSpan: string; retrievedAt: string | null }>;
}

export interface ResearchFieldProposalView {
    id: string;
    kind: 'FIELD';
    status: ProposalStatus;
    operation: 'ADD' | 'UPDATE';
    elementId: string;
    elementName: string;
    elementKind: BibleElementKind;
    fieldKey: string;
    field: FieldDef;
    proposedValue: FieldValue | null;
    currentValue: FieldValue | null;
    baseVersion: number;
    currentVersion: number;
    rationale: string;
    flags: string[];
    findingIds: string[];
}

export interface ResearchNewElementView {
    id: string;
    kind: 'NEW_ELEMENT';
    status: ProposalStatus;
    newKind: BibleElementKind;
    name: string;
    summary: string | null;
    rationale: string;
    flags: string[];
    createdElementId: string | null;
    findingIds: string[];
}

/** A proposed note on a manuscript scene (Phase 5.1): never prose for it (D3). */
export interface ResearchSceneNoteView {
    id: string;
    kind: 'SCENE_NOTE';
    status: ProposalStatus;
    sceneId: string;
    sceneTitle: string | null;
    chapterTitle: string | null;
    note: string;
    rationale: string;
    flags: string[];
    findingIds: string[];
}

/** One query or fetch URL a run sent (decision D15), shown as text. */
export interface EgressView {
    position: number;
    tool: EgressTool;
    text: string;
    /** The tripwire's code when it refused this one (and stopped the run), or null. */
    refusal: string | null;
}

export interface RunReviewView {
    run: RunView;
    /** Everything the run sent out, in order (D15), and how many more past the list's bound. */
    egress: { items: EgressView[]; unlisted: number };
    findings: FindingView[];
    fields: ResearchFieldProposalView[];
    newElements: ResearchNewElementView[];
    sceneNotes: ResearchSceneNoteView[];
}

const asRecord = (v: unknown): Record<string, number> => (v && typeof v === 'object' ? (v as Record<string, number>) : {});

/**
 * A run as the page reads it. `egressWritten` is how many egress rows the run wrote (D15): a run whose worker died, or
 * that was ended stale, has no metrics saying what it sent, and the rows (written as the stream delivers them) still
 * say it, so `egressListed` is the larger of the two and the run's results, its egress list, are offered.
 */
export function runView(run: ResearchRunRow, egressWritten = 0): RunView {
    const state = effectiveRunState(run);
    const m = (run.metrics ?? {}) as Record<string, unknown>;
    const progress = { ...EMPTY_PROGRESS, ...((run.progress ?? {}) as Partial<RunProgress>) };
    const num = (k: string) => (typeof m[k] === 'number' ? (m[k] as number) : 0);
    return {
        id: run.id,
        briefId: run.briefId,
        status: state.status,
        outcome: state.outcome,
        depth: run.depth,
        progress: state.status !== run.status ? { ...progress, phase: 'finished' } : progress,
        spentMicroUsd: Number(run.spentMicroUsd),
        createdAt: run.createdAt.toISOString(),
        finishedAt: run.finishedAt ? run.finishedAt.toISOString() : null,
        metrics: {
            searches: num('searches'),
            fetches: num('fetches'),
            sourcesRead: num('sourcesRead'),
            findingsDrafted: num('findingsDrafted'),
            findingsKept: num('findingsKept'),
            proposalsKept: num('proposalsKept'),
            findingRefusals: asRecord(m.findingRefusals),
            fitRefusals: asRecord(m.fitRefusals),
            reviewRequired: m.reviewRequired === true,
            errorCode: typeof m.errorCode === 'string' ? m.errorCode : null,
            egressListed: Math.max(num('egressListed'), egressWritten),
            egressUnlisted: num('egressUnlisted'),
        },
    };
}

/** The book's briefs, newest first, each with its latest run and its files (`bible.view`). */
export async function listResearchBriefs(ctx: WorkspaceRequestContext, bookId: string): Promise<{ briefs: BriefView[]; truncated: boolean }> {
    await assertPermission(ctx, 'bible.view');
    return runInWorkspaceContext(ctx, async (db) => {
        await requireBook(db, ctx, bookId);
        const rows = await ResearchBriefRepository.list(db, ctx.workspaceId, bookId, BRIEFS_LISTED_MAX + 1);
        const briefs = rows.slice(0, BRIEFS_LISTED_MAX);
        const runs = await ResearchRunRepository.listForBriefs(db, ctx.workspaceId, briefs.map((b) => b.id), briefs.length * 10 + 1);
        const latest = new Map<string, ResearchRunRow>();
        for (const r of runs) if (!latest.has(r.briefId)) latest.set(r.briefId, r);
        const egressWritten = await ResearchEgressRepository.countForRuns(db, ctx.workspaceId, [...latest.values()].map((r) => r.id));
        const scopeIds = [...new Set(briefs.flatMap((b) => b.scopeElementIds))];
        const elements = new Map((await BibleElementRepository.listByIds(db, ctx.workspaceId, bookId, scopeIds)).map((e) => [e.id, e] as const));
        const manuscript = {
            chapters: new Map((await ManuscriptChapterRepository.findByIds(db, ctx.workspaceId, bookId, [...new Set(briefs.flatMap((b) => b.scopeChapterIds))])).map((c) => [c.id, c.title] as const)),
            scenes: new Map((await ManuscriptSceneRepository.findOutline(db, ctx.workspaceId, bookId, [...new Set(briefs.flatMap((b) => b.scopeSceneIds))])).map((s) => [s.id, s.title] as const)),
        };
        const out: BriefView[] = [];
        for (const b of briefs) {
            const sources = await ResearchSourceRepository.listForBrief(db, ctx.workspaceId, b.id, SOURCES_PER_BRIEF_MAX);
            out.push(briefView(b, elements, manuscript, sources, latest.get(b.id) ?? null, egressWritten));
        }
        return { briefs: out, truncated: rows.length > BRIEFS_LISTED_MAX };
    });
}

function briefView(
    b: ResearchBriefRow,
    elements: ReadonlyMap<string, { id: string; name: string; kind: BibleElementKind }>,
    manuscript: { chapters: ReadonlyMap<string, string | null>; scenes: ReadonlyMap<string, string | null> },
    sources: ReadonlyArray<{ id: string; filename: string; byteLength: number }>,
    run: ResearchRunRow | null,
    egressWritten: ReadonlyMap<string, number>,
): BriefView {
    const latestRun = run ? runView(run, egressWritten.get(run.id) ?? 0) : null;
    return {
        id: b.id,
        question: b.question,
        purpose: b.purpose,
        depth: b.depth,
        // The brief's status follows its run's, stale runs included.
        status: latestRun ? latestRun.status : b.status,
        urls: decodeSourceUrls(b.sourceUrls),
        scope: b.scopeElementIds.map((id) => elements.get(id)).filter((e): e is NonNullable<typeof e> => e !== undefined).map((e) => ({ id: e.id, name: e.name, kind: e.kind })),
        chapters: b.scopeChapterIds.filter((id) => manuscript.chapters.has(id)).map((id) => ({ id, title: manuscript.chapters.get(id) ?? null })),
        scenes: b.scopeSceneIds.filter((id) => manuscript.scenes.has(id)).map((id) => ({ id, title: manuscript.scenes.get(id) ?? null })),
        sources: sources.map((s) => ({ id: s.id, filename: s.filename, byteLength: s.byteLength })),
        createdAt: b.createdAt.toISOString(),
        latestRun,
    };
}

/** A run's state alone (the progress stream's read; `bible.view`). */
export async function getResearchRun(ctx: WorkspaceRequestContext, bookId: string, runId: string): Promise<RunView> {
    await assertPermission(ctx, 'bible.view');
    return runInWorkspaceContext(ctx, async (db) => {
        await requireBook(db, ctx, bookId);
        const run = await ResearchRunRepository.find(db, ctx.workspaceId, ResearchIdParam.parse(runId));
        if (!run || run.bookId !== bookId) throw new NotFoundError('Research run not found.');
        return runView(run, (await ResearchEgressRepository.countForRuns(db, ctx.workspaceId, [run.id])).get(run.id) ?? 0);
    });
}

/** One run's review: findings with their sources, proposals beside what they target now (`bible.view`). */
export async function getResearchRunReview(ctx: WorkspaceRequestContext, bookId: string, runId: string): Promise<RunReviewView> {
    await assertPermission(ctx, 'bible.view');
    return runInWorkspaceContext(ctx, async (db) => {
        await requireBook(db, ctx, bookId);
        const run = await ResearchRunRepository.find(db, ctx.workspaceId, ResearchIdParam.parse(runId));
        if (!run || run.bookId !== bookId) throw new NotFoundError('Research run not found.');
        const findingRows = await ResearchFindingRepository.listForRun(db, ctx.workspaceId, run.id, FINDINGS_READ_MAX);
        const refOf = new Map(findingRows.map((f, i) => [f.id, `f${i + 1}`] as const));
        const findings: FindingView[] = findingRows.map((f) => ({
            id: f.id,
            ref: refOf.get(f.id)!,
            claim: f.claim,
            summary: f.summary,
            confidence: f.confidence,
            noFitReason: f.noFitReason,
            keptElementId: f.keptElementId,
            citations: f.citations.map((c) => ({ id: c.id, kind: c.kind, url: c.url, title: c.title, quotedSpan: c.quotedSpan, retrievedAt: c.retrievedAt ? c.retrievedAt.toISOString() : null })),
        }));
        const proposals = await ResearchProposalRepository.listForRun(db, ctx.workspaceId, run.id, PROPOSALS_READ_MAX);
        const elementIds = [...new Set(proposals.flatMap((p) => (p.elementId ? [p.elementId] : [])))];
        const elements = new Map((await BibleElementRepository.listByIds(db, ctx.workspaceId, bookId, elementIds)).map((e) => [e.id, e] as const));
        const values = new Map<string, Map<string, FieldValue>>();
        for (const f of await BibleFieldRepository.listForElements(db, ctx.workspaceId, [...elements.keys()], FIELDS_PER_ELEMENT)) {
            if (!values.has(f.elementId)) values.set(f.elementId, new Map());
            values.get(f.elementId)!.set(f.key, decodeFieldValue(f.value));
        }
        const versions = new Map<string, number>();
        for (const id of elements.keys()) versions.set(id, await BibleVersionRepository.latestNumber(db, ctx.workspaceId, id));
        const fields: ResearchFieldProposalView[] = [];
        const newElements: ResearchNewElementView[] = [];
        const sceneNotes: ResearchSceneNoteView[] = [];
        const noteScenes = new Map((await ManuscriptSceneRepository.findOutline(db, ctx.workspaceId, bookId, [...new Set(proposals.flatMap((p) => (p.sceneId ? [p.sceneId] : [])))])).map((s) => [s.id, s] as const));
        const noteChapters = new Map((await ManuscriptChapterRepository.findByIds(db, ctx.workspaceId, bookId, [...new Set([...noteScenes.values()].map((s) => s.chapterId))])).map((c) => [c.id, c.title] as const));
        for (const p of proposals) {
            const findingIds = p.findings.map((f) => f.findingId);
            if (p.operation === 'SCENE_NOTE') {
                const scene = p.sceneId ? noteScenes.get(p.sceneId) : undefined;
                const note = decodeResearchValue(p.proposedValue);
                if (!scene || typeof note !== 'string') continue;
                sceneNotes.push({ id: p.id, kind: 'SCENE_NOTE', status: p.status, sceneId: scene.id, sceneTitle: scene.title, chapterTitle: noteChapters.get(scene.chapterId) ?? null, note, rationale: p.rationale, flags: p.flags, findingIds });
                continue;
            }
            if (p.operation === 'NEW_ELEMENT') {
                newElements.push({ id: p.id, kind: 'NEW_ELEMENT', status: p.status, newKind: p.newKind!, name: p.newName ?? '', summary: p.newSummary, rationale: p.rationale, flags: p.flags, createdElementId: p.createdElementId, findingIds });
                continue;
            }
            const element = elements.get(p.elementId!);
            const def = element ? getFieldDef(element.kind, p.fieldKey!) : undefined;
            if (!element || !def) continue;
            fields.push({
                id: p.id,
                kind: 'FIELD',
                status: p.status,
                operation: p.operation === 'UPDATE' ? 'UPDATE' : 'ADD',
                elementId: element.id,
                elementName: element.name,
                elementKind: element.kind,
                fieldKey: def.key,
                field: def,
                proposedValue: decodeResearchValue(p.proposedValue),
                currentValue: values.get(element.id)?.get(def.key) ?? null,
                baseVersion: p.baseVersion!,
                currentVersion: versions.get(element.id) ?? 0,
                rationale: p.rationale,
                flags: p.flags,
                findingIds,
            });
        }
        const egressRows = await ResearchEgressRepository.listForRun(db, ctx.workspaceId, run.id, RESEARCH_EGRESS_PER_RUN_MAX);
        const view = runView(run, egressRows.length);
        const egress = {
            items: egressRows.map((e) => ({ position: e.position, tool: (e.tool === 'web_fetch' ? 'web_fetch' : 'web_search') as EgressTool, text: e.text, refusal: e.refusal })),
            unlisted: view.metrics.egressUnlisted,
        };
        return { run: view, egress, findings, fields, newElements, sceneNotes };
    });
}

/** The scope picker's elements while nothing is typed: the first page by name, and whether more were left out. Typing searches the element list on the server, so every element can be chosen. */
const SCOPE_PICKER_ELEMENTS = 100;

/** Everything the Research page's server component hands its client component (`bible.view`). */
export async function loadResearchPage(ctx: WorkspaceRequestContext, bookId: string) {
    const book = await getBook(ctx, bookId);
    // 12.4: a brief about a game names entries of its story only (`assertStoryKindsOnly`), so those are all that is offered.
    const storyKindsOnly = mediumOf(book.medium) === 'GAME';
    const [list, elements, outline] = await Promise.all([
        listResearchBriefs(ctx, bookId),
        listElements(ctx, bookId, { take: SCOPE_PICKER_ELEMENTS, ...(storyKindsOnly ? { kinds: [...BOOK_KINDS] } : {}) }),
        getManuscriptOutline(ctx, bookId),
    ]);
    const latest = list.briefs[0]?.latestRun ?? null;
    const initialReview = latest && latest.status !== 'QUEUED' && latest.status !== 'RUNNING' && runHasResults(latest.metrics) ? await getResearchRunReview(ctx, bookId, latest.id) : null;
    // Phase 5.1: the chapters a brief may be scoped to (titles only; the outline carries no text).
    const chapters = outline.parts.flatMap((p) => p.chapters.map((c) => ({ id: c.id, title: c.title, partTitle: outline.singleDefaultPart ? null : p.title })));
    return {
        book,
        ...list,
        storyKindsOnly,
        elements: elements.elements.map((e) => ({ id: e.id, name: e.name, kind: e.kind })),
        // The first page is cut (more entries than it holds): the picker says so while nothing is typed (1.H).
        elementsTruncated: elements.nextCursor !== null,
        chapters,
        initialReview,
    };
}

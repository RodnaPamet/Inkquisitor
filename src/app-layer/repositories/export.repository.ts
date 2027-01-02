/**
 * The full export's reads (Phase 5.H-a, D36): every table an author's data lives in, read a PAGE at a time in id
 * order (`after` the last id of the page before), each inside the caller's `runInWorkspaceContext` transaction, so
 * the encryption extension decrypts the author's text and row-level security bounds every read to the workspace.
 * Every read is bounded by `take`. No authorization here: `usecases/workspace-export.ts` asks `workspace.export`.
 *
 * Rows are read WHOLE (every scalar column): the export is "everything an author has", and an archive the author
 * holds must not drop a column because a select list forgot it. `toExportJson` turns a row into JSON (BigInt money
 * columns as strings, dates as ISO strings, a stored JSON document — a version's snapshot, a material version's
 * content — parsed).
 */
import type { Prisma } from '@prisma/client';

type Db = Prisma.TransactionClient;

const after = (id: string | null) => (id ? { id: { gt: id } } : {});
const ID_ORDER = { id: 'asc' } as const;

/** One book's per-table page readers: `(db, workspaceId, bookId, after, take)` → rows in id order. */
export const BookExportReaders = {
    bibleVersions: (db: Db, workspaceId: string, bookId: string, a: string | null, take: number) =>
        db.bibleEntryVersion.findMany({ where: { workspaceId, bookId, ...after(a) }, orderBy: ID_ORDER, take }),
    relationVersions: (db: Db, workspaceId: string, bookId: string, a: string | null, take: number) =>
        db.bibleRelationVersion.findMany({ where: { workspaceId, bookId, ...after(a) }, orderBy: ID_ORDER, take }),
    sceneVersions: (db: Db, workspaceId: string, bookId: string, a: string | null, take: number) =>
        db.sceneVersion.findMany({ where: { workspaceId, bookId, ...after(a) }, orderBy: ID_ORDER, take }),
    sceneNoteVersions: (db: Db, workspaceId: string, bookId: string, a: string | null, take: number) =>
        db.sceneNoteVersion.findMany({ where: { workspaceId, bookId, ...after(a) }, orderBy: ID_ORDER, take }),
    sceneCardVersions: (db: Db, workspaceId: string, bookId: string, a: string | null, take: number) =>
        db.sceneCardVersion.findMany({ where: { workspaceId, bookId, ...after(a) }, orderBy: ID_ORDER, take }),
    mapSnapshots: (db: Db, workspaceId: string, bookId: string, a: string | null, take: number) =>
        db.mapSnapshot.findMany({ where: { workspaceId, map: { bookId }, ...after(a) }, orderBy: ID_ORDER, take, include: { map: { select: { kind: true } } } }),
    interviewSessions: (db: Db, workspaceId: string, bookId: string, a: string | null, take: number) =>
        db.interviewSession.findMany({ where: { workspaceId, bookId, ...after(a) }, orderBy: ID_ORDER, take }),
    interviewRounds: (db: Db, workspaceId: string, bookId: string, a: string | null, take: number) =>
        db.interviewRound.findMany({ where: { workspaceId, session: { bookId }, ...after(a) }, orderBy: ID_ORDER, take }),
    questions: (db: Db, workspaceId: string, bookId: string, a: string | null, take: number) =>
        db.question.findMany({ where: { workspaceId, bookId, ...after(a) }, orderBy: ID_ORDER, take }),
    answers: (db: Db, workspaceId: string, bookId: string, a: string | null, take: number) =>
        db.answer.findMany({ where: { workspaceId, question: { bookId }, ...after(a) }, orderBy: ID_ORDER, take }),
    /** A-64: each with the answers it cites (`EnrichmentCitation`, at most `CITES_MAX` a proposal, bounded at write). */
    enrichmentProposals: (db: Db, workspaceId: string, bookId: string, a: string | null, take: number) =>
        db.enrichmentProposal.findMany({ where: { workspaceId, bookId, ...after(a) }, orderBy: ID_ORDER, take, include: { citations: { select: { answerId: true }, orderBy: { answerId: 'asc' } } } }),
    facts: (db: Db, workspaceId: string, bookId: string, a: string | null, take: number) =>
        db.storyFact.findMany({ where: { workspaceId, OR: [{ bookId }, { source: { library: { bookId } } }], ...after(a) }, orderBy: ID_ORDER, take }),
    factProposals: (db: Db, workspaceId: string, bookId: string, a: string | null, take: number) =>
        db.storyFactProposal.findMany({ where: { workspaceId, bookId, ...after(a) }, orderBy: ID_ORDER, take }),
    /** A-64: the book's own answer where it overrides an inherited series fact (the author's text). */
    factOverrides: (db: Db, workspaceId: string, bookId: string, a: string | null, take: number) =>
        db.storyFactOverride.findMany({ where: { workspaceId, bookId, ...after(a) }, orderBy: ID_ORDER, take }),
    threads: (db: Db, workspaceId: string, bookId: string, a: string | null, take: number) =>
        db.storyThread.findMany({ where: { workspaceId, bookId, ...after(a) }, orderBy: ID_ORDER, take }),
    /** A-64: the threads the product proposed from the bible, and the author's decision on each. */
    threadProposals: (db: Db, workspaceId: string, bookId: string, a: string | null, take: number) =>
        db.storyThreadProposal.findMany({ where: { workspaceId, bookId, ...after(a) }, orderBy: ID_ORDER, take }),
    threadSceneLinks: (db: Db, workspaceId: string, bookId: string, a: string | null, take: number) =>
        db.storyThreadSceneLink.findMany({ where: { workspaceId, bookId, ...after(a) }, orderBy: ID_ORDER, take }),
    researchBriefs: (db: Db, workspaceId: string, bookId: string, a: string | null, take: number) =>
        db.researchBrief.findMany({ where: { workspaceId, bookId, ...after(a) }, orderBy: ID_ORDER, take }),
    researchSources: (db: Db, workspaceId: string, bookId: string, a: string | null, take: number) =>
        db.researchSource.findMany({ where: { workspaceId, bookId, ...after(a) }, orderBy: ID_ORDER, take }),
    /** A-64: every run of the book's briefs (the findings, citations, queries and proposals below name it). */
    researchRuns: (db: Db, workspaceId: string, bookId: string, a: string | null, take: number) =>
        db.researchRun.findMany({ where: { workspaceId, bookId, ...after(a) }, orderBy: ID_ORDER, take }),
    /** A-64 (decision D15): every search query and fetch address a run sent, as its result page lists them. */
    researchQueries: (db: Db, workspaceId: string, bookId: string, a: string | null, take: number) =>
        db.researchEgress.findMany({ where: { workspaceId, bookId, ...after(a) }, orderBy: ID_ORDER, take }),
    researchFindings: (db: Db, workspaceId: string, bookId: string, a: string | null, take: number) =>
        db.researchFinding.findMany({ where: { workspaceId, bookId, ...after(a) }, orderBy: ID_ORDER, take }),
    /** A-64: what each finding rests on — the page or file, and the span quoted from it word for word. */
    researchCitations: (db: Db, workspaceId: string, bookId: string, a: string | null, take: number) =>
        db.researchCitation.findMany({ where: { workspaceId, finding: { bookId }, ...after(a) }, orderBy: ID_ORDER, take }),
    /** A-64: each with the findings it cites (`ResearchProposalFinding`, at most `FIT_CITES_MAX` a proposal, bounded at write). */
    researchProposals: (db: Db, workspaceId: string, bookId: string, a: string | null, take: number) =>
        db.researchProposal.findMany({ where: { workspaceId, bookId, ...after(a) }, orderBy: ID_ORDER, take, include: { findings: { select: { findingId: true }, orderBy: { findingId: 'asc' } } } }),
    sources: (db: Db, workspaceId: string, bookId: string, a: string | null, take: number) =>
        db.source.findMany({ where: { workspaceId, library: { bookId }, ...after(a) }, orderBy: ID_ORDER, take }),
    sourceChunks: (db: Db, workspaceId: string, bookId: string, a: string | null, take: number) =>
        db.sourceChunk.findMany({ where: { workspaceId, source: { library: { bookId } }, ...after(a) }, orderBy: ID_ORDER, take }),
    stressTests: (db: Db, workspaceId: string, bookId: string, a: string | null, take: number) =>
        db.stressTest.findMany({ where: { workspaceId, bookId, ...after(a) }, orderBy: ID_ORDER, take }),
    /** A-64: every weak point a stress test found: its label, its questions and what it cites. */
    stressWeakPoints: (db: Db, workspaceId: string, bookId: string, a: string | null, take: number) =>
        db.stressWeakPoint.findMany({ where: { workspaceId, stressTest: { bookId }, ...after(a) }, orderBy: ID_ORDER, take }),
    /** A-64: the book's gap hunts (the newest a book keeps): the candidates and the reasons given for the picks. */
    gapHunts: (db: Db, workspaceId: string, bookId: string, a: string | null, take: number) => db.gapHunt.findMany({ where: { workspaceId, bookId, ...after(a) }, orderBy: ID_ORDER, take }),
    materialAnswers: (db: Db, workspaceId: string, bookId: string, a: string | null, take: number) =>
        db.materialAnswer.findMany({ where: { workspaceId, bookId, ...after(a) }, orderBy: ID_ORDER, take }),
    materialVersions: (db: Db, workspaceId: string, bookId: string, a: string | null, take: number) =>
        db.materialVersion.findMany({ where: { workspaceId, bookId, ...after(a) }, orderBy: ID_ORDER, take }),
    queryLetterVariants: (db: Db, workspaceId: string, bookId: string, a: string | null, take: number) =>
        db.queryLetterVariant.findMany({ where: { workspaceId, bookId, ...after(a) }, orderBy: ID_ORDER, take }),
    /** Phase 7.3 (D46): the book's comment threads and comments, and the editor questions collaborators wrote. */
    commentThreads: (db: Db, workspaceId: string, bookId: string, a: string | null, take: number) =>
        db.commentThread.findMany({ where: { workspaceId, bookId, ...after(a) }, orderBy: ID_ORDER, take }),
    comments: (db: Db, workspaceId: string, bookId: string, a: string | null, take: number) => db.comment.findMany({ where: { workspaceId, bookId, ...after(a) }, orderBy: ID_ORDER, take }),
    editorQuestions: (db: Db, workspaceId: string, bookId: string, a: string | null, take: number) =>
        db.editorQuestion.findMany({ where: { workspaceId, bookId, ...after(a) }, orderBy: ID_ORDER, take }),
    /** 13.2: a game's engine work: what was handed over, and the log of its runs. */
    gameDocuments: (db: Db, workspaceId: string, bookId: string, a: string | null, take: number) =>
        db.gameDocument.findMany({ where: { workspaceId, bookId, ...after(a) }, orderBy: ID_ORDER, take }),
    agentRuns: (db: Db, workspaceId: string, bookId: string, a: string | null, take: number) => db.agentRun.findMany({ where: { workspaceId, bookId, ...after(a) }, orderBy: ID_ORDER, take }),
    agentSteps: (db: Db, workspaceId: string, bookId: string, a: string | null, take: number) => db.agentStep.findMany({ where: { workspaceId, bookId, ...after(a) }, orderBy: ID_ORDER, take }),
    agentToolCalls: (db: Db, workspaceId: string, bookId: string, a: string | null, take: number) =>
        db.agentToolCall.findMany({ where: { workspaceId, bookId, ...after(a) }, orderBy: ID_ORDER, take }),
    /** 13.3: what was made in the engine. The checkpoints are copies on this computer, and are left out. */
    engineReceipts: (db: Db, workspaceId: string, bookId: string, a: string | null, take: number) =>
        db.engineReceipt.findMany({ where: { workspaceId, bookId, ...after(a) }, orderBy: ID_ORDER, take }),
    toolApprovals: (db: Db, workspaceId: string, bookId: string, a: string | null, take: number) =>
        db.toolApproval.findMany({ where: { workspaceId, bookId, ...after(a) }, orderBy: ID_ORDER, take }),
    /** 14.1: a game's assets, and every version's record of its files. Never what was asked to be added: that is where files are on this computer. */
    gameAssets: (db: Db, workspaceId: string, bookId: string, a: string | null, take: number) =>
        db.gameAsset.findMany({ where: { workspaceId, bookId, ...after(a) }, orderBy: ID_ORDER, take, omit: { ask: true, askState: true, askedAt: true, askedById: true, askReason: true, askFile: true } }),
    gameAssetVersions: (db: Db, workspaceId: string, bookId: string, a: string | null, take: number) =>
        db.gameAssetVersion.findMany({ where: { workspaceId, bookId, ...after(a) }, orderBy: ID_ORDER, take }),
    /** 12.9: a game's milestones (the title decrypted). The version each recorded is an export's own, and is left out. */
    gameMilestones: (db: Db, workspaceId: string, bookId: string, a: string | null, take: number) =>
        db.gameMilestone.findMany({ where: { workspaceId, bookId, ...after(a) }, orderBy: ID_ORDER, take }),
    /** 8.3: the book's story plans (title and notes decrypted), each with its pinned patterns, steps and constraints. */
    recombinationPlans: (db: Db, workspaceId: string, bookId: string, a: string | null, take: number) =>
        db.recombinationPlan.findMany({ where: { workspaceId, bookId, ...after(a) }, orderBy: ID_ORDER, take, include: { patterns: true, steps: true, constraints: true, proposals: { orderBy: [{ createdAt: 'asc' }, { id: 'asc' }] } } }),
    /** 8.3: those plans' roles, each with the pattern roles it stands for. */
    recombinationRoles: (db: Db, workspaceId: string, bookId: string, a: string | null, take: number) =>
        db.recombinationRole.findMany({ where: { workspaceId, bookId, ...after(a) }, orderBy: ID_ORDER, take, include: { sources: true } }),
} as const;

export type BookExportTable = keyof typeof BookExportReaders;

/** The workspace's own series library (a library with no book): its sources and their chunks, a page at a time. */
export const SeriesExportReaders = {
    sources: (db: Db, workspaceId: string, a: string | null, take: number) => db.source.findMany({ where: { workspaceId, library: { bookId: null }, ...after(a) }, orderBy: ID_ORDER, take }),
    sourceChunks: (db: Db, workspaceId: string, a: string | null, take: number) =>
        db.sourceChunk.findMany({ where: { workspaceId, source: { library: { bookId: null } }, ...after(a) }, orderBy: ID_ORDER, take }),
    facts: (db: Db, workspaceId: string, a: string | null, take: number) =>
        db.storyFact.findMany({ where: { workspaceId, bookId: null, source: { library: { bookId: null } }, ...after(a) }, orderBy: ID_ORDER, take }),
} as const;

/** The workspace's author bio (Phase 6.3, D40): one per workspace, reused by every book — its answers and versions. */
export const AuthorBioExportReaders = {
    answers: (db: Db, workspaceId: string, a: string | null, take: number) => db.authorBioAnswer.findMany({ where: { workspaceId, ...after(a) }, orderBy: ID_ORDER, take }),
    versions: (db: Db, workspaceId: string, a: string | null, take: number) => db.authorBioVersion.findMany({ where: { workspaceId, ...after(a) }, orderBy: ID_ORDER, take }),
} as const;

export const ExportRepository = {
    /** The workspace's LIVE books, oldest first (a book in Recently deleted is not exported: restore it first), at most `take`. */
    async books(db: Db, workspaceId: string, take: number) {
        // A-64: with the series sources it draws on (the author's opt-in, `BookSeriesSource`; at most a library's sources).
        return db.book.findMany({
            where: { workspaceId, deletedAt: null },
            orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
            take,
            include: { seriesSources: { select: { sourceId: true, createdAt: true }, orderBy: { sourceId: 'asc' } } },
        });
    },

    /** The workspace's name and when it was made (its key and its deletion state are never exported). */
    async workspace(db: Db, workspaceId: string) {
        return db.workspace.findFirst({ where: { id: workspaceId }, select: { name: true, slug: true, createdAt: true } });
    },

    /** Its members' roles and names (no email: a collaborator's address is theirs, not the author's). */
    async members(db: Db, workspaceId: string, take: number) {
        return db.workspaceMembership.findMany({ where: { workspaceId }, orderBy: [{ createdAt: 'asc' }, { id: 'asc' }], take, select: { role: true, createdAt: true, user: { select: { id: true, name: true } } } });
    },

    /** A page of the workspace's audit trail, in id order (ids, counts and codes: the trail never holds author text). */
    async auditPage(db: Db, workspaceId: string, a: string | null, take: number) {
        return db.auditLog.findMany({ where: { workspaceId, ...after(a) }, orderBy: ID_ORDER, take });
    },

    /** These live scenes' cards (the outline's card fields): at most one a scene, so never cut. */
    async sceneCards(db: Db, workspaceId: string, bookId: string, sceneIds: readonly string[]) {
        if (sceneIds.length === 0) return [];
        return db.sceneCard.findMany({ where: { workspaceId, bookId, sceneId: { in: [...sceneIds] }, scene: { deletedAt: null } }, take: sceneIds.length, select: { sceneId: true, goal: true, conflict: true, outcome: true, change: true, version: true } });
    },

    /**
     * These live scenes' links to bible elements and beats, read with the scenes a batch at a time: a scene holds at
     * most `perScene.elements` and `perScene.beats` of each (the manuscript's own bounds), so the read is bounded by
     * the batch and never cut — a whole book's links read at once would pass any fixed cap on a large manuscript.
     */
    async sceneLinks(db: Db, workspaceId: string, bookId: string, sceneIds: readonly string[], perScene: { elements: number; beats: number }) {
        if (sceneIds.length === 0) return { elements: [], beats: [] };
        const where = { workspaceId, bookId, sceneId: { in: [...sceneIds] }, scene: { deletedAt: null } };
        const [elements, beats] = [
            await db.sceneElementLink.findMany({ where, take: sceneIds.length * perScene.elements, select: { sceneId: true, elementId: true, mentioned: true, explicit: true } }),
            await db.sceneBeatLink.findMany({ where, take: sceneIds.length * perScene.beats, select: { sceneId: true, beatElementId: true } }),
        ];
        return { elements, beats };
    },
};

/** A row as JSON: BigInt as a decimal string, a Date as its ISO string, a stored JSON document (a version's `snapshot`, a material version's `content`) parsed. */
export function toExportJson(row: unknown): unknown {
    if (row === null || row === undefined) return null;
    if (typeof row === 'bigint') return row.toString();
    if (row instanceof Date) return row.toISOString();
    if (Array.isArray(row)) return row.map(toExportJson);
    if (typeof row === 'object') {
        const out: Record<string, unknown> = {};
        for (const [k, v] of Object.entries(row as Record<string, unknown>)) {
            if ((k === 'snapshot' || k === 'content') && typeof v === 'string') {
                try {
                    out[k] = JSON.parse(v);
                    continue;
                } catch {
                    // a snapshot that is not JSON is kept as written
                }
            }
            out[k] = toExportJson(v);
        }
        return out;
    }
    return row;
}

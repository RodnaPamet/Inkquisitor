/**
 * The tools' tables (Phase 13.2, D77): connections, the look for them (13.4), linked projects, exported documents, runs, their steps and calls,
 * the approvals, and since 13.3 the checkpoints and the receipts. Every query filters by workspace, and by book where the table has one (the RLS policies hold both
 * again); every list is bounded. Paths, plans, arguments and answers are encrypted by the extension; their writers make
 * them fit to store first (`src/lib/tools/storage.ts`, `encrypted-field-sanitiser-coverage`).
 *
 * A state is changed only from the states it may be changed from, in the statement itself: each such method answers
 * whether it did. LOCK ORDER, after every lock of the bible and before the audit trail's: the project, the run, then the
 * call's row (`ToolLocks`).
 */
import type { Prisma, PrismaClient } from '@prisma/client';
import type { PrismaTx } from '@/lib/db/rls-middleware';
import type { Tool } from '@/lib/tools/contract';
import type { FindProblem, FoundBy, LookNote, LookStatus } from '@/lib/tools/found-vocabulary';
import type { RunAsked } from '@/lib/tools/run-asked';
import { LIVE_RUN_STATUSES, OPEN_ROLLBACK_STATES, type ApprovalDecision, type CallStatus, type CheckpointKind, type ConnectionState, type DocumentKind, type LinkState, type RollbackState, type RunStatus, type RunStopReason, type Verdict } from '@/lib/tools/run-vocabulary';

type Db = PrismaTx;

export const ToolLocks = {
    /** The tools of a workspace: what a look, a connection and the author write of one program, one at a time. Taken alone. */
    async connections(db: Db, workspaceId: string): Promise<void> {
        await db.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${'tool-connections:' + workspaceId}))`;
    },
    /** The folders of a workspace are compared with each other, so one is linked at a time; taken before any other here. */
    async folders(db: Db, workspaceId: string): Promise<void> {
        await db.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${'game-folders:' + workspaceId}))`;
    },
    async project(db: Db, projectLinkId: string): Promise<void> {
        await db.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${'game-project:' + projectLinkId}))`;
    },
    async run(db: Db, runId: string): Promise<void> {
        await db.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${'agent-run:' + runId}))`;
    },
    async call(db: Db, workspaceId: string, callId: string): Promise<void> {
        await db.$queryRaw`SELECT "id" FROM "AgentToolCall" WHERE "workspaceId" = ${workspaceId} AND "id" = ${callId} FOR UPDATE`;
    },
    /** A document's number is read and taken under its own lock: a layout and a spec of one book never wait on a run. */
    async documents(db: Db, bookId: string): Promise<void> {
        await db.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${'game-documents:' + bookId}))`;
    },
    /** The database's clock: what an approval's life is measured by. */
    async now(db: Db): Promise<Date> {
        const [{ now }] = await db.$queryRaw<Array<{ now: Date }>>`SELECT now() AS "now"`;
        return now;
    },
};

// ─── Connections (the workspace's) ─────────────────────────────────

const CONNECTION_SELECT = { id: true, tool: true, toolVersion: true, executable: true, adapterVersion: true, toolListSha256: true, state: true, lastSeenAt: true, lastErrorCode: true, foundBy: true, publisherChecked: true, chosenByAuthor: true, lastAnswerAt: true } as const;
export type ToolConnectionRow = Prisma.ToolConnectionGetPayload<{ select: typeof CONNECTION_SELECT }>;
/** The programs one tool may be found as on a computer. */
export const TOOL_CONNECTIONS_READ_MAX = 50;

export const ToolConnectionRepository = {
    async listForTool(db: Db, workspaceId: string, tool: Tool): Promise<ToolConnectionRow[]> {
        return db.toolConnection.findMany({ where: { workspaceId, tool }, orderBy: [{ createdAt: 'desc' }, { id: 'desc' }], take: TOOL_CONNECTIONS_READ_MAX, select: CONNECTION_SELECT });
    },
    async find(db: Db, workspaceId: string, id: string): Promise<ToolConnectionRow | null> {
        return db.toolConnection.findFirst({ where: { workspaceId, id }, select: CONNECTION_SELECT });
    },
    async create(
        db: Db,
        workspaceId: string,
        data: { tool: Tool; toolVersion: string; executable: string; adapterVersion: string | null; toolListSha256: string | null; state: ConnectionState; lastSeenAt: Date | null } & Partial<HowFound>,
    ): Promise<ToolConnectionRow> {
        return db.toolConnection.create({
            data: {
                workspaceId,
                tool: data.tool,
                toolVersion: data.toolVersion,
                executable: data.executable,
                adapterVersion: data.adapterVersion,
                toolListSha256: data.toolListSha256,
                state: data.state,
                lastSeenAt: data.lastSeenAt,
                lastAnswerAt: data.toolListSha256 ? data.lastSeenAt : null,
                foundBy: data.foundBy ?? null,
                publisherChecked: data.publisherChecked ?? false,
                chosenByAuthor: data.chosenByAuthor ?? false,
                lastErrorCode: data.problem ?? null,
            },
            select: CONNECTION_SELECT,
        });
    },
    /** An adapter has it: what its side said. */
    async seen(db: Db, workspaceId: string, id: string, data: { toolVersion: string; adapterVersion: string | null; toolListSha256: string | null; state: ConnectionState; lastSeenAt: Date }): Promise<void> {
        await db.toolConnection.updateMany({
            where: { workspaceId, id },
            data: { toolVersion: data.toolVersion, adapterVersion: data.adapterVersion, toolListSha256: data.toolListSha256, state: data.state, lastSeenAt: data.lastSeenAt, lastAnswerAt: data.toolListSha256 ? data.lastSeenAt : undefined, lastErrorCode: null },
        });
    },
    /** A look found the file (13.4), and where it really is: a link the author named is not the program. What its add-on said the last time stays. */
    async found(db: Db, workspaceId: string, id: string, data: { executable: string; toolVersion: string; state: ConnectionState; lastSeenAt: Date } & HowFound): Promise<void> {
        await db.toolConnection.updateMany({
            where: { workspaceId, id },
            data: { executable: data.executable, toolVersion: data.toolVersion, state: data.state, lastSeenAt: data.lastSeenAt, foundBy: data.foundBy, publisherChecked: data.publisherChecked, chosenByAuthor: data.chosenByAuthor, lastErrorCode: data.problem },
        });
    },
    /** A look did not find it. The row stays; one the author turned off stays that. */
    async gone(db: Db, workspaceId: string, id: string, problem: FindProblem): Promise<void> {
        await db.toolConnection.updateMany({ where: { workspaceId, id, state: { not: 'OFF' } }, data: { state: 'NOT_FOUND', lastErrorCode: problem } });
        await db.toolConnection.updateMany({ where: { workspaceId, id, state: 'OFF' }, data: { lastErrorCode: problem } });
    },
    async setState(db: Db, workspaceId: string, id: string, data: { state: ConnectionState; chosenByAuthor?: true }): Promise<void> {
        await db.toolConnection.updateMany({ where: { workspaceId, id }, data: { state: data.state, chosenByAuthor: data.chosenByAuthor } });
    },
    /** What the author typed and nobody ever found: it stands for no program, so the next choice takes its place. */
    async forgetUnseenChoices(db: Db, workspaceId: string, tool: Tool, keep: string | null): Promise<void> {
        await db.toolConnection.deleteMany({ where: { workspaceId, tool, chosenByAuthor: true, lastSeenAt: null, ...(keep ? { id: { not: keep } } : {}) } });
    },
    /** One of those, by name. False for a program that was ever there: that is never deleted. */
    async forgetUnseen(db: Db, workspaceId: string, id: string): Promise<boolean> {
        const r = await db.toolConnection.deleteMany({ where: { workspaceId, id, lastSeenAt: null } });
        return r.count === 1;
    },
};
export interface HowFound {
    foundBy: FoundBy;
    publisherChecked: boolean;
    chosenByAuthor: boolean;
    problem: FindProblem | null;
}

// ─── The look for them (13.4) ──────────────────────────────────────

const LOOK_SELECT = { status: true, askedAt: true, finishedAt: true, notes: true } as const;
export type ToolLookRow = Prisma.ToolLookGetPayload<{ select: typeof LOOK_SELECT }>;

export const ToolLookRepository = {
    async find(db: Db, workspaceId: string): Promise<ToolLookRow | null> {
        return db.toolLook.findUnique({ where: { workspaceId }, select: LOOK_SELECT });
    },
    /** One more is wanted. When the last one ended, and what it said, stays until this one ends. */
    async ask(db: Db, workspaceId: string, at: Date): Promise<void> {
        await db.toolLook.upsert({ where: { workspaceId }, create: { workspaceId, status: 'QUEUED', askedAt: at }, update: { status: 'QUEUED', askedAt: at } });
    },
    /** Only while it is still this asking's turn: one that was asked for meanwhile stays open. */
    async turn(db: Db, workspaceId: string, askedAt: Date, status: Exclude<LookStatus, 'DONE' | 'QUEUED'>): Promise<void> {
        await db.toolLook.updateMany({ where: { workspaceId, askedAt }, data: { status } });
    },
    async done(db: Db, workspaceId: string, askedAt: Date, at: Date, notes: readonly LookNote[]): Promise<void> {
        await db.toolLook.updateMany({ where: { workspaceId, askedAt }, data: { status: 'DONE', finishedAt: at, notes: [...notes] } });
    },
};

// ─── Linked projects ───────────────────────────────────────────────

const LINK_SELECT = { id: true, bookId: true, connectionId: true, tool: true, rootPath: true, rootKey: true, projectFileId: true, engineVersion: true, state: true, filesAllowed: true, bibleAllowed: true, bibleWrittenAt: true, checkpointRoot: true, filesTrusted: true, versionControl: true, versionControlReadAt: true, createdAt: true } as const;
export type GameProjectLinkRow = Prisma.GameProjectLinkGetPayload<{ select: typeof LINK_SELECT }>;

export const GameProjectLinkRepository = {
    /** A book's live links, oldest first; `take` rows. */
    async listLive(db: Db, workspaceId: string, bookId: string, take: number): Promise<GameProjectLinkRow[]> {
        return db.gameProjectLink.findMany({ where: { workspaceId, bookId, state: { not: 'UNLINKED' } }, orderBy: [{ createdAt: 'asc' }, { id: 'asc' }], take, select: LINK_SELECT });
    },
    async find(db: Db, workspaceId: string, bookId: string, id: string): Promise<GameProjectLinkRow | null> {
        return db.gameProjectLink.findFirst({ where: { workspaceId, bookId, id }, select: LINK_SELECT });
    },
    /** The live link of a folder among the books this transaction can see. The partial unique index is the guarantee. */
    async findLiveByRootKey(db: Db, workspaceId: string, rootKey: string): Promise<GameProjectLinkRow | null> {
        return db.gameProjectLink.findFirst({ where: { workspaceId, rootKey, state: { not: 'UNLINKED' } }, select: LINK_SELECT });
    },
    async create(db: Db, workspaceId: string, data: { bookId: string; tool: Tool; rootPath: string; rootKey: string; connectionId: string | null }): Promise<GameProjectLinkRow> {
        return db.gameProjectLink.create({ data: { workspaceId, bookId: data.bookId, tool: data.tool, rootPath: data.rootPath, rootKey: data.rootKey, connectionId: data.connectionId }, select: LINK_SELECT });
    },
    /** What the host found in the folder: its state, and what it is made with. The path stays as the author typed it. */
    async found(db: Db, workspaceId: string, id: string, data: { state: Exclude<LinkState, 'UNLINKED'>; connectionId: string | null; engineVersion: string | null; projectFileId: string | null }): Promise<boolean> {
        const r = await db.gameProjectLink.updateMany({
            where: { workspaceId, id, state: { not: 'UNLINKED' } },
            data: { state: data.state, connectionId: data.connectionId, engineVersion: data.engineVersion, projectFileId: data.projectFileId },
        });
        return r.count === 1;
    },
    async findLive(db: Db, workspaceId: string, id: string): Promise<GameProjectLinkRow | null> {
        return db.gameProjectLink.findFirst({ where: { workspaceId, id, state: { not: 'UNLINKED' } }, select: LINK_SELECT });
    },
    /** Where the folder is, and nothing of the tool. */
    async located(db: Db, workspaceId: string, id: string, data: { state: Exclude<LinkState, 'UNLINKED'>; projectFileId: string | null }): Promise<boolean> {
        const r = await db.gameProjectLink.updateMany({ where: { workspaceId, id, state: { not: 'UNLINKED' } }, data: { state: data.state, projectFileId: data.projectFileId } });
        return r.count === 1;
    },
    /** Every live link of the workspace, oldest first; `take` rows. A folder is held against all of them. */
    async listLiveInWorkspace(db: Db, workspaceId: string, take: number): Promise<GameProjectLinkRow[]> {
        return db.gameProjectLink.findMany({ where: { workspaceId, state: { not: 'UNLINKED' } }, orderBy: [{ createdAt: 'asc' }, { id: 'asc' }], take, select: LINK_SELECT });
    },
    /** What the author allows in the project's own folder. */
    async allow(db: Db, workspaceId: string, bookId: string, id: string, data: { filesAllowed: boolean; bibleAllowed: boolean; /** Left out: it stays as it is. */ filesTrusted?: boolean }): Promise<boolean> {
        const { filesAllowed, bibleAllowed, filesTrusted } = data;
        const r = await db.gameProjectLink.updateMany({ where: { workspaceId, bookId, id, state: { not: 'UNLINKED' } }, data: { filesAllowed, bibleAllowed, filesTrusted } });
        return r.count === 1;
    },
    async bibleWritten(db: Db, workspaceId: string, id: string, at: Date): Promise<void> {
        await db.gameProjectLink.updateMany({ where: { workspaceId, id }, data: { bibleWrittenAt: at } });
    },
    /** Where the next copies go; null: the app's own data. The ones there are stay where they are, and say so themselves. */
    async keepCopiesIn(db: Db, workspaceId: string, bookId: string, id: string, checkpointRoot: string | null): Promise<boolean> {
        const r = await db.gameProjectLink.updateMany({ where: { workspaceId, bookId, id, state: { not: 'UNLINKED' } }, data: { checkpointRoot } });
        return r.count === 1;
    },
    /** Every link of these, let go or not, in id order: whose copies the host still looks after. */
    async listByIds(db: Db, workspaceId: string, ids: readonly string[]): Promise<GameProjectLinkRow[]> {
        return db.gameProjectLink.findMany({ where: { workspaceId, id: { in: [...ids] } }, orderBy: { id: 'asc' }, take: ids.length, select: LINK_SELECT });
    },
    /** Links that were let go while a rollback of theirs was cut off. */
    async letGoMidway(db: Db, workspaceId: string, take: number): Promise<GameProjectLinkRow[]> {
        return db.gameProjectLink.findMany({ where: { workspaceId, state: 'UNLINKED', checkpoints: { some: { rollbackState: { in: ['RUNNING', 'UNFINISHED'] } } } }, orderBy: { id: 'asc' }, take, select: LINK_SELECT });
    },
    /** The folders a book's links name for their copies, a page in id order: what a purge has to clear beside the app data. */
    async chosenRoots(db: Db, workspaceId: string, bookId: string, after: string, take: number): Promise<Array<{ id: string; checkpointRoot: string | null }>> {
        return db.gameProjectLink.findMany({ where: { workspaceId, bookId, checkpointRoot: { not: null }, id: { gt: after } }, orderBy: { id: 'asc' }, take, select: { id: true, checkpointRoot: true } });
    },
    /** What the host read of its version control. Only while the author's answer is the one it was read under. */
    async versionControlRead(db: Db, workspaceId: string, id: string, data: { filesTrusted: boolean; versionControl: string; at: Date }): Promise<boolean> {
        const r = await db.gameProjectLink.updateMany({ where: { workspaceId, id, state: { not: 'UNLINKED' }, filesTrusted: data.filesTrusted }, data: { versionControl: data.versionControl, versionControlReadAt: data.at } });
        return r.count === 1;
    },
    async unlink(db: Db, workspaceId: string, bookId: string, id: string): Promise<boolean> {
        const r = await db.gameProjectLink.updateMany({ where: { workspaceId, bookId, id, state: { not: 'UNLINKED' } }, data: { state: 'UNLINKED' } });
        return r.count === 1;
    },
};

// ─── Documents ─────────────────────────────────────────────────────

const DOCUMENT_SELECT = { id: true, kind: true, levelElementId: true, number: true, sha256: true, formatVersion: true, createdAt: true } as const;
export type GameDocumentMeta = Prisma.GameDocumentGetPayload<{ select: typeof DOCUMENT_SELECT }>;

export const GameDocumentRepository = {
    /** The newest of its kind (and level), without its body. */
    async newest(db: Db, workspaceId: string, bookId: string, kind: DocumentKind, levelElementId: string | null): Promise<GameDocumentMeta | null> {
        return db.gameDocument.findFirst({ where: { workspaceId, bookId, kind, levelElementId }, orderBy: [{ number: 'desc' }], select: DOCUMENT_SELECT });
    },
    /** The same, with its text: decrypted, and up to `TOOL_JSON_MAX_CHARS` long, so only one is ever read. */
    async newestWithBody(db: Db, workspaceId: string, bookId: string, kind: DocumentKind, levelElementId: string | null): Promise<(GameDocumentMeta & { body: string }) | null> {
        return db.gameDocument.findFirst({ where: { workspaceId, bookId, kind, levelElementId }, orderBy: [{ number: 'desc' }], select: { ...DOCUMENT_SELECT, body: true } });
    },
    async findWithBody(db: Db, workspaceId: string, bookId: string, id: string): Promise<(GameDocumentMeta & { body: string }) | null> {
        return db.gameDocument.findFirst({ where: { workspaceId, bookId, id }, select: { ...DOCUMENT_SELECT, body: true } });
    },
    async findMeta(db: Db, workspaceId: string, bookId: string, id: string): Promise<GameDocumentMeta | null> {
        return db.gameDocument.findFirst({ where: { workspaceId, bookId, id }, select: DOCUMENT_SELECT });
    },
    async create(db: Db, workspaceId: string, data: { bookId: string; kind: DocumentKind; levelElementId: string | null; number: number; sha256: string; formatVersion: number; body: string }): Promise<GameDocumentMeta> {
        return db.gameDocument.create({ data: { workspaceId, bookId: data.bookId, kind: data.kind, levelElementId: data.levelElementId, number: data.number, sha256: data.sha256, formatVersion: data.formatVersion, body: data.body }, select: DOCUMENT_SELECT });
    },
};

// ─── Runs ──────────────────────────────────────────────────────────

const RUN_SELECT = {
    id: true,
    bookId: true,
    projectLinkId: true,
    specDocumentId: true,
    goal: true,
    catalogueVersion: true,
    loopVersion: true,
    status: true,
    stopReason: true,
    maxMicroUsd: true,
    costMicroUsd: true,
    maxCalls: true,
    maxMinutes: true,
    failuresInRow: true,
    requestedById: true,
    createdAt: true,
    startedAt: true,
    heartbeatAt: true,
    finishedAt: true,
} as const;
export type AgentRunRow = Prisma.AgentRunGetPayload<{ select: typeof RUN_SELECT }>;

export const AgentRunRepository = {
    async create(
        db: Db,
        workspaceId: string,
        data: { bookId: string; projectLinkId: string; specDocumentId: string | null; goal: string | null; asked: RunAsked | null; catalogueVersion: number; maxCalls: number; maxMinutes: number; requestedById: string },
    ): Promise<AgentRunRow> {
        return db.agentRun.create({
            data: { workspaceId, bookId: data.bookId, projectLinkId: data.projectLinkId, specDocumentId: data.specDocumentId, goal: data.goal, asked: data.asked ?? undefined, catalogueVersion: data.catalogueVersion, maxCalls: data.maxCalls, maxMinutes: data.maxMinutes, requestedById: data.requestedById },
            select: RUN_SELECT,
        });
    },
    async find(db: Db, workspaceId: string, id: string): Promise<AgentRunRow | null> {
        return db.agentRun.findFirst({ where: { workspaceId, id }, select: RUN_SELECT });
    },
    /** What the author asked it for (14.3), as it is stored: read on its own, since a list of runs has no use for it. */
    async askedOf(db: Db, workspaceId: string, id: string): Promise<unknown> {
        return (await db.agentRun.findFirst({ where: { workspaceId, id }, select: { asked: true } }))?.asked ?? null;
    },
    /** The newest run on this project that was asked to build this level. */
    async newestForLevel(db: Db, workspaceId: string, bookId: string, projectLinkId: string, levelId: string): Promise<AgentRunRow | null> {
        return db.agentRun.findFirst({ where: { workspaceId, bookId, projectLinkId, asked: { path: ['levelId'], equals: levelId } }, orderBy: [{ createdAt: 'desc' }, { id: 'desc' }], select: RUN_SELECT });
    },
    /** The newest run on this project that was asked to make a version of this asset ready. */
    async newestForAsset(db: Db, workspaceId: string, bookId: string, projectLinkId: string, assetId: string): Promise<AgentRunRow | null> {
        return db.agentRun.findFirst({ where: { workspaceId, bookId, projectLinkId, asked: { path: ['assetId'], equals: assetId } }, orderBy: [{ createdAt: 'desc' }, { id: 'desc' }], select: RUN_SELECT });
    },
    async findInBook(db: Db, workspaceId: string, bookId: string, id: string): Promise<AgentRunRow | null> {
        return db.agentRun.findFirst({ where: { workspaceId, bookId, id }, select: RUN_SELECT });
    },
    /** A book's runs, or one project's, newest first; `take` rows. */
    async list(db: Db, workspaceId: string, bookId: string, projectLinkId: string | null, take: number): Promise<AgentRunRow[]> {
        return db.agentRun.findMany({ where: { workspaceId, bookId, ...(projectLinkId ? { projectLinkId } : {}) }, orderBy: [{ createdAt: 'desc' }, { id: 'desc' }], take, select: RUN_SELECT });
    },
    /** What the author asked for, for the research egress index (`readBookText`): every run of the book that says anything. */
    async goalsForIndex(db: Db, workspaceId: string, bookId: string, take: number): Promise<Array<{ goal: string | null }>> {
        return db.agentRun.findMany({ where: { workspaceId, bookId, goal: { not: null } }, orderBy: [{ createdAt: 'desc' }, { id: 'desc' }], take, select: { goal: true } });
    },
    async liveOf(db: Db, workspaceId: string, projectLinkId: string): Promise<AgentRunRow | null> {
        return db.agentRun.findFirst({ where: { workspaceId, projectLinkId, status: { in: [...LIVE_RUN_STATUSES] } }, select: RUN_SELECT });
    },
    /** QUEUED to RUNNING. The claim is `startedAt`. */
    async claim(db: Db, workspaceId: string, id: string, at: Date): Promise<boolean> {
        const r = await db.agentRun.updateMany({ where: { workspaceId, id, status: 'QUEUED' }, data: { status: 'RUNNING', startedAt: at, heartbeatAt: at } });
        return r.count === 1;
    },
    /** A sign of life. False: the run is no longer this worker's (it was stopped, or taken for lost). */
    async heartbeat(db: Db, workspaceId: string, id: string, claim: Date, at: Date): Promise<boolean> {
        const r = await db.agentRun.updateMany({ where: { workspaceId, id, startedAt: claim, status: { in: ['RUNNING', 'WAITING_TOOL'] } }, data: { heartbeatAt: at } });
        return r.count === 1;
    },
    /** From one state of a run that is not over to another. `claim` where a worker moves it. */
    async move(db: Db, workspaceId: string, id: string, move: { from: readonly RunStatus[]; to: Extract<RunStatus, 'QUEUED' | 'RUNNING' | 'WAITING_APPROVAL' | 'WAITING_TOOL'>; claim?: Date; at: Date }): Promise<boolean> {
        const r = await db.agentRun.updateMany({ where: { workspaceId, id, status: { in: [...move.from] }, ...(move.claim ? { startedAt: move.claim } : {}) }, data: { status: move.to, heartbeatAt: move.at } });
        return r.count === 1;
    },
    /** A book's runs that are not over (one a project at most). */
    async liveOfBook(db: Db, workspaceId: string, bookId: string, take: number): Promise<AgentRunRow[]> {
        return db.agentRun.findMany({ where: { workspaceId, bookId, status: { in: [...LIVE_RUN_STATUSES] } }, orderBy: [{ createdAt: 'desc' }, { id: 'desc' }], take, select: RUN_SELECT });
    },
    /** The workspace's runs a worker held and has given no sign of life for: ids, oldest first. */
    async listLost(db: Db, workspaceId: string, silentSince: Date, take: number): Promise<Array<{ id: string; projectLinkId: string }>> {
        return db.agentRun.findMany({ where: { workspaceId, status: { in: ['RUNNING', 'WAITING_TOOL'] }, heartbeatAt: { lte: silentSince } }, orderBy: [{ createdAt: 'asc' }, { id: 'asc' }], take, select: { id: true, projectLinkId: true } });
    },
    /** Workspaces that hold a run some worker held, for the tool host's sweep (outside row-level security: ids only). */
    async workspacesWithHeldRuns(db: PrismaClient, silentSince: Date, take: number): Promise<string[]> {
        const rows = await db.agentRun.groupBy({ by: ['workspaceId'], where: { status: { in: ['RUNNING', 'WAITING_TOOL'] }, heartbeatAt: { lte: silentSince } }, orderBy: { workspaceId: 'asc' }, take });
        return rows.map((r) => r.workspaceId);
    },
    /** `silentSince`: only while no sign of life came after it (a heartbeat takes no lock, so it is asked in the statement). */
    async end(
        db: Db,
        workspaceId: string,
        id: string,
        end: { from: readonly RunStatus[]; status: Extract<RunStatus, 'STOPPED' | 'DONE' | 'FAILED'>; stopReason: RunStopReason | null; claim?: Date; silentSince?: Date; at: Date },
    ): Promise<boolean> {
        const r = await db.agentRun.updateMany({
            where: { workspaceId, id, status: { in: [...end.from] }, ...(end.claim ? { startedAt: end.claim } : {}), ...(end.silentSince ? { heartbeatAt: { lte: end.silentSince } } : {}) },
            data: { status: end.status, stopReason: end.stopReason, finishedAt: end.at },
        });
        return r.count === 1;
    },
};

// ─── Steps (13.5) ──────────────────────────────────────────────────

export const AgentStepRepository = {
    async create(db: Db, workspaceId: string, data: { bookId: string; runId: string; position: number; aiCallId: string | null; request: string; answer: string | null; stopReason: string | null }): Promise<{ id: string }> {
        return db.agentStep.create({ data: { workspaceId, bookId: data.bookId, runId: data.runId, position: data.position, aiCallId: data.aiCallId, request: data.request, answer: data.answer, stopReason: data.stopReason }, select: { id: true } });
    },
    async lastPosition(db: Db, workspaceId: string, runId: string): Promise<number> {
        const r = await db.agentStep.aggregate({ where: { workspaceId, runId }, _max: { position: true } });
        return r._max.position ?? 0;
    },
};

// ─── Calls ─────────────────────────────────────────────────────────

/** A call without what may be megabytes: its arguments, its plan and its answer. */
const CALL_LINE_SELECT = {
    id: true,
    bookId: true,
    runId: true,
    stepId: true,
    position: true,
    commandId: true,
    commandVersion: true,
    effects: true,
    argsSha256: true,
    stateSha256: true,
    status: true,
    errorCode: true,
    verdict: true,
    checkpointId: true,
    checkpointFiles: true,
    checkpointBytes: true,
    createdAt: true,
    intendedAt: true,
    settledAt: true,
} as const;
const CALL_SELECT = { ...CALL_LINE_SELECT, args: true, dryRun: true, result: true } as const;
export type AgentToolCallLine = Prisma.AgentToolCallGetPayload<{ select: typeof CALL_LINE_SELECT }>;
export type AgentToolCallRow = Prisma.AgentToolCallGetPayload<{ select: typeof CALL_SELECT }>;

export interface CallWrite {
    bookId: string;
    runId: string;
    stepId: string | null;
    position: number;
    commandId: string;
    commandVersion: number;
    effects: string[];
    args: string;
    argsSha256: string;
    dryRun: string | null;
    stateSha256: string | null;
    status: Extract<CallStatus, 'PROPOSED' | 'APPROVED' | 'REFUSED'>;
    errorCode: string | null;
    settledAt: Date | null;
    /** What a copy of the project was measured to hold; none: it needs none, or it was refused. */
    checkpoint?: { files: number; bytes: bigint } | null;
    /** Why there can be no copy, for a call that is refused as it is planned. */
    result?: string | null;
}

export const AgentToolCallRepository = {
    async create(db: Db, workspaceId: string, data: CallWrite): Promise<AgentToolCallRow> {
        return db.agentToolCall.create({
            data: {
                workspaceId,
                bookId: data.bookId,
                runId: data.runId,
                stepId: data.stepId,
                position: data.position,
                commandId: data.commandId,
                commandVersion: data.commandVersion,
                effects: data.effects,
                args: data.args,
                argsSha256: data.argsSha256,
                dryRun: data.dryRun,
                stateSha256: data.stateSha256,
                status: data.status,
                errorCode: data.errorCode,
                settledAt: data.settledAt,
                checkpointFiles: data.checkpoint?.files ?? null,
                checkpointBytes: data.checkpoint?.bytes ?? null,
                result: data.result ?? null,
            },
            select: CALL_SELECT,
        });
    },
    async find(db: Db, workspaceId: string, runId: string, id: string): Promise<AgentToolCallRow | null> {
        return db.agentToolCall.findFirst({ where: { workspaceId, runId, id }, select: CALL_SELECT });
    },
    /** A run's calls in order, without what may be large; `take` rows. */
    async listForRun(db: Db, workspaceId: string, runId: string, take: number): Promise<AgentToolCallLine[]> {
        return db.agentToolCall.findMany({ where: { workspaceId, runId }, orderBy: [{ position: 'asc' }], take, select: CALL_LINE_SELECT });
    },
    /** What each call's arguments, plan and answer take as stored, newest first: measured before any is read. */
    async storedBytes(db: Db, workspaceId: string, runId: string, take: number): Promise<Array<{ id: string; bytes: number }>> {
        return db.$queryRaw<Array<{ id: string; bytes: number }>>`
            SELECT "id", (octet_length("args") + coalesce(octet_length("dryRun"), 0) + coalesce(octet_length("result"), 0))::int AS "bytes"
            FROM "AgentToolCall" WHERE "workspaceId" = ${workspaceId} AND "runId" = ${runId} ORDER BY "position" DESC LIMIT ${take}`;
    },
    async readWhole(db: Db, workspaceId: string, runId: string, ids: readonly string[]): Promise<AgentToolCallRow[]> {
        return db.agentToolCall.findMany({ where: { workspaceId, runId, id: { in: [...ids] } }, take: ids.length, select: CALL_SELECT });
    },
    async lastPosition(db: Db, workspaceId: string, runId: string): Promise<number> {
        const r = await db.agentToolCall.aggregate({ where: { workspaceId, runId }, _max: { position: true } });
        return r._max.position ?? 0;
    },
    /** The newest call of a run in one of these states, or null. */
    async newestIn(db: Db, workspaceId: string, runId: string, statuses: readonly CallStatus[]): Promise<AgentToolCallRow | null> {
        return db.agentToolCall.findFirst({ where: { workspaceId, runId, status: { in: [...statuses] } }, orderBy: [{ position: 'desc' }], select: CALL_SELECT });
    },
    /** A call of this project nobody has accounted for: the reason no other change starts there. Ids and a state only. */
    async unsettledOf(db: Db, workspaceId: string, projectLinkId: string): Promise<{ id: string; runId: string; status: string } | null> {
        return db.agentToolCall.findFirst({
            where: { workspaceId, run: { projectLinkId }, OR: [{ status: 'INTENDED' }, { status: 'UNKNOWN', settledAt: null }] },
            orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
            select: { id: true, runId: true, status: true },
        });
    },
    async approve(db: Db, workspaceId: string, id: string): Promise<boolean> {
        const r = await db.agentToolCall.updateMany({ where: { workspaceId, id, status: 'PROPOSED' }, data: { status: 'APPROVED' } });
        return r.count === 1;
    },
    async refuse(db: Db, workspaceId: string, id: string, errorCode: string, at: Date): Promise<boolean> {
        const r = await db.agentToolCall.updateMany({ where: { workspaceId, id, status: { in: ['PROPOSED', 'APPROVED'] } }, data: { status: 'REFUSED', errorCode, settledAt: at } });
        return r.count === 1;
    },
    /** No copy could be kept, so it was not sent. `result`: why, in numbers and names for the author. */
    async refuseWithoutCopy(db: Db, workspaceId: string, id: string, errorCode: string, at: Date, result: string): Promise<boolean> {
        const r = await db.agentToolCall.updateMany({ where: { workspaceId, id, status: { in: ['PROPOSED', 'APPROVED'] } }, data: { status: 'REFUSED', errorCode, settledAt: at, result } });
        return r.count === 1;
    },
    /** Every open plan of a run that is over: none of them was sent. */
    async refuseOpen(db: Db, workspaceId: string, runId: string, errorCode: string, at: Date): Promise<number> {
        const r = await db.agentToolCall.updateMany({ where: { workspaceId, runId, status: { in: ['PROPOSED', 'APPROVED'] } }, data: { status: 'REFUSED', errorCode, settledAt: at } });
        return r.count;
    },
    async intend(db: Db, workspaceId: string, id: string, data: { checkpointId: string | null; at: Date }): Promise<boolean> {
        const r = await db.agentToolCall.updateMany({ where: { workspaceId, id, status: 'APPROVED' }, data: { status: 'INTENDED', intendedAt: data.at, checkpointId: data.checkpointId } });
        return r.count === 1;
    },
    /** What was sent and not answered for by anyone who can: nobody knows what became of it. */
    async loseIntended(db: Db, workspaceId: string, runId: string, errorCode: string): Promise<string[]> {
        const lost = await db.agentToolCall.findMany({ where: { workspaceId, runId, status: 'INTENDED' }, orderBy: [{ position: 'asc' }], take: 10, select: { id: true } });
        if (lost.length === 0) return [];
        await db.agentToolCall.updateMany({ where: { workspaceId, runId, status: 'INTENDED' }, data: { status: 'UNKNOWN', errorCode } });
        return lost.map((c) => c.id);
    },
    async settle(
        db: Db,
        workspaceId: string,
        id: string,
        data: { from: readonly CallStatus[]; status: Extract<CallStatus, 'EXECUTED' | 'PARTIAL' | 'FAILED' | 'UNKNOWN'>; errorCode: string | null; verdict: Verdict | null; result: string | null; settledAt: Date | null },
    ): Promise<boolean> {
        const r = await db.agentToolCall.updateMany({ where: { workspaceId, id, settledAt: null, status: { in: [...data.from] } }, data: { status: data.status, errorCode: data.errorCode, verdict: data.verdict, result: data.result, settledAt: data.settledAt } });
        return r.count === 1;
    },
    /** The author has looked: it stays UNKNOWN, and no longer holds the project. */
    async close(db: Db, workspaceId: string, id: string, at: Date): Promise<boolean> {
        const r = await db.agentToolCall.updateMany({ where: { workspaceId, id, status: 'UNKNOWN', settledAt: null }, data: { settledAt: at } });
        return r.count === 1;
    },
};

// ─── Approvals ─────────────────────────────────────────────────────

const APPROVAL_SELECT = { id: true, toolCallId: true, scope: true, decision: true, commandSha256: true, stateSha256: true, effects: true, decidedById: true, decidedAt: true, expiresAt: true, usedAt: true } as const;
export type ToolApprovalRow = Prisma.ToolApprovalGetPayload<{ select: typeof APPROVAL_SELECT }>;

export const ToolApprovalRepository = {
    async createForCall(
        db: Db,
        workspaceId: string,
        data: { bookId: string; runId: string; toolCallId: string; decision: ApprovalDecision; commandSha256: string; stateSha256: string; effects: string[]; decidedById: string; decidedAt: Date; expiresAt: Date | null },
    ): Promise<ToolApprovalRow> {
        return db.toolApproval.create({
            data: { workspaceId, bookId: data.bookId, runId: data.runId, toolCallId: data.toolCallId, scope: 'CALL', decision: data.decision, commandSha256: data.commandSha256, stateSha256: data.stateSha256, effects: data.effects, decidedById: data.decidedById, decidedAt: data.decidedAt, expiresAt: data.expiresAt },
            select: APPROVAL_SELECT,
        });
    },
    /** BUILD for the rest of this run, and nothing else (CHECK). */
    async createForRun(db: Db, workspaceId: string, data: { bookId: string; runId: string; decidedById: string; decidedAt: Date }): Promise<ToolApprovalRow> {
        return db.toolApproval.create({ data: { workspaceId, bookId: data.bookId, runId: data.runId, scope: 'RUN', decision: 'APPROVED', effects: ['BUILD'], decidedById: data.decidedById, decidedAt: data.decidedAt }, select: APPROVAL_SELECT });
    },
    async forCall(db: Db, workspaceId: string, toolCallId: string): Promise<ToolApprovalRow | null> {
        return db.toolApproval.findFirst({ where: { workspaceId, toolCallId, scope: 'CALL' }, select: APPROVAL_SELECT });
    },
    async forRun(db: Db, workspaceId: string, runId: string): Promise<ToolApprovalRow | null> {
        return db.toolApproval.findFirst({ where: { workspaceId, runId, scope: 'RUN' }, select: APPROVAL_SELECT });
    },
    async listForRun(db: Db, workspaceId: string, runId: string, take: number): Promise<ToolApprovalRow[]> {
        return db.toolApproval.findMany({ where: { workspaceId, runId }, orderBy: [{ decidedAt: 'asc' }, { id: 'asc' }], take, select: APPROVAL_SELECT });
    },
    /** The one use. False: it was used already. The trigger refuses one that has lapsed by the database's clock. */
    async use(db: Db, workspaceId: string, id: string, at: Date): Promise<boolean> {
        const r = await db.toolApproval.updateMany({ where: { workspaceId, id, scope: 'CALL', decision: 'APPROVED', usedAt: null }, data: { usedAt: at } });
        return r.count === 1;
    },
};

// ─── Checkpoints (13.3) ────────────────────────────────────────────

const CHECKPOINT_SELECT = {
    id: true,
    bookId: true,
    projectLinkId: true,
    runId: true,
    kind: true,
    storeRoot: true,
    vcsBase: true,
    manifest: true,
    files: true,
    bytes: true,
    state: true,
    why: true,
    createdAt: true,
    verifiedAt: true,
    rolledBackAt: true,
    rollbackState: true,
    rollback: true,
    rollbackById: true,
    rollbackAt: true,
} as const;
export type ProjectCheckpointRow = Prisma.ProjectCheckpointGetPayload<{ select: typeof CHECKPOINT_SELECT }>;

/** What the store says of a copy that is whole. */
export interface CheckpointFacts {
    state: 'READY' | 'ROLLED_BACK';
    manifestSha256: string;
    /** The commit it leans on; null: everything is in the copies. */
    vcsBase: string | null;
    files: number;
    bytes: bigint;
    verifiedAt: Date;
    rolledBackAt: Date | null;
}
/** States a copy can still be changed from. */
const STANDING = ['WRITING', 'READY', 'ROLLED_BACK'];

export const ProjectCheckpointRepository = {
    /** Before the first byte is copied, so that a copy that was cut off is known. */
    async create(db: Db, workspaceId: string, data: { id: string; bookId: string; projectLinkId: string; runId: string; kind: CheckpointKind; storeRoot: string | null; vcsKind: string; createdAt: Date }): Promise<void> {
        await db.projectCheckpoint.create({
            data: { workspaceId, id: data.id, bookId: data.bookId, projectLinkId: data.projectLinkId, runId: data.runId, kind: data.kind, storeRoot: data.storeRoot, vcsKind: data.vcsKind, createdAt: data.createdAt },
            select: { id: true },
        });
    },
    async find(db: Db, workspaceId: string, id: string): Promise<ProjectCheckpointRow | null> {
        return db.projectCheckpoint.findFirst({ where: { workspaceId, id }, select: CHECKPOINT_SELECT });
    },
    /** A run's copies, newest first; `take` rows. */
    async listForRun(db: Db, workspaceId: string, runId: string, take: number): Promise<ProjectCheckpointRow[]> {
        return db.projectCheckpoint.findMany({ where: { workspaceId, runId }, orderBy: [{ createdAt: 'desc' }, { id: 'desc' }], take, select: CHECKPOINT_SELECT });
    },
    /** It is whole, or what the store says of it has changed. */
    async mirror(db: Db, workspaceId: string, id: string, facts: CheckpointFacts): Promise<boolean> {
        const r = await db.projectCheckpoint.updateMany({
            where: { workspaceId, id, state: { in: STANDING } },
            data: { state: facts.state, manifestSha256: facts.manifestSha256, vcsBase: facts.vcsBase, files: facts.files, bytes: facts.bytes, verifiedAt: facts.verifiedAt, rolledBackAt: facts.rolledBackAt },
        });
        return r.count === 1;
    },
    /** No copy after all. */
    async giveUp(db: Db, workspaceId: string, id: string, why: string): Promise<boolean> {
        const r = await db.projectCheckpoint.updateMany({ where: { workspaceId, id, state: { in: STANDING } }, data: { state: 'INCOMPLETE', why, files: 0, bytes: 0 } });
        return r.count === 1;
    },
    /** What the batch changed. */
    async seen(db: Db, workspaceId: string, id: string, manifest: string): Promise<boolean> {
        const r = await db.projectCheckpoint.updateMany({ where: { workspaceId, id, state: { in: STANDING } }, data: { manifest } });
        return r.count === 1;
    },
    /** The copy is gone, and with it every path here. */
    async pruned(db: Db, workspaceId: string, ids: readonly string[]): Promise<number> {
        const r = await db.projectCheckpoint.updateMany({
            where: { workspaceId, id: { in: [...ids] }, state: { in: ['READY', 'ROLLED_BACK'] } },
            data: { state: 'PRUNED', manifest: null, files: 0, bytes: 0, rollbackState: null, rollback: null, rollbackAt: null },
        });
        return r.count;
    },
    /** From one of these states of a rollback (null: none was asked for) to another. */
    async rollback(db: Db, workspaceId: string, id: string, data: { from: ReadonlyArray<RollbackState | null>; to: RollbackState; rollback: string | null; at: Date; byId?: string }): Promise<boolean> {
        const states = data.from.filter((s) => s !== null);
        const r = await db.projectCheckpoint.updateMany({
            where: { workspaceId, id, OR: [...(states.length > 0 ? [{ rollbackState: { in: states } }] : []), ...(data.from.includes(null) ? [{ rollbackState: null }] : [])] },
            data: { rollbackState: data.to, rollback: data.rollback, rollbackAt: data.at, rollbackById: data.byId },
        });
        return r.count === 1;
    },
    /** The rollback of this project that stands in the way of everything else; one at most (the partial unique index). */
    async openRollback(db: Db, workspaceId: string, projectLinkId: string): Promise<ProjectCheckpointRow | null> {
        return db.projectCheckpoint.findFirst({ where: { workspaceId, projectLinkId, rollbackState: { in: [...OPEN_ROLLBACK_STATES] } }, select: CHECKPOINT_SELECT });
    },
    /** A project's copies that something was under way with, or that exist: what the host brings up to the disk. Newest first. */
    async listStanding(db: Db, workspaceId: string, projectLinkId: string, take: number): Promise<ProjectCheckpointRow[]> {
        return db.projectCheckpoint.findMany({ where: { workspaceId, projectLinkId, state: { in: STANDING } }, orderBy: [{ createdAt: 'desc' }, { id: 'desc' }], take, select: CHECKPOINT_SELECT });
    },
    /** The folders a book's copies were put in that an author had chosen, a page in id order (for the purges). */
    async chosenRoots(db: Db, workspaceId: string, bookId: string, after: string, take: number): Promise<Array<{ id: string; projectLinkId: string; storeRoot: string | null }>> {
        return db.projectCheckpoint.findMany({ where: { workspaceId, bookId, storeRoot: { not: null }, id: { gt: after } }, orderBy: { id: 'asc' }, take, select: { id: true, projectLinkId: true, storeRoot: true } });
    },
    /** Whether a link has a copy, or ever had one: whether something was changed under it. */
    async anyOf(db: Db, workspaceId: string, projectLinkId: string): Promise<boolean> {
        return (await db.projectCheckpoint.findFirst({ where: { workspaceId, projectLinkId }, select: { id: true } })) !== null;
    },
    /** Of these, the ones that can still be gone back to, outside row-level security: ids only. One whose folder was let go cannot. */
    async stillWaysBack(db: PrismaClient, ids: readonly string[]): Promise<string[]> {
        const rows = await db.projectCheckpoint.findMany({ where: { id: { in: [...ids] }, state: { in: STANDING }, projectLink: { state: { not: 'UNLINKED' } } }, take: ids.length, select: { id: true } });
        return rows.map((r) => r.id);
    },
    /** The projects with a copy that stands, or only those something was cut off on, outside row-level security: ids only. */
    async projectsWithCopies(db: PrismaClient, only: 'CUT_OFF' | 'ALL', after: string, take: number): Promise<Array<{ workspaceId: string; projectLinkId: string }>> {
        const rows = await db.projectCheckpoint.groupBy({
            by: ['projectLinkId', 'workspaceId'],
            where: { projectLinkId: { gt: after }, ...(only === 'ALL' ? { state: { in: STANDING } } : { OR: [{ state: 'WRITING' }, { rollbackState: { in: ['RUNNING', 'UNFINISHED'] } }] }) },
            orderBy: { projectLinkId: 'asc' },
            take,
        });
        return rows.map(({ workspaceId, projectLinkId }) => ({ workspaceId, projectLinkId }));
    },
};

// ─── Receipts (13.3; written from 14.1 on) ─────────────────────────

/** What was put there: a document, or a version of an asset. The database holds one id, the one of its kind. */
export type ReceiptSubject = { subject: DocumentKind; documentId: string } | { subject: 'ASSET_VERSION'; assetVersionId: string };

export const EngineReceiptRepository = {
    async create(
        db: Db,
        workspaceId: string,
        data: { bookId: string; projectLinkId: string; toolCallId: string; enginePath: string; settingsSha256: string | null; measured: Readonly<Record<string, number | readonly number[]>> | null; verdict: Verdict; stateSha256: string } & ReceiptSubject,
    ): Promise<{ id: string }> {
        return db.engineReceipt.create({
            data: {
                workspaceId,
                bookId: data.bookId,
                projectLinkId: data.projectLinkId,
                toolCallId: data.toolCallId,
                subject: data.subject,
                documentId: data.subject === 'ASSET_VERSION' ? null : data.documentId,
                assetVersionId: data.subject === 'ASSET_VERSION' ? data.assetVersionId : null,
                enginePath: data.enginePath,
                settingsSha256: data.settingsSha256,
                measured: data.measured ? Object.fromEntries(Object.entries(data.measured).map(([k, v]) => [k, typeof v === 'number' ? v : [...v]])) : undefined,
                verdict: data.verdict,
                stateSha256: data.stateSha256,
            },
            select: { id: true },
        });
    },
    /** The last build of one level in one project that was not taken back (14.3). */
    async newestOfLevel(db: Db, workspaceId: string, bookId: string, projectLinkId: string, levelElementId: string): Promise<{ id: string; enginePath: string; measured: unknown } | null> {
        return db.engineReceipt.findFirst({ where: { workspaceId, bookId, projectLinkId, subject: 'LAYOUT', rolledBackAt: null, document: { levelElementId } }, orderBy: [{ createdAt: 'desc' }, { id: 'desc' }], select: { id: true, enginePath: true, measured: true } });
    },
    /** The same for the page: when, from which number, and whether it was read back whole. */
    async lastBuiltOfLevel(db: Db, workspaceId: string, bookId: string, projectLinkId: string, levelElementId: string): Promise<{ enginePath: string; verdict: string; createdAt: Date; document: { number: number } | null } | null> {
        return db.engineReceipt.findFirst({ where: { workspaceId, bookId, projectLinkId, subject: 'LAYOUT', rolledBackAt: null, document: { levelElementId } }, orderBy: [{ createdAt: 'desc' }, { id: 'desc' }], select: { enginePath: true, verdict: true, createdAt: true, document: { select: { number: true } } } });
    },
    /** Where the levels of a project were built, newest first; `take` rows. */
    async levelPlaces(db: Db, workspaceId: string, bookId: string, projectLinkId: string, take: number): Promise<{ enginePath: string; document: { levelElementId: string | null } | null }[]> {
        return db.engineReceipt.findMany({ where: { workspaceId, bookId, projectLinkId, subject: 'LAYOUT', rolledBackAt: null }, orderBy: [{ createdAt: 'desc' }, { id: 'desc' }], take, select: { enginePath: true, document: { select: { levelElementId: true } } } });
    },
    /** Every receipt of the batches sent under this copy: what they say is in the engine is not there any more. */
    async rolledBack(db: Db, workspaceId: string, checkpointId: string, at: Date): Promise<number> {
        const r = await db.engineReceipt.updateMany({ where: { workspaceId, rolledBackAt: null, toolCall: { checkpointId } }, data: { rolledBackAt: at } });
        return r.count;
    },
};

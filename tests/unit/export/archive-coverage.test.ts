/**
 * "Everything your workspace holds" is held to the schema (A-64). The full export's README promises every version and
 * decision, the author's sources and research; it left out a book's own answers overriding series facts, the spans
 * research findings rest on and the threads the product proposed, and nothing noticed, because nothing compared the
 * archive with the schema.
 *
 * So EVERY model of `prisma/schema/` is classified here exactly once, as one of:
 *
 *   - READ by one or more of the export's readers — each reader is called against a recording client and must read
 *     that model, inside the workspace (and, for a book's reader, the book);
 *   - CARRIED inside another reader's rows (a junction with no id to page by) — that reader's `include` names it;
 *   - HELD in a named file of the archive whose writer is not a reader (the bible bundle, the manuscript files);
 *   - LEFT OUT with the README sentence that says so (`NOT_INCLUDED_REASONS`);
 *   - INTERNAL: not the author's data at all, with the reason.
 *
 * A model added to the schema fails here until somebody decides which. Every reader and every README omission must be
 * some model's (no stale entry), and the book readers and the book's table files are one set.
 */
import { AuthorBioExportReaders, BookExportReaders, ExportRepository, SeriesExportReaders } from '@/app-layer/repositories/export.repository';
import { BOOK_FILES, BOOK_TABLE_FILES, NOT_INCLUDED, NOT_INCLUDED_REASONS, type NotIncludedReason } from '@/lib/export/archive-layout';
import { parseSchemaModels } from '../../helpers/prisma-schema-models';

const WS = 'ws_coverage';
const BOOK = 'bk_coverage';

type Call = { delegate: string; method: string; args: Record<string, unknown> };

/** A client that records every delegate call and answers with nothing. */
function recordingClient() {
    const calls: Call[] = [];
    const db = new Proxy(
        {},
        {
            get: (_t, delegate) =>
                new Proxy(
                    {},
                    {
                        get: (_u, method) => async (args: Record<string, unknown>) => {
                            calls.push({ delegate: String(delegate), method: String(method), args });
                            return method === 'findFirst' || method === 'findUnique' ? null : [];
                        },
                    },
                ),
        },
    );
    return { db: db as never, calls };
}

type Scope = 'book' | 'workspace' | 'workspace-row';
type Reader = { call: (db: never) => Promise<unknown>; scope: Scope };

/** Every reader the export uses, by name, with how to call it. */
const READERS: Record<string, Reader> = {
    ...Object.fromEntries(Object.entries(BookExportReaders).map(([k, fn]) => [`book.${k}`, { call: (db: never) => (fn as (...a: unknown[]) => Promise<unknown>)(db, WS, BOOK, null, 10), scope: 'book' as const }])),
    ...Object.fromEntries(Object.entries(SeriesExportReaders).map(([k, fn]) => [`series.${k}`, { call: (db: never) => (fn as (...a: unknown[]) => Promise<unknown>)(db, WS, null, 10), scope: 'workspace' as const }])),
    ...Object.fromEntries(Object.entries(AuthorBioExportReaders).map(([k, fn]) => [`authorBio.${k}`, { call: (db: never) => (fn as (...a: unknown[]) => Promise<unknown>)(db, WS, null, 10), scope: 'workspace' as const }])),
    'repo.books': { call: (db) => ExportRepository.books(db, WS, 10), scope: 'workspace' },
    'repo.workspace': { call: (db) => ExportRepository.workspace(db, WS), scope: 'workspace-row' },
    'repo.members': { call: (db) => ExportRepository.members(db, WS, 10), scope: 'workspace' },
    'repo.auditPage': { call: (db) => ExportRepository.auditPage(db, WS, null, 10), scope: 'workspace' },
    'repo.sceneCards': { call: (db) => ExportRepository.sceneCards(db, WS, BOOK, ['sc_1']), scope: 'book' },
    'repo.sceneLinks': { call: (db) => ExportRepository.sceneLinks(db, WS, BOOK, ['sc_1'], { elements: 2, beats: 2 }), scope: 'book' },
};

type Classification =
    | { read: string[] }
    | { carried: { reader: string; relation: string } }
    | { held: { file: keyof typeof BOOK_FILES | (typeof BOOK_TABLE_FILES)[number]['table']; how: string } }
    | { left: NotIncludedReason }
    | { internal: string };

const CLASSIFIED: Record<string, Classification> = {
    // The workspace and its people (workspace.json), its audit trail.
    Workspace: { read: ['repo.workspace'] },
    WorkspaceMembership: { read: ['repo.members'] },
    AuditLog: { read: ['repo.auditPage'] },
    User: { internal: 'An account, not the workspace: each member’s name is in workspace.json, never an address.' },
    Account: { internal: 'An account’s sign-in provider link: a credential of the person, not the workspace.' },
    UserSession: { internal: 'An account’s sign-in sessions.' },
    EmailPreference: { internal: 'An account’s email switches, the person’s own, not the workspace’s.' },

    // The bible.
    Book: { read: ['repo.books'] },
    BookSeriesSource: { carried: { reader: 'repo.books', relation: 'seriesSources' } },
    BibleElement: { held: { file: 'bundle', how: 'The bundle holds every element as it stands; bible-versions.jsonl holds each one’s history.' } },
    BibleField: { held: { file: 'bundle', how: 'Each element’s fields, in its bundle file and in every version’s snapshot.' } },
    BibleRelation: { held: { file: 'bundle', how: 'Each relation, from its declaring end, in the bundle.' } },
    BibleRelationField: { held: { file: 'bundle', how: 'A relation’s fields, in the bundle and in relation-versions.jsonl.' } },
    BibleEntryVersion: { read: ['book.bibleVersions'] },
    BibleRelationVersion: { read: ['book.relationVersions'] },

    // The story maps.
    StoryMap: { held: { file: 'mapSnapshots', how: 'Every save writes a snapshot of the map, its sticky notes included; the newest is the map as it stands.' } },
    MapNode: { held: { file: 'mapSnapshots', how: 'A map’s nodes are in each snapshot’s rows.' } },
    MapEdge: { held: { file: 'mapSnapshots', how: 'A map’s edges are in each snapshot’s rows.' } },
    MapSnapshot: { read: ['book.mapSnapshots'] },

    // Interviews and their decisions.
    InterviewSession: { read: ['book.interviewSessions'] },
    InterviewRound: { read: ['book.interviewRounds'] },
    Question: { read: ['book.questions'] },
    Answer: { read: ['book.answers'] },
    EnrichmentProposal: { read: ['book.enrichmentProposals'] },
    EnrichmentCitation: { carried: { reader: 'book.enrichmentProposals', relation: 'citations' } },
    ReconcileRun: { left: 'bookkeeping' },
    InterviewCompaction: { left: 'bookkeeping' },
    WorkspaceInterviewDefaults: { left: 'settings' },
    BookInterviewDefaults: { left: 'settings' },

    // Book-level interrogation.
    StressTest: { read: ['book.stressTests'] },
    StressWeakPoint: { read: ['book.stressWeakPoints'] },
    GapHunt: { read: ['book.gapHunts'] },

    // Research.
    ResearchBrief: { read: ['book.researchBriefs'] },
    ResearchSource: { read: ['book.researchSources'] },
    ResearchRun: { read: ['book.researchRuns'] },
    ResearchEgress: { read: ['book.researchQueries'] },
    ResearchFinding: { read: ['book.researchFindings'] },
    ResearchCitation: { read: ['book.researchCitations'] },
    ResearchProposal: { read: ['book.researchProposals'] },
    ResearchProposalFinding: { carried: { reader: 'book.researchProposals', relation: 'findings' } },

    // The source library and the fact layer.
    SourceLibrary: { held: { file: 'sources', how: 'A library is its sources’ container: each source names it, and a book’s or the series’ files are its own.' } },
    Source: { read: ['book.sources', 'series.sources'] },
    SourceChunk: { read: ['book.sourceChunks', 'series.sourceChunks'] },
    StoryFact: { read: ['book.facts', 'series.facts'] },
    StoryFactProposal: { read: ['book.factProposals'] },
    StoryFactOverride: { read: ['book.factOverrides'] },
    StoryFactProvenance: { left: 'bookkeeping' },
    BibleFactExtraction: { left: 'bookkeeping' },
    EmbeddingTask: { left: 'embeddings' },
    VectorEmbedding: { left: 'embeddings' },

    // Continuity.
    StoryThread: { read: ['book.threads'] },
    StoryThreadProposal: { read: ['book.threadProposals'] },
    StoryThreadSceneLink: { read: ['book.threadSceneLinks'] },
    ContinuityCheck: { left: 'bookkeeping' },
    ContinuityRun: { left: 'bookkeeping' },
    ContinuitySelectionSubject: { left: 'bookkeeping' },
    ContinuitySelectionPair: { left: 'bookkeeping' },
    ContinuityExplanationDismissal: { left: 'bookkeeping' },
    StaleFlag: { left: 'bookkeeping' },
    ContinuitySettings: { left: 'settings' },
    SceneDraftRead: { left: 'bookkeeping' },
    DraftReadRun: { left: 'bookkeeping' },

    // The manuscript.
    Manuscript: { held: { file: 'outline', how: 'A book’s manuscript is its parts, chapters and scenes, in the outline and the manuscript files.' } },
    ManuscriptPart: { held: { file: 'outline', how: 'Every live part, with its title, in the outline and the manuscript files.' } },
    ManuscriptChapter: { held: { file: 'outline', how: 'Every live chapter, with its title, in the outline and the manuscript files.' } },
    ManuscriptScene: { held: { file: 'outline', how: 'Every live scene: its text in the manuscript files, the rest in the outline; a deleted one’s text in scene-versions.jsonl.' } },
    SceneElementLink: { read: ['repo.sceneLinks'] },
    SceneBeatLink: { read: ['repo.sceneLinks'] },
    SceneCard: { read: ['repo.sceneCards'] },
    SceneVersion: { read: ['book.sceneVersions'] },
    SceneNoteVersion: { read: ['book.sceneNoteVersions'] },
    SceneCardVersion: { read: ['book.sceneCardVersions'] },

    // Prose checks.
    ProseCheckSettings: { left: 'settings' },
    StyleSheetPart: { left: 'settings' },
    SceneProseCheck: { left: 'proseChecks' },
    ProseFinding: { left: 'proseChecks' },
    ProseDismissal: { left: 'proseChecks' },
    ProseBookBaseline: { left: 'proseChecks' },
    ProseUsefulnessReview: { internal: 'The operator’s labels of findings in the public-domain corpus: never a word of the workspace’s books.' },
    PatternCatalogueReview: { left: 'catalogueReview' },

    // Materials and the author bio.
    MaterialAnswer: { read: ['book.materialAnswers'] },
    MaterialVersion: { read: ['book.materialVersions'] },
    QueryLetterVariant: { read: ['book.queryLetterVariants'] },
    AuthorBioAnswer: { read: ['authorBio.answers'] },
    AuthorBioVersion: { read: ['authorBio.versions'] },

    // Collaboration.
    CommentThread: { read: ['book.commentThreads'] },
    Comment: { read: ['book.comments'] },
    EditorQuestion: { read: ['book.editorQuestions'] },
    MembershipBookGrant: { left: 'settings' },
    WorkspaceInvite: { left: 'linksAndInvites' },
    ShareLink: { left: 'linksAndInvites' },
    Notification: { left: 'notifications' },
    NotificationPreference: { left: 'settings' },

    // Exports.
    ExportSnapshot: { left: 'exportFiles' },
    Export: { left: 'exportFiles' },
    ExportCover: { left: 'exportFiles' },

    // The model ledger, billing, onboarding and emails.
    AiCallLog: { left: 'modelCalls' },
    AiSpendMonth: { left: 'modelCalls' },
    AiSpendReservation: { left: 'modelCalls' },
    BillingAccount: { left: 'billing' },
    UsageMonth: { left: 'billing' },
    BookWritableChoice: { left: 'billing' },
    StripeEvent: { internal: 'The platform’s record of Stripe events processed: no workspace’s data.' },
    StripeCustomerCleanup: { internal: 'The platform’s queue of Stripe customers to delete after a purge: no workspace’s data.' },
    OnboardingState: { internal: 'Whether a member has seen the welcome and the tour: nothing the author wrote or decided about a book.' },
    LifecycleEmail: { left: 'notifications' },

    // A game's engine work (13.2).
    ToolConnection: { left: 'engineConnections' },
    ToolLook: { internal: 'When this computer was last looked through for tools (13.4), in codes: it says nothing of the author’s work.' },
    GameProjectLink: { left: 'engineConnections' },
    GameDocument: { read: ['book.gameDocuments'] },
    AgentRun: { read: ['book.agentRuns'] },
    AgentStep: { read: ['book.agentSteps'] },
    AgentToolCall: { read: ['book.agentToolCalls'] },
    ToolApproval: { read: ['book.toolApprovals'] },
    // A game's assets (14.1).
    GameAsset: { read: ['book.gameAssets'] },
    GameAssetVersion: { read: ['book.gameAssetVersions'] },
    // A game's milestones (12.9). The version each recorded is an ExportSnapshot, left out with the exports' files.
    GameMilestone: { read: ['book.gameMilestones'] },
    // Story plans (8.3).
    RecombinationPlan: { read: ['book.recombinationPlans'] },
    RecombinationPlanPattern: { carried: { reader: 'book.recombinationPlans', relation: 'patterns' } },
    RecombinationStep: { carried: { reader: 'book.recombinationPlans', relation: 'steps' } },
    RecombinationConstraint: { carried: { reader: 'book.recombinationPlans', relation: 'constraints' } },
    PatternProposal: { carried: { reader: 'book.recombinationPlans', relation: 'proposals' } },
    RecombinationRole: { read: ['book.recombinationRoles'] },
    RecombinationRoleSource: { carried: { reader: 'book.recombinationRoles', relation: 'sources' } },
    ProjectCheckpoint: { left: 'engineConnections' },
    EngineReceipt: { read: ['book.engineReceipts'] },
    // The evidence room (17.1, D82): what an author recorded of a game they studied is left out of EVERY copy, this one
    // included, and the README says so. No reader names one of these tables.
    EvidenceStudy: { left: 'evidence' },
    EvidenceDeclaration: { left: 'evidence' },
    EvidenceUnit: { left: 'evidence' },
    EvidenceItem: { left: 'evidence' },
    EvidenceClaim: { left: 'evidence' },
    EvidenceCitation: { left: 'evidence' },
    EvidenceRun: { left: 'evidence' },
    EvidenceKey: { left: 'evidence' },
    EvidenceSession: { left: 'evidence' },
    EvidenceAsk: { left: 'evidence' },

    // The platform's own bookkeeping.
    JobCursor: { internal: 'A background job’s place in its round of workspaces.' },
    PurgedWorkspace: { internal: 'The platform’s record that a workspace was purged: written after the workspace is gone.' },
    WorkspaceSlugAlias: { internal: 'The address a workspace had before A-118 (collab-1), which an old link still reaches: routing, not the author’s data.' },
};

const DELEGATE_OF = (model: string) => model.charAt(0).toLowerCase() + model.slice(1);
const models = parseSchemaModels();

async function callsOf(reader: string): Promise<Call[]> {
    const { db, calls } = recordingClient();
    await READERS[reader].call(db);
    return calls;
}

describe('every model of the schema is classified for the full export (A-64)', () => {
    it('reads the schema (a parser that found nothing would pass vacuously)', () => {
        expect(models.length).toBeGreaterThanOrEqual(100);
    });

    it('classifies every model, and nothing that is not one', () => {
        const names = models.map((m) => m.name).sort();
        expect(names.filter((n) => !(n in CLASSIFIED))).toEqual([]);
        expect(Object.keys(CLASSIFIED).filter((n) => !names.includes(n))).toEqual([]);
    });

    it('every model with author text (the encrypted manifest) is exported, or its omission is said in the README', async () => {
        const { ENCRYPTED_FIELDS } = await import('@/lib/security/encrypted-fields');
        for (const model of Object.keys(ENCRYPTED_FIELDS)) {
            const c = CLASSIFIED[model];
            expect([model, 'internal' in c]).toEqual([model, false]);
        }
    });

    it('a model READ is read by each reader named, inside the workspace (and the book, for a book’s reader)', async () => {
        for (const [model, c] of Object.entries(CLASSIFIED)) {
            if (!('read' in c)) continue;
            expect(c.read.length).toBeGreaterThan(0);
            for (const reader of c.read) {
                expect([model, reader in READERS]).toEqual([model, true]);
                const calls = (await callsOf(reader)).filter((x) => x.delegate === DELEGATE_OF(model));
                expect([model, reader, calls.length > 0]).toEqual([model, reader, true]);
                for (const call of calls) {
                    const where = (call.args.where ?? {}) as Record<string, unknown>;
                    if (READERS[reader].scope === 'workspace-row') expect(where.id).toBe(WS);
                    else expect([model, reader, where.workspaceId]).toEqual([model, reader, WS]);
                    if (READERS[reader].scope === 'book') expect([model, reader, JSON.stringify(where).includes(`"${BOOK}"`)]).toEqual([model, reader, true]);
                }
            }
        }
    });

    it('a model CARRIED is included by name in its reader’s rows', async () => {
        for (const [model, c] of Object.entries(CLASSIFIED)) {
            if (!('carried' in c)) continue;
            const relation = models.find((m) => m.name === parentModelOf(c.carried.reader))?.fields.find((f) => f.name === c.carried.relation);
            expect([model, relation?.type]).toEqual([model, model]);
            const calls = await callsOf(c.carried.reader);
            const include = calls.map((x) => (x.args.include ?? {}) as Record<string, unknown>).find((i) => c.carried.relation in i);
            expect([model, include !== undefined]).toEqual([model, true]);
        }
    });

    it('a model HELD names a file the archive writes', () => {
        const files = new Set<string>([...Object.keys(BOOK_FILES), ...BOOK_TABLE_FILES.map((f) => f.table)]);
        for (const [model, c] of Object.entries(CLASSIFIED)) {
            if (!('held' in c)) continue;
            expect([model, files.has(c.held.file)]).toEqual([model, true]);
            expect(c.held.how.length).toBeGreaterThan(20);
        }
    });

    it('an INTERNAL model says why it is not the author’s data', () => {
        for (const c of Object.values(CLASSIFIED)) if ('internal' in c) expect(c.internal.length).toBeGreaterThan(20);
    });

    it('no stale entry: every reader reads some classified model, and every README omission is some model’s', () => {
        const used = new Set(Object.values(CLASSIFIED).flatMap((c) => ('read' in c ? c.read : 'carried' in c ? [c.carried.reader] : [])));
        expect(Object.keys(READERS).filter((r) => !used.has(r))).toEqual([]);
        const left = new Set(Object.values(CLASSIFIED).flatMap((c) => ('left' in c ? [c.left] : [])));
        // `recentlyDeleted` is about rows the export reads and leaves out (deleted books and scenes), not a table.
        expect(Object.keys(NOT_INCLUDED_REASONS).filter((k) => !left.has(k as NotIncludedReason) && k !== 'recentlyDeleted')).toEqual([]);
        expect(NOT_INCLUDED).toEqual(Object.values(NOT_INCLUDED_REASONS));
    });

    it('the book’s readers and the book’s table files are one set, each file a path of its own', () => {
        expect(BOOK_TABLE_FILES.map((f) => f.table).sort()).toEqual(Object.keys(BookExportReaders).sort());
        expect(new Set(BOOK_TABLE_FILES.map((f) => f.path)).size).toBe(BOOK_TABLE_FILES.length);
    });

    it('research/findings.jsonl no longer claims a span it does not hold; citations.jsonl holds it', () => {
        const columns = (model: string) => models.find((m) => m.name === model)!.scalarFieldNames;
        expect(columns('ResearchFinding')).not.toContain('quotedSpan');
        expect(columns('ResearchCitation')).toContain('quotedSpan');
        const describe = (table: string) => BOOK_TABLE_FILES.find((f) => f.table === table)!.describe;
        expect(describe('researchFindings')).not.toMatch(/quoted span it rests on/);
        expect(describe('researchFindings')).toContain(BOOK_TABLE_FILES.find((f) => f.table === 'researchCitations')!.path);
        expect(describe('researchCitations')).toMatch(/quoted/);
    });
});

/** The model a reader reads from (its parent, for a carried junction): the one delegate its call names. */
function parentModelOf(reader: string): string {
    const entry = Object.entries(CLASSIFIED).find(([, c]) => 'read' in c && c.read.includes(reader));
    if (!entry) throw new Error(`no model is read by ${reader}`);
    return entry[0];
}

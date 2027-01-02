/**
 * Every workspace-scoped table in the live database carries the full RLS
 * set, and the set really isolates.
 *
 *   1. STRUCTURE (tests/helpers/rls-coverage.ts): RLS enabled and forced,
 *      and `workspace_isolation` / `superuser_bypass` EXACTLY as expected —
 *      qual, with_check, permissive, roles and cmd compared to the normalised
 *      expressions in `pg_policies`, not searched for a substring.
 *   2. BEHAVIOUR: for every scoped table, app_user bound to workspace A sees
 *      its own rows, sees none of workspace B's, and cannot insert a row of
 *      B's. A policy the structural check somehow passed would still fail
 *      here.
 *   3. BOOK SCOPE (issue #111): `Book` and every table with a `bookId` also
 *      carry the RESTRICTIVE `book_scope` policy, exactly; and app_user in
 *      workspace A, scoped to A's book, sees that book's rows, while scoped to
 *      another book (or with no scope bound) it sees none of them and cannot
 *      insert one.
 *
 * The denominator is the schema, not a list in this file: every model with a
 * `workspaceId` (plus `Workspace`) must be covered, and every other table
 * must be a declared global model.
 *
 * Both checkers are proved against scratch tables: one with no policy, one
 * with an INVERTED policy (`!=`) and one with a VACUOUS policy
 * (`current_setting(...) IS NOT NULL`). If either checker ever stopped
 * detecting those, this suite fails.
 */
import { randomBytes } from 'node:crypto';
import type { Prisma } from '@prisma/client';
import { prisma } from '@/lib/db';
import { runInWorkspaceContext, runWithoutRls } from '@/lib/db/rls-middleware';
import { GLOBAL_MODELS, workspaceScopedModelNames } from '@/lib/db/rls-tripwire';
import { EVIDENCE_ROOM_PRINTED, isolationColumn, rlsProblems, type TableRlsFacts } from '../helpers/rls-coverage';
import { bookScopedTables, bookScopePredicateSql, type BookScopedTable } from '../helpers/book-scope';
import { seedBible } from '../helpers/bible';
import { seedVectors } from '../helpers/vectors';
import { seedInterview } from '../helpers/interview';
import { seedReconciledRound } from '../helpers/enrichment';
import { seedResearchRun } from '../helpers/research';
import { seedAiCall, seedReservation } from '../helpers/ai-calls';
import { seedStoryMap } from '../helpers/canvas';
import { seedSourceLibrary } from '../helpers/sources';
import { seedFactLayer } from '../helpers/facts';
import { seedContinuity, seedSelection } from '../helpers/continuity';
import { dismissContinuityExplanation, getContinuityPage } from '@/app-layer/usecases/continuity';
import { seedInterrogation } from '../helpers/interrogation';
import { seedDraftAgainstBible, seedManuscript, seedPartStyleSheet, seedProseChecks } from '../helpers/manuscript';
import { seedExports, withTempStorageRoot } from '../helpers/exports';
import { seedMaterials } from '../helpers/materials';
import { seedCollaboration } from '../helpers/collaboration';
import { seedEngineRows } from '../helpers/engine-rows';
import { seedMilestone } from '../helpers/milestones';
import { seedEvidence } from '../helpers/evidence';
import { seedPlan } from '../helpers/recombination-plans';
import { EVIDENCE_TABLES, isEvidenceTable } from '@/lib/game/evidence/room';
import { skipOnboarding } from '@/app-layer/usecases/onboarding';
import { LifecycleEmailRepository } from '@/app-layer/repositories/lifecycle-email.repository';
import { createAccount, createBareUser, givePreA118Slug, neutraliseSlug, workspaceCtx } from '../helpers/workspaces';
import { setBookInterviewDefaults, setWorkspaceInterviewDefaults } from '@/app-layer/usecases/interview-defaults';

const restoreStorageRoot = withTempStorageRoot('ink-rls-');

afterAll(async () => {
    restoreStorageRoot();
    await prisma.$disconnect();
});

async function factsFor(table: string): Promise<TableRlsFacts> {
    const cls = await prisma.$queryRaw<Array<{ relrowsecurity: boolean; relforcerowsecurity: boolean }>>`
        SELECT c.relrowsecurity, c.relforcerowsecurity
        FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
        WHERE n.nspname = 'public' AND c.relname = ${table}`;
    if (cls.length === 0) throw new Error(`table ${table} does not exist`);
    const policies = await prisma.$queryRaw<
        Array<{ policyname: string; permissive: string; roles: string[]; cmd: string; qual: string | null; with_check: string | null }>
    >`
        SELECT policyname, permissive, roles::text[] AS roles, cmd, qual, with_check
        FROM pg_policies WHERE schemaname = 'public' AND tablename = ${table}`;
    return {
        table,
        rlsEnabled: cls[0].relrowsecurity,
        rlsForced: cls[0].relforcerowsecurity,
        policies: policies.map((p) => ({ name: p.policyname, permissive: p.permissive, roles: p.roles, cmd: p.cmd, qual: p.qual, withCheck: p.with_check })),
    };
}

const SENTINEL = 'rls-coverage: rollback';

/** As app_user bound to `self`: what of `other`'s rows in `table` leaks, if anything. */
async function isolationLeaks(table: string, self: string, other: string): Promise<string[]> {
    const col = isolationColumn(table);
    const problems: string[] = [];
    const [{ ownRows, otherRows }] = await prisma.$transaction(async (tx) => {
        await tx.$executeRaw`SET LOCAL ROLE app_user`;
        await tx.$executeRaw`SELECT set_config('app.workspace_id', ${self}, true), set_config('app.book_scope', '*', true)`;
        // 17.1: a table of the evidence room is asked with the room OPEN, so that the workspace's policy is what answers
        // (shut, nobody's rows are seen: `roomLeaks`, below).
        if (isEvidenceTable(table)) await tx.$executeRaw`SELECT set_config('app.evidence_room', 'open', true)`;
        return tx.$queryRawUnsafe<Array<{ ownRows: number; otherRows: number }>>(
            `SELECT (SELECT count(*) FROM "${table}" WHERE "${col}" = $1)::int AS "ownRows",
                    (SELECT count(*) FROM "${table}" WHERE "${col}" = $2)::int AS "otherRows"`,
            self,
            other,
        );
    });
    if (ownRows === 0) problems.push(`${table}: app_user cannot see its own workspace's rows (a vacuous control proves nothing)`);
    if (otherRows !== 0) problems.push(`${table}: app_user bound to one workspace sees ${otherRows} row(s) of another`);

    // A row of `other`, copied as the owner (who sees everything) with a fresh
    // id, then inserted as app_user bound to `self`. Always rolled back.
    // A vector of a QUESTION is refused by its source guard before RLS is
    // asked (the question is invisible to `self`: VECTOR_SOURCE_MISSING), so
    // the probe copies a vector of the fixture source, which has no guard.
    // Unordered, LIMIT 1 picked either, and the test failed now and then.
    // A fact linked to an element is refused by its element trigger (STORY_FACT_ELEMENT_FOREIGN, a BEFORE trigger, so
    // before RLS's WITH CHECK): the probe copies an unlinked one (Phase 4.1's bible facts are always linked).
    const sourceFilter =
        table === 'VectorEmbedding'
            ? ` AND "sourceModel" NOT IN ('Question', 'SourceChunk', 'BibleElement', 'StoryFact', 'Answer')`
            : table === 'StoryFact'
              ? ` AND "subjectElementId" IS NULL AND "objectElementId" IS NULL`
              : '';
    const [source] = await prisma.$queryRawUnsafe<Array<{ row: Record<string, unknown> }>>(
        `SELECT row_to_json(t) AS row FROM "${table}" t WHERE "${col}" = $1${sourceFilter} LIMIT 1`,
        other,
    );
    if (!source) {
        problems.push(`${table}: no row of the other workspace to copy (seed one)`);
        return problems;
    }
    const row = { ...source.row };
    if (col !== 'id' && 'id' in row) row.id = `rls-probe-${randomBytes(6).toString('hex')}`;
    if ('slug' in row) row.slug = `rls-probe-${randomBytes(6).toString('hex')}`;
    // Phase 4.2: a thread's (or a proposal's) element is checked by a BEFORE trigger (STORY_THREAD_SUBJECT_FOREIGN),
    // which fires before RLS's WITH CHECK: the probe copies the row without its element, so RLS is what is asked.
    if ((table === 'StoryThread' || table === 'StoryThreadProposal') && 'subjectElementId' in row) row.subjectElementId = null;
    if (table === 'StoryThreadProposal' && 'dedupeKey' in row) row.dedupeKey = randomBytes(32).toString('hex');
    let outcome: 'inserted' | 'refused-by-rls' | string = 'inserted';
    try {
        await prisma.$transaction(async (tx) => {
            // A stale flag is raised only by a version's save (`stale_flag_guard`, a BEFORE trigger refusing any other
            // insert, before RLS's WITH CHECK): the probe sets the guard aside, as the owner, inside its own rolled-back
            // transaction, so RLS is what is asked. The guard has its own test (continuity-review).
            if (table === 'StaleFlag') await tx.$executeRawUnsafe('ALTER TABLE "StaleFlag" DISABLE TRIGGER stale_flag_guard');
            // Phase 7.1: app_user holds no INSERT on a plan (only the billing usecases write one, outside RLS): the probe
            // grants it inside its own rolled-back transaction, so the policy is what is asked. The missing grant has
            // its own test (billing).
            if (table === 'BillingAccount') await tx.$executeRawUnsafe('GRANT INSERT ON "BillingAccount" TO app_user');
            // collab-1: likewise an alias, which only migration 20261226050000 writes (app_user reads only).
            if (table === 'WorkspaceSlugAlias') await tx.$executeRawUnsafe('GRANT INSERT ON "WorkspaceSlugAlias" TO app_user');
            await tx.$executeRaw`SET LOCAL ROLE app_user`;
            await tx.$executeRaw`SELECT set_config('app.workspace_id', ${self}, true), set_config('app.book_scope', '*', true)`;
            if (isEvidenceTable(table)) await tx.$executeRaw`SELECT set_config('app.evidence_room', 'open', true)`;
            await tx.$executeRawUnsafe(`INSERT INTO "${table}" SELECT * FROM json_populate_record(NULL::"${table}", $1::json)`, JSON.stringify(row));
            throw new Error(SENTINEL);
        });
    } catch (err) {
        const message = err instanceof Error ? err.message : String(err);
        if (message.includes(SENTINEL)) outcome = 'inserted';
        else if (/row-level security/.test(message)) outcome = 'refused-by-rls';
        else outcome = `failed for another reason: ${message.split('\n').slice(-1)[0]}`;
    }
    if (outcome !== 'refused-by-rls') problems.push(`${table}: inserting a row of another workspace was not refused by RLS (${outcome})`);
    return problems;
}

/**
 * 17.1 (D82), the evidence room's own lock: as app_user bound to the workspace that OWNS the rows, with the room at
 * `setting` (null: never set), what of its own rows in `table` is seen, and whether a copy of one of them can be written.
 * With the room shut the answer must be none and no, whoever asks; `open` is the control that the rows are there.
 */
async function roomLeaks(table: string, workspaceId: string, setting: string | null): Promise<string[]> {
    const problems: string[] = [];
    const bind = async (tx: Prisma.TransactionClient): Promise<void> => {
        await tx.$executeRaw`SET LOCAL ROLE app_user`;
        await tx.$executeRaw`SELECT set_config('app.workspace_id', ${workspaceId}, true), set_config('app.book_scope', '*', true)`;
        if (setting !== null) await tx.$executeRaw`SELECT set_config('app.evidence_room', ${setting}, true)`;
    };
    const [{ n }] = await prisma.$transaction(async (tx) => {
        await bind(tx);
        return tx.$queryRawUnsafe<Array<{ n: number }>>(`SELECT count(*)::int AS n FROM "${table}"`);
    });
    const [source] = await prisma.$queryRawUnsafe<Array<{ row: Record<string, unknown> }>>(`SELECT row_to_json(t) AS row FROM "${table}" t WHERE "workspaceId" = $1 LIMIT 1`, workspaceId);
    if (!source) return [`${table}: no row of the workspace to look for (seed one)`];
    if (setting === 'open') {
        if (n === 0) problems.push(`${table}: with the room open, app_user cannot see its own workspace's rows (a vacuous control proves nothing)`);
        return problems;
    }
    if (n !== 0) problems.push(`${table}: with the room ${setting === null ? 'never opened' : `set to "${setting}"`}, app_user sees ${n} row(s)`);
    const row = { ...source.row };
    if ('id' in row) row.id = `rls-probe-${randomBytes(6).toString('hex')}`;
    let outcome = 'inserted';
    try {
        await prisma.$transaction(async (tx) => {
            await bind(tx);
            await tx.$executeRawUnsafe(`INSERT INTO "${table}" SELECT * FROM json_populate_record(NULL::"${table}", $1::json)`, JSON.stringify(row));
            throw new Error(SENTINEL);
        });
    } catch (err) {
        const message = err instanceof Error ? err.message : String(err);
        if (message.includes(SENTINEL)) outcome = 'inserted';
        else if (/row-level security/.test(message)) outcome = 'refused-by-rls';
        else outcome = `failed for another reason: ${message.split('\n').slice(-1)[0]}`;
    }
    if (outcome !== 'refused-by-rls') problems.push(`${table}: with the room shut, writing a row of the workspace's own was not refused by RLS (${outcome})`);
    return problems;
}

/**
 * 17.1 (D82): how many rows of `table` a role OTHER than app_user sees with the room never opened, a role row-level
 * security still binds (not a superuser, NOBYPASSRLS, not the owner): what the purge, run by a role that is not
 * app_user, must see. The suite's own role is a superuser, which no policy binds, so it cannot show this itself. The
 * role, its grant and the read are one transaction, rolled back.
 */
async function seenByAnotherRole(table: string): Promise<number> {
    const role = `evidence_probe_${randomBytes(4).toString('hex')}`;
    let seen = -1;
    try {
        await prisma.$transaction(async (tx) => {
            await tx.$executeRawUnsafe(`CREATE ROLE ${role} NOLOGIN NOSUPERUSER NOBYPASSRLS`);
            await tx.$executeRawUnsafe(`GRANT USAGE ON SCHEMA public TO ${role}`);
            await tx.$executeRawUnsafe(`GRANT SELECT ON "${table}" TO ${role}`);
            await tx.$executeRawUnsafe(`SET LOCAL ROLE ${role}`);
            const [{ n }] = await tx.$queryRawUnsafe<Array<{ n: number }>>(`SELECT count(*)::int AS n FROM "${table}"`);
            seen = n;
            throw new Error(SENTINEL);
        });
    } catch (err) {
        if (!(err instanceof Error && err.message.includes(SENTINEL))) throw err;
    }
    return seen;
}

const scoped = workspaceScopedModelNames();
const bookTables = bookScopedTables();
/** Scratch tables the negative controls register as book-scoped, beside the schema's. */
const probeTables = new Map<string, BookScopedTable>();
const bookTableOf = (table: string): BookScopedTable | null => bookTables.find((t) => t.table === table) ?? probeTables.get(table) ?? null;
const OTHER_BOOK = 'cl0therbook0000000000000';
/** Per workspace: a full member, a collaborator granted no book, and a person who is no member (issue #111). */
const peopleOf = new Map<string, { member: string; collaborator: string; stranger: string }>();

/**
 * Issue #111. SQL for the book a row of a book-scoped table belongs to, read as the owner: a BOOK table's id, a DIRECT
 * table's `bookId` — or, when that is NULL and the table has null guards, the book of the first linked row that has
 * one (a book library's source fact: `bookId` NULL, its book through its source) — and a PARENT table's parent's book.
 */
function bookOfSql(t: BookScopedTable, alias: string, depth = 0): string {
    if (depth > 6) return 'NULL';
    const next = `${alias}_${depth}`;
    const via = (table: string, column: string, i: number): string => {
        const parent = bookTableOf(table);
        if (!parent) throw new Error(`${t.table}: ${table} is not book-scoped`);
        const p = `${next}${i}`;
        return `(SELECT ${bookOfSql(parent, p, depth + 1)} FROM "${parent.table}" ${p} WHERE ${p}."id" = ${alias}."${column}")`;
    };
    if (t.kind === 'BOOK') return `${alias}."id"`;
    if (t.kind === 'PARENT') return via(t.parentTable as string, t.parentColumn as string, 0);
    if (t.nullGuards) return `COALESCE(${alias}."bookId", ${t.nullGuards.map((g, i) => via(g.table, g.column, i)).join(', ')})`;
    return `${alias}."bookId"`;
}

/**
 * The physical row ids of `book`'s rows in `workspaceId` in a book-scoped table, read as the owner (who sees
 * everything), by `bookOfSql`: so a row whose own `bookId` is NULL but whose source (or element) is the book's counts
 * as the book's, and must be hidden from a scope away from it like any other.
 */
async function idsOfBook(t: BookScopedTable, workspaceId: string, book: string): Promise<string[]> {
    // By physical row (`ctid`), not `id`: several tables are keyed on their columns (a grant, a link, a choice).
    const rows = await prisma.$queryRawUnsafe<Array<{ id: string }>>(
        `SELECT t0.ctid::text AS id FROM "${t.table}" t0 WHERE ${bookOfSql(t, 't0')} = $1 AND t0."workspaceId" = $2`,
        book,
        workspaceId,
    );
    return rows.map((r) => r.id);
}

/**
 * As app_user in workspace `self` with `app.book_scope` bound to `scope` (null: not bound at all), how many of `ids`
 * in `table` are visible. Read by id alone, never through a join, so a child table's own policy is what is asked.
 */
async function rowsVisible(table: string, self: string, ids: string[], scope: string | null, userId: string | null = null): Promise<number> {
    // `ids` are physical row ids (`ctid`), read again in a new transaction: nothing updates these rows meanwhile.
    const [{ n }] = await prisma.$transaction(async (tx) => {
        await tx.$executeRaw`SET LOCAL ROLE app_user`;
        await tx.$executeRaw`SELECT set_config('app.workspace_id', ${self}, true)`;
        if (scope !== null) await tx.$executeRaw`SELECT set_config('app.book_scope', ${scope}, true)`;
        if (userId !== null) await tx.$executeRaw`SELECT set_config('app.user_id', ${userId}, true)`;
        return tx.$queryRawUnsafe<Array<{ n: number }>>(`SELECT count(*)::int AS n FROM "${table}" WHERE ctid = ANY ($1::tid[])`, ids);
    });
    return n;
}

/** As app_user in `self`, scoped AWAY from `book`: what of `book`'s rows in the table leaks, if anything. */
async function bookScopeLeaks(t: BookScopedTable, self: string, book: string): Promise<string[]> {
    const table = t.table;
    const problems: string[] = [];
    const ids = await idsOfBook(t, self, book);
    if (ids.length === 0) {
        problems.push(`${table}: no row of the book (seed one)`);
        return problems;
    }
    if ((await rowsVisible(table, self, ids, book)) !== ids.length) problems.push(`${table}: app_user scoped to the book cannot see all its rows (a vacuous control proves nothing)`);
    for (const [label, scope] of [['scoped to another book', OTHER_BOOK], ['scoped to no book', ''], ['with no scope bound', null]] as const) {
        const seen = await rowsVisible(table, self, ids, scope);
        if (seen !== 0) problems.push(`${table}: app_user ${label} sees ${seen} row(s) of the book`);
    }
    // The claim is not taken on trust (the fail-open fix): every book ('*') claimed for a PERSON reaches the book only
    // when that person is a full member; for a collaborator not granted it, or a person who is no member, nothing.
    const people = peopleOf.get(self);
    if (!people) throw new Error('no people seeded for the workspace');
    if ((await rowsVisible(table, self, ids, '*', people.member)) !== ids.length) problems.push(`${table}: '*' for a full member cannot see all the book's rows`);
    for (const [label, user] of [['a collaborator not granted the book', people.collaborator], ['a person who is no member', people.stranger]] as const) {
        const seen = await rowsVisible(table, self, ids, '*', user);
        if (seen !== 0) problems.push(`${table}: '*' claimed for ${label} sees ${seen} row(s) of the book`);
        const listed = await rowsVisible(table, self, ids, book, user);
        if (listed !== 0) problems.push(`${table}: the book claimed by id for ${label} sees ${listed} row(s) of it`);
    }
    // A row of the book, copied as the owner with a fresh id, inserted as app_user scoped away from it. The BEFORE
    // triggers the workspace probe steps around (they fire before RLS's WITH CHECK) are stepped around here too.
    const sourceFilter =
        table === 'VectorEmbedding'
            ? ` AND "sourceModel" NOT IN ('Question', 'SourceChunk', 'BibleElement', 'StoryFact', 'Answer')`
            : table === 'StoryFact'
              ? ` AND "subjectElementId" IS NULL AND "objectElementId" IS NULL`
              : '';
    const [source] = await prisma.$queryRawUnsafe<Array<{ row: Record<string, unknown> }>>(
        `SELECT row_to_json(t) AS row FROM "${table}" t WHERE ctid = ANY ($1::tid[])${sourceFilter} LIMIT 1`,
        ids,
    );
    if (!source) {
        problems.push(`${table}: no row of the book to copy (seed one)`);
        return problems;
    }
    const row = { ...source.row };
    if (t.kind !== 'BOOK' && 'id' in row) row.id = `rls-probe-${randomBytes(6).toString('hex')}`;
    if ('slug' in row) row.slug = `rls-probe-${randomBytes(6).toString('hex')}`;
    if ((table === 'StoryThread' || table === 'StoryThreadProposal') && 'subjectElementId' in row) row.subjectElementId = null;
    if (table === 'StoryThreadProposal' && 'dedupeKey' in row) row.dedupeKey = randomBytes(32).toString('hex');
    let outcome = 'inserted';
    try {
        await prisma.$transaction(async (tx) => {
            if (table === 'StaleFlag') await tx.$executeRawUnsafe('ALTER TABLE "StaleFlag" DISABLE TRIGGER stale_flag_guard');
            await tx.$executeRaw`SET LOCAL ROLE app_user`;
            await tx.$executeRaw`SELECT set_config('app.workspace_id', ${self}, true), set_config('app.book_scope', ${OTHER_BOOK}, true)`;
            await tx.$executeRawUnsafe(`INSERT INTO "${table}" SELECT * FROM json_populate_record(NULL::"${table}", $1::json)`, JSON.stringify(row));
            throw new Error(SENTINEL);
        });
    } catch (err) {
        const message = err instanceof Error ? err.message : String(err);
        if (message.includes(SENTINEL)) outcome = 'inserted';
        else if (/row-level security/.test(message)) outcome = 'refused-by-rls';
        else outcome = `failed for another reason: ${message.split('\n').slice(-1)[0]}`;
    }
    if (outcome !== 'refused-by-rls') problems.push(`${table}: inserting a row of a book out of scope was not refused by RLS (${outcome})`);
    return problems;
}

let a: Awaited<ReturnType<typeof createAccount>>;
let b: Awaited<ReturnType<typeof createAccount>>;
beforeAll(async () => {
    // Each account brings a Workspace, an OWNER membership and audit rows,
    // a seeded bible (a book, elements, fields, a relation and versions), a
    // vector (2.0) and an interview (2.2): a row in every scoped table, for
    // both workspaces.
    a = await createAccount({ workspaceName: 'RLS A' });
    b = await createAccount({ workspaceName: 'RLS B' });
    const aBook = await seedBible(workspaceCtx(a), 'rls-a');
    const bBook = await seedBible(workspaceCtx(b), 'rls-b');
    await seedVectors(workspaceCtx(a), aBook.bookId, 'rls-a');
    await seedVectors(workspaceCtx(b), bBook.bookId, 'rls-b');
    // An interview with a round, its questions and an answer (Phase 2.2).
    const aInterview = await seedInterview(workspaceCtx(a), aBook.bookId, aBook.characterId, 'rls-a');
    const bInterview = await seedInterview(workspaceCtx(b), bBook.bookId, bBook.characterId, 'rls-b');
    // A round reconciled into proposals (Phase 2.5): a run, proposals and their citations.
    for (const [acct, book] of [[a, aBook], [b, bBook]] as const) {
        const seeded = await seedReconciledRound(workspaceCtx(acct), book.bookId, book.characterId);
        if (!seeded.closed.reconcile?.proposed.ADD) throw new Error('the RLS fixture proposed nothing');
    }
    // A research run (Phase 2.6): a brief and its file, a run, findings with citations, proposals and their findings.
    for (const [acct, book] of [[a, aBook], [b, bBook]] as const) {
        const seeded = await seedResearchRun(workspaceCtx(acct), book.bookId, book.characterId);
        if (seeded.result.outcome !== 'OK') throw new Error(`the RLS research fixture ended ${String(seeded.result.outcome)}`);
    }
    // A story map (Phase 3.1): the map, its nodes and edge, and the save's snapshot.
    await seedStoryMap(workspaceCtx(a), aBook, 'rls-a');
    await seedStoryMap(workspaceCtx(b), bBook, 'rls-b');
    // The source library (Phase 4.0): a book source and a series source, chunks, facts, an opt-in and an override.
    await seedSourceLibrary(workspaceCtx(a), aBook.bookId, 'rls-a');
    await seedSourceLibrary(workspaceCtx(b), bBook.bookId, 'rls-b');
    // The fact layer (4.1): bible facts, a provenance row and a proposal (the outbox and embedding tasks come with the versions).
    await seedFactLayer(workspaceCtx(a), aBook.bookId, 'rls-a');
    await seedFactLayer(workspaceCtx(b), bBook.bookId, 'rls-b');
    // Continuity (4.2): a thread by hand and one proposed, a stale flag, a nightly run and its state.
    await seedContinuity(workspaceCtx(a), aBook.bookId, 'rls-a');
    await seedContinuity(workspaceCtx(b), bBook.bookId, 'rls-b');
    // Reasoning roadmap I4: an oversized subject explained (a subject row and a witness pair);
    // I4.H: and that subject's explanation dismissed (a dismissal row).
    for (const [acct, book] of [[a, aBook], [b, bBook]] as const) {
        const { elementId } = await seedSelection(workspaceCtx(acct), book.bookId, 'Selma');
        const explained = (await getContinuityPage(workspaceCtx(acct), book.bookId)).selection.subjects.find((s) => s.elementId === elementId)!;
        await dismissContinuityExplanation(workspaceCtx(acct), book.bookId, { subjectKey: explained.subjectKey, contentKey: explained.contentKey });
    }
    // Book-level interrogation (4.3): a stress test and its weak point, a gap hunt, a compaction.
    await seedInterrogation(workspaceCtx(a), aBook.bookId, aInterview.sessionId, 'rls-a');
    await seedInterrogation(workspaceCtx(b), bBook.bookId, bInterview.sessionId, 'rls-b');
    // The model layer's ledger (2.1): a settled call and a live reservation.
    const aManuscript = await seedManuscript(workspaceCtx(a), aBook.bookId, 'rls-a');
    const bManuscript = await seedManuscript(workspaceCtx(b), bBook.bookId, 'rls-b');
    // The prose checks (5.2): settings, a scene's check and findings, the word baseline, a dismissal.
    await seedProseChecks(workspaceCtx(a), aBook.bookId, aManuscript.chapterId, 'rls-a');
    await seedProseChecks(workspaceCtx(b), bBook.bookId, bManuscript.chapterId, 'rls-b');
    // The owner's prose-check usefulness review (5.H-b): one stored overrule per workspace.
    for (const acct of [a, b]) {
        await runInWorkspaceContext(workspaceCtx(acct), (db) =>
            db.proseUsefulnessReview.create({ data: { workspaceId: acct.workspaceId, sampleKey: 'hound#1:filter-words:1:4', label: 'USEFUL' } }),
        );
    }
    // The operator's verdict on a catalogue reading's occurrence (8.2, D111): one per workspace.
    for (const acct of [a, b]) {
        await runInWorkspaceContext(workspaceCtx(acct), (db) =>
            db.patternCatalogueReview.create({ data: { workspaceId: acct.workspaceId, work: 'commedia', contentHash: `sha256:${'c'.repeat(64)}`, occurrenceKey: 'inf.1:o1', verdict: 'ACCEPT' } }),
        );
    }
    // A part-scoped style sheet's part (the 5.H-b review, the D37 addendum A).
    await seedPartStyleSheet(workspaceCtx(a), aBook.bookId, 'rls-a');
    await seedPartStyleSheet(workspaceCtx(b), bBook.bookId, 'rls-b');
    // The draft held against the bible (5.3): a reading cursor and run, a draft fact, a plant link, a scene card and its version.
    await seedDraftAgainstBible(workspaceCtx(a), aBook.bookId, aManuscript.sceneId, 'rls-a');
    await seedDraftAgainstBible(workspaceCtx(b), bBook.bookId, bManuscript.sceneId, 'rls-b');

    // Issue #111, the fail-open fix: the people a claim is held to — A's OWNER, a collaborator of A granted NO book,
    // and a person who is no member of A — so every table's probe can claim every book for each of them.
    const collaborator = await createBareUser();
    await prisma.workspaceMembership.create({ data: { workspaceId: a.workspaceId, userId: collaborator.id, role: 'READER', collaboratorKind: 'BETA_READER' } });
    const stranger = await createBareUser();
    peopleOf.set(a.workspaceId, { member: a.userId, collaborator: collaborator.id, stranger: stranger.id });

    // Exports (6.2): a cover, a recorded version and a built file each.
    await seedExports(workspaceCtx(a), aBook.bookId, 'rls-a');
    await seedExports(workspaceCtx(b), bBook.bookId, 'rls-b');
    // Materials (6.3): a query letter's answers and version, an agent's variant, the author bio's answers and version.
    await seedMaterials(workspaceCtx(a), aBook.bookId, 'rls-a');
    await seedMaterials(workspaceCtx(b), bBook.bookId, 'rls-b');
    // Collaboration (7.3): an invitation, a collaborator and its book grant, a comment thread and comment, an editor
    // question and a share link each.
    await seedCollaboration(workspaceCtx(a), { bookId: aBook.bookId, elementId: aBook.characterId, sessionId: aInterview.sessionId }, 'rls-a');
    await seedCollaboration(workspaceCtx(b), { bookId: bBook.bookId, elementId: bBook.characterId, sessionId: bInterview.sessionId }, 'rls-b');
    // Engine work (13.2): a tool, a linked folder, a document, a run, its step, its call and the answer to it each.
    await seedEngineRows(workspaceCtx(a), aBook.bookId, 'rls-a');
    await seedEngineRows(workspaceCtx(b), bBook.bookId, 'rls-b');
    // 12.9: a milestone, and the recorded version it names.
    await seedMilestone(workspaceCtx(a), aBook.bookId, 'rls-a');
    await seedMilestone(workspaceCtx(b), bBook.bookId, 'rls-b');
    // A story plan (8.3b) with a pattern laid over it, so every plan table holds a row in each book.
    await seedPlan(workspaceCtx(a), aBook.bookId, 'rls-a');
    await seedPlan(workspaceCtx(b), bBook.bookId, 'rls-b');
    // The evidence room (17.1): a study, its key, what is declared of it, a part, a note, a claim resting on it and a run each.
    await seedEvidence(workspaceCtx(a), 'rls-a');
    await seedEvidence(workspaceCtx(b), 'rls-b');

    await seedAiCall(workspaceCtx(a), aBook.bookId, 'rls-a');
    await seedAiCall(workspaceCtx(b), bBook.bookId, 'rls-b');
    await seedReservation(workspaceCtx(a), `rls-a-${randomBytes(4).toString('hex')}`);
    await seedReservation(workspaceCtx(b), `rls-b-${randomBytes(4).toString('hex')}`);
    // Onboarding and lifecycle email (7.2): a member's onboarding row and one claimed email each.
    for (const [acct, book] of [[a, aBook], [b, bBook]] as const) {
        await skipOnboarding(workspaceCtx(acct));
        // Issue #111: an onboarding row names the book it started (the welcome's); skipping names none, so the fixture
        // names its book as the owner, for the book-scope proof.
        await prisma.onboardingState.updateMany({ where: { workspaceId: acct.workspaceId }, data: { bookId: book.bookId } });
        const claimed = await runInWorkspaceContext(workspaceCtx(acct), (db) =>
            LifecycleEmailRepository.claim(db, { workspaceId: acct.workspaceId, userId: acct.userId, category: 'WEEKLY_PROGRESS', periodKey: 'week:2026-W01' }),
        );
        if (!claimed) throw new Error('the RLS fixture claimed no lifecycle email');
    }
    // Billing (7.1): an account each, written as the billing usecases write it (app_user may not); the month's usage
    // row is written by the interview's metered round above.
    for (const acct of [a, b]) {
        await runWithoutRls({ reason: 'test' }, (db) => db.billingAccount.create({ data: { workspaceId: acct.workspaceId, plan: 'AUTHOR', status: 'ACTIVE' } }));
    }
    // The books an owner chose to keep writable past a plan's book limit (the 7.1 review, #97): one choice each.
    for (const [acct, book] of [[a, aBook], [b, bBook]] as const) {
        await runInWorkspaceContext(workspaceCtx(acct), (db) => db.bookWritableChoice.create({ data: { workspaceId: acct.workspaceId, bookId: book.bookId } }));
    }
    // The interview defaults (2.3): a workspace layer and a book layer each.
    for (const [acct, book] of [[a, aBook], [b, bBook]] as const) {
        await setWorkspaceInterviewDefaults(workspaceCtx(acct), { depth: 2 });
        await setBookInterviewDefaults(workspaceCtx(acct), book.bookId, { detail: 4 });
    }
    // collab-1: an alias each, as the migration left a workspace provisioned before A-118 (a name-derived slug, renamed).
    for (const acct of [a, b]) {
        await givePreA118Slug(acct.workspaceId);
        await neutraliseSlug(acct.workspaceId);
    }
}, 60_000);

it('there is something to cover: zero tables is never complete coverage', () => {
    expect(scoped.length).toBeGreaterThan(0);
    expect(scoped).toEqual(
        expect.arrayContaining([
            'Workspace',
            'WorkspaceMembership',
            'AuditLog',
            'Book',
            'BibleElement',
            'BibleField',
            'BibleRelation',
            'BibleEntryVersion',
            'VectorEmbedding',
            'InterviewSession',
            'InterviewRound',
            'Question',
            'Answer',
            'WorkspaceInterviewDefaults',
            'BookInterviewDefaults',
            'ReconcileRun',
            'EnrichmentProposal',
            'EnrichmentCitation',
            'ResearchBrief',
            'ResearchSource',
            'ResearchRun',
            'ResearchFinding',
            'ResearchCitation',
            'ResearchProposal',
            'ResearchProposalFinding',
            'ResearchEgress',
            'AiCallLog',
            'AiSpendMonth',
            'AiSpendReservation',
            'StoryMap',
            'MapNode',
            'MapEdge',
            'MapSnapshot',
            'SourceLibrary',
            'Source',
            'SourceChunk',
            'StoryFact',
            'BookSeriesSource',
            'StoryFactOverride',
            'StoryFactProvenance',
            'StoryFactProposal',
            'BibleFactExtraction',
            'EmbeddingTask',
            'ContinuityCheck',
            'ContinuityRun',
            'StoryThread',
            'StoryThreadProposal',
            'StaleFlag',
            'StressTest',
            'StressWeakPoint',
            'GapHunt',
            'InterviewCompaction',
            'BillingAccount',
            'UsageMonth',
            'BookWritableChoice',
            'WorkspaceSlugAlias',
        ]),
    );
});

it.each(scoped)('%s has FORCE RLS and exactly the expected workspace_isolation and superuser_bypass policies (and book_scope on a book table)', async (table) => {
    expect(rlsProblems(await factsFor(table), bookTableOf(table))).toEqual([]);
});

it('the book-scoped tables come from the schema, and are scoped tables (zero is never complete)', () => {
    expect(bookTables.filter((t) => t.kind === 'DIRECT').length).toBeGreaterThan(1);
    expect(bookTables.filter((t) => t.kind === 'PARENT').length).toBeGreaterThan(1);
    expect(bookTables.map((t) => t.table)).toEqual(expect.arrayContaining(['Book', 'BibleElement', 'BibleField', 'ManuscriptScene', 'StoryFact', 'SourceChunk', 'VectorEmbedding']));
    expect(bookTables.filter((t) => !scoped.includes(t.table)).map((t) => t.table)).toEqual([]);
});

it("the probe counts a book library's source facts as the book's, though their own bookId is NULL (the 9075133 review)", async () => {
    const [{ n }] = await prisma.$queryRawUnsafe<Array<{ n: number }>>(
        `SELECT count(*)::int AS n FROM "StoryFact" f JOIN "Source" s ON s."id" = f."sourceId" JOIN "SourceLibrary" l ON l."id" = s."libraryId" WHERE f."workspaceId" = $1 AND f."bookId" IS NULL AND l."bookId" IS NOT NULL`,
        a.workspaceId,
    );
    expect(n).toBeGreaterThan(0);
    const storyFact = bookTables.find((t) => t.table === 'StoryFact');
    expect(storyFact?.nullGuards?.map((g) => g.table)).toEqual(['Source']);
});

it.each(bookTables.map((t) => [t.table, t]))("%s: app_user scoped to A's book sees its rows; scoped away from it (or unbound), or claiming every book for a collaborator or a stranger, sees none and cannot insert one", async (_table, t) => {
    const books = await prisma.book.findMany({ where: { workspaceId: a.workspaceId }, select: { id: true } });
    expect(books).toHaveLength(1);
    expect(await bookScopeLeaks(t, a.workspaceId, books[0].id)).toEqual([]);
});

it.each(scoped)("%s: app_user in workspace A sees its own rows, none of B's, and cannot insert one of B's", async (table) => {
    expect(await isolationLeaks(table, a.workspaceId, b.workspaceId)).toEqual([]);
    expect(await isolationLeaks(table, b.workspaceId, a.workspaceId)).toEqual([]);
});

it('the evidence room is the schema\'s tables named Evidence…, every one of them scoped to a workspace and none to a book (17.1, D82)', () => {
    expect(scoped.filter(isEvidenceTable).sort()).toEqual([...EVIDENCE_TABLES].sort());
    expect(bookTables.filter((t) => isEvidenceTable(t.table)).map((t) => t.table)).toEqual([]);
});

it.each([...EVIDENCE_TABLES])('%s: an ordinary workspace transaction sees none of its own rows and can write none; only the room\'s own setting, exactly, opens it', async (table) => {
    expect(await roomLeaks(table, a.workspaceId, 'open')).toEqual([]);
    for (const shut of [null, '', 'OPEN', 'open ', 'true', '*']) expect(await roomLeaks(table, a.workspaceId, shut)).toEqual([]);
    // The policy's second term: a role that is not app_user (the purge's) sees the rows with no room opened.
    expect(await seenByAnotherRole(table)).toBeGreaterThan(0);
});

it('every other table in the schema is a declared global model', async () => {
    const tables = await prisma.$queryRaw<Array<{ tablename: string }>>`
        SELECT tablename FROM pg_tables WHERE schemaname = 'public' AND tablename <> '_prisma_migrations'`;
    const unclassified = tables.map((t) => t.tablename).filter((t) => !scoped.includes(t) && !(t in GLOBAL_MODELS));
    expect(unclassified).toEqual([]);
});

describe('the checkers (negative controls on scratch tables)', () => {
    async function withProbe(fn: (probe: string) => Promise<void>): Promise<void> {
        const probe = `RlsProbe_${randomBytes(4).toString('hex')}`;
        await prisma.$executeRawUnsafe(`CREATE TABLE "${probe}" ("id" TEXT PRIMARY KEY, "workspaceId" TEXT NOT NULL)`);
        try {
            await fn(probe);
        } finally {
            await prisma.$executeRawUnsafe(`DROP TABLE "${probe}"`);
        }
    }

    async function secure(probe: string, isolationPredicate: string): Promise<void> {
        await prisma.$executeRawUnsafe(`ALTER TABLE "${probe}" ENABLE ROW LEVEL SECURITY`);
        await prisma.$executeRawUnsafe(`ALTER TABLE "${probe}" FORCE ROW LEVEL SECURITY`);
        await prisma.$executeRawUnsafe(`CREATE POLICY workspace_isolation ON "${probe}" USING (${isolationPredicate}) WITH CHECK (${isolationPredicate})`);
        await prisma.$executeRawUnsafe(`CREATE POLICY superuser_bypass ON "${probe}" USING (current_setting('role') != 'app_user')`);
        await prisma.$executeRawUnsafe(`INSERT INTO "${probe}" VALUES ('pa', $1), ('pb', $2)`, a.workspaceId, b.workspaceId);
    }

    it('catches a table with no policies', () =>
        withProbe(async (probe) => {
            expect(rlsProblems(await factsFor(probe))).toEqual(
                expect.arrayContaining([
                    `${probe}: row level security is not enabled`,
                    `${probe}: row level security is not FORCED`,
                    `${probe}: no workspace_isolation policy`,
                    `${probe}: no superuser_bypass policy`,
                ]),
            );
        }));

    it('catches a read-only isolation policy and a table that is not forced', () =>
        withProbe(async (probe) => {
            await prisma.$executeRawUnsafe(`ALTER TABLE "${probe}" ENABLE ROW LEVEL SECURITY`);
            await prisma.$executeRawUnsafe(
                `CREATE POLICY workspace_isolation ON "${probe}" FOR SELECT USING ("workspaceId" = current_setting('app.workspace_id', true))`,
            );
            const problems = rlsProblems(await factsFor(probe));
            expect(problems).toContain(`${probe}: row level security is not FORCED`);
            expect(problems).toContain(`${probe}: workspace_isolation is limited to SELECT, expected ALL`);
        }));

    it('a correct scratch policy passes both checkers (the controls below fail for their predicate, not the setup)', () =>
        withProbe(async (probe) => {
            await secure(probe, `"workspaceId" = current_setting('app.workspace_id', true)::text`);
            expect(rlsProblems(await factsFor(probe))).toEqual([]);
            expect(await isolationLeaks(probe, a.workspaceId, b.workspaceId)).toEqual([]);
        }));

    it('catches an INVERTED isolation policy (= written as !=)', () =>
        withProbe(async (probe) => {
            await secure(probe, `"workspaceId" != current_setting('app.workspace_id', true)::text`);
            expect(rlsProblems(await factsFor(probe))).toEqual(
                expect.arrayContaining([expect.stringMatching(/workspace_isolation USING is .*<>/), expect.stringMatching(/workspace_isolation WITH CHECK is .*<>/)]),
            );
            const leaks = await isolationLeaks(probe, a.workspaceId, b.workspaceId);
            expect(leaks).toEqual(
                expect.arrayContaining([
                    `${probe}: app_user cannot see its own workspace's rows (a vacuous control proves nothing)`,
                    `${probe}: app_user bound to one workspace sees 1 row(s) of another`,
                    `${probe}: inserting a row of another workspace was not refused by RLS (inserted)`,
                ]),
            );
        }));

    it("catches a VACUOUS isolation policy (current_setting('app.workspace_id', true) IS NOT NULL)", () =>
        withProbe(async (probe) => {
            await secure(probe, `current_setting('app.workspace_id', true) IS NOT NULL`);
            expect(rlsProblems(await factsFor(probe))).toEqual(
                expect.arrayContaining([expect.stringMatching(/workspace_isolation USING is .*IS NOT NULL/)]),
            );
            const leaks = await isolationLeaks(probe, a.workspaceId, b.workspaceId);
            expect(leaks).toEqual(
                expect.arrayContaining([
                    `${probe}: app_user bound to one workspace sees 1 row(s) of another`,
                    `${probe}: inserting a row of another workspace was not refused by RLS (inserted)`,
                ]),
            );
        }));

    describe('evidence_room (17.1, D82)', () => {
        const isolation = `"workspaceId" = current_setting('app.workspace_id', true)::text`;
        const opened = `current_setting('app.evidence_room', true) = 'open'`;
        const exact = `${opened} OR current_setting('role') != 'app_user'`;

        /** A scratch table whose name puts it in the room, secured as any table is, with `lock` as its second policy (null: none). */
        async function withRoomProbe(lock: string | null, fn: (probe: string) => Promise<void>, as = 'AS RESTRICTIVE'): Promise<void> {
            const probe = `EvidenceProbe_${randomBytes(4).toString('hex')}`;
            await prisma.$executeRawUnsafe(`CREATE TABLE "${probe}" ("id" TEXT PRIMARY KEY, "workspaceId" TEXT NOT NULL)`);
            try {
                await secure(probe, isolation);
                if (lock !== null) await prisma.$executeRawUnsafe(`CREATE POLICY evidence_room ON "${probe}" ${as} USING (${lock}) WITH CHECK (${lock})`);
                await fn(probe);
            } finally {
                await prisma.$executeRawUnsafe(`DROP TABLE "${probe}"`);
            }
        }

        it('the exact policy passes both checkers, and the owner still sees every row', () =>
            withRoomProbe(exact, async (probe) => {
                expect((await factsFor(probe)).policies.find((p) => p.name === 'evidence_room')?.qual).toBe(EVIDENCE_ROOM_PRINTED);
                expect(rlsProblems(await factsFor(probe))).toEqual([]);
                expect(await isolationLeaks(probe, a.workspaceId, b.workspaceId)).toEqual([]);
                expect(await roomLeaks(probe, a.workspaceId, null)).toEqual([]);
                expect(await roomLeaks(probe, a.workspaceId, 'open')).toEqual([]);
                const [{ n }] = await prisma.$queryRawUnsafe<Array<{ n: number }>>(`SELECT count(*)::int AS n FROM "${probe}"`);
                expect(n).toBe(2);
                expect(await seenByAnotherRole(probe)).toBe(2);
            }));

        it('catches a table of the room with no second lock: by its policies, and by what an ordinary transaction then reads and writes', () =>
            withRoomProbe(null, async (probe) => {
                expect(rlsProblems(await factsFor(probe))).toEqual([`${probe}: no evidence_room policy`]);
                expect(await roomLeaks(probe, a.workspaceId, null)).toEqual([
                    `${probe}: with the room never opened, app_user sees 1 row(s)`,
                    `${probe}: with the room shut, writing a row of the workspace's own was not refused by RLS (inserted)`,
                ]);
            }));

        it('catches a PERMISSIVE lock, which is OR\'d in and opens every workspace\'s rows to an open room', () =>
            withRoomProbe(
                exact,
                async (probe) => {
                    expect(rlsProblems(await factsFor(probe))).toContain(`${probe}: evidence_room is PERMISSIVE, expected RESTRICTIVE`);
                    expect(await isolationLeaks(probe, a.workspaceId, b.workspaceId)).toEqual(expect.arrayContaining([`${probe}: app_user bound to one workspace sees 1 row(s) of another`]));
                },
                'AS PERMISSIVE',
            ));

        it('catches a VACUOUS lock, one that reads another setting, and one without the owner\'s term (which hides every row from a purge)', async () => {
            await withRoomProbe(`current_setting('app.evidence_room', true) IS NOT NULL OR current_setting('role') != 'app_user'`, async (probe) => {
                expect(rlsProblems(await factsFor(probe))).toEqual(expect.arrayContaining([expect.stringMatching(/evidence_room USING is .*IS NOT NULL/)]));
                expect(await roomLeaks(probe, a.workspaceId, '')).toEqual(expect.arrayContaining([`${probe}: with the room set to "", app_user sees 1 row(s)`]));
            });
            await withRoomProbe(`current_setting('app.workspace_id', true) IS NOT NULL OR current_setting('role') != 'app_user'`, async (probe) => {
                expect(rlsProblems(await factsFor(probe))).toEqual(expect.arrayContaining([expect.stringMatching(/evidence_room USING is /)]));
                expect(await roomLeaks(probe, a.workspaceId, null)).toEqual(expect.arrayContaining([`${probe}: with the room never opened, app_user sees 1 row(s)`]));
            });
            await withRoomProbe(opened, async (probe) => {
                // Without the owner's term, a role that is not app_user (a purge's) sees no row at all.
                expect(await seenByAnotherRole(probe)).toBe(0);
                expect(rlsProblems(await factsFor(probe))).toEqual(expect.arrayContaining([expect.stringMatching(/evidence_room USING is /), expect.stringMatching(/evidence_room WITH CHECK is /)]));
            });
        });

        it('catches the lock on a table outside the room', () =>
            withProbe(async (probe) => {
                await secure(probe, isolation);
                await prisma.$executeRawUnsafe(`CREATE POLICY evidence_room ON "${probe}" AS RESTRICTIVE USING (${exact}) WITH CHECK (${exact})`);
                expect(rlsProblems(await factsFor(probe))).toEqual([`${probe}: unexpected policy evidence_room`]);
            }));
    });

    async function withBookProbe(fn: (probe: string) => Promise<void>): Promise<void> {
        const probe = `RlsBookProbe_${randomBytes(4).toString('hex')}`;
        await prisma.$executeRawUnsafe(`CREATE TABLE "${probe}" ("id" TEXT PRIMARY KEY, "workspaceId" TEXT NOT NULL, "bookId" TEXT)`);
        try {
            await secure(probe, `"workspaceId" = current_setting('app.workspace_id', true)::text`);
            await prisma.$executeRawUnsafe(`UPDATE "${probe}" SET "bookId" = 'clprobebook000000000000'`);
            await fn(probe);
        } finally {
            await prisma.$executeRawUnsafe(`DROP TABLE "${probe}"`);
        }
    }
    const probeTable = (probe: string): BookScopedTable => ({ model: probe, table: probe, kind: 'DIRECT' });
    const bookPredicate = bookScopePredicateSql({ model: 'Probe', table: 'Probe', kind: 'DIRECT' });
    /** The form #111 first shipped: it took a claimed '*' on trust, whoever the context acted for. */
    const trustingPredicate = `(SELECT current_setting('app.book_scope', true)) = '*' OR "bookId" IS NULL OR "bookId" = ANY ((SELECT string_to_array(current_setting('app.book_scope', true), ','))::text[]) OR current_setting('role') != 'app_user'`;

    it('a correct scratch book_scope passes both checkers (issue #111; the controls below fail for their policy, not the setup)', () =>
        withBookProbe(async (probe) => {
            await prisma.$executeRawUnsafe(`CREATE POLICY book_scope ON "${probe}" AS RESTRICTIVE USING (${bookPredicate}) WITH CHECK (${bookPredicate})`);
            expect(rlsProblems(await factsFor(probe), probeTable(probe))).toEqual([]);
            expect(await bookScopeLeaks(probeTable(probe), a.workspaceId, 'clprobebook000000000000')).toEqual([]);
        }));

    it('catches a book table with no book_scope, and a book_scope on a table that is not one', () =>
        withBookProbe(async (probe) => {
            expect(rlsProblems(await factsFor(probe), probeTable(probe))).toContain(`${probe}: no book_scope policy`);
            expect(await bookScopeLeaks(probeTable(probe), a.workspaceId, 'clprobebook000000000000')).toEqual(
                expect.arrayContaining([`${probe}: app_user scoped to another book sees 1 row(s) of the book`]),
            );
            await prisma.$executeRawUnsafe(`CREATE POLICY book_scope ON "${probe}" AS RESTRICTIVE USING (${bookPredicate}) WITH CHECK (${bookPredicate})`);
            expect(rlsProblems(await factsFor(probe), null)).toContain(`${probe}: unexpected policy book_scope`);
        }));

    it("catches the setting-trusting book_scope: a '*' claimed for a collaborator (or a stranger) reached every book", () =>
        withBookProbe(async (probe) => {
            await prisma.$executeRawUnsafe(`CREATE POLICY book_scope ON "${probe}" AS RESTRICTIVE USING (${trustingPredicate}) WITH CHECK (${trustingPredicate})`);
            expect(rlsProblems(await factsFor(probe), probeTable(probe))).toEqual(expect.arrayContaining([expect.stringMatching(/book_scope USING is /)]));
            expect(await bookScopeLeaks(probeTable(probe), a.workspaceId, 'clprobebook000000000000')).toEqual(
                expect.arrayContaining([
                    `${probe}: '*' claimed for a collaborator not granted the book sees 1 row(s) of the book`,
                    `${probe}: '*' claimed for a person who is no member sees 1 row(s) of the book`,
                ]),
            );
        }));

    it('catches a PERMISSIVE book_scope (OR\'d with the workspace policy, it narrows nothing)', () =>
        withBookProbe(async (probe) => {
            await prisma.$executeRawUnsafe(`CREATE POLICY book_scope ON "${probe}" USING (${bookPredicate}) WITH CHECK (${bookPredicate})`);
            expect(rlsProblems(await factsFor(probe), probeTable(probe))).toContain(`${probe}: book_scope is PERMISSIVE, expected RESTRICTIVE`);
            expect(await bookScopeLeaks(probeTable(probe), a.workspaceId, 'clprobebook000000000000')).toEqual(
                expect.arrayContaining([
                    `${probe}: app_user scoped to another book sees 1 row(s) of the book`,
                    `${probe}: inserting a row of a book out of scope was not refused by RLS (inserted)`,
                ]),
            );
        }));

    it("catches a VACUOUS book_scope (current_setting('app.book_scope', true) IS NOT NULL) and one without the bypass term", () =>
        withBookProbe(async (probe) => {
            const vacuous = `current_setting('app.book_scope', true) IS NOT NULL OR current_setting('role') != 'app_user'`;
            await prisma.$executeRawUnsafe(`CREATE POLICY book_scope ON "${probe}" AS RESTRICTIVE USING (${vacuous}) WITH CHECK (${vacuous})`);
            expect(rlsProblems(await factsFor(probe), probeTable(probe))).toEqual(expect.arrayContaining([expect.stringMatching(/book_scope USING is .*IS NOT NULL/)]));
            expect(await bookScopeLeaks(probeTable(probe), a.workspaceId, 'clprobebook000000000000')).toEqual(
                expect.arrayContaining([`${probe}: app_user scoped to another book sees 1 row(s) of the book`]),
            );
            await prisma.$executeRawUnsafe(`DROP POLICY book_scope ON "${probe}"`);
            const noBypass = `"bookId" IS NULL OR ARRAY["bookId", '*'::text] && (SELECT app_book_scope())`;
            await prisma.$executeRawUnsafe(`CREATE POLICY book_scope ON "${probe}" AS RESTRICTIVE USING (${noBypass}) WITH CHECK (${noBypass})`);
            expect(rlsProblems(await factsFor(probe), probeTable(probe))).toEqual(expect.arrayContaining([expect.stringMatching(/book_scope USING is /)]));
        }));

    it('catches a child table (reached through its parent) with no book_scope of its own, and passes it with one', () =>
        withBookProbe(async (parent) => {
            await prisma.$executeRawUnsafe(`CREATE POLICY book_scope ON "${parent}" AS RESTRICTIVE USING (${bookPredicate}) WITH CHECK (${bookPredicate})`);
            probeTables.set(parent, probeTable(parent));
            const child = `RlsChildProbe_${randomBytes(4).toString('hex')}`;
            await prisma.$executeRawUnsafe(`CREATE TABLE "${child}" ("id" TEXT PRIMARY KEY, "workspaceId" TEXT NOT NULL, "parentId" TEXT)`);
            const entry: BookScopedTable = { model: child, table: child, kind: 'PARENT', parentTable: parent, parentColumn: 'parentId' };
            try {
                await secure(child, `"workspaceId" = current_setting('app.workspace_id', true)::text`);
                await prisma.$executeRawUnsafe(`UPDATE "${child}" SET "parentId" = (CASE WHEN "id" = 'pa' THEN 'pa' ELSE 'pb' END)`);
                expect(rlsProblems(await factsFor(child), entry)).toContain(`${child}: no book_scope policy`);
                expect(await bookScopeLeaks(entry, a.workspaceId, 'clprobebook000000000000')).toEqual(
                    expect.arrayContaining([
                        `${child}: app_user scoped to another book sees 1 row(s) of the book`,
                        `${child}: inserting a row of a book out of scope was not refused by RLS (inserted)`,
                    ]),
                );
                const pred = bookScopePredicateSql(entry);
                await prisma.$executeRawUnsafe(`CREATE POLICY book_scope ON "${child}" AS RESTRICTIVE USING (${pred}) WITH CHECK (${pred})`);
                expect(rlsProblems(await factsFor(child), entry)).toEqual([]);
                expect(await bookScopeLeaks(entry, a.workspaceId, 'clprobebook000000000000')).toEqual([]);
            } finally {
                probeTables.delete(parent);
                await prisma.$executeRawUnsafe(`DROP TABLE "${child}"`);
            }
        }));

    it('catches a widened bypass and an extra permissive policy', () =>
        withProbe(async (probe) => {
            await secure(probe, `"workspaceId" = current_setting('app.workspace_id', true)::text`);
            await prisma.$executeRawUnsafe(`DROP POLICY superuser_bypass ON "${probe}"`);
            await prisma.$executeRawUnsafe(`CREATE POLICY superuser_bypass ON "${probe}" USING (true)`);
            await prisma.$executeRawUnsafe(`CREATE POLICY open_reads ON "${probe}" FOR SELECT USING (true)`);
            const problems = rlsProblems(await factsFor(probe));
            expect(problems).toContain(`${probe}: superuser_bypass USING is true, expected (current_setting('role'::text) <> 'app_user'::text)`);
            expect(problems).toContain(`${probe}: unexpected policy open_reads`);
        }));
});

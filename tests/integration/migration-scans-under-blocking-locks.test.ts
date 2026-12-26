/**
 * A migration of a table that holds author content at scale reads none of its rows while it holds a lock that blocks
 * the previous release (the final review, db-2), against a real PostgreSQL.
 *
 * `prisma migrate deploy` runs before any container of the new release starts, so while it runs the previous release
 * is serving. Every migration file is one transaction, and a lock taken in it is held to its commit: ADD COLUMN, DROP
 * and ADD CONSTRAINT take ACCESS EXCLUSIVE, which blocks every read of the table. A CHECK validated inline, or an UPDATE
 * looking for rows, in such a file scans every row under that lock, and the previous release's reads of the table wait
 * for the whole scan. SourceChunk holds every passage of every source in the deployment: the A-43 migrations added a
 * CHECK over columns they had just added NULL, validated it there, then dropped and validated it again behind an UPDATE
 * that matched nothing. Two full scans, under ACCESS EXCLUSIVE, that could find nothing.
 *
 * So each migration of the table, from the first of those on, is REPLAYED here on a scratch copy of the table (its own
 * schema, a few hundred rows), exactly as written and as `prisma migrate deploy` sends it (the file as one script, in
 * one transaction), and the scans it makes of the table (sequential and index, `pg_stat_xact_user_tables`, read inside
 * its transaction before and after) are counted beside the locks it holds on it at the end (`pg_locks`). A migration
 * holding a lock that blocks a read (ACCESS EXCLUSIVE) or a write (SHARE and above) must have scanned nothing. A
 * constraint is then validated in a file of its own, under SHARE UPDATE EXCLUSIVE, which blocks neither.
 *
 * The population is the repository's: every migration from the replay's first that names the table must be replayed,
 * so a later one joins by being written. The counting itself is proved by a control on another scratch table: an
 * inline-validated CHECK must count one scan under ACCESS EXCLUSIVE, or this suite fails rather than passes on a
 * counter that has stopped counting.
 */
import fs from 'node:fs';
import path from 'node:path';
import { randomBytes } from 'node:crypto';
import { Client } from 'pg';
import { REPO_ROOT, repoFiles, repoRelative } from '../helpers/repo-files';

/** Locks that block the previous release: ACCESS EXCLUSIVE blocks its reads, SHARE and stronger its writes. */
const BLOCKING_LOCKS = new Set(['ShareLock', 'ShareRowExclusiveLock', 'ExclusiveLock', 'AccessExclusiveLock']);

interface Replay {
    /** The table, as the migrations name it (unqualified: the replay's search_path makes it the scratch copy). */
    readonly table: string;
    /** Why a scan of it under a blocking lock matters. */
    readonly why: string;
    /** The migrations replayed, in order: the first is where the replay starts. */
    readonly migrations: readonly string[];
    /** The table as it stood before the first, enough for the replayed migrations to run. */
    readonly before: string;
    /** The constraints the replay ends with, each compared with the live table's and required validated. */
    readonly constraints: readonly string[];
    /** A row the final constraints must refuse (a CHECK the replay never really added would accept it). */
    readonly refused: string;
}

const REPLAYS: readonly Replay[] = [
    {
        table: 'SourceChunk',
        why: 'every passage of every source in the deployment, read by interview retrieval, the Sources page and every running ingestion',
        migrations: [
            '20261223110000_source_chunk_request_share',
            '20261223110100_source_chunk_request_share_version',
            '20261226080000_source_chunk_request_share_validate',
        ],
        before: 'CREATE TABLE "SourceChunk" ("id" text PRIMARY KEY)',
        constraints: ['SourceChunk_request_share_shape'],
        refused: `INSERT INTO "SourceChunk" ("id", "requestBytes", "requestChars", "requestShareVersion") VALUES ('refused', 10, 10, NULL)`,
    },
];

const ROWS = 400;

/** Every migration directory, from git (a migration written and not yet added is one too). */
function migrationDirs(): string[] {
    return repoFiles({ under: 'prisma/migrations', extensions: ['.sql'] })
        .map(repoRelative)
        .filter((f) => /^prisma\/migrations\/[^/]+\/migration\.sql$/.test(f))
        .map((f) => f.split('/')[2])
        .sort();
}

function migrationSql(dir: string): string {
    return fs.readFileSync(path.join(REPO_ROOT, 'prisma', 'migrations', dir, 'migration.sql'), 'utf8');
}

/** The SQL a migration runs, its line comments removed (a comment naming the table alters nothing). */
function statementsOf(sql: string): string {
    return sql.replace(/--[^\n]*/g, '');
}

interface Step {
    readonly migration: string;
    readonly scans: number;
    readonly locks: string[];
}

let client: Client;
const schemas: string[] = [];

beforeAll(async () => {
    client = new Client({ connectionString: process.env.DATABASE_URL });
    await client.connect();
});

afterAll(async () => {
    for (const schema of schemas) await client.query(`DROP SCHEMA IF EXISTS "${schema}" CASCADE`);
    await client.end();
});

/** A scratch schema of its own, the session's search_path (pg_catalog first, implicitly; never public). */
async function scratchSchema(): Promise<string> {
    const schema = `migration_replay_${randomBytes(6).toString('hex')}`;
    schemas.push(schema);
    await client.query(`CREATE SCHEMA "${schema}"`);
    await client.query(`SET search_path TO "${schema}"`);
    return schema;
}

async function tableScans(relation: string): Promise<number> {
    const { rows } = await client.query<{ n: string }>(
        `SELECT COALESCE(seq_scan, 0) + COALESCE(idx_scan, 0) AS n FROM pg_stat_xact_user_tables WHERE relid = $1::regclass`,
        [relation],
    );
    return rows.length === 0 ? 0 : Number(rows[0].n);
}

async function heldLocks(relation: string): Promise<string[]> {
    const { rows } = await client.query<{ mode: string }>(
        `SELECT mode FROM pg_locks WHERE locktype = 'relation' AND relation = $1::regclass AND pid = pg_backend_pid() AND granted ORDER BY mode`,
        [relation],
    );
    return rows.map((r) => r.mode);
}

/**
 * One migration's script, as `prisma migrate deploy` sends it: the whole file in one transaction. Statistics are flushed
 * only between transactions, so the counter read before and after inside it moves by this script's scans alone.
 */
async function replay(relation: string, migration: string, sql: string): Promise<Step> {
    await client.query('BEGIN');
    try {
        const before = await tableScans(relation);
        await client.query(sql);
        const scans = (await tableScans(relation)) - before;
        const locks = await heldLocks(relation);
        await client.query('COMMIT');
        return { migration, scans, locks };
    } catch (err) {
        await client.query('ROLLBACK');
        throw err;
    }
}

function scannedUnderBlockingLock(steps: readonly Step[]): string[] {
    return steps.filter((s) => s.scans > 0 && s.locks.some((l) => BLOCKING_LOCKS.has(l))).map((s) => `${s.migration}: ${s.scans} scan(s) under ${s.locks.join(', ')}`);
}

describe.each(REPLAYS)('the migrations of $table', (r) => {
    it('every migration from the first replayed that names the table is replayed (the population is the repository, not this list)', () => {
        const dirs = migrationDirs();
        expect(dirs).toEqual(expect.arrayContaining([...r.migrations]));
        const naming = dirs.filter((d) => d >= r.migrations[0] && statementsOf(migrationSql(d)).includes(`"${r.table}"`));
        // A new migration of this table fails here until it is replayed below: list it, in order, and see what it scans.
        expect(naming).toEqual([...r.migrations]);
    });

    it(`scans none of its rows under a lock that blocks a read or a write (${r.why}), and ends with every constraint validated`, async () => {
        const schema = await scratchSchema();
        const relation = `"${schema}"."${r.table}"`;
        await client.query(r.before);
        await client.query(`INSERT INTO "${r.table}" ("id") SELECT 'chunk-' || g FROM generate_series(1, ${ROWS}) g`);

        const steps: Step[] = [];
        for (const migration of r.migrations) steps.push(await replay(relation, migration, migrationSql(migration)));

        expect(scannedUnderBlockingLock(steps)).toEqual([]);
        // The replay did take the locks, and did validate somewhere: otherwise "no scan" says nothing.
        expect(steps.some((s) => s.locks.includes('AccessExclusiveLock'))).toBe(true);
        expect(steps.some((s) => s.scans > 0 && !s.locks.some((l) => BLOCKING_LOCKS.has(l)))).toBe(true);

        // What the replay ends with is the live table's, validated in both.
        const { rows } = await client.query<{ name: string; scratch: string | null; live: string | null; scratchValid: boolean | null; liveValid: boolean | null }>(
            `SELECT c.name,
                    pg_get_constraintdef(s.oid) AS scratch, pg_get_constraintdef(l.oid) AS live,
                    s.convalidated AS "scratchValid", l.convalidated AS "liveValid"
               FROM unnest($1::text[]) AS c(name)
               LEFT JOIN pg_constraint s ON s.conname = c.name AND s.conrelid = $2::regclass
               LEFT JOIN pg_constraint l ON l.conname = c.name AND l.conrelid = $3::regclass
              ORDER BY c.name`,
            [r.constraints, relation, `public."${r.table}"`],
        );
        expect(rows).toHaveLength(r.constraints.length);
        for (const row of rows) {
            expect(row.scratch).not.toBeNull();
            expect(row.scratch).toBe(row.live);
            expect({ name: row.name, scratchValid: row.scratchValid, liveValid: row.liveValid }).toEqual({ name: row.name, scratchValid: true, liveValid: true });
        }
        await expect(client.query(r.refused)).rejects.toMatchObject({ code: '23514' });
    });
});

describe('the counting (a control on a scratch table)', () => {
    it('counts an inline-validated CHECK as one scan under ACCESS EXCLUSIVE, and the same CHECK NOT VALID, then VALIDATE, as none under it', async () => {
        const schema = await scratchSchema();
        const relation = `"${schema}"."Control"`;
        await client.query('CREATE TABLE "Control" ("id" text PRIMARY KEY)');
        await client.query(`INSERT INTO "Control" ("id") SELECT 'row-' || g FROM generate_series(1, ${ROWS}) g`);

        const inline = await replay(relation, 'inline', 'ALTER TABLE "Control" ADD COLUMN "a" INTEGER; ALTER TABLE "Control" ADD CONSTRAINT "a_shape" CHECK ("a" IS NULL OR "a" >= 0);');
        expect(inline).toEqual({ migration: 'inline', scans: 1, locks: ['AccessExclusiveLock'] });
        const update = await replay(relation, 'update', 'ALTER TABLE "Control" ADD COLUMN "b" INTEGER; UPDATE "Control" SET "b" = 1 WHERE "a" IS NOT NULL;');
        expect(update.scans).toBe(1);
        expect(scannedUnderBlockingLock([inline, update])).toHaveLength(2);

        const notValid = await replay(relation, 'not-valid', 'ALTER TABLE "Control" ADD COLUMN "c" INTEGER; ALTER TABLE "Control" ADD CONSTRAINT "c_shape" CHECK ("c" IS NULL OR "c" >= 0) NOT VALID;');
        expect(notValid).toEqual({ migration: 'not-valid', scans: 0, locks: ['AccessExclusiveLock'] });
        const validate = await replay(relation, 'validate', 'ALTER TABLE "Control" VALIDATE CONSTRAINT "c_shape";');
        expect(validate).toEqual({ migration: 'validate', scans: 1, locks: ['ShareUpdateExclusiveLock'] });
        expect(scannedUnderBlockingLock([notValid, validate])).toEqual([]);
    });
});

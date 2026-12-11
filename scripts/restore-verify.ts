/**
 * The restore drill's verification (7.4, D47; docs/backup-restore.md, "The automated drill"): run against a database
 * just restored from a production backup, with production's DATA_ENCRYPTION_KEY, it proves the copy is one the product
 * can read. Bundled to dist/restore-verify.mjs (scripts/build-worker.mjs) and run in the app image by
 * deploy/backup/restore-drill.sh, on a scratch network, against a scratch Postgres that is destroyed afterwards.
 *
 * It checks, for every live workspace (at most RESTORE_VERIFY_WORKSPACES_MAX, the newest first; a cut is named):
 *   - its wrapped data key unwraps under DATA_ENCRYPTION_KEY (a backup nobody can read is no backup);
 *   - its audit chain verifies (`verifyAuditChain`: every hash recomputed);
 * and, for the database: every migration the dump's manifest counted is there, and every table holds the row count
 * the manifest recorded in the dump's own snapshot (RESTORE_EXPECTED_COUNTS, a JSON object the drill hands in).
 *
 * It prints counts, ids' count and codes only: no workspace id, no text, no key. Exit 0 when every check passes, 1
 * when one fails, 2 when it cannot run. Zero is never complete: a restore with no workspace, or no table counted,
 * fails.
 */
import { createDatabase } from '../src/lib/db';
import { runWithoutRls } from '../src/lib/db/rls-middleware';
import { verifyAuditChain } from '../src/lib/audit/audit-writer';
import { unwrapDek } from '../src/lib/security/workspace-keys';

/** At most this many workspaces are verified in one drill; the cut is reported, never silent. */
export const RESTORE_VERIFY_WORKSPACES_MAX = 500;

function out(line: string): void {
    process.stdout.write(`${line}\n`);
}

async function main(): Promise<number> {
    const url = process.env.DATABASE_URL;
    const expectedRaw = process.env.RESTORE_EXPECTED_COUNTS;
    if (!url || !expectedRaw || !process.env.DATA_ENCRYPTION_KEY) {
        out('restore-verify: DATABASE_URL, DATA_ENCRYPTION_KEY and RESTORE_EXPECTED_COUNTS are required');
        return 2;
    }
    let expected: { migrations: number; tables: Record<string, number> };
    try {
        expected = JSON.parse(expectedRaw) as typeof expected;
    } catch {
        out('restore-verify: RESTORE_EXPECTED_COUNTS is not JSON');
        return 2;
    }
    const failures: string[] = [];
    const { client } = createDatabase(url, { poolMax: 2 });
    try {
        await runWithoutRls({ reason: 'restore-verification', client }, async (db) => {
            const [{ n }] = await db.$queryRaw<Array<{ n: bigint }>>`SELECT count(*)::bigint AS n FROM "_prisma_migrations" WHERE "finished_at" IS NOT NULL AND "rolled_back_at" IS NULL`;
            if (Number(n) !== expected.migrations || expected.migrations === 0) failures.push(`MIGRATIONS ${Number(n)} restored, ${expected.migrations} expected`);
            const tables = Object.entries(expected.tables);
            if (tables.length === 0) failures.push('NO_TABLES_COUNTED');
            for (const [table, count] of tables) {
                if (!/^[A-Za-z_][A-Za-z0-9_]*$/.test(table)) {
                    failures.push('TABLE_NAME_INVALID');
                    continue;
                }
                const [{ c }] = await db.$queryRawUnsafe<Array<{ c: bigint }>>(`SELECT count(*)::bigint AS c FROM "${table}"`);
                if (Number(c) !== count) failures.push(`ROWS ${table}: ${Number(c)} restored, ${count} in the dump's snapshot`);
            }
            out(`tables compared: ${tables.length}; migrations: ${Number(n)}`);
        });

        const workspaces = await runWithoutRls({ reason: 'restore-verification', client }, (db) =>
            db.$queryRaw<Array<{ id: string; encryptedDek: string | null }>>`
                SELECT "id", "encryptedDek" FROM "Workspace" WHERE "deletedAt" IS NULL ORDER BY "createdAt" DESC LIMIT ${RESTORE_VERIFY_WORKSPACES_MAX + 1}`,
        );
        const cut = workspaces.length > RESTORE_VERIFY_WORKSPACES_MAX;
        const checked = workspaces.slice(0, RESTORE_VERIFY_WORKSPACES_MAX);
        if (checked.length === 0) failures.push('NO_WORKSPACES');
        let keysOk = 0;
        let chainsOk = 0;
        for (const w of checked) {
            try {
                if (!w.encryptedDek) throw new Error('no key');
                unwrapDek(w.encryptedDek);
                keysOk += 1;
            } catch {
                failures.push('WORKSPACE_KEY_DOES_NOT_UNWRAP');
            }
            const chain = await verifyAuditChain(w.id, { client });
            if (chain.valid) chainsOk += 1;
            else failures.push('AUDIT_CHAIN_BROKEN');
        }
        out(`workspaces checked: ${checked.length}${cut ? ` (cut at ${RESTORE_VERIFY_WORKSPACES_MAX}; the rest unchecked)` : ''}; keys unwrapped: ${keysOk}; audit chains verified: ${chainsOk}`);
    } finally {
        await client.$disconnect();
    }
    const distinct = [...new Set(failures)];
    for (const f of distinct) out(`FAIL ${f}`);
    out(distinct.length === 0 ? 'RESTORE VERIFIED' : 'RESTORE NOT VERIFIED');
    return distinct.length === 0 ? 0 : 1;
}

main().then(
    (code) => process.exit(code),
    (err: unknown) => {
        out(`restore-verify: failed (${err instanceof Error ? err.name : 'Error'})`);
        process.exit(2);
    },
);

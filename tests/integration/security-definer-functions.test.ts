/**
 * Every SECURITY DEFINER function in the database is on a named list, and each one keeps the properties that make it
 * safe to run as its owner (the final review, db-3), against a real PostgreSQL migrated by the repository's migrations.
 *
 * Such a function runs as the role that created it, the migrating role, which bypasses row-level security: it is the
 * one way app_user reads past its own policies. What keeps it to what it was written for is in its definition, and a
 * later `CREATE OR REPLACE FUNCTION` that loses any of it passes every test of what the function counts:
 *
 *   its search_path is pinned, exactly `pg_catalog, public, pg_temp` (pg_temp LAST, so no temporary table of the
 *   caller's stands in for an unqualified table its body names);
 *   PUBLIC holds no EXECUTE, app_user does, and its owner bypasses row-level security (else it would count fewer);
 *   it answers only the workspace its transaction is bound to (`app.workspace_id`): named any other, or called with
 *   none bound, it refuses, so no workspace reads another's figure through it.
 *
 * The population is the database's (`pg_proc.prosecdef`, every schema but PostgreSQL's own, extension members
 * excepted), so a new SECURITY DEFINER function fails here until it is listed with why it exists. Every function on
 * the list today takes the workspace's id first and answers for that workspace alone, and each is called here, its
 * other arguments NULL; a function of another shape is a change to this test, made on purpose.
 */
import { randomUUID } from 'node:crypto';
import { prisma } from '@/lib/db';
import { runInWorkspaceContext, runWithoutRls } from '@/lib/db/rls-middleware';
import { createAccount, workspaceCtx } from '../helpers/workspaces';

/** Every SECURITY DEFINER function, and why it runs as its owner. */
const SECURITY_DEFINER_FUNCTIONS: Readonly<Record<string, string>> = {
    export_workspace_in_flight:
        "A-59 (20261223020100): the workspace's exports in flight across every book, which a co-author's own transaction cannot count through the book scope",
    long_jobs_in_flight:
        "A-67 (20261223150000): the workspace's long jobs in flight across every book and kind, which a co-author's own transaction cannot count through the book scope",
};

const PINNED_SEARCH_PATH = ['search_path=pg_catalog, public, pg_temp'];
const BOUND_REFUSAL = /counts only the workspace its transaction is bound to/;

interface DefinerFunction {
    schema: string;
    name: string;
    config: string[] | null;
    publicMay: boolean;
    appUserMay: boolean;
    ownerBypassesRls: boolean;
    argTypes: string[];
}

async function definerFunctions(): Promise<DefinerFunction[]> {
    return prisma.$queryRaw<DefinerFunction[]>`
        SELECT n.nspname AS schema, p.proname AS name, p.proconfig AS config,
               has_function_privilege('public', p.oid, 'EXECUTE') AS "publicMay",
               has_function_privilege('app_user', p.oid, 'EXECUTE') AS "appUserMay",
               COALESCE((SELECT r.rolsuper OR r.rolbypassrls FROM pg_catalog.pg_roles r WHERE r.oid = p.proowner), false) AS "ownerBypassesRls",
               ARRAY(SELECT format_type(a.t, NULL) FROM unnest(p.proargtypes::oid[]) WITH ORDINALITY AS a(t, i) ORDER BY a.i) AS "argTypes"
          FROM pg_catalog.pg_proc p
          JOIN pg_catalog.pg_namespace n ON n.oid = p.pronamespace
         WHERE p.prosecdef
           AND n.nspname NOT IN ('pg_catalog', 'information_schema', 'pg_toast')
           AND NOT EXISTS (SELECT 1 FROM pg_catalog.pg_depend d
                            WHERE d.classid = 'pg_catalog.pg_proc'::regclass AND d.objid = p.oid AND d.deptype = 'e')
         ORDER BY n.nspname, p.proname`;
}

/** A call naming `workspaceId` first and NULL for the rest, each cast to its declared type. */
function callOf(fn: DefinerFunction): string {
    if (!/^[a-z_][a-z0-9_]*$/.test(fn.name)) throw new Error(`unexpected function name ${fn.name}`);
    const rest = fn.argTypes.slice(1).map((t) => `NULL::${t}`);
    return `SELECT public.${fn.name}(${['$1::text', ...rest].join(', ')}) AS "n"`;
}

afterAll(async () => {
    await prisma.$disconnect();
});

describe('the SECURITY DEFINER functions', () => {
    it('are exactly the listed ones (zero is never complete: the list names what exists)', async () => {
        const found = await definerFunctions();
        expect(Object.keys(SECURITY_DEFINER_FUNCTIONS).length).toBeGreaterThan(0);
        expect(found.map((f) => `${f.schema}.${f.name}`)).toEqual(Object.keys(SECURITY_DEFINER_FUNCTIONS).sort().map((n) => `public.${n}`));
    });

    it('each pins its search_path, grants EXECUTE to app_user and not PUBLIC, and is owned by a role that bypasses row-level security', async () => {
        const found = await definerFunctions();
        expect(found.length).toBe(Object.keys(SECURITY_DEFINER_FUNCTIONS).length);
        for (const fn of found) {
            expect({ name: fn.name, config: fn.config, publicMay: fn.publicMay, appUserMay: fn.appUserMay, ownerBypassesRls: fn.ownerBypassesRls }).toEqual({
                name: fn.name,
                config: PINNED_SEARCH_PATH,
                publicMay: false,
                appUserMay: true,
                ownerBypassesRls: true,
            });
            // The workspace's id comes first, as text.
            expect({ name: fn.name, first: fn.argTypes[0] }).toEqual({ name: fn.name, first: 'text' });
        }
    });

    it('each answers its bound workspace, and refuses another workspace and a transaction bound to none', async () => {
        const found = await definerFunctions();
        expect(found.length).toBeGreaterThan(0);
        const mine = workspaceCtx(await createAccount());
        const theirs = workspaceCtx(await createAccount());
        for (const fn of found) {
            const sql = callOf(fn);
            const [answer] = await runInWorkspaceContext(mine, (db) => db.$queryRawUnsafe<Array<{ n: unknown }>>(sql, mine.workspaceId));
            expect({ name: fn.name, answered: answer !== undefined }).toEqual({ name: fn.name, answered: true });
            await expect(runInWorkspaceContext(mine, (db) => db.$queryRawUnsafe(sql, theirs.workspaceId))).rejects.toThrow(BOUND_REFUSAL);
            await expect(runInWorkspaceContext(mine, (db) => db.$queryRawUnsafe(sql, randomUUID()))).rejects.toThrow(BOUND_REFUSAL);
            await expect(runWithoutRls({ reason: 'test' }, (db) => db.$queryRawUnsafe(sql, mine.workspaceId))).rejects.toThrow(BOUND_REFUSAL);
        }
    });
});

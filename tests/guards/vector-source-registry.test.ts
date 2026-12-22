/**
 * THE VECTOR SOURCE REGISTRY (#32 item 3), held by structure.
 *
 * The repository accepts a source model only from `VECTOR_SOURCE_MODELS` (its guarantee 7), so this guard holds what
 * makes a model safe to register:
 *
 *   1. each registered model's table attaches the delete-with-source trigger (its vectors go with the row, whoever
 *      deletes it) and `VectorEmbedding` carries its require-source guard (no vector for a row that is not there),
 *      read by REPLAYING the committed migrations in order: a trigger counts only while it stands after the last
 *      one, so a later `DROP TRIGGER`, a `DROP TABLE` of its table, a rename that moves it away, a `DISABLE TRIGGER`
 *      or a `DROP FUNCTION` of what it runs takes it away again (a trigger statement the replay cannot read is a
 *      failure, never skipped);
 *   2. the registry is exactly the models the product writes: the constants each feature names its vectors by;
 *   3. no product code widens the registry: only a test passes `createVectorRepository` its own `sourceModels`. Product
 *      code is every git-listed script outside the tests, `scripts/` included: the worker, the exporter and the
 *      operator commands are bundled from there into the production image.
 *
 * The live half of item 1 is tests/integration/vector-store.test.ts ("every registered source model is guarded in
 * the database"). A new vector source table joins the registry, and this guard, in the change that attaches its two
 * triggers.
 */
import * as fs from 'node:fs';
import * as path from 'node:path';
import { VECTOR_SOURCE_MODELS } from '@/app-layer/repositories/vector.repository';
import { ANSWER_MODEL, BIBLE_ELEMENT_MODEL, STORY_FACT_MODEL } from '@/lib/facts/vocabulary';
import { SOURCE_CHUNK_MODEL } from '@/lib/sources/vocabulary';
import { REPO_ROOT, repoFiles, repoRelative } from '../helpers/repo-files';

const read = (rel: string) => fs.readFileSync(path.join(REPO_ROOT, rel), 'utf8');

/**
 * One migration's statements, in order, comments removed and whitespace collapsed. A `'…'` string, a `"…"`
 * identifier and a `$tag$ … $tag$` body are kept whole, so a semicolon inside a function body never cuts it into
 * pieces that read as statements of their own.
 */
function sqlStatementsOf(sql: string): string[] {
    const out: string[] = [];
    let current = '';
    const push = () => {
        const s = current.replace(/\s+/g, ' ').trim();
        if (s) out.push(s);
        current = '';
    };
    let i = 0;
    while (i < sql.length) {
        const ch = sql[i];
        if (ch === '-' && sql[i + 1] === '-') {
            const nl = sql.indexOf('\n', i);
            i = nl < 0 ? sql.length : nl;
            current += ' ';
            continue;
        }
        if (ch === '/' && sql[i + 1] === '*') {
            let depth = 1;
            let j = i + 2;
            while (j < sql.length && depth > 0) {
                // Block comments nest in Postgres.
                const step = sql[j] === '/' && sql[j + 1] === '*' ? 1 : sql[j] === '*' && sql[j + 1] === '/' ? -1 : 0;
                depth += step;
                j += step === 0 ? 1 : 2;
            }
            i = j;
            current += ' ';
            continue;
        }
        if (ch === "'" || ch === '"') {
            // A doubled quote is the quote character itself, inside the literal.
            let j = i + 1;
            while (j < sql.length && !(sql[j] === ch && sql[j + 1] !== ch)) j += sql[j] === ch ? 2 : 1;
            current += sql.slice(i, j + 1);
            i = j + 1;
            continue;
        }
        // A dollar quote opens only where an identifier does not continue (`a$b$` is one identifier).
        const tag = ch === '$' && !/[A-Za-z0-9_$]/.test(sql[i - 1] ?? '') ? /^\$(?:[A-Za-z_][A-Za-z0-9_]*)?\$/.exec(sql.slice(i, i + 65))?.[0] : undefined;
        if (tag) {
            const end = sql.indexOf(tag, i + tag.length);
            const stop = end < 0 ? sql.length : end + tag.length;
            current += sql.slice(i, stop);
            i = stop;
            continue;
        }
        if (ch === ';') push();
        else current += ch;
        i++;
    }
    push();
    return out;
}

/** Every committed migration's statements, in migration order (the folders are named by timestamp). */
function migrationStatements(): string[] {
    const files = repoFiles({ under: 'prisma/migrations', extensions: ['.sql'] }).map(repoRelative).sort();
    expect(files.length).toBeGreaterThan(10);
    return files.flatMap((f) => sqlStatementsOf(read(f)));
}

// ─── The replay ──────────────────────────────────────────────────────

const IDENT = String.raw`(?:"(?:[^"]|"")+"|[A-Za-z_][A-Za-z0-9_$]*)`;
const QUALIFIED = String.raw`(?:${IDENT}\.)?(${IDENT})`;
/** Postgres folds an unquoted identifier to lower case; a quoted one is exact. */
const nameOf = (raw: string) => (raw.startsWith('"') ? raw.slice(1, -1).replace(/""/g, '"') : raw.toLowerCase());

const CREATE_TRIGGER = new RegExp(String.raw`^CREATE (?:OR REPLACE )?(?:CONSTRAINT )?TRIGGER (${IDENT}) .*?\bON ${QUALIFIED}(?: |$)`, 'i');
const DROP_TRIGGER = new RegExp(String.raw`^DROP TRIGGER (?:IF EXISTS )?(${IDENT}) ON ${QUALIFIED}(?: |$)`, 'i');
const RENAME_TRIGGER = new RegExp(String.raw`^ALTER TRIGGER (${IDENT}) ON ${QUALIFIED} RENAME TO (${IDENT})$`, 'i');
const DROP_TABLE = /^DROP TABLE (?:IF EXISTS )?(.+?)(?: CASCADE| RESTRICT)?$/i;
const ALTER_TABLE = new RegExp(String.raw`^ALTER TABLE (?:IF EXISTS )?(?:ONLY )?${QUALIFIED}(?: \*)? (.+)$`, 'i');
const RENAME_TABLE = new RegExp(String.raw`^RENAME TO (${IDENT})$`, 'i');
const TOGGLE_TRIGGER = new RegExp(String.raw`\b(ENABLE(?: REPLICA| ALWAYS)?|DISABLE) TRIGGER (${IDENT})`, 'gi');
const DROP_FUNCTION = /^DROP (?:FUNCTION|PROCEDURE|ROUTINE) (?:IF EXISTS )?(.+?)(?: CASCADE| RESTRICT)?$/i;
const EXECUTES = new RegExp(String.raw`\bEXECUTE (?:FUNCTION|PROCEDURE) ${QUALIFIED}\s*\(`, 'i');
/** A trigger this guard is about: one that runs a vector store function. */
const runsVectorFunction = (t: { statement: string }) => /^vector_embedding_/.test(nameOf(EXECUTES.exec(t.statement)?.[1] ?? ''));

interface StandingTrigger {
    name: string;
    table: string;
    /** The CREATE statement, whitespace collapsed. */
    statement: string;
    enabled: boolean;
}

/**
 * The triggers standing after `statements` run in order, and the statements that touch a trigger in a way this
 * replay cannot read (dynamic SQL, a `DO` block): those fail the guard rather than being taken on trust.
 */
function replayTriggers(statements: readonly string[]): { standing: StandingTrigger[]; unreadable: string[] } {
    const triggers = new Map<string, StandingTrigger>();
    const key = (table: string, name: string) => `${table}\u0000${name}`;
    const onTable = (table: string) => [...triggers.values()].filter((t) => t.table === table);
    const unreadable: string[] = [];

    for (const s of statements) {
        let m: RegExpExecArray | null;
        if ((m = CREATE_TRIGGER.exec(s))) {
            const [name, table] = [nameOf(m[1]), nameOf(m[2])];
            triggers.set(key(table, name), { name, table, statement: s, enabled: true });
        } else if ((m = DROP_TRIGGER.exec(s))) {
            triggers.delete(key(nameOf(m[2]), nameOf(m[1])));
        } else if ((m = RENAME_TRIGGER.exec(s))) {
            const [from, table, to] = [nameOf(m[1]), nameOf(m[2]), nameOf(m[3])];
            const t = triggers.get(key(table, from));
            if (t) {
                triggers.delete(key(table, from));
                triggers.set(key(table, to), { ...t, name: to });
            }
        } else if ((m = DROP_TABLE.exec(s))) {
            for (const raw of m[1].split(',')) {
                const table = new RegExp(String.raw`^\s*${QUALIFIED}\s*$`).exec(raw)?.[1];
                if (table === undefined) unreadable.push(s);
                else for (const t of onTable(nameOf(table))) triggers.delete(key(t.table, t.name));
            }
        } else if ((m = ALTER_TABLE.exec(s))) {
            const table = nameOf(m[1]);
            const rename = RENAME_TABLE.exec(m[2]);
            if (rename) {
                const to = nameOf(rename[1]);
                for (const t of onTable(table)) {
                    triggers.delete(key(table, t.name));
                    triggers.set(key(to, t.name), { ...t, table: to });
                }
                continue;
            }
            for (const toggle of m[2].matchAll(TOGGLE_TRIGGER)) {
                // ENABLE REPLICA fires only under session_replication_role = replica: for the product's writes, off.
                const enabled = /^ENABLE(?: ALWAYS)?$/i.test(toggle[1]);
                const which = /^(?:ALL|USER)$/i.test(toggle[2]) ? onTable(table) : [triggers.get(key(table, nameOf(toggle[2])))].filter((t) => t !== undefined);
                for (const t of which) t.enabled = enabled;
            }
        } else if ((m = DROP_FUNCTION.exec(s))) {
            const dropped = new Set([...m[1].matchAll(new RegExp(String.raw`(?:^|,)\s*${QUALIFIED}\s*(?:\([^)]*\))?`, 'g'))].map((f) => nameOf(f[1])));
            for (const t of [...triggers.values()]) {
                const runs = EXECUTES.exec(t.statement)?.[1];
                if (runs !== undefined && dropped.has(nameOf(runs))) triggers.delete(key(t.table, t.name));
            }
        } else if (/\bTRIGGER\b/i.test(s) && !/^(?:CREATE (?:OR REPLACE )?FUNCTION|COMMENT ON TRIGGER)\b/i.test(s) && [...triggers.values()].some((t) => runsVectorFunction(t) && s.includes(t.name))) {
            // A vector trigger changed in dynamic SQL or a DO block: not readable here, so never taken as a no-op.
            unreadable.push(s);
        }
    }
    return { standing: [...triggers.values()].filter((t) => t.enabled), unreadable };
}

/** The model's delete-with-source trigger on its own table, and its require-source guard on the vector table. */
function guardsOf(standing: readonly StandingTrigger[], model: string) {
    return {
        deletes: standing.filter((t) => t.table === model && t.statement.includes(`vector_embedding_delete_with_source('${model}')`)),
        guards: standing.filter(
            (t) => t.table === 'VectorEmbedding' && new RegExp(String.raw`vector_embedding_require(?:_append_only)?_source\('${model}', '${model}'\)`).test(t.statement),
        ),
    };
}

/** A whole-file read naming createVectorRepository with a sourceModels list of its own. */
const WIDENS = /(?<!function )createVectorRepository\([\s\S]{0,200}?\bsourceModels\s*:/;
const SCRIPT_EXTENSIONS = ['.ts', '.tsx', '.mts', '.cts', '.js', '.mjs', '.cjs'] as const;
const isTest = (f: string) => f.startsWith('tests/') || /(?:^|\/)__tests__\//.test(f) || /\.(?:test|spec)\.[cm]?[jt]sx?$/.test(f);

describe('the vector source registry (#32 item 3)', () => {
    const statements = migrationStatements();
    const replayed = replayTriggers(statements);

    it('reads every trigger statement of the migrations', () => {
        expect(replayed.unreadable).toEqual([]);
    });

    it.each(VECTOR_SOURCE_MODELS)('%s: its table deletes its vectors with the row, and the store refuses a vector for a row that is not there', (model) => {
        const { deletes, guards } = guardsOf(replayed.standing, model);
        expect(deletes).not.toHaveLength(0);
        expect(guards).not.toHaveLength(0);
    });

    it('a trigger taken away by a later migration no longer counts, however it goes', () => {
        const standingAfter = (...later: string[]) => replayTriggers([...statements, ...later]);
        const answer = (after: ReturnType<typeof replayTriggers>) => guardsOf(after.standing, 'Answer');
        expect(answer(standingAfter()).guards).toHaveLength(1);

        expect(answer(standingAfter('DROP TRIGGER "VectorEmbedding_answer_guard" ON "VectorEmbedding"')).guards).toEqual([]);
        expect(answer(standingAfter('DROP TRIGGER IF EXISTS "Answer_vector_embedding_delete" ON public."Answer"')).deletes).toEqual([]);
        expect(answer(standingAfter('ALTER TABLE "VectorEmbedding" DISABLE TRIGGER "VectorEmbedding_answer_guard"')).guards).toEqual([]);
        expect(answer(standingAfter('ALTER TABLE "VectorEmbedding" DISABLE TRIGGER ALL')).guards).toEqual([]);
        expect(answer(standingAfter('ALTER TABLE "VectorEmbedding" DISABLE TRIGGER USER', 'ALTER TABLE "VectorEmbedding" ENABLE TRIGGER USER')).guards).toHaveLength(1);
        expect(answer(standingAfter('ALTER TABLE "VectorEmbedding" ENABLE REPLICA TRIGGER "VectorEmbedding_answer_guard"')).guards).toEqual([]);
        expect(answer(standingAfter('DROP FUNCTION vector_embedding_require_append_only_source() CASCADE')).guards).toEqual([]);
        expect(answer(standingAfter('ALTER TRIGGER "VectorEmbedding_answer_guard" ON "VectorEmbedding" RENAME TO "kept_name"')).guards).toHaveLength(1);
        // The table rebuilt (the HNSW index's likely shape): the old table keeps the triggers, the new one has none.
        const rebuilt = standingAfter('ALTER TABLE "VectorEmbedding" RENAME TO "VectorEmbedding_old"', 'CREATE TABLE "VectorEmbedding" ("id" text)', 'DROP TABLE "VectorEmbedding_old"');
        for (const model of VECTOR_SOURCE_MODELS) expect(guardsOf(rebuilt.standing, model).guards).toEqual([]);
        expect(guardsOf(standingAfter('DROP TABLE IF EXISTS "StoryFact", "Answer" CASCADE').standing, 'Answer').deletes).toEqual([]);
        // Dynamic SQL that names a trigger is not read as nothing.
        expect(standingAfter(`DO $$ BEGIN EXECUTE 'DROP TRIGGER "VectorEmbedding_answer_guard" ON "VectorEmbedding"'; END $$`).unreadable).toHaveLength(1);
        // A semicolon inside a function body does not cut it into statements.
        expect(sqlStatementsOf("CREATE FUNCTION f() RETURNS trigger AS $$ BEGIN DROP TRIGGER x ON y; RETURN NEW; END $$; SELECT ';' -- ; \nFROM t")).toEqual([
            'CREATE FUNCTION f() RETURNS trigger AS $$ BEGIN DROP TRIGGER x ON y; RETURN NEW; END $$',
            "SELECT ';' FROM t",
        ]);
    });

    it('is exactly the models the product names its vectors by', () => {
        const question = /export const QUESTION_SOURCE_MODEL = '([A-Za-z]+)';/.exec(read('src/app-layer/usecases/question-embeddings.ts'))?.[1];
        expect(question).toBeDefined();
        expect([...VECTOR_SOURCE_MODELS].sort()).toEqual([question!, SOURCE_CHUNK_MODEL, BIBLE_ELEMENT_MODEL, STORY_FACT_MODEL, ANSWER_MODEL].sort());
    });

    it('no product code widens it: only a test passes createVectorRepository a list of its own', () => {
        const product = repoFiles({ extensions: SCRIPT_EXTENSIONS }).map(repoRelative).filter((f) => !isTest(f));
        // The population is the product's code, the bundled scripts included.
        expect(product).toEqual(expect.arrayContaining(['src/app-layer/usecases/question-embeddings.ts', 'scripts/worker.ts', 'scripts/embeddings-admin.ts']));
        expect(product.filter((f) => f.startsWith('tests/'))).toEqual([]);
        expect(product.filter((f) => WIDENS.test(read(f)))).toEqual([]);
        // The scan can see a widening: the test helper's own does it.
        expect(WIDENS.test(read('tests/helpers/vectors.ts'))).toBe(true);
    });
});

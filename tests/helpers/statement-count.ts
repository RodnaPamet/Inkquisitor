/**
 * Count the statements a read or a write sends to PostgreSQL — and only the ones it sends (issue #150).
 *
 * A counted read goes through `runInWorkspaceContext`, which resolves the workspace's data keys first through the key
 * manager (`src/lib/security/workspace-key-manager.ts`). That manager caches the primary key for the life of the
 * process, but its "no previous key" answer only for `NO_PREVIOUS_TTL_MS` (30 s), so a rotation in another process is
 * seen. A counted call that happens to start just after that expiry re-reads `Workspace.previousEncryptedDek`: one
 * statement more, at most once a workspace every 30 s, whatever the book holds. A load test that holds two counts
 * equal then failed for a reason that is not the page's (one Continuity page run made 37 statements, not 36).
 *
 * So the count leaves out the key manager's reads, recognised by what they read: the workspace's wrapped data keys,
 * which nothing but the key manager selects. Everything else is counted, transaction control included, and the
 * equality stays exact. `keyReads` says how many were left out; `tests/integration/statement-count.test.ts` forces
 * the expiry (and a cold cache) inside a counted read and fails if the count moves, so a key read this filter stops
 * recognising cannot pass unnoticed.
 *
 * Every statement-counting test uses this helper, never its own spy (`tests/guards/statement-counts-use-the-helper`).
 */
import pg from 'pg';

/**
 * The key manager's two reads: `encryptedDek` (a cold cache) and `previousEncryptedDek` (the negative cache's expiry),
 * each a `findUnique` on `Workspace` by id whose select list names one of those columns. Only the select list is
 * asked (the text before the statement's FIRST `FROM`), and only of a statement that reads `Workspace` alone.
 */
const SELECT_FROM_WORKSPACE = /^\s*SELECT\s+((?:(?!\bFROM\b)[^])*?)\s+FROM\s+"public"\."Workspace"\s+WHERE\b/;
const KEY_COLUMN = /"public"\."Workspace"\."(?:encryptedDek|previousEncryptedDek)"/;

function statementText(arg: unknown): string {
    if (typeof arg === 'string') return arg;
    if (arg && typeof arg === 'object' && typeof (arg as { text?: unknown }).text === 'string') return (arg as { text: string }).text;
    return '';
}

/** Whether a statement is the workspace key manager's read of a wrapped data key. */
export function isWorkspaceKeyRead(statement: string): boolean {
    const select = SELECT_FROM_WORKSPACE.exec(statement);
    return select !== null && KEY_COLUMN.test(select[1]);
}

export interface CountedStatements<T> {
    result: T;
    /** Statements `fn` sent, the key manager's reads left out. */
    count: number;
    /** The key manager's reads left out of `count` (a cold cache, or the negative cache's expiry). */
    keyReads: number;
    /** Every statement sent, key reads included (what `count` would have been without the filter). */
    raw: number;
}

/** Statements sent to PostgreSQL while `fn` runs (every pooled client's `query`), the key manager's reads apart. */
export async function countStatements<T>(fn: () => Promise<T>): Promise<CountedStatements<T>> {
    const spy = jest.spyOn(pg.Client.prototype, 'query');
    try {
        const result = await fn();
        const texts = spy.mock.calls.map((call) => statementText(call[0]));
        const keyReads = texts.filter(isWorkspaceKeyRead).length;
        return { result, count: texts.length - keyReads, keyReads, raw: texts.length };
    } finally {
        spy.mockRestore();
    }
}

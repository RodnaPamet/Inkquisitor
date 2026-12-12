/**
 * Which `jwt` callback passes write the re-signed cookie back (issue #12).
 *
 * In the App Router a server read of the session (`auth()` / `getServerSession`) runs the `jwt` callback but never
 * writes the cookie it returns: next-auth hands the React-server form a response whose `setCookie` does nothing. Only
 * NextAuth's own route (`src/app/api/auth/[...nextauth]/route.ts`) writes it. The membership claims matter only in the
 * cookie (the proxy reads them with `getToken`; no server reader takes them from the session), so a stale re-read
 * anywhere else would be thrown away — and, the cookie staying stale, repeated on every request after it.
 *
 * The route runs NextAuth inside `runWritingSessionCookie`; the callback asks `passWritesSessionCookie()` before a
 * re-read that is due only by age. An explicit session update re-reads wherever it happens.
 *
 * Server only (`node:async_hooks`); never imported by the proxy.
 */
import { AsyncLocalStorage } from 'node:async_hooks';

const writesCookie = new AsyncLocalStorage<true>();

/** Run NextAuth's route handler: the `jwt` passes inside it write the cookie back. */
export function runWritingSessionCookie<T>(fn: () => Promise<T>): Promise<T> {
    return writesCookie.run(true, fn);
}

/** True inside `runWritingSessionCookie`. */
export function passWritesSessionCookie(): boolean {
    return writesCookie.getStore() === true;
}

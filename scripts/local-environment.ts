/**
 * The environment `npm run local` gives the web server and the worker (10.3): the local edition, from source, against
 * the compose stack's Postgres and Redis. Pure, so its test holds it to the edition's own start-up rules.
 *
 * What it sets, it sets whatever the shell or `.env.local` says, because the edition allows one answer. What the
 * edition refuses and only a person can have put there (a sign-in provider, a Stripe key, a mail server) it leaves
 * alone: the start-up check names it. The two secrets are the developer's own, in `.env.local`, once: a data key made
 * up at each start would leave every row of the last run unreadable.
 */
import { EDITION_VARIABLE, type EditionEnvRecord } from '../src/lib/edition';
import { DEV_REDIS_URL } from '../src/lib/redis';

export const DEFAULT_LOCAL_PORT = 3000;

/** The port asked for in `PORT`, or null when it is not one. */
export function localPort(e: EditionEnvRecord): number | null {
    const raw = e.PORT?.trim();
    if (!raw) return DEFAULT_LOCAL_PORT;
    const port = Number(raw);
    return /^\d{1,5}$/.test(raw) && port >= 1 && port <= 65535 ? port : null;
}

export function localEnvironment(e: EditionEnvRecord, port: number): Record<string, string | undefined> {
    const address = `http://localhost:${port}`;
    return {
        ...e,
        [EDITION_VARIABLE]: 'local',
        APP_URL: address,
        NEXTAUTH_URL: address,
        TRUSTED_PROXY_HOPS: '0',
        EMAILS: 'off',
        AV_SCAN_MODE: 'disabled',
        REDIS_URL: e.REDIS_URL?.trim() ? e.REDIS_URL : DEV_REDIS_URL,
    };
}

/**
 * THE EDITION, AND WHAT THIS PROCESS MAY OFFER (10.3; D69, D70). One code base runs as two products:
 *
 *   online   the hosted service (the default)
 *   local    the desktop application: one person, their own computer, always on a loopback address
 *
 * This module is the ONE reading of `INKQUISITOR_EDITION` (`tests/guards/edition-single-reading.test.ts`): nothing else
 * names it but the two env modules. Other code asks a CAPABILITY (`capabilities()`), never the edition's name, so what
 * an edition does is one table and not a hundred comparisons.
 *
 * `isTestServer` is the one answer to "may the stub model, the test sign-in, structural pack records and unreleased
 * switches run here?":
 *
 *   online   outside production, or in a production build whose `APP_URL` and `NEXTAUTH_URL` are BOTH loopback
 *            addresses (D13: the end-to-end suite and the DAST run the production build that way)
 *   local    only in its own test lane, `INKQUISITOR_LOCAL_TEST_LANE=1`, which a packaged build can never enter. A
 *            desktop application is always on loopback, so there the address proves nothing, and neither does NODE_ENV
 *
 * Pure, and with no Node-only import: `src/proxy.ts` reads it. Every function takes the environment as a record and
 * defaults to the process's own. A caller that builds a record by hand must carry the three edition variables
 * (`editionVariables`), or the local edition reads as online and all four open again: the records the callers build
 * (`AiEnvRecord`, `PackEnvRecord`, `AuthEnvRecord`, `EmbeddingEnv`) make them REQUIRED members for that reason.
 *
 * NEVER imported for its values by client code: a page gets what it needs through `src/lib/workspace/edition-scope.tsx`.
 */
import { isLoopbackUrl } from '@/lib/http/loopback';

export type EditionEnvRecord = Readonly<Record<string, string | undefined>>;

/** The variable that names the edition, for a module that has to word it (a refusal, a report). */
export const EDITION_VARIABLE = 'INKQUISITOR_EDITION';

/** The variables the edition is read from. Members are required (their values may be undefined): see the header. */
export type EditionVariables = {
    readonly INKQUISITOR_EDITION: string | undefined;
    readonly INKQUISITOR_LOCAL_TEST_LANE: string | undefined;
    readonly INKQUISITOR_PACKAGED: string | undefined;
};

export const EDITION_VARIABLE_NAMES = ['INKQUISITOR_EDITION', 'INKQUISITOR_LOCAL_TEST_LANE', 'INKQUISITOR_PACKAGED'] as const satisfies ReadonlyArray<keyof EditionVariables>;

/** The edition's variables alone, for a caller that builds an environment record by hand. */
export function editionVariables(e: EditionEnvRecord | Partial<EditionVariables> = process.env): EditionVariables {
    return {
        INKQUISITOR_EDITION: e.INKQUISITOR_EDITION,
        INKQUISITOR_LOCAL_TEST_LANE: e.INKQUISITOR_LOCAL_TEST_LANE,
        INKQUISITOR_PACKAGED: e.INKQUISITOR_PACKAGED,
    };
}

/**
 * A WHOLE environment (`process.env`, `src/env.ts`'s `env`, the env file the launch checklist judges) where a function
 * asks for a record that must carry the edition's variables: it carries them because it carries everything. Never for a
 * record built by hand, which spreads `editionVariables` instead. The same object, so it is still read live.
 */
export function wholeEnvironment<T extends EditionEnvRecord | Partial<EditionVariables>>(e: T): T & EditionVariables {
    return e as T & EditionVariables;
}

export const EDITIONS = ['online', 'local'] as const;
export type Edition = (typeof EDITIONS)[number];

/** A value that names no edition. Its message names the variable and the rule, never the value. */
export class UnknownEditionError extends Error {
    constructor() {
        super(`${EDITION_VARIABLE} must be ${EDITIONS.join(' or ')}, or unset (online).`);
        this.name = 'UnknownEditionError';
    }
}

/** The edition, or null when the variable names none. An empty value is unset, as `src/env.ts` reads it. */
function readEdition(e: EditionEnvRecord | EditionVariables): Edition | null {
    const raw = e.INKQUISITOR_EDITION;
    if (raw === undefined || raw === '') return 'online';
    return (EDITIONS as readonly string[]).includes(raw) ? (raw as Edition) : null;
}

/** Whether the variable names an edition: what a caller that must not throw asks before `edition()`. */
export function editionIsReadable(e: EditionEnvRecord): boolean {
    return readEdition(e) !== null;
}

/** Which edition this environment runs. A value that names none throws: start-up refuses it, and nothing guesses. */
export function edition(e: EditionEnvRecord | EditionVariables = process.env): Edition {
    const read = readEdition(e);
    if (read === null) throw new UnknownEditionError();
    return read;
}

/** Whether this environment runs the local edition. For the start-up rules; anything else asks a capability. */
export function isLocalEdition(e: EditionEnvRecord | EditionVariables = process.env): boolean {
    return edition(e) === 'local';
}

/** Whether this is a packaged desktop build. Any value but `0` counts, so a mistyped one never opens the test lane. */
function isPackaged(e: EditionVariables): boolean {
    const raw = e.INKQUISITOR_PACKAGED;
    return raw !== undefined && raw !== '' && raw !== '0';
}

/**
 * WHETHER A SHELL STANDS ROUND THIS PROCESS (14.6): the packaged desktop application, whose own file dialog hands the tool
 * host a file by a one-use handle. Where there is one, a route takes a handle and never a typed path; where there is none
 * (`npm run local`), the typed path is the only road. NO BUILD IS PACKAGED YET (11.5 makes the shell and its preload), so
 * this answers no in everything that runs today. Never true in the online edition, whatever else is set.
 */
export function hasShell(e: EditionEnvRecord | EditionVariables = process.env): boolean {
    const own = editionVariables(e);
    return isLocalEdition(own) && isPackaged(own);
}

/** Whether this process is a test server or a developer's machine, never a real deployment or somebody's desktop app. */
export function isTestServer(e: EditionEnvRecord | (EditionVariables & { readonly NODE_ENV?: string; readonly APP_URL?: string; readonly NEXTAUTH_URL?: string }) = process.env): boolean {
    const own = editionVariables(e);
    if (isLocalEdition(own)) return own.INKQUISITOR_LOCAL_TEST_LANE === '1' && !isPackaged(own);
    if (e.NODE_ENV !== 'production') return true;
    return isLoopbackUrl(e.APP_URL) && isLoopbackUrl(e.NEXTAUTH_URL);
}

/** What `isTestServer` asks for in this edition, for a refusal's wording. */
export function testServerRule(e: EditionEnvRecord | EditionVariables = process.env): string {
    return isLocalEdition(e)
        ? 'in the local edition, only its own test lane, which a packaged build cannot enter (INKQUISITOR_LOCAL_TEST_LANE=1)'
        : 'APP_URL and NEXTAUTH_URL must both be loopback addresses';
}

/** What an edition does. Code asks one of these; a new difference between the editions is a new row, not a comparison. */
export interface EditionCapabilities {
    /** How a person signs in: a provider that vouches for an address, or the computer's one owner (11.3). */
    readonly signIn: 'SOCIAL' | 'LOCAL_OWNER';
    /** Other people: invitations, collaborators, presence, editor questions. */
    readonly collaboration: boolean;
    readonly shareLinks: boolean;
    /** Whether the product sends email at all. */
    readonly email: boolean;
    readonly billing: boolean;
    /** The hosted service's privacy, terms, sub-processor and AI-use pages. */
    readonly publicPages: boolean;
    /** The operator's page. */
    readonly operations: boolean;
    /** Where a count or a lock several processes read lives: Redis, or this process's memory. */
    readonly sharedStore: 'SHARED' | 'PROCESS';
    /** Whether the product is served over https, so that it may tell the browser to insist on it. */
    readonly transportSecurity: boolean;
    /** Where the model provider's key comes from (the keychain: 11.4). */
    readonly modelKeySource: 'ENVIRONMENT' | 'KEYCHAIN';
    /** Whether the public launch's checklist is this edition's. */
    readonly launchGate: boolean;
    /** Whether an editor on the author's own computer is driven (13.2). The hosted service has nobody's project beside it. */
    readonly tools: boolean;
    /** Whether a request must name this server's own host (14.H, H1): a server on the author's own computer, which a page of another site may reach under its own name. */
    readonly ownHostOnly: boolean;
    /** Whether evidence of a studied game is kept here (17.1, D82): on the author's own computer only, where no backup of ours holds it. */
    readonly evidence: boolean;
}

export const EDITION_CAPABILITIES: Readonly<Record<Edition, EditionCapabilities>> = Object.freeze({
    online: Object.freeze({
        signIn: 'SOCIAL',
        collaboration: true,
        shareLinks: true,
        email: true,
        billing: true,
        publicPages: true,
        operations: true,
        sharedStore: 'SHARED',
        transportSecurity: true,
        modelKeySource: 'ENVIRONMENT',
        launchGate: true,
        tools: false,
        evidence: false,
        ownHostOnly: false,
    }),
    local: Object.freeze({
        signIn: 'LOCAL_OWNER',
        collaboration: false,
        shareLinks: false,
        email: false,
        billing: false,
        publicPages: false,
        operations: false,
        sharedStore: 'PROCESS',
        transportSecurity: false,
        modelKeySource: 'KEYCHAIN',
        launchGate: false,
        tools: true,
        evidence: true,
        ownHostOnly: true,
    }),
});

/** What this environment's edition does. */
export function capabilities(e: EditionEnvRecord | EditionVariables = process.env): EditionCapabilities {
    return EDITION_CAPABILITIES[edition(e)];
}

/** What a page may ask in the browser: whether a hosted screen belongs here. Nothing about the server's own set-up. */
export type PageCapabilities = Pick<EditionCapabilities, 'collaboration' | 'shareLinks' | 'email' | 'billing' | 'publicPages' | 'operations'>;

export function pageCapabilities(e: EditionEnvRecord | EditionVariables = process.env): PageCapabilities {
    const { collaboration, shareLinks, email, billing, publicPages, operations } = capabilities(e);
    return { collaboration, shareLinks, email, billing, publicPages, operations };
}

/**
 * `TRUSTED_PROXY_HOPS` when it is unset: one online (Caddy, or Cloudflare's edge), none in the local edition, where no
 * proxy stands in front and any forwarded header was written by whoever sent the request. Never throws (the env schema
 * is built with it): a value that names no edition trusts nothing.
 */
export function defaultTrustedProxyHops(e: EditionEnvRecord = process.env): number {
    return readEdition(e) === 'online' ? 1 : 0;
}

const isSet = (v: string | undefined): boolean => v !== undefined && v !== '';

/**
 * Whether the edition's own three variables can be read and go together. Empty when they do. The rules an edition
 * holds the REST of its environment to are `editionConfigProblems` (`src/lib/startup-checks.ts`), which starts here.
 */
export function editionVariableProblems(e: EditionEnvRecord): string[] {
    const read = readEdition(e);
    if (read === null) return [new UnknownEditionError().message];
    const problems: string[] = [];
    if (read === 'online') {
        for (const name of ['INKQUISITOR_LOCAL_TEST_LANE', 'INKQUISITOR_PACKAGED'] as const) {
            if (isSet(e[name])) problems.push(`${name} belongs to the local edition and this is the online one: unset it (or set ${EDITION_VARIABLE}=local).`);
        }
        return problems;
    }
    for (const name of ['INKQUISITOR_LOCAL_TEST_LANE', 'INKQUISITOR_PACKAGED'] as const) {
        const raw = e[name];
        if (isSet(raw) && raw !== '0' && raw !== '1') problems.push(`${name} must be 0 or 1.`);
    }
    if (e.INKQUISITOR_LOCAL_TEST_LANE === '1' && isPackaged(editionVariables(e))) {
        problems.push('INKQUISITOR_LOCAL_TEST_LANE=1 is refused in a packaged build (INKQUISITOR_PACKAGED): the test lane signs in anyone and runs what has not been evaluated.');
    }
    return problems;
}

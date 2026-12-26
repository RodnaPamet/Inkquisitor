/**
 * The web container's environment as Docker Compose builds it (7.4): the env file, with the compose file's own
 * `environment:` for the web service laid over it (Compose gives `environment:` precedence over `env_file:`).
 *
 * The launch checklist judges its CONFIG gates on THIS, not on the env file alone: in production the env file holds
 * the secrets and the choices, while deploy/docker-compose.prod.yml sets the service addresses, the derived
 * connection URLs (built from POSTGRES_PASSWORD and REDIS_PASSWORD) and the embedding model. A gate that read the env
 * file alone would fail DATABASE_URL, REDIS_URL and the embedding switch however production is configured.
 *
 * Interpolation follows Compose for the forms the compose file uses: `${NAME}`, `${NAME:?message}`, `${NAME?message}`,
 * `${NAME:-default}`, `${NAME-default}` and `$$` (a literal `$`). Any other form is refused by name
 * (`UNSUPPORTED_INTERPOLATION`), never guessed at. A required variable that is unset is reported in `missing` (names
 * only), and the entry that needed it is left out of the overlay: Compose would refuse to start, which the
 * `compose-variables` gate reports.
 *
 * Pure: the script reads the compose file AS COMMITTED at HEAD and hands its text in. Values never leave this module
 * but through the returned record, which the checklist reads as it reads the env file (never printed).
 */
import { parse } from 'yaml';
import type { EnvRecord } from '@/lib/startup-checks';

export const COMPOSE_FILE = 'deploy/docker-compose.prod.yml';
/** The service whose environment the CONFIG gates judge. */
export const COMPOSE_WEB_SERVICE = 'web';

/**
 * Variables deploy/apply.sh sets on the command line, never in the env file. The checklist judges production, so
 * DEPLOY_ENVIRONMENT is `production`; the others name an image tag and paths no gate reads.
 */
export const APPLY_TIME_VARIABLES: Readonly<Record<string, string>> = Object.freeze({
    DEPLOY_ENVIRONMENT: 'production',
    INKQUISITOR_IMAGE_TAG: 'launch-checklist',
    INKQUISITOR_ENV_FILE: 'launch-checklist.env',
    INKQUISITOR_MOUNTS_DIR: 'launch-checklist-mounts',
});

export class ComposeEnvError extends Error {
    constructor(readonly code: 'COMPOSE_UNREADABLE' | 'NO_WEB_SERVICE' | 'UNSUPPORTED_INTERPOLATION' | 'ENVIRONMENT_NOT_A_MAP', readonly detail?: string) {
        super(detail ? `${code}: ${detail}` : code);
        this.name = 'ComposeEnvError';
    }
}

type Vars = Readonly<Record<string, string | undefined>>;

const NAME = '[A-Za-z_][A-Za-z0-9_]*';
const TOKEN = new RegExp(`\\$\\$|\\$\\{(${NAME})(?:(:?[?-])([^}]*))?\\}|\\$(${NAME})|\\$\\{[^}]*\\}?|\\$`, 'g');

/** Interpolate one string as Compose does; `missing` collects the required variables that were unset. */
export function interpolate(text: string, vars: Vars, missing: Set<string>): string | null {
    let failed = false;
    const out = text.replace(TOKEN, (m, braced: string | undefined, op: string | undefined, arg: string | undefined, bare: string | undefined) => {
        if (m === '$$') return '$';
        const name = braced ?? bare;
        if (!name) throw new ComposeEnvError('UNSUPPORTED_INTERPOLATION', m.slice(0, 40));
        const raw = vars[name];
        const unset = raw === undefined;
        const empty = unset || raw === '';
        switch (op) {
            case undefined:
                return raw ?? '';
            case ':?':
            case '?':
                if (op === ':?' ? empty : unset) {
                    missing.add(name);
                    failed = true;
                    return '';
                }
                return raw ?? '';
            case ':-':
                return empty ? (arg ?? '') : (raw ?? '');
            case '-':
                return unset ? (arg ?? '') : (raw ?? '');
            default:
                throw new ComposeEnvError('UNSUPPORTED_INTERPOLATION', name);
        }
    });
    return failed ? null : out;
}

function scalarString(v: unknown): string | null {
    if (v === null || v === undefined) return null;
    if (typeof v === 'string') return v;
    if (typeof v === 'number' || typeof v === 'boolean') return String(v);
    return null;
}

/**
 * The web service's `environment:` from the compose text, interpolated from `vars` (the env file and
 * APPLY_TIME_VARIABLES). `missing` names every required variable that was unset anywhere the file interpolates
 * (not only in the environment), because Compose refuses the whole file for one.
 */
export function composeServiceEnvironment(composeText: string, vars: Vars, service = COMPOSE_WEB_SERVICE): { environment: Record<string, string>; missing: string[] } {
    let doc: unknown;
    try {
        doc = parse(composeText, { merge: true, maxAliasCount: 100 });
    } catch (err) {
        throw new ComposeEnvError('COMPOSE_UNREADABLE', err instanceof Error ? err.name : 'Error');
    }
    const missing = new Set<string>();
    // Every string in the file is interpolated, as Compose does, so a required variable anywhere is found.
    const walk = (v: unknown): void => {
        if (typeof v === 'string') interpolate(v, vars, missing);
        else if (Array.isArray(v)) v.forEach(walk);
        else if (v && typeof v === 'object') Object.values(v).forEach(walk);
    };
    walk(doc);
    const services = (doc as { services?: Record<string, unknown> } | null)?.services;
    const svc = services?.[service] as { environment?: unknown } | undefined;
    if (!svc) throw new ComposeEnvError('NO_WEB_SERVICE', service);
    const env = svc.environment ?? {};
    if (typeof env !== 'object' || Array.isArray(env) || env === null) throw new ComposeEnvError('ENVIRONMENT_NOT_A_MAP', service);
    const environment: Record<string, string> = {};
    for (const [k, v] of Object.entries(env as Record<string, unknown>)) {
        const s = scalarString(v);
        if (s === null) continue;
        const value = interpolate(s, vars, new Set());
        if (value !== null) environment[k] = value;
    }
    return { environment, missing: [...missing].sort() };
}

/** The env file as the web container sees it, and the required variables the env file leaves unset. */
export function containerEnvironment(envFile: EnvRecord, composeText: string): { env: EnvRecord; missing: string[] } {
    const vars = { ...envFile, ...APPLY_TIME_VARIABLES };
    const { environment, missing } = composeServiceEnvironment(composeText, vars);
    return { env: { ...envFile, ...environment }, missing };
}

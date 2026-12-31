/**
 * The one reading of the edition (10.3; D69, D70): which edition an environment names, whether it is a test server, and
 * what the edition does. A desktop application is always on loopback, so in the local edition neither the address nor
 * NODE_ENV proves a test server; only its own test lane does, which a packaged build cannot enter.
 */
import {
    capabilities,
    defaultTrustedProxyHops,
    edition,
    EDITION_CAPABILITIES,
    editionVariables,
    EDITIONS,
    hasShell,
    isLocalEdition,
    isTestServer,
    pageCapabilities,
    UnknownEditionError,
    type EditionEnvRecord,
} from '@/lib/edition';
import { serverEnvRefusals, serverEnvSchema } from '@/env-schema';
import { trustedProxyHops } from '@/lib/http/client-ip';

const LOOPBACK = { APP_URL: 'http://localhost:4100', NEXTAUTH_URL: 'http://127.0.0.1:4100' };
const HOST = { APP_URL: 'https://app.example', NEXTAUTH_URL: 'https://app.example' };

describe('edition()', () => {
    it('is online when unset, empty or online, and local for local', () => {
        for (const v of [undefined, '', 'online']) expect(edition({ INKQUISITOR_EDITION: v })).toBe('online');
        expect(edition({ INKQUISITOR_EDITION: 'local' })).toBe('local');
        expect(isLocalEdition({ INKQUISITOR_EDITION: 'local' })).toBe(true);
        expect(isLocalEdition({})).toBe(false);
    });

    it.each(['Local', 'local ', 'LOCAL', 'desktop', 'offline', '0', '1', 'true'])('refuses %j rather than guess, and never repeats it', (value) => {
        const e = { INKQUISITOR_EDITION: value };
        for (const ask of [() => edition(e), () => isLocalEdition(e), () => capabilities(e), () => isTestServer({ ...e, NODE_ENV: 'development' })]) {
            expect(ask).toThrow(UnknownEditionError);
        }
        expect(new UnknownEditionError().message).toBe('INKQUISITOR_EDITION must be online or local, or unset (online).');
    });

    it('reads the process’s own environment by default', () => {
        const before = process.env.INKQUISITOR_EDITION;
        try {
            process.env.INKQUISITOR_EDITION = 'local';
            expect(edition()).toBe('local');
            delete process.env.INKQUISITOR_EDITION;
            expect(edition()).toBe('online');
        } finally {
            if (before === undefined) delete process.env.INKQUISITOR_EDITION;
            else process.env.INKQUISITOR_EDITION = before;
        }
    });
});

describe('isTestServer()', () => {
    it('online: outside production, or a production build with both addresses loopback (today’s rule)', () => {
        for (const NODE_ENV of ['development', 'test', undefined]) for (const urls of [LOOPBACK, HOST, {}]) expect(isTestServer({ NODE_ENV, ...urls })).toBe(true);
        expect(isTestServer({ NODE_ENV: 'production', ...LOOPBACK })).toBe(true);
        for (const urls of [HOST, {}, { APP_URL: LOOPBACK.APP_URL }, { NEXTAUTH_URL: LOOPBACK.NEXTAUTH_URL }, { ...LOOPBACK, APP_URL: HOST.APP_URL }]) {
            expect(isTestServer({ NODE_ENV: 'production', ...urls })).toBe(false);
        }
    });

    it('local: only its test lane, whatever NODE_ENV and the addresses say', () => {
        for (const NODE_ENV of ['production', 'development', 'test', undefined]) {
            for (const urls of [LOOPBACK, HOST, {}]) {
                const e: EditionEnvRecord = { INKQUISITOR_EDITION: 'local', NODE_ENV, ...urls };
                expect(isTestServer(e)).toBe(false);
                expect(isTestServer({ ...e, INKQUISITOR_LOCAL_TEST_LANE: '0' })).toBe(false);
                expect(isTestServer({ ...e, INKQUISITOR_LOCAL_TEST_LANE: 'true' })).toBe(false);
                expect(isTestServer({ ...e, INKQUISITOR_LOCAL_TEST_LANE: '1' })).toBe(true);
                expect(isTestServer({ ...e, INKQUISITOR_LOCAL_TEST_LANE: '1', INKQUISITOR_PACKAGED: '0' })).toBe(true);
                // packaged, or a value nobody meant: closed
                for (const packaged of ['1', 'true', 'yes']) expect(isTestServer({ ...e, INKQUISITOR_LOCAL_TEST_LANE: '1', INKQUISITOR_PACKAGED: packaged })).toBe(false);
            }
        }
    });
});

describe('hasShell()', () => {
    it('is a packaged local application and nothing else: no server that runs today has one', () => {
        const local = { INKQUISITOR_EDITION: 'local' };
        expect(hasShell({ ...local, INKQUISITOR_PACKAGED: '1' })).toBe(true);
        expect(hasShell(local)).toBe(false);
        expect(hasShell({ ...local, INKQUISITOR_LOCAL_TEST_LANE: '1' })).toBe(false);
        expect(hasShell({ ...local, INKQUISITOR_PACKAGED: '0' })).toBe(false);
        expect(hasShell({})).toBe(false);
        expect(hasShell({ INKQUISITOR_EDITION: 'online' })).toBe(false);
        // The hosted service has none, whatever else is said.
        expect(hasShell({ INKQUISITOR_EDITION: 'online', INKQUISITOR_PACKAGED: '1' })).toBe(false);
    });
});

describe('capabilities()', () => {
    it('is one table with a row an edition, each row answering every question', () => {
        expect(Object.keys(EDITION_CAPABILITIES).sort()).toEqual([...EDITIONS].sort());
        expect(Object.keys(EDITION_CAPABILITIES.local).sort()).toEqual(Object.keys(EDITION_CAPABILITIES.online).sort());
        expect(capabilities({})).toBe(EDITION_CAPABILITIES.online);
        expect(capabilities({ INKQUISITOR_EDITION: 'local' })).toBe(EDITION_CAPABILITIES.local);
    });

    it('the online row is what the hosted service does today; the local one reaches nobody and nothing outside this computer', () => {
        expect(EDITION_CAPABILITIES.online).toEqual({
            signIn: 'SOCIAL', collaboration: true, shareLinks: true, email: true, billing: true, publicPages: true, operations: true,
            sharedStore: 'SHARED', transportSecurity: true, modelKeySource: 'ENVIRONMENT', launchGate: true, tools: false, evidence: false, ownHostOnly: false,
        });
        expect(EDITION_CAPABILITIES.local).toEqual({
            signIn: 'LOCAL_OWNER', collaboration: false, shareLinks: false, email: false, billing: false, publicPages: false, operations: false,
            sharedStore: 'PROCESS', transportSecurity: false, modelKeySource: 'KEYCHAIN', launchGate: false, tools: true, evidence: true, ownHostOnly: true,
        });
    });

    it('hands a page the hosted screens alone, nothing of the server’s set-up', () => {
        expect(pageCapabilities({ INKQUISITOR_EDITION: 'local' })).toEqual({ collaboration: false, shareLinks: false, email: false, billing: false, publicPages: false, operations: false });
        expect(Object.values(pageCapabilities({}))).toEqual([true, true, true, true, true, true]);
    });
});

it('editionVariables carries the three variables and nothing else', () => {
    expect(editionVariables({ INKQUISITOR_EDITION: 'local', INKQUISITOR_PACKAGED: '1', NODE_ENV: 'production', AUTH_SECRET: 'x' })).toEqual({
        INKQUISITOR_EDITION: 'local',
        INKQUISITOR_LOCAL_TEST_LANE: undefined,
        INKQUISITOR_PACKAGED: '1',
    });
    expect(Object.keys(editionVariables({})).sort()).toEqual(['INKQUISITOR_EDITION', 'INKQUISITOR_LOCAL_TEST_LANE', 'INKQUISITOR_PACKAGED']);
});

describe('TRUSTED_PROXY_HOPS, unset', () => {
    afterEach(() => {
        delete process.env.INKQUISITOR_EDITION;
        delete process.env.TRUSTED_PROXY_HOPS;
    });

    it('is one hop online and none in the local edition, in the schema and where the address is read', () => {
        expect(serverEnvSchema({}).TRUSTED_PROXY_HOPS.parse(undefined)).toBe(1);
        expect(serverEnvSchema({ INKQUISITOR_EDITION: 'local' }).TRUSTED_PROXY_HOPS.parse(undefined)).toBe(0);
        // a value that names no edition is refused elsewhere; until then it trusts nobody
        expect(defaultTrustedProxyHops({ INKQUISITOR_EDITION: 'nonsense' })).toBe(0);
        expect(trustedProxyHops()).toBe(1);
        process.env.INKQUISITOR_EDITION = 'local';
        expect(trustedProxyHops()).toBe(0);
        process.env.TRUSTED_PROXY_HOPS = '2';
        expect(trustedProxyHops()).toBe(2);
    });
});

it('the env schema refuses a value none of the three takes, by name', () => {
    expect(serverEnvRefusals({ INKQUISITOR_EDITION: 'desktop' })).toContain('INKQUISITOR_EDITION');
    expect(serverEnvRefusals({ INKQUISITOR_LOCAL_TEST_LANE: 'yes' })).toContain('INKQUISITOR_LOCAL_TEST_LANE');
    expect(serverEnvRefusals({ INKQUISITOR_PACKAGED: 'yes' })).toContain('INKQUISITOR_PACKAGED');
    const fine = serverEnvRefusals({ INKQUISITOR_EDITION: 'local', INKQUISITOR_LOCAL_TEST_LANE: '1', INKQUISITOR_PACKAGED: '0' });
    expect(fine.filter((n) => n.startsWith('INKQUISITOR_'))).toEqual([]);
});

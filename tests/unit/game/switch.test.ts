/**
 * THE `GAME` SWITCH AND THE TEST SERVER RULE (12.1, D74): on by default where an unreleased thing may run (outside
 * production, or a production build whose two URLs are both loopback), off and refused at start-up everywhere else
 * while games are not released.
 */
import { isTestServer } from '@/lib/edition';
import { gameConfigProblems, gameSwitchOn } from '@/lib/game/switch';
import { enforceProductionConfig, productionConfigProblems } from '@/lib/startup-checks';

const LOCAL = { NODE_ENV: 'production', APP_URL: 'http://localhost:3100', NEXTAUTH_URL: 'http://127.0.0.1:3100' };
const HOST = { NODE_ENV: 'production', APP_URL: 'https://app.example.test', NEXTAUTH_URL: 'https://app.example.test' };

describe('isTestServer', () => {
    it.each([
        ['development', { NODE_ENV: 'development' }, true],
        ['the test run', { NODE_ENV: 'test' }, true],
        ['a production build on loopback', LOCAL, true],
        ['a real host', HOST, false],
        ['one loopback URL of the two', { ...LOCAL, APP_URL: HOST.APP_URL }, false],
        ['the other one', { ...LOCAL, NEXTAUTH_URL: HOST.NEXTAUTH_URL }, false],
        ['a production build that names no URL', { NODE_ENV: 'production' }, false],
        ['a host that only begins like loopback', { ...LOCAL, APP_URL: 'http://localhost.example.test' }, false],
    ])('%s', (_what, e, answer) => {
        expect(isTestServer(e)).toBe(answer);
    });
});

describe('gameSwitchOn', () => {
    it('is on by default on a test server, and off there only when it says so', () => {
        for (const e of [{ NODE_ENV: 'test' }, LOCAL]) {
            expect([undefined, '', 'on', 'off', ' off '].map((v) => gameSwitchOn(v, e, false))).toEqual([true, true, true, false, false]);
        }
    });

    it('is off everywhere else, whatever it holds, while games are not released', () => {
        expect([undefined, '', 'on', 'off'].map((v) => gameSwitchOn(v, HOST, false))).toEqual([false, false, false, false]);
    });

    it('once released it is on where it is set on, and still off by default', () => {
        expect([undefined, 'off', 'on'].map((v) => gameSwitchOn(v, HOST, true))).toEqual([false, false, true]);
    });
});

describe('production refuses to start with GAME=on while games are not released', () => {
    const named = (over: Record<string, string | undefined>) => productionConfigProblems({ ...HOST, ...over }).filter((p) => p.includes('GAME'));

    it('by name, on a real host only', () => {
        expect(named({ GAME: 'on' })).toEqual([expect.stringMatching(/^GAME=on turns on game projects, which are not released/)]);
        expect(named({ GAME: 'off' })).toEqual([]);
        expect(named({})).toEqual([]);
        expect(productionConfigProblems({ ...LOCAL, GAME: 'on' }).filter((p) => p.includes('GAME'))).toEqual([]);
        expect(gameConfigProblems({ ...HOST, GAME: 'on' }, true)).toEqual([]);
    });

    it('and exits rather than serve', () => {
        const lines: string[] = [];
        const exit = jest.fn();
        enforceProductionConfig({ ...HOST, GAME: 'on' }, (l) => lines.push(l), exit);
        expect(exit).toHaveBeenCalledWith(1);
        expect(lines.filter((l) => l.startsWith('[startup] FATAL: GAME=on '))).toHaveLength(1);
    });
});

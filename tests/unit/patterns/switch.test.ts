/**
 * THE `PATTERNS` SWITCH (8.2, D65): on by default on a test server (`isTestServer`: outside production, or a
 * production build whose two URLs are both loopback, in the online edition), off and refused at start-up everywhere
 * else while the pattern feature is not released. Off, nothing of it is offered.
 */
import { patternsConfigProblems, patternsSwitchOn } from '@/lib/patterns/switch';
import { enforceProductionConfig, productionConfigProblems } from '@/lib/startup-checks';

const LOCAL = { NODE_ENV: 'production', APP_URL: 'http://localhost:3100', NEXTAUTH_URL: 'http://127.0.0.1:3100' };
const HOST = { NODE_ENV: 'production', APP_URL: 'https://app.example.test', NEXTAUTH_URL: 'https://app.example.test' };
/** A packaged desktop build: always on loopback, never a test server (D70), so no exemption. */
const DESKTOP = { ...LOCAL, INKQUISITOR_EDITION: 'local', INKQUISITOR_PACKAGED: '1' };

describe('patternsSwitchOn', () => {
    it('is on by default on a test server, and off there only when it says so', () => {
        for (const e of [{ NODE_ENV: 'test' }, { NODE_ENV: 'development' }, LOCAL]) {
            expect([undefined, '', 'on', 'off', ' off '].map((v) => patternsSwitchOn(v, e, false))).toEqual([true, true, true, false, false]);
        }
    });

    it('is off everywhere else, whatever it holds, while patterns are not released', () => {
        for (const e of [HOST, DESKTOP]) expect([undefined, '', 'on', 'off'].map((v) => patternsSwitchOn(v, e, false))).toEqual([false, false, false, false]);
    });

    it('once released it is on where it is set on, and still off by default', () => {
        expect([undefined, 'off', 'on'].map((v) => patternsSwitchOn(v, HOST, true))).toEqual([false, false, true]);
    });
});

describe('production refuses to start with PATTERNS=on while patterns are not released', () => {
    const named = (over: Record<string, string | undefined>) => productionConfigProblems({ ...HOST, ...over }).filter((p) => p.includes('PATTERNS'));

    it('by name, on a real host only', () => {
        expect(named({ PATTERNS: 'on' })).toEqual([expect.stringMatching(/^PATTERNS=on turns on the story-pattern pages, which are not released/)]);
        expect(named({ PATTERNS: 'off' })).toEqual([]);
        expect(named({})).toEqual([]);
        expect(productionConfigProblems({ ...LOCAL, PATTERNS: 'on' }).filter((p) => p.includes('PATTERNS'))).toEqual([]);
        expect(patternsConfigProblems({ ...HOST, PATTERNS: 'on' }, true)).toEqual([]);
    });

    it('and exits rather than serve', () => {
        const lines: string[] = [];
        const exit = jest.fn();
        enforceProductionConfig({ ...HOST, PATTERNS: 'on' }, (l) => lines.push(l), exit);
        expect(exit).toHaveBeenCalledWith(1);
        expect(lines.filter((l) => l.startsWith('[startup] FATAL: PATTERNS=on '))).toHaveLength(1);
    });
});

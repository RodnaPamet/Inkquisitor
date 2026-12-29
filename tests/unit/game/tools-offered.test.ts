/** The tools are there only where they are released or on a test server, and only with the `GAME` switch on (13.2). */
import { GAME_RELEASED, TOOLS_RELEASED } from '@/lib/game/release';
import { toolsOffered } from '@/lib/game/tools-offered';
import { LOCAL, LOCAL_LANE } from '../../helpers/edition';

const LOOPBACK = { NODE_ENV: 'production', APP_URL: 'http://localhost:3100', NEXTAUTH_URL: 'http://127.0.0.1:3100' };
const HOST = { NODE_ENV: 'production', APP_URL: 'https://app.example.test', NEXTAUTH_URL: 'https://app.example.test' };

it('the tools are never released before games are', () => {
    expect(TOOLS_RELEASED && !GAME_RELEASED).toBe(false);
});

it.each([
    ['a test run', undefined, { NODE_ENV: 'test' }, true],
    ['a production build on loopback', undefined, LOOPBACK, true],
    ['a test server with games off', 'off', LOOPBACK, false],
    ['a real host', undefined, HOST, false],
    ['a real host with GAME=on', 'on', HOST, false],
    ['somebody’s desktop application, on loopback', 'on', { ...LOOPBACK, ...LOCAL }, false],
    ['its test lane', undefined, { ...LOOPBACK, ...LOCAL_LANE }, true],
])('%s, while they are not released', (_what, game, e, answer) => {
    expect(toolsOffered(game, e, false)).toBe(answer);
});

it('released, they still need games to be on', () => {
    expect([undefined, 'off', 'on'].map((v) => toolsOffered(v, HOST, true))).toEqual([false, false, GAME_RELEASED]);
});

/** The tools are there only in the desktop application, once released or in its test lane, and only with the `GAME` switch on (13.2). */
import { GAME_RELEASED, TOOLS_RELEASED } from '@/lib/game/release';
import { toolsOffered } from '@/lib/game/tools-offered';
import { LOCAL, LOCAL_LANE } from '../../helpers/edition';

const LOOPBACK = { NODE_ENV: 'production', APP_URL: 'http://localhost:3100', NEXTAUTH_URL: 'http://127.0.0.1:3100' };
const HOST = { NODE_ENV: 'production', APP_URL: 'https://app.example.test', NEXTAUTH_URL: 'https://app.example.test' };

it('the tools are never released before games are', () => {
    expect(TOOLS_RELEASED && !GAME_RELEASED).toBe(false);
});

it.each([
    ['the hosted edition, in a test', undefined, { NODE_ENV: 'test' }, false],
    ['the hosted edition on loopback', undefined, LOOPBACK, false],
    ['a real host with GAME=on', 'on', HOST, false],
    ['the desktop application’s test lane with games off', 'off', { ...LOOPBACK, ...LOCAL_LANE }, false],
    ['somebody’s desktop application, on loopback', 'on', { ...LOOPBACK, ...LOCAL }, false],
    ['its test lane', undefined, { ...LOOPBACK, ...LOCAL_LANE }, true],
])('%s, while they are not released', (_what, game, e, answer) => {
    expect(toolsOffered(game, e, false)).toBe(answer);
});

it('games released first, as they may be, open no tools with them', () => {
    const own = { ...LOOPBACK, ...LOCAL };
    expect([false, true].map((released) => toolsOffered('on', own, released, true))).toEqual([false, true]);
});

it('released, they still need games to be on', () => {
    expect([undefined, 'off', 'on'].map((v) => toolsOffered(v, { ...LOOPBACK, ...LOCAL }, true))).toEqual([false, false, GAME_RELEASED]);
});

it('released, they are still never the hosted service’s', () => {
    expect(toolsOffered('on', HOST, true)).toBe(false);
});

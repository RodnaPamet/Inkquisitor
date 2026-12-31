/**
 * The playback in its own thread (12.9): the real worker, started from source as the exporter starts it, under its time and
 * memory bounds. What the thread proves is `write.test.ts`'s; here: that it is the thread that answers, and that a thread
 * which cannot answer proves nothing (`INK_CHECK_STOPPED`), never a pass.
 */
import * as fs from 'node:fs';
import path from 'node:path';
import { checkInkInWorker, INK_CHECK_MS, INK_CHECK_TURNS_MAX, INK_CHECK_WORKER, inkWorkerScript } from '@/lib/game/ink/check';
import { inkFixtureSource } from '../../../helpers/game-ink';

const SCRIPT = inkWorkerScript(path.resolve('scripts/exporter.ts'));
const stopped = { ok: false, reason: 'INK_CHECK_STOPPED', knot: null, errors: 0, refused: 0 };

jest.setTimeout(120_000);

it('the thread’s file stands beside the program that runs: source by source, bundle by bundle', () => {
    expect(SCRIPT).toBe(path.resolve('scripts/ink-check-worker.ts'));
    expect(inkWorkerScript('/app/dist/exporter.mjs')).toBe('/app/dist/ink-check-worker.mjs');
    // A relative name of the running program still gives an absolute file: a Worker takes no other.
    expect(inkWorkerScript('scripts/exporter.ts')).toBe(path.resolve('scripts/ink-check-worker.ts'));
    expect(inkWorkerScript('dist/exporter.mjs')).toBe(path.resolve('dist/ink-check-worker.mjs'));
});

it('the bounds are the ones the page and the guide word: 5,000 turns and 30 seconds', () => {
    expect([INK_CHECK_TURNS_MAX, INK_CHECK_MS, INK_CHECK_WORKER.timeoutMs]).toEqual([5_000, 30_000, 30_000]);
    const catalogue = JSON.parse(fs.readFileSync(path.resolve('messages/game/en.json'), 'utf8')) as { exports: { reasons: Record<string, string> } };
    expect(catalogue.exports.reasons.INK_CHECK_STOPPED).toContain('more than about 5,000 lines');
    expect(fs.readFileSync(path.resolve('docs/user/game.md'), 'utf8')).toContain('more than about 5,000 lines');
});

it('compiles and plays a source in the thread, and says what the compiler would', async () => {
    const source = inkFixtureSource('hostile-lines');
    expect(await checkInkInWorker(SCRIPT, source)).toMatchObject({ ok: true, knots: 1 });
    const broken = { ...source, files: new Map([...source.files].map(([name, text]) => [name, name === 'main.ink' ? `${text}INCLUDE /etc/passwd\n` : text])) };
    expect(await checkInkInWorker(SCRIPT, broken)).toMatchObject({ ok: false, reason: 'INK_COMPILE_FAILED', refused: 1 });
});

it('past its turns, its time, or with no thread to ask, nothing was proved', async () => {
    const source = inkFixtureSource('script-and-choices');
    expect(await checkInkInWorker(SCRIPT, source, { turnsMax: 1 })).toEqual(stopped);
    expect(await checkInkInWorker(SCRIPT, source, { limits: { ...INK_CHECK_WORKER, timeoutMs: 1 } })).toEqual(stopped);
    expect(await checkInkInWorker(path.resolve('scripts/no-such-worker.ts'), source)).toEqual(stopped);
    const called = new AbortController();
    called.abort();
    expect(await checkInkInWorker(SCRIPT, source, { signal: called.signal })).toEqual(stopped);
});

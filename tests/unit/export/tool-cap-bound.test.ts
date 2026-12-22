/**
 * A tool stopped at a cap ends its run within a bound, whatever the tool's process tree or its driver does next.
 *
 * The integration test "through the export job, each cap is a named failure on the export" timed out at 300 s on
 * some CI runners: a cap small enough to trip while Chromium is still starting killed the browser while playwright's
 * `context.newPage()` was in flight, and that call never settled (playwright leaves it pending when the browser dies
 * under it; reproduced in about one kill in ten in that window). The render awaited it with no deadline. EPUBCheck had
 * the same shape one layer down: its run settled only on the child's stdio `close`, which a process outside the
 * killed tree holding the pipe never lets happen.
 *
 * Both are reproduced here without the real tools (the sandbox off, a stand-in process in the tool's place), so the
 * bound is held in every Test run, not only where EXPORT_TOOLS=1.
 *
 * Held by process state, never by an elapsed time (audit A-106): each stand-in would run for a minute, the test's own
 * timeout is a third of that, and when the run settles the stand-in is already gone, so the run ended because the
 * cap's kill ended its tool, not because the tool finished.
 */
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { spawn, type ChildProcess } from 'node:child_process';

const spawned: ChildProcess[] = [];

jest.mock('playwright-core', () => ({
    chromium: {
        // Starts the command renderPrintPdf built (the ulimit shell, then the stand-in browser), so the watchdog has a
        // real tree to find by the run's directory, and returns a browser whose newPage() never settles.
        launch: async (opts: { executablePath: string; args: string[] }) => {
            const child = spawn(opts.executablePath, opts.args, { stdio: 'ignore' });
            spawned.push(child);
            const context = { route: async () => undefined, newPage: () => new Promise(() => undefined) };
            return { newContext: async () => context, close: async () => undefined };
        },
    },
}));

import { renderPrintPdf, RenderError, RENDER_LIMITS } from '@/lib/export/chromium-pdf';
import { EPUBCHECK_LIMITS, runEpubcheck } from '@/lib/export/epubcheck';
import { SandboxLimitError } from '@/lib/export/sandbox';
import { liveToolProcessesNaming } from '../../helpers/tool-processes';

const previous = process.env.EXPORT_SANDBOX;
let root: string;
beforeAll(() => {
    process.env.EXPORT_SANDBOX = 'off';
    root = fs.mkdtempSync(path.join(os.tmpdir(), 'ink-cap-bound-'));
});
afterAll(() => {
    if (previous === undefined) delete process.env.EXPORT_SANDBOX;
    else process.env.EXPORT_SANDBOX = previous;
    for (const child of spawned) child.kill('SIGKILL');
    fs.rmSync(root, { recursive: true, force: true });
});

function alive(pid: number): boolean {
    try {
        process.kill(pid, 0);
        return !fs.readFileSync(`/proc/${pid}/stat`, 'utf8').includes(') Z ');
    } catch {
        return false;
    }
}

function script(file: string, body: string): string {
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, `#!/bin/sh\n${body}\n`, { mode: 0o755 });
    return file;
}

it('a render whose browser is killed at a cap while playwright waits on it ends by the cap’s name, promptly', async () => {
    const browser = script(path.join(root, 'browser', 'fake-browser'), 'sleep 60; exit 0');
    // Any process is over a one-byte cap at the watchdog's first look.
    await expect(renderPrintPdf('<p>x</p>', { executablePath: browser, limits: { ...RENDER_LIMITS, memoryBytes: 1 } })).rejects.toEqual(new RenderError('memory'));
    expect(spawned.length).toBe(1);
    // Settled with its minute-long browser already dead: the cap ended the run, not the tool.
    expect(alive(spawned[0].pid!)).toBe(false);
    expect(spawned[0].exitCode === 0).toBe(false);
}, 20_000);

it('a validation stopped at a cap ends at once, though a process outside the killed tree holds its output open', async () => {
    // The stand-in "java" leaves a detached process (its command line names the run's directory, as the sandbox's own
    // processes do) holding stdout, then waits: the run cannot rely on stdout closing.
    const java = script(path.join(root, 'jdk', 'bin', 'java'), '( setsid sh -c "sleep 60" escaped "$@" & ) ; exec sleep 60');
    const jar = path.join(root, 'epubcheck', 'epubcheck.jar');
    fs.mkdirSync(path.dirname(jar), { recursive: true });
    fs.writeFileSync(jar, '');
    await expect(runEpubcheck(new Uint8Array([1, 2, 3]), { java, jar, limits: { ...EPUBCHECK_LIMITS, memoryBytes: 1 } })).rejects.toEqual(new SandboxLimitError('memory'));
    // Nothing naming a run's directory is left: the escaped process went with the tree. A killed process may take a
    // moment to be reaped, so the state is read until it holds, within the test's own timeout.
    let left = liveToolProcessesNaming('inkquisitor-epubcheck-');
    while (left.length > 0) {
        await new Promise((r) => setTimeout(r, 100));
        left = liveToolProcessesNaming('inkquisitor-epubcheck-');
    }
    expect(left).toEqual([]);
}, 20_000);

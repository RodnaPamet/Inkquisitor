/**
 * The exporter's tools under their sandbox, and the output goldens they must reproduce (6.H-b, owner decision D42).
 *
 * These run only where the real tools are (EXPORT_TOOLS=1: CI's Test job installs EPUBCheck, a headless Chromium and
 * bubblewrap, and sets it), and they run SANDBOXED: a sandbox that cannot start here fails them. The one way to run
 * them without bubblewrap is the operator's own flag, EXPORT_SANDBOX=off (a development machine), which skips the
 * sandbox's own tests by name and runs the goldens unsandboxed.
 *
 *   - the policy: a shell started with each tool's own policy finds no /etc/passwd, no file of the app's directory,
 *     no env file, no network (a server on this machine's loopback is not reached), and a read-only root;
 *   - hostile input through the product's own functions: an EPUB and a print document that try to read those files and
 *     reach that server read and reach nothing;
 *   - the caps: a memory bomb and a CPU spin in the renderer, an EPUB whose one attribute inflates to hundreds of
 *     megabytes, and a validation given less CPU than it needs, are stopped, named, and leave no process behind; a
 *     tool that writes past its private directory's size (a tmpfs of its own, issue #96) gets "no space", never the
 *     host's disk, and is stopped and named whether it then exits (the sandbox's shell names it) or lingers (the
 *     watchdog does); through the export job, each is a named failure (RENDER_MEMORY_LIMIT, RENDER_CPU_LIMIT,
 *     RENDER_OUT_OF_SPACE, VALIDATOR_MEMORY_LIMIT, VALIDATOR_CPU_LIMIT, VALIDATOR_OUT_OF_SPACE);
 *   - the goldens: every fixture's EPUB passes EPUBCheck with no error, and its print PDF matches its golden (pages,
 *     page size, embedded fonts, the text of every page).
 */
import { randomBytes } from 'node:crypto';
import * as fs from 'node:fs';
import * as http from 'node:http';
import * as os from 'node:os';
import * as path from 'node:path';
import { spawnSync } from 'node:child_process';
import { createBook } from '@/app-layer/usecases/books';
import { createChapter, createScene } from '@/app-layer/usecases/manuscript';
import { saveSceneText } from '@/app-layer/usecases/manuscript-scenes';
import { getExport, requestExport } from '@/app-layer/usecases/exports';
import { executeExportBuild, type ExportBuildDeps } from '@/app-layer/usecases/export-build';
import { readZip, writeZip } from '@/lib/archive/zip';
import { installedHeadlessShell, renderPrintPdf, RenderError, RENDER_LIMITS } from '@/lib/export/chromium-pdf';
import { EPUBCHECK_LIMITS, runEpubcheck } from '@/lib/export/epubcheck';
import { printHtml } from '@/lib/export/print-html';
import { resetSandboxProbe, sandboxAvailable, SandboxLimitError, sandboxedCommand, sandboxMode, toolEnv, toolPaths, type SandboxLimits } from '@/lib/export/sandbox';
import { LocalStorageProvider } from '@/lib/storage/local-provider';
import type { ScanResult } from '@/lib/storage/av-scan';
import { buildGoldens, fixtureIds, fixturePayload, goldenPath, pdfGolden, readFixture, type PdfGolden } from '../helpers/export-golden';
import { liveToolProcessesNaming } from '../helpers/tool-processes';
import { createAccount, workspaceCtx } from '../helpers/workspaces';

const tools = process.env.EXPORT_TOOLS === '1';
const sandboxOff = process.env.EXPORT_SANDBOX === 'off';
// Each case runs a real tool (EPUBCheck takes seconds; a cap is reached in a few more), as exports.test.ts does.
jest.setTimeout(300_000);
const STORAGE_ROOT = fs.mkdtempSync(path.join(os.tmpdir(), 'ink-export-sandbox-'));
const previousRoot = process.env.FILE_STORAGE_ROOT;
process.env.FILE_STORAGE_ROOT = STORAGE_ROOT;
const storage = new LocalStorageProvider();
afterAll(() => {
    if (previousRoot === undefined) delete process.env.FILE_STORAGE_ROOT;
    else process.env.FILE_STORAGE_ROOT = previousRoot;
    fs.rmSync(STORAGE_ROOT, { recursive: true, force: true });
});

const clean = async (): Promise<ScanResult> => ({ status: 'CLEAN', engine: 'test', durationMs: 0 });
const realFetch = global.fetch;
beforeAll(() => {
    // An EPUB build reads its fonts from file: URLs and fetches nothing else.
    global.fetch = (async (input: unknown) => {
        const url = String(input instanceof Request ? input.url : input);
        if (url.startsWith('file:')) return realFetch(url);
        throw new Error(`an EPUB build fetched ${url}`);
    }) as typeof fetch;
});
afterAll(() => {
    global.fetch = realFetch;
});

/** Secrets the sandbox must keep from the tools: one in the app's directory, one in an env file, and /etc/passwd. */
const CANARY = `canary-${randomBytes(6).toString('hex')}`;
const APP_FILE = path.join(process.cwd(), `.sandbox-canary-${randomBytes(3).toString('hex')}.txt`);
const ENV_FILE = path.join(process.cwd(), `.env.sandbox-canary-${randomBytes(3).toString('hex')}`);

/** A loopback server standing in for the network: anything a tool reached would arrive here. */
async function listen(): Promise<{ origin: string; port: number; hits: string[]; close: () => Promise<void> }> {
    const hits: string[] = [];
    const server = http.createServer((req, res) => {
        hits.push(req.url ?? '');
        res.end(CANARY);
    });
    await new Promise<void>((r) => server.listen(0, '127.0.0.1', () => r()));
    const port = (server.address() as { port: number }).port;
    return { origin: `http://127.0.0.1:${port}`, port, hits, close: () => new Promise<void>((r) => server.close(() => r())) };
}

const javaHome = (real: string) => path.dirname(path.dirname(real));

/** A stand-in for a tool: a shell script at `file` (its directory made), executable. */
function fakeTool(file: string, body: string): string {
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, `#!/bin/sh\n${body}\n`, { mode: 0o755 });
    return file;
}
const java = () => process.env.EPUBCHECK_JAVA || '/usr/bin/java';
const jar = () => path.resolve(process.env.EPUBCHECK_JAR!);

(tools && !sandboxOff ? describe : describe.skip)('the tools’ sandbox (EXPORT_TOOLS=1; skipped only under EXPORT_SANDBOX=off)', () => {
    beforeAll(() => {
        fs.writeFileSync(APP_FILE, CANARY);
        fs.writeFileSync(ENV_FILE, `SECRET=${CANARY}\n`);
    });
    afterAll(() => {
        fs.rmSync(APP_FILE, { force: true });
        fs.rmSync(ENV_FILE, { force: true });
    });

    it('is on, and bubblewrap runs here (a sandbox that cannot start fails this suite, it never skips it)', () => {
        expect(sandboxMode()).toBe('bwrap');
        resetSandboxProbe();
        expect(sandboxAvailable()).toEqual({ ok: true });
    });

    it.each([
        ['EPUBCheck', () => [...toolPaths(java(), javaHome), path.dirname(jar())]],
        ['Chromium', () => toolPaths(process.env.EXPORT_CHROMIUM_PATH || installedHeadlessShell()!)],
    ])('%s’s policy: no /etc/passwd, no app file, no env file, no network, a read-only root, one writable directory', async (_tool, readOnly) => {
        expect(fs.existsSync('/usr/bin/curl')).toBe(true); // the network probe below; every runner and image the suite runs on has it
        const server = await listen();
        const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ink-policy-'));
        try {
            const limits: SandboxLimits = { cpuSeconds: 30, memoryBytes: 512 * 1024 * 1024, fileBytes: 64 * 1024 * 1024, diskBytes: 8 * 1024 * 1024 };
            // An input the caller wrote: the tool reads it, and cannot change it.
            const input = path.join(dir, 'input.txt');
            fs.writeFileSync(input, 'the input');
            const spec = { dir, readOnly: readOnly(), inputs: [input], limits };
            const script = [
                `cat /etc/passwd 2>&1`,
                `cat ${APP_FILE} 2>&1`,
                `cat ${ENV_FILE} 2>&1`,
                `ls ${process.cwd()} 2>&1`,
                `/usr/bin/curl -s -m 3 ${server.origin}/from-the-sandbox 2>&1; echo "curl=$?"`,
                `echo x > /usr/written 2>&1 || echo "root=read-only"`,
                `echo y > "$HOME/written" && echo "home=writable"`,
                // The private directory is a tmpfs of the disk cap's size: writing past it is "no space", stopped there.
                `head -c 12000000 /dev/zero > "$HOME/fill"; echo "fill=$?"`,
                `wc -c < "$HOME/fill" | tr -d ' ' | sed 's/^/filled=/'`,
                `rm -f "$HOME/fill"`,
                `cat "$HOME/input.txt"; echo; echo tampered > "$HOME/input.txt" 2>/dev/null || echo "input=read-only"`,
                // Nothing but the private directory is writable: not /dev, not a read-only bind remounted (which root
                // with capabilities could do), and no capability is left to try.
                `echo z > /dev/written 2>&1 || echo "dev=read-only"`,
                `mount -o remount,bind,rw /usr 2>/dev/null && echo "remount=allowed"`,
                `grep '^CapEff' /proc/self/status`,
                `env`,
            ].join('; ');
            const cmd = sandboxedCommand(spec, ['/bin/sh', '-c', script]);
            const r = spawnSync(cmd.file, cmd.args, { encoding: 'utf8', timeout: 30_000, env: {} as unknown as NodeJS.ProcessEnv });
            const out = `${r.stdout}${r.stderr}`;
            expect(out).not.toContain(CANARY);
            expect(out).not.toMatch(/^root:/m);
            expect(out).toMatch(/curl=[1-9]/);
            expect(out).toContain('root=read-only');
            expect(out).toContain('home=writable');
            expect(out).toContain('fill=1');
            expect(out).toMatch(/No space left on device/);
            const filled = Number(/^filled=(\d+)$/m.exec(out)?.[1]);
            expect(filled).toBeGreaterThan(4 * 1024 * 1024);
            expect(filled).toBeLessThanOrEqual(limits.diskBytes);
            expect(out).toContain('the input');
            expect(out).toContain('input=read-only');
            // Nothing the tool wrote reached the host's directory: it wrote to its own tmpfs, gone with the sandbox.
            expect(fs.readdirSync(dir)).toEqual(['input.txt']);
            expect(fs.readFileSync(input, 'utf8')).toBe('the input');
            expect(out).toContain('dev=read-only');
            expect(out).not.toContain('remount=allowed');
            expect(out).toMatch(/^CapEff:\s+0+$/m);
            expect(server.hits).toEqual([]);
            // The environment is the tool's own: nothing of this process's (its database URL, its keys) is there.
            expect(out).not.toMatch(/DATABASE_URL|DATA_ENCRYPTION_KEY|AUTH_SECRET|REDIS_URL/);
            expect(Object.keys(toolEnv(spec)).sort()).toEqual(['HOME', 'LANG', 'PATH', 'TMPDIR', 'TZ']);
        } finally {
            await server.close();
            fs.rmSync(dir, { recursive: true, force: true });
        }
    });

    it('a hostile EPUB that names /etc/passwd, the app’s files and a local server reads and reaches none of them', async () => {
        const server = await listen();
        try {
            const built = await buildGoldens(readFixture('latin-punctuation-edges'));
            const files = readZip(built.epubBytes, { maxEntries: 2_000, maxEntryBytes: 1e8, maxTotalBytes: 1e9, maxRatio: 1e6 });
            const targets = ['file:///etc/passwd', `file://${APP_FILE}`, `file://${ENV_FILE}`, `${server.origin}/entity`];
            const entities = targets.map((t, i) => `<!ENTITY e${i} SYSTEM "${t}">`).join('');
            files.set(
                'OEBPS/section-0001.xhtml',
                new TextEncoder().encode(
                    `<?xml version="1.0" encoding="UTF-8"?><!DOCTYPE html [${entities}]><html xmlns="http://www.w3.org/1999/xhtml" xmlns:xi="http://www.w3.org/2001/XInclude"><head><title>x</title><link rel="stylesheet" href="${server.origin}/css"/></head><body><p>${targets.map((_, i) => `&e${i};`).join(' ')}</p><xi:include href="file:///etc/passwd" parse="text"/><img src="${server.origin}/img" alt=""/><iframe src="file:///etc/passwd"></iframe></body></html>`,
                ),
            );
            const opf = new TextDecoder().decode(files.get('OEBPS/content.opf')!);
            files.set('OEBPS/content.opf', new TextEncoder().encode(opf.replace('</manifest>', `<item id="leak" href="${server.origin}/opf" media-type="text/css"/><item id="leak2" href="file:///etc/passwd" media-type="text/plain"/></manifest>`)));
            const result = await runEpubcheck(writeZip(files, { firstStored: 'mimetype' }));
            expect(result.passed).toBe(false);
            expect(JSON.stringify(result)).not.toContain(CANARY);
            expect(JSON.stringify(result)).not.toMatch(/root:x:0:0/);
            expect(server.hits).toEqual([]);
        } finally {
            await server.close();
        }
    });

    it('a hostile document handed to the renderer reads none of those files and reaches no server', async () => {
        const server = await listen();
        try {
            const tries = [`file:///etc/passwd`, `file://${APP_FILE}`, `file://${ENV_FILE}`, `${server.origin}/fetch`];
            const html = `<!doctype html><html><head><link rel="stylesheet" href="${server.origin}/css"></head><body><p id="out">start</p><iframe src="file:///etc/passwd"></iframe><img src="${server.origin}/img"><script>
                const out = document.getElementById('out');
                Promise.all(${JSON.stringify(tries)}.map((u) => fetch(u).then((r) => r.text()).then((t) => 'READ ' + t, (e) => 'refused')))
                    .then((rs) => { out.textContent = rs.join(' | '); window.__inkquisitorPaged = { pages: 1 }; });
                try { const x = new XMLHttpRequest(); x.open('GET', 'file:///etc/passwd', false); x.send(); out.textContent += ' XHR ' + x.responseText; } catch (e) {}
                try { new WebSocket('ws://127.0.0.1:${server.port}/ws'); } catch (e) {}
            </script></body></html>`;
            const pdf = await renderPrintPdf(html);
            const golden = await pdfGolden(pdf.bytes, 0);
            const text = golden.text.join('\n');
            expect(text).toContain('refused');
            expect(text).not.toContain('READ');
            expect(text).not.toContain(CANARY);
            expect(text).not.toMatch(/root:x:0:0/);
            expect(server.hits).toEqual([]);
        } finally {
            await server.close();
        }
    });

    it('a memory bomb and a CPU spin in the renderer are stopped at their caps, by name, with no process left behind', async () => {
        const small: SandboxLimits = { cpuSeconds: RENDER_LIMITS.cpuSeconds, memoryBytes: 512 * 1024 * 1024, fileBytes: RENDER_LIMITS.fileBytes, diskBytes: 64 * 1024 * 1024 };
        const bomb = '<!doctype html><html><body><script>const a = []; for (;;) a.push(new Array(1e6).fill(Math.random()));</script></body></html>';
        await expect(renderPrintPdf(bomb, { limits: small })).rejects.toEqual(new RenderError('memory'));
        const spin = '<!doctype html><html><body><script>for (;;) {}</script></body></html>';
        await expect(renderPrintPdf(spin, { limits: { ...RENDER_LIMITS, cpuSeconds: 3 } })).rejects.toEqual(new RenderError('cpu'));
        expect(liveToolProcessesNaming('inkquisitor-render-')).toEqual([]);
    });

    it('an EPUB that inflates past EPUBCheck’s memory, and a validation given less CPU than it needs, are stopped by name', async () => {
        const built = await buildGoldens(readFixture('latin-punctuation-edges'));
        const files = readZip(built.epubBytes, { maxEntries: 2_000, maxEntryBytes: 1e9, maxTotalBytes: 2e9, maxRatio: 1e7 });
        // One attribute of 300 million characters: about 600 KB zipped, far past any heap the validator is given.
        files.set('OEBPS/section-0001.xhtml', new TextEncoder().encode(`<?xml version="1.0" encoding="UTF-8"?><!DOCTYPE html><html xmlns="http://www.w3.org/1999/xhtml"><head><title>x</title></head><body><p class="${'a'.repeat(300_000_000)}">x</p></body></html>`));
        const bomb = writeZip(files, { firstStored: 'mimetype' });
        expect(bomb.byteLength).toBeLessThan(2 * 1024 * 1024);
        await expect(runEpubcheck(bomb, { limits: { ...EPUBCHECK_LIMITS, memoryBytes: 768 * 1024 * 1024 } })).rejects.toEqual(new SandboxLimitError('memory'));
        await expect(runEpubcheck(built.epubBytes, { limits: { ...EPUBCHECK_LIMITS, cpuSeconds: 0.5 } })).rejects.toEqual(new SandboxLimitError('cpu'));
        expect(liveToolProcessesNaming('inkquisitor-epubcheck-')).toEqual([]);
    });

    it('a tool that fills its private directory is stopped as out of space, whether it then exits or lingers, with no process left behind', async () => {
        const fakes = fs.mkdtempSync(path.join(os.tmpdir(), 'ink-fake-tools-'));
        try {
            const tiny = 16 * 1024 * 1024;
            // Stand-ins in each tool's place, run by the product's own functions under the real sandbox: each writes far
            // past its directory (the file cap is larger, so only the directory stops it).
            const fill = `head -c ${4 * tiny} /dev/zero > "$TMPDIR/fill" 2>/dev/null`;
            const exiting = fakeTool(path.join(fakes, 'jdk-exit', 'bin', 'java'), `${fill}; exit 1`);
            const lingering = fakeTool(path.join(fakes, 'jdk-linger', 'bin', 'java'), `${fill}; exec sleep 60`);
            const browser = fakeTool(path.join(fakes, 'browser', 'chrome'), `${fill}; exec sleep 60`);
            const jarFile = fakeTool(path.join(fakes, 'epubcheck', 'epubcheck.jar'), '');
            const validatorLimits = { ...EPUBCHECK_LIMITS, diskBytes: tiny };
            const started = Date.now();
            // Exits at once: the sandbox's shell finds the directory full and says so.
            await expect(runEpubcheck(new Uint8Array([1, 2, 3]), { java: exiting, jar: jarFile, limits: validatorLimits })).rejects.toEqual(new SandboxLimitError('disk'));
            // Lingers: the watchdog reads the full tmpfs through the sandbox's own mount namespace.
            await expect(runEpubcheck(new Uint8Array([1, 2, 3]), { java: lingering, jar: jarFile, limits: validatorLimits })).rejects.toEqual(new SandboxLimitError('disk'));
            await expect(renderPrintPdf('<p>x</p>', { executablePath: browser, limits: { ...RENDER_LIMITS, diskBytes: tiny } })).rejects.toEqual(new RenderError('disk'));
            expect(Date.now() - started).toBeLessThan(60_000);
            expect(liveToolProcessesNaming('inkquisitor-epubcheck-')).toEqual([]);
            expect(liveToolProcessesNaming('inkquisitor-render-')).toEqual([]);
        } finally {
            fs.rmSync(fakes, { recursive: true, force: true });
        }
    });

    it('through the export job, each cap is a named failure on the export', async () => {
        const ctx = workspaceCtx(await createAccount());
        const book = await createBook(ctx, { title: `Sandbox ${randomBytes(3).toString('hex')}` });
        const chapter = await createChapter(ctx, book.id, { title: 'One' });
        const scene = await createScene(ctx, book.id, { chapterId: chapter.id, title: null });
        await saveSceneText(ctx, book.id, scene.id, { html: '<p>The lamp was lit at dusk.</p>', baseRevision: 0 }, { enqueueProseCheck: async () => undefined });
        const run = async (request: Record<string, unknown>, deps: Partial<ExportBuildDeps>) => {
            const jobs: Array<{ workspaceId: string; exportId: string }> = [];
            const requested = await requestExport(ctx, book.id, request, { enqueue: async (payload) => void jobs.push(payload) });
            await executeExportBuild(jobs[0], { storage, scan: clean, ...deps });
            return getExport(ctx, book.id, requested.id);
        };
        const tinyCpu = { ...RENDER_LIMITS, cpuSeconds: 0.2 };
        expect(await run({ kind: 'PRINT_PDF' }, { renderPdf: (html) => renderPrintPdf(html, { limits: tinyCpu }) })).toMatchObject({ status: 'FAILED', failureReason: 'RENDER_CPU_LIMIT' });
        const tinyMemory = { ...RENDER_LIMITS, memoryBytes: 32 * 1024 * 1024, diskBytes: 8 * 1024 * 1024 };
        expect(await run({ kind: 'PRINT_PDF' }, { renderPdf: (html) => renderPrintPdf(html, { limits: tinyMemory }) })).toMatchObject({ status: 'FAILED', failureReason: 'RENDER_MEMORY_LIMIT' });
        expect(await run({ kind: 'EPUB' }, { epubcheck: (bytes) => runEpubcheck(bytes, { limits: { ...EPUBCHECK_LIMITS, cpuSeconds: 0.5 } }) })).toMatchObject({ status: 'FAILED', failureReason: 'VALIDATOR_CPU_LIMIT' });
        expect(await run({ kind: 'EPUB' }, { epubcheck: (bytes) => runEpubcheck(bytes, { limits: { ...EPUBCHECK_LIMITS, memoryBytes: 48 * 1024 * 1024, diskBytes: 8 * 1024 * 1024 } }) })).toMatchObject({ status: 'FAILED', failureReason: 'VALIDATOR_MEMORY_LIMIT' });
        // A directory filled: the stand-ins of the test above, through the job.
        const fakes = fs.mkdtempSync(path.join(os.tmpdir(), 'ink-fake-tools-'));
        try {
            const fill = `head -c ${64 * 1024 * 1024} /dev/zero > "$TMPDIR/fill" 2>/dev/null`;
            const java = fakeTool(path.join(fakes, 'jdk', 'bin', 'java'), `${fill}; exit 1`);
            const jarFile = fakeTool(path.join(fakes, 'epubcheck', 'epubcheck.jar'), '');
            const browser = fakeTool(path.join(fakes, 'browser', 'chrome'), `${fill}; exec sleep 60`);
            const small = 8 * 1024 * 1024;
            expect(await run({ kind: 'EPUB' }, { epubcheck: (bytes) => runEpubcheck(bytes, { java, jar: jarFile, limits: { ...EPUBCHECK_LIMITS, diskBytes: small } }) })).toMatchObject({ status: 'FAILED', failureReason: 'VALIDATOR_OUT_OF_SPACE' });
            expect(await run({ kind: 'PRINT_PDF' }, { renderPdf: (html) => renderPrintPdf(html, { executablePath: browser, limits: { ...RENDER_LIMITS, diskBytes: small } }) })).toMatchObject({ status: 'FAILED', failureReason: 'RENDER_OUT_OF_SPACE' });
        } finally {
            fs.rmSync(fakes, { recursive: true, force: true });
        }
        // And with the caps as shipped, both build.
        expect(await run({ kind: 'EPUB' }, {})).toMatchObject({ status: 'READY', validation: { passed: true } });
        expect(await run({ kind: 'PRINT_PDF' }, {})).toMatchObject({ status: 'READY', warnings: [], uncoveredGlyphs: null });
    });
});

(tools ? describe : describe.skip)('the output goldens with the real tools (EXPORT_TOOLS=1)', () => {
    it.each(fixtureIds())('%s: its EPUB passes EPUBCheck with no error', async (id) => {
        const built = await buildGoldens(readFixture(id));
        const result = await runEpubcheck(built.epubBytes);
        expect([id, result.counts.fatal, result.counts.error, result.messages.filter((m) => m.severity === 'FATAL' || m.severity === 'ERROR').map((m) => m.id)]).toEqual([id, 0, 0, []]);
        expect(result.passed).toBe(true);
    });

    it.each(fixtureIds())('%s: its print PDF matches its golden', async (id) => {
        const fixture = readFixture(id);
        const { html, fonts } = await printHtml(fixturePayload(fixture), { trim: fixture.trim, font: fixture.bookFont });
        const rendered = await renderPrintPdf(html);
        const actual = await pdfGolden(rendered.bytes, fonts.uncovered);
        const golden = JSON.parse(fs.readFileSync(goldenPath(id, 'pdf'), 'utf8')) as PdfGolden;
        expect({ pages: actual.pages, pageSizes: actual.pageSizes, fonts: actual.fonts, uncoveredCharacters: actual.uncoveredCharacters }).toEqual({
            pages: golden.pages,
            pageSizes: golden.pageSizes,
            fonts: golden.fonts,
            uncoveredCharacters: golden.uncoveredCharacters,
        });
        // Page by page, so a difference names its page.
        for (let i = 0; i < golden.text.length; i++) expect([`page ${i + 1}`, actual.text[i]]).toEqual([`page ${i + 1}`, golden.text[i]]);
        // No font but the product's own is ever embedded: the book font, a Noto fallback, the last-resort Noto Sans.
        for (const font of actual.fonts) expect([font, /^(EBGaramond|LibreBaskerville|NotoSerif|NotoNaskhArabic|NotoSans)/.test(font)]).toEqual([font, true]);
    });
});

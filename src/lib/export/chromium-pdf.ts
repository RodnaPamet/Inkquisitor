/**
 * Render the print interior to PDF in headless Chromium (Phase 6.2, D39). Server-only; run by the exporter process.
 *
 * NO NETWORK, NO FILES: the document is handed over with `setContent` (no URL is loaded), every request the page
 * makes is aborted (`route('**')` — the document needs none: its font is inline, it has no image), service workers
 * are blocked, and the context never downloads. JavaScript runs because Paged.js is JavaScript, and only the
 * document's two nonce'd scripts can run (its own CSP). The browser is launched per render and closed afterwards, so
 * no state survives from one author's book to the next.
 *
 * `playwright-core` (Apache-2.0) drives the browser; the binary is the exporter image's Chromium
 * (`EXPORT_CHROMIUM_PATH`), or playwright's own installed headless shell when that is unset.
 *
 * The page size is the document's own `@page size` (`preferCSSPageSize`), so the PDF's pages are exactly the trim.
 *
 * THE SANDBOX (6.H-b, D42): the browser runs under bubblewrap (`sandbox.ts`): playwright starts `bwrap`, which
 * starts the fixed ulimit shell, which becomes Chromium, so its world is the system's read-only directories, its own
 * install directory and the run's private directory (a tmpfs of `diskBytes`: its profile, its temporary files, and,
 * bound read-only into it, a fontconfig file that names
 * ONE font directory, the shipped Noto Sans, as the last resort: no system font is read, so the PDF embeds only fonts
 * the product ships), with
 * no network namespace to leave. The pipe playwright drives it over is inherited, not a socket. The process tree is
 * held to a CPU, a memory and a disk cap (`RENDER_LIMITS`); a tree over one is killed and the render fails by that name.
 * Chromium's own sandbox stays ON inside it (a second layer: renderers in namespaces of their own, seccomp) whenever
 * the exporter is not root; as root Chromium refuses to start sandboxed, so there bubblewrap is the one layer.
 * Without a working bubblewrap the browser is not started (`RenderError('sandbox')`) unless `EXPORT_SANDBOX=off`.
 */
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { chromium } from 'playwright-core';
import { env } from '@/env';
import { PDF_FONT_DIR } from '@/lib/pdf/fonts';
import { assertSandboxAvailable, OUT_OF_SPACE_MARKER, SandboxUnavailableError, sandboxedCommand, sandboxMode, toolEnv, toolPaths, watchTree, type SandboxLimits } from './sandbox';

export interface RenderedPdf {
    bytes: Uint8Array;
    /** Pages Paged.js laid out. */
    pages: number;
}

/** How long one interior may take to lay out (a 150,000-word novel takes a few minutes). */
export const RENDER_TIMEOUT_MS = 15 * 60 * 1000;
/** How long the browser may take to start (inside the render's one deadline: launch plus `RENDER_TIMEOUT_MS`). */
export const RENDER_LAUNCH_TIMEOUT_MS = 60_000;
/** How long closing the browser may take before its tree is killed instead. */
export const RENDER_CLOSE_TIMEOUT_MS = 10_000;
/**
 * The browser's caps (6.H-b; sized to the exporter container, owner decision 2026-12-12, issue #96): CPU summed over
 * its processes, below what the wall-clock timeout allows a loop; memory for the whole tree and its directory, 1 GiB;
 * the largest file it may write; and its private directory (its profile, caches and temporary files), a 256 MiB tmpfs
 * counted within the memory. Measured on the 150,000-word load book: the tree peaked at 510 MiB with 1.6 MiB in its
 * directory (docs/exporter-sandbox.md, "Fitting the container").
 */
export const RENDER_LIMITS: SandboxLimits = { cpuSeconds: 10 * 60, memoryBytes: 1024 * 1024 * 1024, fileBytes: 512 * 1024 * 1024, diskBytes: 256 * 1024 * 1024 };

export class RenderError extends Error {
    readonly code = 'RENDER_FAILED';
    constructor(readonly stage: 'launch' | 'layout' | 'print' | 'memory' | 'cpu' | 'disk' | 'sandbox') {
        super(`The print interior could not be rendered (${stage}).`);
        this.name = 'RenderError';
    }
}

export interface RenderOptions {
    timeoutMs?: number;
    /** The Chromium binary (default `EXPORT_CHROMIUM_PATH`, then playwright's installed headless shell). */
    executablePath?: string;
    /** The caps (tests lower them). */
    limits?: SandboxLimits;
}

/**
 * The newest headless shell `npx playwright install --only-shell chromium` put in playwright's browser folder (for a
 * development machine and CI; production names its Chromium in `EXPORT_CHROMIUM_PATH`).
 */
export function installedHeadlessShell(): string | undefined {
    const root = env.PLAYWRIGHT_BROWSERS_PATH || path.join(os.homedir(), '.cache', 'ms-playwright');
    let builds: string[] = [];
    try {
        builds = fs.readdirSync(root).filter((d) => /^chromium_headless_shell-\d+$/.test(d));
    } catch {
        return undefined;
    }
    builds.sort((a, b) => Number(b.split('-')[1]) - Number(a.split('-')[1]));
    for (const build of builds) {
        for (const platform of ['chrome-headless-shell-linux64', 'chrome-headless-shell-linux-arm64', 'chrome-linux']) {
            const file = path.join(root, build, platform, 'chrome-headless-shell');
            if (fs.existsSync(file)) return file;
        }
    }
    return undefined;
}

/**
 * Chromium's switches: playwright's own defaults are not used (they are passed to bubblewrap otherwise), so the ones
 * that matter for a headless, quiet, offline print are named here.
 */
export function chromiumArgs(dir: string, ownSandbox: boolean): string[] {
    return [
        '--headless',
        ...(ownSandbox ? [] : ['--no-sandbox']),
        `--user-data-dir=${path.join(dir, 'profile')}`,
        '--remote-debugging-pipe',
        '--no-startup-window',
        '--disable-gpu',
        '--disable-dev-shm-usage',
        '--disable-extensions',
        '--disable-component-extensions-with-background-pages',
        '--no-first-run',
        '--no-default-browser-check',
        '--disable-background-networking',
        '--disable-sync',
        '--disable-component-update',
        '--disable-default-apps',
        '--disable-breakpad',
        '--disable-crash-reporter',
        '--disable-client-side-phishing-detection',
        '--disable-field-trial-config',
        '--disable-background-timer-throttling',
        '--disable-backgrounding-occluded-windows',
        '--disable-renderer-backgrounding',
        '--disable-hang-monitor',
        '--disable-ipc-flooding-protection',
        '--disable-popup-blocking',
        '--disable-prompt-on-repost',
        '--disable-search-engine-choice-screen',
        '--disable-features=Translate,MediaRouter,OptimizationHints,AcceptCHFrame,DialMediaRouteProvider,AutofillServerCommunication',
        '--metrics-recording-only',
        '--password-store=basic',
        '--use-mock-keychain',
        '--no-service-autorun',
        '--force-color-profile=srgb',
        '--export-tagged-pdf',
        '--hide-scrollbars',
        '--mute-audio',
    ];
}

/**
 * The one font directory Chromium's fontconfig sees: the bible PDF's Noto Sans, which the repository ships. It is
 * the browser's last resort for a character no font the document embeds draws (Chromium needs one, and stops
 * otherwise); no system font is ever read, so a PDF embeds only fonts the product ships. Absolute, and bound
 * read-only into the sandbox.
 */
export function lastResortFontDir(): string {
    return path.resolve(process.cwd(), PDF_FONT_DIR);
}

/** A fontconfig file naming only `fontDir`, its cache in the run's directory. */
export function fontconfigFile(dir: string, fontDir: string): string {
    const file = path.join(dir, 'fonts.conf');
    const xml = (v: string) => v.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
    fs.writeFileSync(
        file,
        `<?xml version="1.0"?>\n<!DOCTYPE fontconfig SYSTEM "fonts.dtd">\n<fontconfig><dir>${xml(fontDir)}</dir><cachedir>${xml(path.join(dir, 'fontconfig-cache'))}</cachedir></fontconfig>\n`,
        { mode: 0o600 },
    );
    return file;
}

/** Lay `html` out with Paged.js and print it to PDF. */
export async function renderPrintPdf(html: string, opts: RenderOptions = {}): Promise<RenderedPdf> {
    const timeout = opts.timeoutMs ?? RENDER_TIMEOUT_MS;
    const limits = opts.limits ?? RENDER_LIMITS;
    const mode = sandboxMode();
    try {
        assertSandboxAvailable(mode);
    } catch {
        throw new RenderError('sandbox');
    }
    const executable = opts.executablePath ?? env.EXPORT_CHROMIUM_PATH ?? installedHeadlessShell();
    if (!executable) throw new RenderError('launch');
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'inkquisitor-render-'));
    let watch: ReturnType<typeof watchTree> | null = null;
    let browser: Awaited<ReturnType<typeof chromium.launch>> | null = null;
    const limitHit = () => (watch?.tripped ? new RenderError(watch.tripped) : null);
    // THE BOUND (6.H-b follow-up): every wait on the browser is raced with the watchdog's trip and with one wall-clock
    // deadline for the whole render. playwright does not fail every call it was making when the browser dies under
    // it: a browser killed while `newPage()` is in flight leaves that call pending for ever (reproduced: about one
    // kill in ten in the window), and `newContext`, `route` and `newPage` take no timeout of their own.
    let deadlineTimer: ReturnType<typeof setTimeout> | undefined;
    const deadline = new Promise<never>((_, reject) => {
        deadlineTimer = setTimeout(() => reject(new RenderError('layout')), RENDER_LAUNCH_TIMEOUT_MS + timeout);
    });
    deadline.catch(() => undefined);
    const bounded = <T>(work: Promise<T>): Promise<T> => {
        const tripped = (watch?.whenTripped ?? new Promise<never>(() => undefined)).catch(() => {
            throw limitHit() ?? new RenderError('layout');
        });
        return Promise.race([work, tripped, deadline]);
    };
    try {
        fs.chmodSync(dir, 0o700);
        let readOnly: string[];
        let real: string;
        try {
            real = fs.realpathSync(executable);
            readOnly = toolPaths(executable);
        } catch {
            throw new RenderError('launch');
        }
        const fontDir = lastResortFontDir();
        const fontsConf = fontconfigFile(dir, fontDir);
        // The fontconfig file is the browser's one input, bound read-only into its directory (a tmpfs of its own).
        const spec = { dir, readOnly: [...readOnly, fontDir], inputs: [fontsConf], limits, env: { FONTCONFIG_FILE: fontsConf } };
        // Chromium's own sandbox, inside bubblewrap, whenever it can have one (it refuses to start sandboxed as root).
        const ownSandbox = mode === 'bwrap' && typeof process.getuid === 'function' && process.getuid() !== 0;
        const cmd = sandboxedCommand(spec, [real, ...chromiumArgs(dir, ownSandbox)], mode);
        watch = watchTree({ marker: dir }, limits, undefined, { disk: mode === 'bwrap' ? { dir } : undefined });
        try {
            browser = await bounded(
                chromium.launch({
                executablePath: cmd.file,
                ignoreDefaultArgs: true,
                args: cmd.args,
                // Under bubblewrap the browser's environment is set inside the sandbox; unsandboxed it is this one.
                env: mode === 'off' ? toolEnv(spec) : {},
                handleSIGINT: false,
                handleSIGTERM: false,
                handleSIGHUP: false,
                timeout: RENDER_LAUNCH_TIMEOUT_MS,
                }),
            );
        } catch (err) {
            // A browser that failed to start because its directory filled says so through the sandbox's shell, whose
            // stderr line playwright puts in the launch error (the line is the product's own, never the book's).
            throw limitHit() ?? (err instanceof Error && err.message.includes(OUT_OF_SPACE_MARKER) ? new RenderError('disk') : new RenderError('launch'));
        }
        const context = await bounded(browser.newContext({ serviceWorkers: 'block', acceptDownloads: false, offline: true, javaScriptEnabled: true }));
        await bounded(context.route('**/*', (route) => route.abort('blockedbyclient')));
        const page = await bounded(context.newPage());
        page.setDefaultTimeout(timeout);
        try {
            await bounded(page.setContent(html, { waitUntil: 'load', timeout }));
            await bounded(page.waitForFunction(() => (window as unknown as { __inkquisitorPaged?: unknown }).__inkquisitorPaged !== undefined, undefined, { timeout, polling: 250 }));
        } catch {
            throw limitHit() ?? new RenderError('layout');
        }
        let pages: number;
        let pdf: Buffer;
        try {
            pages = await bounded(page.evaluate(() => (window as unknown as { __inkquisitorPaged: { pages: number } }).__inkquisitorPaged.pages));
            pdf = await bounded(page.pdf({ preferCSSPageSize: true, printBackground: true, displayHeaderFooter: false, margin: { top: '0', right: '0', bottom: '0', left: '0' } }));
        } catch {
            throw limitHit() ?? new RenderError('print');
        }
        const late = limitHit();
        if (late) throw late;
        return { bytes: new Uint8Array(pdf.buffer, pdf.byteOffset, pdf.byteLength), pages };
    } catch (err) {
        // A failure at any step is the cap's when the watchdog tripped (a killed browser fails whatever it was doing).
        // A policy the sandbox refuses to build (a read-only path that would show the app) is the sandbox's failure.
        throw limitHit() ?? (err instanceof RenderError ? err : err instanceof SandboxUnavailableError ? new RenderError('sandbox') : new RenderError('layout'));
    } finally {
        clearTimeout(deadlineTimer);
        watch?.stop();
        // Closing waits for the browser's pipes to close; it is given `RENDER_CLOSE_TIMEOUT_MS`, and the tree is then
        // killed whether or not it answered.
        if (browser) {
            let closeTimer: ReturnType<typeof setTimeout> | undefined;
            await Promise.race([browser.close().catch(() => undefined), new Promise<void>((resolve) => (closeTimer = setTimeout(resolve, RENDER_CLOSE_TIMEOUT_MS)))]);
            clearTimeout(closeTimer);
        }
        await watch?.killAndWait();
        fs.rmSync(dir, { recursive: true, force: true });
    }
}

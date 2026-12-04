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
 */
import { chromium } from 'playwright-core';
import { env } from '@/env';

export interface RenderedPdf {
    bytes: Uint8Array;
    /** Pages Paged.js laid out. */
    pages: number;
}

/** How long one interior may take to lay out (a 150,000-word novel takes a few minutes). */
export const RENDER_TIMEOUT_MS = 15 * 60 * 1000;

export class RenderError extends Error {
    readonly code = 'RENDER_FAILED';
    constructor(readonly stage: 'launch' | 'layout' | 'print') {
        super(`The print interior could not be rendered (${stage}).`);
        this.name = 'RenderError';
    }
}

export interface RenderOptions {
    timeoutMs?: number;
    /** The Chromium binary (default `EXPORT_CHROMIUM_PATH`, then playwright's own). */
    executablePath?: string;
}

/** Lay `html` out with Paged.js and print it to PDF. */
export async function renderPrintPdf(html: string, opts: RenderOptions = {}): Promise<RenderedPdf> {
    const timeout = opts.timeoutMs ?? RENDER_TIMEOUT_MS;
    let browser: Awaited<ReturnType<typeof chromium.launch>>;
    try {
        browser = await chromium.launch({
            executablePath: opts.executablePath ?? env.EXPORT_CHROMIUM_PATH,
            headless: true,
            // No GPU, no shared-memory surprises in a container, no extensions, no first-run network.
            args: ['--disable-gpu', '--disable-dev-shm-usage', '--disable-extensions', '--no-first-run', '--disable-background-networking', '--disable-sync', '--disable-component-update', '--disable-default-apps'],
        });
    } catch {
        throw new RenderError('launch');
    }
    try {
        const context = await browser.newContext({ serviceWorkers: 'block', acceptDownloads: false, offline: true, javaScriptEnabled: true });
        await context.route('**/*', (route) => route.abort('blockedbyclient'));
        const page = await context.newPage();
        page.setDefaultTimeout(timeout);
        try {
            await page.setContent(html, { waitUntil: 'load', timeout });
            await page.waitForFunction(() => (window as unknown as { __inkquisitorPaged?: unknown }).__inkquisitorPaged !== undefined, undefined, { timeout, polling: 250 });
        } catch {
            throw new RenderError('layout');
        }
        const pages = await page.evaluate(() => (window as unknown as { __inkquisitorPaged: { pages: number } }).__inkquisitorPaged.pages);
        let pdf: Buffer;
        try {
            pdf = await page.pdf({ preferCSSPageSize: true, printBackground: true, displayHeaderFooter: false, margin: { top: '0', right: '0', bottom: '0', left: '0' } });
        } catch {
            throw new RenderError('print');
        }
        return { bytes: new Uint8Array(pdf.buffer, pdf.byteOffset, pdf.byteLength), pages };
    } finally {
        await browser.close().catch(() => undefined);
    }
}

/**
 * EXPORTS AT SIZE (Phase 6.2, D39): a 150,000-word manuscript builds as a standard-manuscript DOCX and as an EPUB 3,
 * and a 2,000-entry bible as its Markdown bundle, each through the exporter's own job body (`executeExportBuild`: the
 * version recorded, the file written, scanned, sealed and stored, the row marked READY), each in under
 * `BUILD_BOUND_MS`. The EPUB is checked by the real EPUBCheck when one is configured (CI's Test job, EXPORT_TOOLS=1),
 * and by a stand-in otherwise; the time printed names which.
 *
 * Size: CI builds 30,000 words and 400 entries (`EXPORT_LOAD_WORDS`, `BIBLE_LOAD_ELEMENTS`); `npm run test:load`
 * builds the roadmap's 150,000 and 2,000. The bound is the same at every size. The numbers are printed (stderr) and
 * recorded in docs/implementation-notes/2026-12-04-6.2-exports.md.
 */
import { prisma } from '@/lib/db';
import { issueExportDownload, requestExport, serveExportDownload } from '@/app-layer/usecases/exports';
import { executeExportBuild, type ExportBuildDeps } from '@/app-layer/usecases/export-build';
import { readZip } from '@/lib/archive/zip';
import { epubcheckConfigured } from '@/lib/export/epubcheck';
import { LocalStorageProvider } from '@/lib/storage/local-provider';
import { runWithoutRls } from '@/lib/db/rls-middleware';
import { seedLoadBook, seedLoadManuscript } from '../helpers/bible-load';
import { fakeEpubcheck, withTempStorageRoot } from '../helpers/exports';
import { createAccount, workspaceCtx } from '../helpers/workspaces';

jest.setTimeout(30 * 60 * 1000);

const restoreStorageRoot = withTempStorageRoot('ink-export-load-');
const WORDS = Number(process.env.EXPORT_LOAD_WORDS ?? 30_000);
const ELEMENTS = Number(process.env.BIBLE_LOAD_ELEMENTS ?? 400);
/** One whole build, from the queued row to READY. */
const BUILD_BOUND_MS = 120_000;
const LIMITS = { maxEntries: 20_000, maxEntryBytes: 256 * 1024 * 1024, maxTotalBytes: 512 * 1024 * 1024, maxRatio: 10_000 };

const storage = new LocalStorageProvider();
const clean = async () => ({ status: 'CLEAN' as const, engine: 'test', durationMs: 1 });
const realChecker = epubcheckConfigured();
const deps: ExportBuildDeps = { storage, scan: clean, ...(realChecker ? {} : { epubcheck: fakeEpubcheck(true, 'load') }) };
const results: Record<string, { ms: number; bytes: number }> = {};

let ctx: ReturnType<typeof workspaceCtx>;
let bookId: string;
let seeded: { scenes: number; words: number };

beforeAll(async () => {
    ctx = workspaceCtx(await createAccount());
    const book = await seedLoadBook(ctx, { elements: ELEMENTS, versions: ELEMENTS });
    bookId = book.bookId;
    seeded = await seedLoadManuscript(ctx, bookId, WORDS);
});

afterAll(async () => {
    const lines = Object.entries(results).map(([what, r]) => `  ${what.padEnd(26)} ${(r.ms / 1000).toFixed(2)} s   ${(r.bytes / 1024).toFixed(0)} KiB`);
    process.stderr.write(`export load (${seeded?.words ?? WORDS} words, ${ELEMENTS} bible entries; EPUBCheck ${realChecker ? 'real' : 'stand-in'}):\n${lines.join('\n')}\n`);
    restoreStorageRoot();
    await prisma.$disconnect();
});

async function build(input: Record<string, unknown>): Promise<{ bytes: Uint8Array; ms: number; id: string }> {
    const requested = await requestExport(ctx, bookId, input, { enqueue: async () => undefined });
    const t = performance.now();
    const outcome = await executeExportBuild({ workspaceId: ctx.workspaceId, exportId: requested.id }, deps);
    const ms = performance.now() - t;
    expect(outcome).toMatchObject({ status: 'READY' });
    const url = new URL((await issueExportDownload(ctx, bookId, requested.id, 'https://app.example')).url);
    const served = await serveExportDownload(ctx, bookId, requested.id, { expires: url.searchParams.get('expires'), sig: url.searchParams.get('sig') }, { storage });
    return { bytes: new Uint8Array(served.bytes), ms, id: requested.id };
}

const textOf = (xml: Uint8Array) => new TextDecoder().decode(xml).replace(/<[^>]+>/g, ' ');
const wordsIn = (s: string) => s.split(/\s+/).filter((w) => /[a-z]/i.test(w)).length;

it(`builds a ${WORDS}-word manuscript as a DOCX in under ${BUILD_BOUND_MS / 1000} s`, async () => {
    const { bytes, ms } = await build({ kind: 'MANUSCRIPT_DOCX' });
    results['manuscript DOCX'] = { ms, bytes: bytes.byteLength };
    // A load test over an empty file proves nothing: the words are all there.
    expect(wordsIn(textOf(readZip(bytes, LIMITS).get('word/document.xml')!))).toBeGreaterThanOrEqual(seeded.words * 0.95);
    expect(ms).toBeLessThan(BUILD_BOUND_MS);
});

it(`builds it as an EPUB 3 (checked) in under ${BUILD_BOUND_MS / 1000} s`, async () => {
    const { bytes, ms, id } = await build({ kind: 'EPUB' });
    results[`EPUB (EPUBCheck ${realChecker ? 'real' : 'stand-in'})`] = { ms, bytes: bytes.byteLength };
    const files = readZip(bytes, LIMITS);
    const words = [...files.entries()].filter(([name]) => /section-\d+\.xhtml$/.test(name)).reduce((n, [, b]) => n + wordsIn(textOf(b)), 0);
    expect(words).toBeGreaterThanOrEqual(seeded.words * 0.95);
    const row = await runWithoutRls({ reason: 'test' }, (db) => db.export.findUniqueOrThrow({ where: { id }, select: { validation: true } }));
    expect(row.validation).toMatchObject({ passed: true });
    expect(ms).toBeLessThan(BUILD_BOUND_MS);
});

it(`builds a ${ELEMENTS}-entry bible as its Markdown bundle in under ${BUILD_BOUND_MS / 1000} s`, async () => {
    const { bytes, ms } = await build({ kind: 'BIBLE_MARKDOWN' });
    results['bible Markdown'] = { ms, bytes: bytes.byteLength };
    const entries = [...readZip(bytes, LIMITS).keys()].filter((n) => n.endsWith('.md') && !n.endsWith('_index.md') && n !== 'book.md');
    expect(entries.length).toBe(ELEMENTS);
    expect(ms).toBeLessThan(BUILD_BOUND_MS);
});

/**
 * The parse workers' bounds (Phase 4.0, D26): a worker's heap limit does not
 * bound the typed arrays a decoder fills, so the parent watches the worker's
 * heap AND external memory and stops it past `memoryMb`; mammoth never runs
 * on the request's thread; at most `PARSE_WORKERS_MAX` workers run in a
 * process at once; and the image copies every worker script, from the path
 * the code reads it at.
 */
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { readZip, readZipPaced } from '@/lib/archive/zip';
import { readDocxHtml, DOCX_TEXT_LIMITS, docxWorkerPath } from '@/lib/sources/docx-text';
import { parseSource, SOURCE_ZIP_LIMITS } from '@/lib/sources/parse';
import { _parseWorkerSlots, PARSE_WORKERS_MAX, runParseWorker } from '@/lib/sources/parse-worker';
import { PDF_TEXT_LIMITS, pdfWorkerPath, readPdfText } from '@/lib/sources/pdf-text';
import { makeDocx, makePdf, makePdfStreamBomb } from '../../helpers/source-files';

// Mammoth may load only inside the worker (its own module graph, outside Jest's registry): loading it on this thread fails the suite.
jest.mock('mammoth', () => {
    throw new Error('mammoth was loaded on the request’s thread');
});

const REPO_ROOT = path.resolve(__dirname, '../../..');

describe('the parse workers', () => {
    it('stop a PDF decompression bomb by its memory, not only its heap (a small file inflating far past the bound)', async () => {
        const bomb = makePdfStreamBomb(160);
        expect(bomb.byteLength).toBeLessThan(1024 * 1024);
        expect(await readPdfText(bomb, { ...PDF_TEXT_LIMITS, memoryMb: 48 })).toEqual({ ok: false, reason: 'SOURCE_TOO_LONG' });
    }, 30_000);

    it('run mammoth in a worker, never on the request’s thread, and stop a heavy DOCX by its memory or its size', async () => {
        const docx = makeDocx(Array.from({ length: 20_000 }, (_, i) => ({ para: `Paragraph ${i} of a long draft about Wren.` })));
        const read = await parseSource(docx, 'long.docx');
        expect(read.blocks).toHaveLength(20_000);
        expect(await readDocxHtml(readZip(docx, SOURCE_ZIP_LIMITS), { ...DOCX_TEXT_LIMITS, memoryMb: 16 })).toEqual({ ok: false, reason: 'SOURCE_TOO_LONG' });
        expect(await readDocxHtml(readZip(docx, SOURCE_ZIP_LIMITS), { ...DOCX_TEXT_LIMITS, maxChars: 1_000 })).toEqual({ ok: false, reason: 'SOURCE_TOO_LONG' });
    }, 60_000);

    it('run at most PARSE_WORKERS_MAX at once; the rest wait their turn and still read', async () => {
        const pdf = await makePdf(['Wren never learned to swim.']);
        let peak = 0;
        const watch = setInterval(() => (peak = Math.max(peak, _parseWorkerSlots().running)), 5);
        try {
            const results = await Promise.all(Array.from({ length: PARSE_WORKERS_MAX + 2 }, () => readPdfText(pdf)));
            expect(results.every((r) => r.ok && r.pages.join(' ').includes('Wren never learned to swim.'))).toBe(true);
        } finally {
            clearInterval(watch);
        }
        expect(peak).toBeLessThanOrEqual(PARSE_WORKERS_MAX);
        expect(peak).toBeGreaterThan(0);
        expect(_parseWorkerSlots()).toEqual({ running: 0, waiting: 0 });
    }, 60_000);

    it('move the entries the caller gives away to the worker, each over a buffer of its own, and copy anything else, never taking the caller’s bytes (A-40)', async () => {
        const docx = makeDocx([{ para: 'Wren never learned to swim.' }]);
        // Given away, as parse.ts gives readZipPaced's entries: each moved, so the web process holds none while mammoth reads.
        const given = await readZipPaced(docx, SOURCE_ZIP_LIMITS);
        const views = [...given.values()];
        const read = await readDocxHtml(given, DOCX_TEXT_LIMITS, { transfer: true });
        expect(read).toEqual({ ok: true, html: '<p>Wren never learned to swim.</p>' });
        expect(views.every((v) => v.byteLength === 0)).toBe(true);
        // Not given away: copied, every entry the caller's still.
        const kept = await readZipPaced(docx, SOURCE_ZIP_LIMITS);
        const before = [...kept.values()].map((v) => v.byteLength);
        expect((await readDocxHtml(kept)).ok).toBe(true);
        expect([...kept.values()].map((v) => v.byteLength)).toEqual(before);
        // Given away, but over buffers that hold more than the entry (readZip's views, a Buffer from the shared pool, a
        // view into a larger buffer): copied, never moved, so nothing beside them is taken.
        const views2 = readZip(docx, SOURCE_ZIP_LIMITS);
        const larger = Buffer.concat([Buffer.alloc(16, 1), Buffer.from(views2.get('word/document.xml')!)]);
        views2.set('word/document.xml', larger.subarray(16));
        const sizes = [...views2.values()].map((v) => v.byteLength);
        expect((await readDocxHtml(views2, DOCX_TEXT_LIMITS, { transfer: true })).ok).toBe(true);
        expect([...views2.values()].map((v) => v.byteLength)).toEqual(sizes);
        expect(larger.byteLength).toBe(16 + views2.get('word/document.xml')!.byteLength);
        // A PDF's bytes stay the caller's (a Buffer's `slice` is a view: moving it would take them).
        const pdf = Buffer.from(await makePdf(['Wren never learned to swim.']));
        expect((await readPdfText(pdf)).ok).toBe(true);
        expect(pdf.byteLength).toBeGreaterThan(0);
    }, 60_000);

    it('give mammoth the entries as its package: a part not among them is read as missing, never fetched from anywhere else', async () => {
        const entries = readZip(makeDocx([{ para: 'Wren never learned to swim.' }]), SOURCE_ZIP_LIMITS);
        entries.delete('word/document.xml');
        expect(await readDocxHtml(entries)).toEqual({ ok: false, reason: 'SOURCE_PARSE_FAILED' });
    }, 60_000);

    it('are each copied into the image’s runner stage, at the fixed path the code reads them from', () => {
        const dockerfile = fs.readFileSync(path.join(REPO_ROOT, 'Dockerfile'), 'utf8');
        const runner = dockerfile.slice(dockerfile.indexOf('AS runner'));
        expect(runner).toMatch(/^WORKDIR \/app$/m);
        for (const script of [pdfWorkerPath('/app'), docxWorkerPath('/app')]) {
            const relative = path.relative('/app', script);
            expect(fs.existsSync(path.join(REPO_ROOT, relative))).toBe(true);
            expect(runner).toContain(`COPY --from=builder /app/${relative} ./${relative}`);
        }
    });
});

describe('the memory watchdog of a worker held in a native call (4.H-a, #57 item 7)', () => {
    const script = path.join(REPO_ROOT, 'tests/fixtures/workers/native-spike-worker.mjs');
    let dir: string;
    beforeAll(() => {
        dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ink-spike-'));
    });
    afterAll(() => fs.rmSync(dir, { recursive: true, force: true }));

    /** Blocks this thread for `ms`, as a busy event loop does: nothing queued on it runs meanwhile. */
    function holdThisThread(ms: number): void {
        Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms);
    }

    /** Ends the child the fixture started (a terminated worker stays in its native call until the call ends). */
    function endChild(pidFile: string): void {
        const pid = Number(fs.readFileSync(pidFile, 'utf8').trim());
        if (Number.isInteger(pid) && pid > 0) {
            try {
                process.kill(pid, 'SIGKILL');
            } catch {
                // already gone
            }
        }
    }

    // It runs first: the worker the next test stops stays in its native call until the call ends, and the output that
    // call then copies would count against a worker measured after it.
    it('a worker that only waits in a native call (no memory) is not stopped by the stall alone', async () => {
        const pidFile = path.join(dir, 'wait.pid');
        const outcome = await runParseWorker(script, { bytes: 1, holdSeconds: 1, pidFile }, { timeoutMs: 45_000, heapMb: 64, memoryMb: 160 });
        expect(outcome).toEqual({ kind: 'message', message: { ok: true, length: 1 } });
    }, 60_000);

    // The only test here whose worker is left in its native call (its memory is freed after it), so it runs last.
    it('is stopped by its memory while its heap read cannot be answered, long before its deadline, whatever this thread does meanwhile (A-96)', async () => {
        const pidFile = path.join(dir, 'spike.pid');
        // This thread holds 256 MB of its own, touched.
        const own = new ArrayBuffer(256 * 1024 * 1024);
        new Uint8Array(own).fill(1);
        // 256 MB collected inside one blocking spawn, then held there: the worker never answers a heap read.
        // The deadline is loose on purpose. This failed once in a full unit run on a loaded machine (a load average of
        // about ten) and passed alone: a deadline reached before the worker's 256 MB are resident answers TIMEOUT, and a
        // loaded machine can take long to produce them. The watchdog's answer does not depend on the deadline (it stops
        // the worker within a poll of the memory being resident, however long that takes), so the deadline sits far past
        // it, and the child sleeps past the deadline so the worker is still in its native call when it is measured.
        const running = runParseWorker(script, { bytes: 256 * 1024 * 1024, holdSeconds: 120, pidFile }, { timeoutMs: 90_000, heapMb: 64, memoryMb: 64 });
        // The worker is created in the microtasks above. Then, while it runs ahead on its own thread, this thread lets its
        // own memory go (the process's resident memory falls by as much as the worker's spike adds, as when the web
        // process collects its garbage) and is held for two seconds (a GC pause, another request's work) before it hears
        // the worker come online. Measured from 'online', or as the whole process's resident memory, the worker's 256 MB
        // were hidden and it ran to its deadline.
        setImmediate(() => {
            own.transfer(0);
            holdThisThread(2_000);
        });
        const outcome = await running;
        endChild(pidFile);
        // Before 4.H-a the parent was blind until the deadline: TIMEOUT, never MEMORY.
        expect(outcome).toEqual({ kind: 'MEMORY' });
        expect(_parseWorkerSlots()).toEqual({ running: 0, waiting: 0 });
    }, 120_000);
});

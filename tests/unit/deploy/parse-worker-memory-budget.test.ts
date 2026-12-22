/**
 * The parse workers' memory budget (A-40). A parse worker (`src/lib/sources/parse-worker.ts`) is a THREAD of the web
 * process, so everything it holds is charged to the web container's cgroup, beside the main thread's heap. Its bounds
 * were set on their own: two workers at 768 MB each, so two hostile PDFs uploaded at once took the Mac Mini's web
 * container (1280m) past its limit, and the kernel's OOM killer took the whole web tier, every user's requests with it.
 *
 * So, on EVERY host the production stack runs on (the base file, and the Mac Mini's override of it): the workers that
 * may run at once, each at the most it can hold before the parent's watchdog stops it, plus the web process's stated
 * V8 heap, must fit under the web service's mem_limit.
 *
 * What a worker can hold is its reader's memory bound plus:
 *   - for the PDF reader, the bound AGAIN: pdf.js grows a decode buffer by doubling, and the doubled buffer is
 *     allocated (and then written) before the next read of the worker's memory can see it; with the old buffer
 *     still alive that is at most about twice the bound (measured: 161 MB above the baseline at a 128 MB bound);
 *   - for the DOCX reader, nothing again: the archive it reads is handed over whole and was sized by `readZip`,
 *     and mammoth's DOM is heap, read at its interrupt points (measured: 304 MB at a 256 MB bound, 367 at 320);
 *   - for both, `WORKER_FIXED_MB`: the worker's isolate, its reader's code and one poll of allocation (measured
 *     33 to 48 MB above the bound).
 * A reader's V8 heap cap must stand within its bound, or the bound would not be what the parent watches.
 */
import { readFileSync } from 'node:fs';
import * as path from 'node:path';
import { parse } from 'yaml';
import { DOCX_TEXT_LIMITS } from '@/lib/sources/docx-text';
import { PARSE_WORKERS_MAX } from '@/lib/sources/parse-worker';
import { PDF_TEXT_LIMITS } from '@/lib/sources/pdf-text';
import { REPO_ROOT } from '../../helpers/repo-files';

/** A worker's isolate, its reader's code and one poll of allocation, beyond its bound (measured up to 48 MB). */
const WORKER_FIXED_MB = 64;

interface Service {
    mem_limit?: string;
    environment?: Record<string, string>;
}
type ComposeFile = { services: Record<string, Service> };
const read = (file: string): ComposeFile => parse(readFileSync(path.join(REPO_ROOT, file), 'utf8'), { merge: true }) as ComposeFile;
const base = read('deploy/docker-compose.prod.yml');
const mac = read('deploy/docker-compose.mac.yml');

function megabytes(v: string | undefined, what: string): number {
    const m = /^(\d+)m$/.exec(v ?? '');
    if (!m) throw new Error(`${what}: expected a size in MB (e.g. 1536m), read ${String(v)}`);
    return Number(m[1]);
}

/** The web service as each host runs it: the base file, with the Mac's override merged over it where it says anything. */
const hosts: Array<[string, Service]> = [
    ['the VM (base file)', base.services.web],
    ['the Mac Mini (base + mac override)', { ...base.services.web, ...(mac.services.web ?? {}), environment: { ...(base.services.web.environment ?? {}), ...(mac.services.web?.environment ?? {}) } }],
];

/** The most one worker of each reader can hold, in MB. */
const readers: Array<[string, number]> = [
    ['PDF', 2 * PDF_TEXT_LIMITS.memoryMb + WORKER_FIXED_MB],
    ['DOCX', DOCX_TEXT_LIMITS.memoryMb + WORKER_FIXED_MB],
];
const worstWorker = Math.max(...readers.map(([, mb]) => mb));

describe('the parse workers’ memory budget (A-40)', () => {
    it.each(hosts)('on %s, the workers that may run at once at their worst + the stated V8 heap fit under the web service’s mem_limit', (_host, web) => {
        const limit = megabytes(web.mem_limit, 'web mem_limit');
        const heapMatch = /--max-old-space-size=(\d+)/.exec(web.environment?.NODE_OPTIONS ?? '');
        // The heap must be STATED: an unstated one is sized by V8 from the container's memory, which the budget cannot see.
        expect(heapMatch).not.toBeNull();
        const heap = Number(heapMatch![1]);
        const used = PARSE_WORKERS_MAX * worstWorker + heap;
        const sum = `${PARSE_WORKERS_MAX} × ${worstWorker} (worst worker: ${readers.map(([r, mb]) => `${r} ${mb}`).join(', ')}) + ${heap} (heap) = ${used} MB of ${limit} MB`;
        expect([sum, used <= limit]).toEqual([sum, true]);
    });

    it('each reader’s V8 heap cap stands within the memory bound the parent watches', () => {
        for (const limits of [PDF_TEXT_LIMITS, DOCX_TEXT_LIMITS]) expect(limits.heapMb).toBeLessThanOrEqual(limits.memoryMb);
    });

    it('still reads what a long book needs: a 150,000-word PDF (about 61 MB) and a Word manuscript of that length (about 170 MB)', () => {
        // The measurements the bounds rest on (A-40, through the real workers): a bound below them refuses real books.
        expect(PDF_TEXT_LIMITS.memoryMb).toBeGreaterThanOrEqual(2 * 61);
        expect(DOCX_TEXT_LIMITS.memoryMb).toBeGreaterThanOrEqual(Math.ceil(1.5 * 170));
    });
});

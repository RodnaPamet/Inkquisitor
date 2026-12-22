/**
 * The source readers' memory, in the web container (A-40 and its review). A parse worker is a THREAD of the web process,
 * so everything a reader holds is charged to the web container's cgroup, beside the main thread's V8 heap and Node's
 * memory outside it; at the container's mem_limit the kernel's OOM killer takes the whole web tier.
 *
 * The first version of this budget counted the workers and the heap only, and passed: it certified a fit that does not
 * exist (the review: with Node's memory outside its heap, as the exporter's budget counts it, both hosts fail; and it
 * left out the uploads and archives in flight). So it no longer claims a fit. `src/lib/launch/web-memory-budget.ts` is
 * the honest sum, every term a cap or a measured worst case, and the launch checklist's `web-memory` gate judges it from
 * the compose files as committed: it FAILS until the deployment makes the room (an owner decision: a larger web
 * mem_limit, a smaller web heap, or the readers in a container of their own), which no change to the readers' bounds
 * may buy back, since they are sized to read a 150,000-word Word manuscript (tests/unit/sources/realistic-docx.test.ts).
 *
 * What this test holds: that the sum is built from the bounds the code enforces (a bound raised raises the sum), that
 * each host's figures are read from the compose files, and that the gate reports exactly the hosts the sum does not fit.
 */
import { readFileSync } from 'node:fs';
import * as path from 'node:path';
import { LAUNCH_GATES, type RepoGate } from '@/lib/launch/checklist';
import { NODE_NON_HEAP_HEADROOM_MB, parseMemoryWorstCase, webMemoryBudget, WebMemoryReadError, WORKER_BEYOND_BOUND_MB } from '@/lib/launch/web-memory-budget';
import { DOCX_TEXT_LIMITS } from '@/lib/sources/docx-text';
import { SOURCE_ZIP_LIMITS } from '@/lib/sources/parse';
import { PARSE_WAITING_MAX, PARSE_WORKERS_MAX } from '@/lib/sources/parse-worker';
import { PDF_TEXT_LIMITS } from '@/lib/sources/pdf-text';
import { SOURCE_UPLOAD_MAX_BYTES } from '@/lib/sources/vocabulary';
import { passingRepo } from '../../helpers/launch';
import { REPO_ROOT } from '../../helpers/repo-files';

const MiB = 1024 * 1024;
const base = readFileSync(path.join(REPO_ROOT, 'deploy/docker-compose.prod.yml'), 'utf8');
const mac = readFileSync(path.join(REPO_ROOT, 'deploy/docker-compose.mac.yml'), 'utf8');

describe('the source readers’ memory in the web container (A-40 and its review)', () => {
    it('is summed from the bounds the code enforces: each worker at its worst, each read’s upload and archive, the reads that wait', () => {
        const parse = parseMemoryWorstCase();
        // pdf.js grows a decode buffer by doubling; the DOCX reader's memory does not.
        expect(parse.readers).toEqual({ pdf: 2 * PDF_TEXT_LIMITS.memoryMb + WORKER_BEYOND_BOUND_MB, docx: DOCX_TEXT_LIMITS.memoryMb + WORKER_BEYOND_BOUND_MB });
        expect(parse.archiveMb).toBe(Math.ceil((2 * SOURCE_ZIP_LIMITS.maxTotalBytes) / MiB));
        expect(parse.uploadMb).toBe(Math.ceil(SOURCE_UPLOAD_MAX_BYTES / MiB));
        expect(parse.runningMb).toBe(parse.uploadMb + Math.max(parse.readers.pdf, parse.readers.docx, parse.archiveMb));
        expect(parse.totalMb).toBe(PARSE_WORKERS_MAX * parse.runningMb + PARSE_WAITING_MAX * parse.uploadMb);
        // The queue is bounded: past it a read is refused at once rather than holding its upload.
        expect(Number.isInteger(PARSE_WAITING_MAX) && PARSE_WAITING_MAX >= 0).toBe(true);
    });

    it('each reader’s V8 heap cap stands within the memory bound the parent watches', () => {
        for (const limits of [PDF_TEXT_LIMITS, DOCX_TEXT_LIMITS]) expect(limits.heapMb).toBeLessThanOrEqual(limits.memoryMb);
    });

    it('the PDF reader still reads a long book’s text layer (a 150,000-word novel peaked at about 61 MB, doubled)', () => {
        expect(PDF_TEXT_LIMITS.memoryMb).toBeGreaterThanOrEqual(2 * 61);
    });

    it('reads each host’s mem_limit and stated V8 heap from the compose files, and sums heap + Node outside its heap + the readers', () => {
        const hosts = webMemoryBudget(base, mac);
        expect(hosts.map((h) => h.host)).toEqual(['the VM', 'the Mac Mini']);
        const parse = parseMemoryWorstCase().totalMb;
        for (const h of hosts) {
            expect(h.headroomMb).toBe(NODE_NON_HEAP_HEADROOM_MB);
            expect(h.parseMb).toBe(parse);
            expect(h.usedMb).toBe(h.heapMb + NODE_NON_HEAP_HEADROOM_MB + parse);
            expect(h.fits).toBe(h.usedMb <= h.limitMb);
        }
        // The Mac Mini's figures are its override's.
        expect(hosts[1]).toMatchObject({ limitMb: 1280, heapMb: 896 });
        // A heap the compose file does not state cannot be budgeted.
        expect(() => webMemoryBudget(base.replace(/NODE_OPTIONS: --max-old-space-size=1024\n/, 'NODE_OPTIONS: --enable-source-maps\n'), '')).toThrow(WebMemoryReadError);
    });

    it('the launch checklist’s web-memory gate reports exactly the hosts the sum does not fit, and passes only when both fit', () => {
        const gate = LAUNCH_GATES.find((g): g is RepoGate => g.id === 'web-memory' && g.kind === 'REPO')!;
        const hosts = webMemoryBudget(base, mac);
        const verdict = gate.judge({ ...passingRepo(), webMemory: { hosts } }, '2026-12-22');
        expect(verdict.reasons.map((r) => r.detail?.split(':')[0])).toEqual(hosts.filter((h) => !h.fits).map((h) => h.host));
        expect(verdict.reasons.every((r) => r.code === 'WEB_MEMORY_OVER_LIMIT')).toBe(true);
        expect(gate.judge({ ...passingRepo(), webMemory: { hosts: hosts.map((h) => ({ ...h, fits: true })) } }, '2026-12-22').reasons).toEqual([]);
        expect(gate.judge({ ...passingRepo(), webMemory: { problem: 'HEAP_NOT_STATED' } }, '2026-12-22').reasons).toEqual([{ code: 'WEB_MEMORY_UNREADABLE', detail: 'HEAP_NOT_STATED' }]);
    });
});

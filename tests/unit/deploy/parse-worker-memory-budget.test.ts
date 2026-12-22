/**
 * The source readers' memory, in the web container (A-40 and its reviews). A parse worker is a THREAD of the web
 * process, so everything a reader holds is charged to the web container's cgroup, beside the main thread's V8 heap and
 * Node's memory outside it; at the container's mem_limit the kernel's OOM killer takes the whole web tier.
 *
 * `src/lib/launch/web-memory-budget.ts` is the honest sum, every term a cap or a measured worst case: the stated heap,
 * Node outside it, what the uploads in flight may hold (each charged twice its size by its admission, because Next has
 * gathered the body before the route copies it: `upload-admission.ts`, tests/unit/platform/proxy-body-clone.test.ts) and
 * the worker's pool at its worst (a DOCX's entries moved into its worker, so the worker's bound counts them). The launch
 * checklist's `web-memory` gate judges it from the compose files as committed. Owner decision 4 (2026-12-22) made the
 * room in the deployment, the readers' bounds staying sized to read a 150,000-word Word manuscript
 * (tests/unit/sources/realistic-docx.test.ts): the gate PASSES on both hosts, and this test holds that.
 *
 * What this test holds: that the sum is built from the bounds the code enforces (a bound raised raises the sum), that
 * each host's figures are read from the compose files, that the gate reports exactly the hosts the sum does not fit,
 * and that the committed files fit.
 */
import { readFileSync } from 'node:fs';
import * as path from 'node:path';
import { LAUNCH_GATES, type RepoGate } from '@/lib/launch/checklist';
import { NODE_NON_HEAP_HEADROOM_MB, parseMemoryWorstCase, webMemoryBudget, WebMemoryReadError, WORKER_BEYOND_BOUND_MB } from '@/lib/launch/web-memory-budget';
import { DOCX_TEXT_LIMITS } from '@/lib/sources/docx-text';
import { SOURCE_ZIP_LIMITS } from '@/lib/sources/parse';
import { PARSE_WAITING_MAX, PARSE_WORKERS_MAX } from '@/lib/sources/parse-worker';
import { SMALL_UPLOAD_RESERVE_BYTES, UPLOAD_COPIES, UPLOAD_MEMORY_IN_ALL_BYTES, UPLOAD_MEMORY_MAX_BYTES, UPLOADS_IN_FLIGHT_MAX } from '@/lib/sources/upload-admission';
import { PDF_TEXT_LIMITS } from '@/lib/sources/pdf-text';
import { SOURCE_UPLOAD_MAX_BYTES } from '@/lib/sources/vocabulary';
import { passingRepo } from '../../helpers/launch';
import { REPO_ROOT } from '../../helpers/repo-files';

const MiB = 1024 * 1024;
const base = readFileSync(path.join(REPO_ROOT, 'deploy/docker-compose.prod.yml'), 'utf8');
const mac = readFileSync(path.join(REPO_ROOT, 'deploy/docker-compose.mac.yml'), 'utf8');

describe('the source readers’ memory in the web container (A-40 and its review)', () => {
    it('is summed from the bounds the code enforces: every upload in flight, and the worker’s pool at its worst', () => {
        const parse = parseMemoryWorstCase();
        // pdf.js grows a decode buffer by doubling; the DOCX reader's memory does not.
        expect(parse.readers).toEqual({ pdf: 2 * PDF_TEXT_LIMITS.memoryMb + WORKER_BEYOND_BOUND_MB, docx: DOCX_TEXT_LIMITS.memoryMb + WORKER_BEYOND_BOUND_MB });
        // An archive's entries, each in a buffer of its own with one spare byte (readZipPaced), and no archive rebuilt beside them.
        expect(parse.archiveMb).toBe(Math.ceil((SOURCE_ZIP_LIMITS.maxTotalBytes + SOURCE_ZIP_LIMITS.maxEntries) / MiB));
        expect(parse.uploadMb).toBe(Math.ceil(SOURCE_UPLOAD_MAX_BYTES / MiB));
        // What the uploads admitted may hold at once (scanned, waiting or being read): each charged at its size twice,
        // the body Next gathered before the route ran and the buffer the route copies it into; the small-upload reserve
        // beside the main charge is counted too.
        expect(UPLOAD_COPIES).toBe(2);
        expect(UPLOAD_MEMORY_IN_ALL_BYTES).toBe(UPLOAD_MEMORY_MAX_BYTES + SMALL_UPLOAD_RESERVE_BYTES);
        expect(SMALL_UPLOAD_RESERVE_BYTES).toBeGreaterThan(0);
        expect(parse.uploadsMb).toBe(Math.ceil(UPLOAD_MEMORY_IN_ALL_BYTES / MiB));
        // At least one upload at the bound is admitted beside another, both held twice.
        expect(UPLOAD_MEMORY_MAX_BYTES).toBeGreaterThanOrEqual(2 * UPLOAD_COPIES * SOURCE_UPLOAD_MAX_BYTES);
        expect(parse.runningMb).toBe(Math.max(parse.readers.pdf, parse.readers.docx, parse.archiveMb));
        expect(parse.totalMb).toBe(parse.uploadsMb + PARSE_WORKERS_MAX * parse.runningMb);
        // The uploads in flight include every read the worker's pool holds (running and waiting), and leave a text read room.
        expect(UPLOADS_IN_FLIGHT_MAX).toBeGreaterThan(PARSE_WORKERS_MAX + PARSE_WAITING_MAX);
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
        expect(hosts[1]).toMatchObject({ limitMb: 2112, heapMb: 896 });
        expect(hosts[0]).toMatchObject({ limitMb: 2240, heapMb: 1024 });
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
        // A host that does not fit is named.
        const tight = webMemoryBudget(base.replace(/mem_limit: 2240m/, 'mem_limit: 1536m'), mac);
        expect(gate.judge({ ...passingRepo(), webMemory: { hosts: tight } }, '2026-12-22').reasons.map((r) => r.detail?.split(':')[0])).toEqual(['the VM']);
    });

    it('fits on both hosts as committed (owner decision 4): the gate passes on these compose files', () => {
        const hosts = webMemoryBudget(base, mac);
        expect(hosts.map((h) => [h.host, h.fits])).toEqual([
            ['the VM', true],
            ['the Mac Mini', true],
        ]);
        const gate = LAUNCH_GATES.find((g): g is RepoGate => g.id === 'web-memory' && g.kind === 'REPO')!;
        expect(gate.judge({ ...passingRepo(), webMemory: { hosts } }, '2026-12-22').reasons).toEqual([]);
    });
});

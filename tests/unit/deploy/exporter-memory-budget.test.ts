/**
 * The exporter's memory budget (issue #96 review, owner decision 2026-12-12: fit the tools' caps under the
 * container). The tools' tmpfs pages and their processes are charged to the exporter container's cgroup, beside the
 * exporter's own Node process and its /tmp. A cap above the container's mem_limit is no cap: the kernel's OOM killer
 * fires first (possibly on Node itself), nothing is named, and the export is left RUNNING. So, on EVERY host the
 * production stack runs on (the base file, and the Mac Mini's override of it), the larger tool cap (one export runs
 * one tool at a time: the exporter's queue has a concurrency of 1), plus the exporter's stated V8 heap, plus the size
 * of its /tmp, plus a stated headroom for Node's memory outside its heap, must fit under the exporter's mem_limit.
 * docs/exporter-sandbox.md, "Fitting the container", records the measured peaks this rests on.
 */
import { readFileSync } from 'node:fs';
import * as path from 'node:path';
import { parse } from 'yaml';
import { RENDER_LIMITS } from '@/lib/export/chromium-pdf';
import { EPUBCHECK_LIMITS, heapFor } from '@/lib/export/epubcheck';
import { REPO_ROOT } from '../../helpers/repo-files';

const MiB = 1024 * 1024;
/**
 * Node's memory outside its V8 heap (code, the bundle, Buffers, the native heap), with the kernel's own share of the
 * cgroup: measured at about 220 MiB of RSS above the heap while the exporter's modules built and checked the
 * 150,000-word load book; 256 MiB is the least headroom the budget may leave.
 */
const HEADROOM_MIN_BYTES = 256 * MiB;

interface Service {
    mem_limit?: string;
    environment?: Record<string, string>;
    tmpfs?: string[];
}
type ComposeFile = { services: Record<string, Service> };
const read = (file: string): ComposeFile => parse(readFileSync(path.join(REPO_ROOT, file), 'utf8'), { merge: true }) as ComposeFile;
const base = read('deploy/docker-compose.prod.yml');
const mac = read('deploy/docker-compose.mac.yml');

function megabytes(v: string | undefined, what: string): number {
    const m = /^(\d+)m$/.exec(v ?? '');
    if (!m) throw new Error(`${what}: expected a size in MB (e.g. 2048m), read ${String(v)}`);
    return Number(m[1]) * MiB;
}

/** The exporter as each host runs it: the base file, with the Mac's override merged over it where it says anything. */
const hosts: Array<[string, Service]> = [
    ['the VM (base file)', base.services.exporter],
    ['the Mac Mini (base + mac override)', { ...base.services.exporter, ...(mac.services.exporter ?? {}), environment: { ...(base.services.exporter.environment ?? {}), ...(mac.services.exporter?.environment ?? {}) } }],
];

const toolCap = Math.max(RENDER_LIMITS.memoryBytes, EPUBCHECK_LIMITS.memoryBytes);

describe('the exporter’s memory budget', () => {
    it.each(hosts)('on %s, the larger tool cap + the stated V8 heap + /tmp + headroom fit under the exporter’s mem_limit', (_host, exporter) => {
        const limit = megabytes(exporter.mem_limit, 'exporter mem_limit');
        const heapMatch = /--max-old-space-size=(\d+)/.exec(exporter.environment?.NODE_OPTIONS ?? '');
        // The heap must be STATED: an unstated one is sized by V8 from the container's memory, which the budget cannot see.
        expect(heapMatch).not.toBeNull();
        const heap = Number(heapMatch![1]) * MiB;
        const tmp = (exporter.tmpfs ?? []).map((t) => /^\/tmp:size=(\d+)m$/.exec(t)).find(Boolean);
        // /tmp must be SIZED: an unsized tmpfs may take half the host's memory, all of it charged here.
        expect(tmp).toBeTruthy();
        const tmpBytes = Number(tmp![1]) * MiB;
        const used = toolCap + heap + tmpBytes;
        const sum = `${toolCap / MiB} (tool) + ${heap / MiB} (heap) + ${tmpBytes / MiB} (/tmp) = ${used / MiB} MiB of ${limit / MiB} MiB`;
        expect([sum, limit - used >= HEADROOM_MIN_BYTES]).toEqual([sum, true]);
    });

    it('each tool’s private directory and heap fit inside its own cap', () => {
        for (const limits of [RENDER_LIMITS, EPUBCHECK_LIMITS]) expect(limits.diskBytes).toBeLessThan(limits.memoryBytes);
        // The JVM's heap is half of what its directory leaves, so a full heap and a full directory are under its cap.
        expect(heapFor(EPUBCHECK_LIMITS) * MiB + EPUBCHECK_LIMITS.diskBytes).toBeLessThan(EPUBCHECK_LIMITS.memoryBytes);
    });
});

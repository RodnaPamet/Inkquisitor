/**
 * THE WEB CONTAINER'S MEMORY, WITH THE SOURCE READERS IN IT (A-40 and its reviews).
 *
 * A source upload is read in the web process: its parse workers are THREADS of it (`src/lib/sources/parse-worker.ts`),
 * so everything a reader holds is charged to the web container's cgroup, beside the main thread's V8 heap and Node's
 * own memory outside it. At the container's mem_limit the kernel's OOM killer takes the WHOLE web tier, every user's
 * requests with it. So, on each host the production stack runs on, the honest sum is:
 *
 *   the web process's stated V8 heap (--max-old-space-size)
 *   + Node's memory outside its heap (`NODE_NON_HEAP_HEADROOM_MB`: code, the bundle, Buffers, the native heap)
 *   + the source readers at their worst (`parseMemoryWorstCase`):
 *       the memory the uploads in flight may hold (`UPLOAD_MEMORY_IN_ALL_BYTES`, `src/lib/sources/upload-admission.ts`:
 *       the main charge, `UPLOAD_MEMORY_MAX_BYTES`, and the small-upload reserve beside it, `SMALL_UPLOAD_RESERVE_BYTES`):
 *       each upload, from its admission to the end of its read (scanned, waiting for a reader, being read), is charged
 *       `UPLOAD_COPIES` (two) times its declared size, because the route copies the chunks the body arrives in into
 *       one buffer of its own and only the collector frees the chunks; the admission refuses an upload whose charge
 *       would pass what is open to it (the review: uploads being scanned were counted nowhere, and then counted once
 *       while held twice)
 *     + for each read that may run at once in the worker's pool (`PARSE_WORKERS_MAX`), the larger of its worker at
 *       its worst and an archive's inflated entries. A DOCX's entries are MOVED to its worker (`readZipPaced` gives
 *       each a buffer of its own, `docx-text.ts` transfers it), so the worker's bound counts them and the web thread
 *       holds none beside it (the review: a cleared map left 96 MiB to a collection nothing forced while the worker
 *       grew); an EPUB's stay here, and no worker runs beside them
 *     a plain text or Markdown read holds its upload and strings on the main heap: counted above
 *
 * and it must stand at or under the web service's mem_limit. Every term is a CAP or a measured worst case, never a
 * typical figure: a typical web process sits well under its heap cap, but a budget that counted it so would certify a
 * fit that does not exist (the review's finding against the first version of this budget, which counted the workers
 * and the heap only).
 *
 * WHAT IT DOES NOT COUNT (the second round; owner decision 10, and its review). Next 16 gathers the body of every
 * non-GET request its proxy runs for before any of this code runs, and holds it until the request ends. The upload
 * routes are outside the proxy's matcher (src/proxy.ts), so no source upload (`withSourceUpload`: a source, a research
 * attachment, a manuscript import) is held before its admission, and a refused one is never read. Outside the sum:
 *
 *   - every other path's body, still gathered, at most `experimental.proxyClientMaxBodySize` (3 MiB, next.config.mjs:
 *     every such route reads at most 2 MiB) each, whatever the application does, as many at once as the connections
 *     the edge passes (Caddy on the VM, Cloudflare's tunnel on the Mac Mini);
 *   - the upload routes with no admission: the bible bundle import (up to `BUNDLE_UPLOAD_MAX_BYTES`, 20 MiB, read
 *     whole and then unpacked to at most 24 MiB of files), the export cover (up to `COVER_MAX_BYTES`, 10 MiB) and the
 *     concept-note import (a 2 MiB JSON body). Each is read only for a signed-in member holding its key, after the
 *     database's membership check, so how many arrive at once is bounded by the memberships, the mutation tier and
 *     the connections, never by this sum;
 *
 * as docs/deployment.md, "Memory", says.
 *
 * The launch checklist's `web-memory` gate judges it from the compose files AS COMMITTED (`repo-facts.ts`); the readers'
 * bounds are this code's. Pure but for the constants it imports.
 */
import { parse } from 'yaml';
import { DOCX_TEXT_LIMITS } from '@/lib/sources/docx-text';
import { SOURCE_ZIP_LIMITS } from '@/lib/sources/parse';
import { PARSE_WORKERS_MAX } from '@/lib/sources/parse-worker';
import { PDF_TEXT_LIMITS } from '@/lib/sources/pdf-text';
import { UPLOAD_MEMORY_IN_ALL_BYTES } from '@/lib/sources/upload-admission';
import { SOURCE_UPLOAD_MAX_BYTES } from '@/lib/sources/vocabulary';

const MiB = 1024 * 1024;

/**
 * Node's memory outside its V8 heap, with the kernel's own share of the cgroup: the exporter's Node process measured
 * about 220 MiB of RSS above its heap (tests/unit/deploy/exporter-memory-budget.test.ts), and that budget leaves at
 * least 256 MiB; the web process is held to the same.
 */
export const NODE_NON_HEAP_HEADROOM_MB = 256;

/**
 * What a reader's worker holds beyond its bound when the parent stops it: its isolate, its reader's code and one poll
 * of allocation. Measured through the real workers: a hostile DOCX stopped at a 288 MB bound held 362 to 369 MB, at a
 * 576 MB bound 649 MB (about 75 to 81 above); a PDF decode bomb at 128 MB held about 160.
 */
export const WORKER_BEYOND_BOUND_MB = 96;

export interface ParseMemory {
    /** Each reader's worker at its worst, in MB. */
    readers: { pdf: number; docx: number };
    /** The larger of the two. */
    workerMb: number;
    /** An archive's inflated entries on the web thread, at most (each in a buffer of its own: one spare byte apiece). */
    archiveMb: number;
    /** One upload's bytes, as the request holds them. */
    uploadMb: number;
    /** What every upload in flight may hold at once, the reserve's included, each at `UPLOAD_COPIES` times its size (the admission's charges). */
    uploadsMb: number;
    /** One running read in the worker's pool at its worst, beyond its upload: the larger of its worker and its archive. */
    runningMb: number;
    /** All of it: the uploads in flight and `PARSE_WORKERS_MAX` running reads. */
    totalMb: number;
}

/** The source readers at their worst, from their bounds (the header's sum). */
export function parseMemoryWorstCase(): ParseMemory {
    // pdf.js grows a decode buffer by DOUBLING: the doubled buffer is allocated before the next read of the worker's
    // memory can see it, with the old one still alive, so a PDF worker may hold about twice its bound.
    const pdf = 2 * PDF_TEXT_LIMITS.memoryMb + WORKER_BEYOND_BOUND_MB;
    // Nothing the DOCX reader allocates grows by doubling (the entries are handed over whole; mammoth's DOM is heap).
    const docx = DOCX_TEXT_LIMITS.memoryMb + WORKER_BEYOND_BOUND_MB;
    const workerMb = Math.max(pdf, docx);
    const archiveMb = Math.ceil((SOURCE_ZIP_LIMITS.maxTotalBytes + SOURCE_ZIP_LIMITS.maxEntries) / MiB);
    const uploadMb = Math.ceil(SOURCE_UPLOAD_MAX_BYTES / MiB);
    const uploadsMb = Math.ceil(UPLOAD_MEMORY_IN_ALL_BYTES / MiB);
    const runningMb = Math.max(workerMb, archiveMb);
    return { readers: { pdf, docx }, workerMb, archiveMb, uploadMb, uploadsMb, runningMb, totalMb: uploadsMb + PARSE_WORKERS_MAX * runningMb };
}

export interface HostWebMemory {
    host: string;
    /** The web service's mem_limit, in MB. */
    limitMb: number;
    /** Its stated V8 heap, in MB. */
    heapMb: number;
    headroomMb: number;
    parseMb: number;
    /** The sum the header states. */
    usedMb: number;
    fits: boolean;
}

export class WebMemoryReadError extends Error {
    constructor(readonly code: 'COMPOSE_UNREADABLE' | 'NO_WEB_SERVICE' | 'MEM_LIMIT_NOT_IN_MB' | 'HEAP_NOT_STATED') {
        super(code);
        this.name = 'WebMemoryReadError';
    }
}

interface WebService {
    mem_limit?: unknown;
    environment?: unknown;
}

function webServiceOf(text: string, required: boolean): WebService | null {
    let doc: unknown;
    try {
        doc = parse(text, { merge: true });
    } catch {
        throw new WebMemoryReadError('COMPOSE_UNREADABLE');
    }
    const services = (doc as { services?: Record<string, unknown> } | null)?.services;
    const web = services && typeof services === 'object' ? services.web : undefined;
    if (web === undefined || web === null) {
        if (required) throw new WebMemoryReadError('NO_WEB_SERVICE');
        return null;
    }
    if (typeof web !== 'object') throw new WebMemoryReadError('NO_WEB_SERVICE');
    return web as WebService;
}

function megabytes(v: unknown): number {
    const m = typeof v === 'string' ? /^(\d+)m$/.exec(v) : null;
    if (!m) throw new WebMemoryReadError('MEM_LIMIT_NOT_IN_MB');
    return Number(m[1]);
}

function statedHeap(environment: Record<string, unknown>): number {
    // An unstated heap is sized by V8 from the container's memory, which no budget can see.
    const m = /--max-old-space-size=(\d+)/.exec(typeof environment.NODE_OPTIONS === 'string' ? environment.NODE_OPTIONS : '');
    if (!m) throw new WebMemoryReadError('HEAP_NOT_STATED');
    return Number(m[1]);
}

function environmentOf(web: WebService | null): Record<string, unknown> {
    const env = web?.environment;
    return env && typeof env === 'object' && !Array.isArray(env) ? (env as Record<string, unknown>) : {};
}

/**
 * The header's sum on each host: the VM runs the base compose file, the Mac Mini the base file with its override merged
 * over it (deploy/apply.sh adds deploy/docker-compose.mac.yml there). Throws `WebMemoryReadError` naming what it could
 * not read.
 */
export function webMemoryBudget(baseComposeText: string, macComposeText: string): HostWebMemory[] {
    const base = webServiceOf(baseComposeText, true)!;
    const mac = webServiceOf(macComposeText, false);
    const parseMb = parseMemoryWorstCase().totalMb;
    const hostOf = (host: string, limit: unknown, environment: Record<string, unknown>): HostWebMemory => {
        const limitMb = megabytes(limit);
        const heapMb = statedHeap(environment);
        const usedMb = heapMb + NODE_NON_HEAP_HEADROOM_MB + parseMb;
        return { host, limitMb, heapMb, headroomMb: NODE_NON_HEAP_HEADROOM_MB, parseMb, usedMb, fits: usedMb <= limitMb };
    };
    return [
        hostOf('the VM', base.mem_limit, environmentOf(base)),
        hostOf('the Mac Mini', mac?.mem_limit ?? base.mem_limit, { ...environmentOf(base), ...environmentOf(mac) }),
    ];
}

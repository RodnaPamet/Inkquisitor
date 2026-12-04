/**
 * Export test helpers (Phase 6.2): a real PNG of a given size, and an EPUBCheck stand-in whose one sentence carries a
 * caller's marker (so a test can look for it in every place an EPUBCheck sentence must never reach).
 */
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { deflateSync } from 'node:zlib';
import type { EpubcheckResult } from '@/lib/export/epubcheck';
import { requestExport, uploadExportCover } from '@/app-layer/usecases/exports';
import { executeExportBuild } from '@/app-layer/usecases/export-build';
import { LocalStorageProvider } from '@/lib/storage/local-provider';
import type { WorkspaceRequestContext } from '@/app-layer/types';

/**
 * Point FILE_STORAGE_ROOT at a fresh directory for one suite; the returned function puts it back and removes the
 * directory (call it from `afterAll`).
 */
export function withTempStorageRoot(prefix: string): () => void {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), prefix));
    const previous = process.env.FILE_STORAGE_ROOT;
    process.env.FILE_STORAGE_ROOT = root;
    return () => {
        if (previous === undefined) delete process.env.FILE_STORAGE_ROOT;
        else process.env.FILE_STORAGE_ROOT = previous;
        fs.rmSync(root, { recursive: true, force: true });
    };
}

/**
 * One row of each export table for a book whose manuscript holds a scene: a cover, then an EPUB built (its recorded
 * version, its file, an EPUBCheck sentence carrying `mark`). Through the product's own usecases.
 */
export async function seedExports(ctx: WorkspaceRequestContext, bookId: string, mark: string): Promise<{ exportId: string }> {
    const storage = new LocalStorageProvider();
    const clean = async () => ({ status: 'CLEAN' as const, engine: 'test', durationMs: 0 });
    await uploadExportCover(ctx, bookId, png(1600, 2560), { scan: clean, storage });
    const requested = await requestExport(ctx, bookId, { kind: 'EPUB' }, { enqueue: async () => undefined });
    const built = await executeExportBuild({ workspaceId: ctx.workspaceId, exportId: requested.id }, { storage, scan: clean, epubcheck: fakeEpubcheck(false, mark) });
    if (built.status !== 'READY') throw new Error(`the export fixture ended ${String(built.status)} ${String(built.failureReason ?? '')}`);
    return { exportId: requested.id };
}

export function fakeEpubcheck(passed: boolean, mark: string): (bytes: Uint8Array) => Promise<EpubcheckResult> {
    return async () => ({
        checker: 'epubcheck',
        version: 'v-test',
        counts: { fatal: 0, error: passed ? 0 : 1, warning: 1, usage: 0 },
        passed,
        messages: passed ? [{ id: 'PKG-010', severity: 'WARNING', path: null, line: null, column: null }] : [{ id: 'RSC-005', severity: 'ERROR', path: 'EPUB/ch1.xhtml', line: 3, column: 9 }],
        sentences: [passed ? `A warning ${mark}.` : `Error while parsing "${mark}"`],
    });
}

/** A real PNG of `width` × `height` pixels (one colour), small once deflated. */
export function png(width: number, height: number): Buffer {
    const crcTable = Array.from({ length: 256 }, (_, n) => {
        let c = n;
        for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
        return c >>> 0;
    });
    const crc = (buf: Buffer) => {
        let c = 0xffffffff;
        for (const b of buf) c = crcTable[(c ^ b) & 0xff] ^ (c >>> 8);
        return (c ^ 0xffffffff) >>> 0;
    };
    const chunk = (type: string, data: Buffer) => {
        const len = Buffer.alloc(4);
        len.writeUInt32BE(data.length);
        const body = Buffer.concat([Buffer.from(type, 'latin1'), data]);
        const sum = Buffer.alloc(4);
        sum.writeUInt32BE(crc(body));
        return Buffer.concat([len, body, sum]);
    };
    const ihdr = Buffer.alloc(13);
    ihdr.writeUInt32BE(width, 0);
    ihdr.writeUInt32BE(height, 4);
    ihdr[8] = 8; // bit depth
    ihdr[9] = 2; // RGB
    const row = Buffer.alloc(1 + width * 3, 0x60);
    row[0] = 0;
    const raw = Buffer.concat(Array.from({ length: height }, () => row));
    return Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), chunk('IHDR', ihdr), chunk('IDAT', deflateSync(raw)), chunk('IEND', Buffer.alloc(0))]);
}

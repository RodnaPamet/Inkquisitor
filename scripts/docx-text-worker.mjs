/**
 * THE DOCX TEXT WORKER (Phase 4.0, D26): runs mammoth over a DOCX in a worker
 * thread, so a hostile or huge document cannot hold the request's thread or
 * heap. The parent (`src/lib/sources/docx-text.ts`, through
 * `src/lib/sources/parse-worker.ts`) starts it with a memory limit, watches
 * its heap and external memory, and terminates it at its deadline; this file
 * only reads.
 *
 * It is handed the archive's ENTRIES, as the parent read them with its own
 * bounded reader and checked them (every entry refused for an entity
 * declaration or a DTD), never the upload's own bytes and never an archive:
 * mammoth reads its package through `exists` and `read` over those entries
 * (mammoth's `file` input), so a part it follows a relationship to is one of
 * them or nothing. Images are never read or inlined (an `<img>` with no
 * source). The HTML is returned only when it is within `maxChars`.
 *
 * Plain ESM run by Node itself (never bundled), so it is copied into the image
 * beside `node_modules` (Dockerfile) and read from `<cwd>/scripts`.
 */
import { parentPort, workerData } from 'node:worker_threads';

/** The entries as mammoth's package: what JSZip would answer for these names, and nothing more. */
function packageOf(entries) {
    const files = new Map(entries);
    return {
        exists: (name) => files.has(name),
        read: async (name, encoding) => {
            const bytes = files.get(name);
            if (bytes === undefined) throw new Error('no such part');
            if (encoding === 'base64') return Buffer.from(bytes.buffer, bytes.byteOffset, bytes.byteLength).toString('base64');
            if (encoding) return new TextDecoder(encoding).decode(bytes);
            return bytes;
        },
    };
}

async function main() {
    const { entries, maxChars } = workerData;
    const mammoth = (await import('mammoth')).default;
    const noImages = mammoth.images.imgElement(async () => ({ src: '' }));
    let html;
    try {
        const result = await mammoth.convertToHtml({ file: packageOf(entries) }, { convertImage: noImages });
        html = typeof result.value === 'string' ? result.value : '';
    } catch {
        parentPort.postMessage({ ok: false, reason: 'SOURCE_PARSE_FAILED' });
        return;
    }
    if (html.length > maxChars) {
        parentPort.postMessage({ ok: false, reason: 'SOURCE_TOO_LONG' });
        return;
    }
    parentPort.postMessage({ ok: true, html });
}

main().catch(() => parentPort.postMessage({ ok: false, reason: 'SOURCE_PARSE_FAILED' }));

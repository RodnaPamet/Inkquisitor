/**
 * Zip archives, written deterministically and read within bounds (Phase 1.3,
 * the bible's Markdown bundle).
 *
 * WRITING (`writeZip`) goes through fflate (MIT). The output is a function of
 * the files alone: entries in byte order of their names, DEFLATE at a fixed
 * level (or stored, for an entry that would deflate past `maxRatio`, so the
 * reader's bomb check never refuses what this module wrote), no directory entries, no extra fields, no comment, and one fixed
 * modification time. fflate writes the DOS date from the LOCAL time getters,
 * so the fixed time is built from local components (`new Date(2000, 0, 1)`):
 * its DOS fields are 2000-01-01 00:00 in every timezone, where a UTC instant
 * would move with the server's zone. Nothing of the wall clock reaches the
 * archive, so the same files always zip to the same bytes.
 *
 * READING (`readZip`) is this module's own, over `node:zlib`, because what
 * matters is what it REFUSES, before it allocates:
 *
 *   NOT_A_ZIP               no end-of-central-directory record, or one whose
 *                           directory lies outside the archive
 *   ZIP64_UNSUPPORTED       a ZIP64 archive (nothing this product writes is one)
 *   MULTI_DISK              a spanned archive
 *   TOO_MANY_ENTRIES        more entries than `maxEntries`, refused on the
 *                           record's own count before one entry is read
 *   ENTRY_NAME_UNSAFE       an absolute path, a drive letter, a backslash, a
 *                           `.` / `..` / empty segment, a control character
 *   ENTRY_DUPLICATE         two entries of one name
 *   ENTRY_ENCRYPTED         an encrypted entry
 *   ENTRY_METHOD_UNSUPPORTED  anything but stored or DEFLATE
 *   ENTRY_TOO_LARGE         an entry declaring more than `maxEntryBytes`
 *   ARCHIVE_TOO_LARGE       entries declaring more than `maxTotalBytes` together
 *   ENTRY_RATIO             an entry over `RATIO_EXEMPT_BYTES` that declares
 *                           more than `maxRatio` times its compressed size
 *   ENTRY_CORRUPT           a local header that does not match the directory,
 *                           data outside the archive, an inflated size other
 *                           than the declared one, or a CRC-32 mismatch
 *
 * The declared sizes are the archive's claims, so they are checked twice:
 * summed and bounded BEFORE anything is inflated, and then each entry is
 * inflated with `maxOutputLength` set to its declared size, so an entry that
 * lied about its size stops at the claim (a zip bomb inflates no further than
 * the bounds it declared) and is refused when its output and CRC do not match.
 * Overlapping entries — the "non-recursive" zip bomb — count once per entry
 * against the total, so they are bounded by it too.
 *
 * Nothing is written to disk: an entry's name is a key, never a path, and is
 * checked anyway so a bundle that would be unsafe to unpack is refused here
 * rather than trusted downstream.
 */
import { promisify } from 'node:util';
import { crc32, inflateRaw, inflateRawSync } from 'node:zlib';
import { deflateSync, zipSync, type Zippable } from 'fflate';

// ─── Writing ────────────────────────────────────────────────────────

/** The one modification time every entry carries: local 2000-01-01 00:00, so 2000-01-01 00:00 in DOS fields everywhere. */
export function fixedZipTime(): Date {
    return new Date(2000, 0, 1, 0, 0, 0, 0);
}

/** DEFLATE level for every entry. */
const LEVEL = 6;

/** Compare two names by UTF-16 code unit (the names this product writes are ASCII, so this is byte order). */
function byName(a: string, b: string): number {
    return a < b ? -1 : a > b ? 1 : 0;
}

export interface WriteZipOptions {
    /**
     * Store (rather than deflate) an entry past `RATIO_EXEMPT_BYTES` that
     * would deflate by more than this ratio, so a reader holding the same
     * `maxRatio` (`readZip`) does not refuse it as a bomb. The choice is a
     * function of the content, so the archive stays deterministic.
     */
    maxRatio?: number;
    /**
     * One entry written FIRST and STORED (no compression), the rest after it in name order: an EPUB's `mimetype`
     * (OCF 3.3: the first entry, uncompressed, no extra field). The archive is still a function of the files.
     */
    firstStored?: string;
    /**
     * Every entry STORED (no compression). For an archive that never leaves the process, handed straight to a reader
     * (the DOCX `parse.ts` rebuilds for mammoth): fflate's DEFLATE is pure JavaScript on the caller's thread, about 30
     * seconds of it for the 96 MiB a source archive may hold (A-42), to save bytes nobody keeps. Still a function of
     * the files.
     */
    store?: boolean;
}

/** The files as a zip archive: byte-identical for identical input. */
export function writeZip(files: ReadonlyMap<string, string | Uint8Array>, options: WriteZipOptions = {}): Uint8Array {
    const encoder = new TextEncoder();
    const mtime = fixedZipTime();
    const tree: Zippable = {};
    const first = options.firstStored;
    if (first !== undefined) {
        const content = files.get(first);
        if (content === undefined) throw new Error('writeZip: the entry to write first is not among the files');
        tree[first] = [typeof content === 'string' ? encoder.encode(content) : content, { level: 0, mtime }];
    }
    for (const name of [...files.keys()].sort(byName)) {
        if (name === first) continue;
        const content = files.get(name)!;
        const data = typeof content === 'string' ? encoder.encode(content) : content;
        // fflate's zipSync deflates each entry with deflateSync at the same
        // level, so this is the compressed size the archive would declare.
        const store = options.store === true || (options.maxRatio !== undefined && data.byteLength > RATIO_EXEMPT_BYTES && data.byteLength / deflateSync(data, { level: LEVEL }).byteLength > options.maxRatio);
        tree[name] = [data, { level: store ? 0 : LEVEL, mtime }];
    }
    return zipSync(tree);
}

/** Inflated bytes deflated between two returns to the event loop in `writeZipPaced` (a few tens of ms of DEFLATE). */
export const ZIP_YIELD_BYTES = 512 * 1024;

const LOCAL_HEADER_SIZE = 30;
const CENTRAL_HEADER_SIZE = 46;
const END_OF_DIRECTORY_SIZE = 22;
/** Where a central directory record holds its entry's local header offset. */
const CENTRAL_LOCAL_OFFSET = 42;

/**
 * `writeZip`'s archive, BYTE FOR BYTE, built in slices that give the event loop back (audit A-58, A-115): the web
 * process zips a bible's bundle in a request, and DEFLATE over megabytes is synchronous, so in one go it held every
 * workspace's requests behind it. Each entry is zipped on its own by fflate's `zipSync` (so its local header, its
 * DEFLATE stream and its directory record are fflate's own), the event loop has its turn after every
 * `ZIP_YIELD_BYTES` inflated bytes, and the entries are joined as `zipSync` joins them: the local parts in its order,
 * then the directory records with each one's local offset, then the end record. A single entry's record says offset
 * 0 (fflate writes nothing for it), so the offset is the one field set here. The same entries are stored or deflated
 * by the same rule as `writeZip` (its ratio check reads the DEFLATE size this entry's own zip declares, which is the
 * one `writeZip` measures), so `tests/unit/platform/zip-paced.test.ts` holds the two equal.
 */
export async function writeZipPaced(files: ReadonlyMap<string, string | Uint8Array>, options: WriteZipOptions = {}): Promise<Uint8Array> {
    const encoder = new TextEncoder();
    const mtime = fixedZipTime();
    const first = options.firstStored;
    if (first !== undefined && !files.has(first)) throw new Error('writeZip: the entry to write first is not among the files');
    // The order zipSync walks its tree in: an object's keys, as `writeZip` inserts them.
    const order: Record<string, true> = {};
    if (first !== undefined) order[first] = true;
    for (const name of [...files.keys()].sort(byName)) if (name !== first) order[name] = true;

    const locals: Buffer[] = [];
    const centrals: Buffer[] = [];
    let offset = 0;
    let sinceTurn = 0;
    for (const name in order) {
        const content = files.get(name)!;
        const data = typeof content === 'string' ? encoder.encode(content) : content;
        const zipOf = (level: 0 | typeof LEVEL) => zipSync({ [name]: [data, { level, mtime }] });
        let one = zipOf(name === first ? 0 : LEVEL);
        if (name !== first && options.maxRatio !== undefined && data.byteLength > RATIO_EXEMPT_BYTES) {
            const deflated = Buffer.from(one.buffer, one.byteOffset, one.byteLength).readUInt32LE(18);
            if (data.byteLength / deflated > options.maxRatio) one = zipOf(0);
        }
        const view = Buffer.from(one.buffer, one.byteOffset, one.byteLength);
        const localLength = LOCAL_HEADER_SIZE + view.readUInt16LE(26) + view.readUInt16LE(28) + view.readUInt32LE(18);
        const central = Buffer.from(view.subarray(localLength, view.length - END_OF_DIRECTORY_SIZE));
        if (central.length < CENTRAL_HEADER_SIZE) throw new Error('writeZipPaced: an entry zipped to an unexpected shape');
        central.writeUInt32LE(offset, CENTRAL_LOCAL_OFFSET);
        locals.push(view.subarray(0, localLength));
        centrals.push(central);
        offset += localLength;
        sinceTurn += data.byteLength;
        if (sinceTurn >= ZIP_YIELD_BYTES) {
            sinceTurn = 0;
            await new Promise<void>((resolve) => setImmediate(resolve));
        }
    }
    if (centrals.length > 0xffff) throw new Error('writeZipPaced: too many entries for a zip without ZIP64');
    const directoryLength = centrals.reduce((n, c) => n + c.length, 0);
    const out = Buffer.alloc(offset + directoryLength + END_OF_DIRECTORY_SIZE);
    let at = 0;
    for (const part of [...locals, ...centrals]) at += part.copy(out, at);
    out.writeUInt32LE(SIG_EOCD, at);
    out.writeUInt16LE(centrals.length, at + 8);
    out.writeUInt16LE(centrals.length, at + 10);
    out.writeUInt32LE(directoryLength, at + 12);
    out.writeUInt32LE(offset, at + 16);
    return new Uint8Array(out.buffer, out.byteOffset, out.byteLength);
}

// ─── Reading ────────────────────────────────────────────────────────

export interface ZipLimits {
    maxEntries: number;
    maxEntryBytes: number;
    maxTotalBytes: number;
    maxRatio: number;
}

/** Below this declared size an entry's compression ratio is not judged: the total bounds it. */
export const RATIO_EXEMPT_BYTES = 64 * 1024;

export const ZIP_REFUSAL_REASONS = [
    'NOT_A_ZIP',
    'ZIP64_UNSUPPORTED',
    'MULTI_DISK',
    'TOO_MANY_ENTRIES',
    'ENTRY_NAME_UNSAFE',
    'ENTRY_DUPLICATE',
    'ENTRY_ENCRYPTED',
    'ENTRY_METHOD_UNSUPPORTED',
    'ENTRY_TOO_LARGE',
    'ARCHIVE_TOO_LARGE',
    'ENTRY_RATIO',
    'ENTRY_CORRUPT',
] as const;
export type ZipRefusalReason = (typeof ZIP_REFUSAL_REASONS)[number];

export class ZipRefusal extends Error {
    constructor(
        readonly reason: ZipRefusalReason,
        /** The entry's name, when the refusal is about one (already checked safe to show, or omitted). */
        readonly entry?: string,
    ) {
        super(`zip refused: ${reason}`);
        this.name = 'ZipRefusal';
    }
}

const SIG_EOCD = 0x06054b50;
const SIG_ZIP64_LOCATOR = 0x07064b50;
const SIG_CENTRAL = 0x02014b50;
const SIG_LOCAL = 0x04034b50;
const EOCD_SIZE = 22;
const CENTRAL_SIZE = 46;
const LOCAL_SIZE = 30;
const MAX_COMMENT = 0xffff;
const MAX_NAME_LENGTH = 255;

const FLAG_ENCRYPTED = 0x0001;
const FLAG_DATA_DESCRIPTOR = 0x0008;
const FLAG_STRONG_ENCRYPTION = 0x0040;
const FLAG_UTF8 = 0x0800;

const METHOD_STORED = 0;
const METHOD_DEFLATE = 8;

/** Is this entry name safe to treat as a relative path? (`/`-separated, no escape, no control.) */
export function isSafeEntryName(name: string): boolean {
    if (name.length === 0 || name.length > MAX_NAME_LENGTH) return false;
    if (/[\u0000-\u001f\u007f\\:]/.test(name)) return false;
    if (name.startsWith('/')) return false;
    const segments = name.endsWith('/') ? name.slice(0, -1).split('/') : name.split('/');
    return segments.every((s) => s !== '' && s !== '.' && s !== '..');
}

function findEndOfCentralDirectory(buf: Buffer): number {
    const lowest = Math.max(0, buf.length - EOCD_SIZE - MAX_COMMENT);
    for (let i = buf.length - EOCD_SIZE; i >= lowest; i--) {
        if (buf.readUInt32LE(i) === SIG_EOCD && i + EOCD_SIZE + buf.readUInt16LE(i + 20) === buf.length) return i;
    }
    return -1;
}

interface CentralEntry {
    name: string;
    flags: number;
    method: number;
    crc: number;
    compressedSize: number;
    size: number;
    localOffset: number;
    rawName: Buffer;
}

/** The central directory read and every bound checked, before anything is inflated (pass 1 of `readZip`). */
function readDirectory(buf: Buffer, limits: ZipLimits): { entries: CentralEntry[]; directoryOffset: number } {
    if (buf.length < EOCD_SIZE) throw new ZipRefusal('NOT_A_ZIP');
    const eocd = findEndOfCentralDirectory(buf);
    if (eocd < 0) throw new ZipRefusal('NOT_A_ZIP');
    if (eocd >= 20 && buf.readUInt32LE(eocd - 20) === SIG_ZIP64_LOCATOR) throw new ZipRefusal('ZIP64_UNSUPPORTED');

    const disk = buf.readUInt16LE(eocd + 4);
    const directoryDisk = buf.readUInt16LE(eocd + 6);
    const entriesOnDisk = buf.readUInt16LE(eocd + 8);
    const entryCount = buf.readUInt16LE(eocd + 10);
    const directorySize = buf.readUInt32LE(eocd + 12);
    const directoryOffset = buf.readUInt32LE(eocd + 16);
    if (entryCount === 0xffff || directorySize === 0xffffffff || directoryOffset === 0xffffffff) throw new ZipRefusal('ZIP64_UNSUPPORTED');
    if (disk !== 0 || directoryDisk !== 0 || entriesOnDisk !== entryCount) throw new ZipRefusal('MULTI_DISK');
    if (entryCount > limits.maxEntries) throw new ZipRefusal('TOO_MANY_ENTRIES');
    if (directoryOffset + directorySize > eocd) throw new ZipRefusal('NOT_A_ZIP');

    // Pass 1: the central directory — names, flags, methods and declared
    // sizes, every bound checked before anything is inflated.
    const entries: CentralEntry[] = [];
    const seen = new Set<string>();
    let total = 0;
    let at = directoryOffset;
    for (let i = 0; i < entryCount; i++) {
        if (at + CENTRAL_SIZE > directoryOffset + directorySize || buf.readUInt32LE(at) !== SIG_CENTRAL) throw new ZipRefusal('NOT_A_ZIP');
        const flags = buf.readUInt16LE(at + 8);
        const method = buf.readUInt16LE(at + 10);
        const crc = buf.readUInt32LE(at + 16);
        const compressedSize = buf.readUInt32LE(at + 20);
        const size = buf.readUInt32LE(at + 24);
        const nameLength = buf.readUInt16LE(at + 28);
        const extraLength = buf.readUInt16LE(at + 30);
        const commentLength = buf.readUInt16LE(at + 32);
        const localOffset = buf.readUInt32LE(at + 42);
        const end = at + CENTRAL_SIZE + nameLength + extraLength + commentLength;
        if (end > directoryOffset + directorySize) throw new ZipRefusal('NOT_A_ZIP');
        const rawName = buf.subarray(at + CENTRAL_SIZE, at + CENTRAL_SIZE + nameLength);
        const name = rawName.toString(flags & FLAG_UTF8 ? 'utf8' : 'latin1');
        at = end;

        if (!isSafeEntryName(name)) throw new ZipRefusal('ENTRY_NAME_UNSAFE');
        if (seen.has(name)) throw new ZipRefusal('ENTRY_DUPLICATE', name);
        seen.add(name);
        if (name.endsWith('/')) continue;
        if (flags & (FLAG_ENCRYPTED | FLAG_STRONG_ENCRYPTION)) throw new ZipRefusal('ENTRY_ENCRYPTED', name);
        if (method !== METHOD_STORED && method !== METHOD_DEFLATE) throw new ZipRefusal('ENTRY_METHOD_UNSUPPORTED', name);
        if (compressedSize === 0xffffffff || size === 0xffffffff || localOffset === 0xffffffff) throw new ZipRefusal('ZIP64_UNSUPPORTED');
        if (size > limits.maxEntryBytes) throw new ZipRefusal('ENTRY_TOO_LARGE', name);
        total += size;
        if (total > limits.maxTotalBytes) throw new ZipRefusal('ARCHIVE_TOO_LARGE');
        if (size > RATIO_EXEMPT_BYTES && (compressedSize === 0 || size / compressedSize > limits.maxRatio)) throw new ZipRefusal('ENTRY_RATIO', name);
        if (method === METHOD_STORED && compressedSize !== size) throw new ZipRefusal('ENTRY_CORRUPT', name);
        entries.push({ name, flags, method, crc, compressedSize, size, localOffset, rawName });
    }
    return { entries, directoryOffset };
}

/** An entry's compressed bytes (a view of the archive), once its local header is checked against the directory. */
function entryData(buf: Buffer, e: CentralEntry, directoryOffset: number): Buffer {
    const local = e.localOffset;
    if (local + LOCAL_SIZE > directoryOffset || buf.readUInt32LE(local) !== SIG_LOCAL) throw new ZipRefusal('ENTRY_CORRUPT', e.name);
    const nameLength = buf.readUInt16LE(local + 26);
    const extraLength = buf.readUInt16LE(local + 28);
    const localName = buf.subarray(local + LOCAL_SIZE, local + LOCAL_SIZE + nameLength);
    if (!localName.equals(e.rawName)) throw new ZipRefusal('ENTRY_CORRUPT', e.name);
    // The local header must say what the central directory says. A virus
    // scanner reads an archive front to back, through these headers; this
    // reader trusts the directory. Were they allowed to differ, the two
    // could read different content (Phase 1.H). The method always; the
    // CRC and sizes unless the entry defers them to a data descriptor
    // (flag bit 3), where the local header leaves them zero.
    const localFlags = buf.readUInt16LE(local + 6);
    if (buf.readUInt16LE(local + 8) !== e.method || (localFlags & FLAG_DATA_DESCRIPTOR) !== (e.flags & FLAG_DATA_DESCRIPTOR)) {
        throw new ZipRefusal('ENTRY_CORRUPT', e.name);
    }
    if (
        !(localFlags & FLAG_DATA_DESCRIPTOR) &&
        (buf.readUInt32LE(local + 14) !== e.crc || buf.readUInt32LE(local + 18) !== e.compressedSize || buf.readUInt32LE(local + 22) !== e.size)
    ) {
        throw new ZipRefusal('ENTRY_CORRUPT', e.name);
    }
    const start = local + LOCAL_SIZE + nameLength + extraLength;
    const end = start + e.compressedSize;
    if (end > directoryOffset) throw new ZipRefusal('ENTRY_CORRUPT', e.name);
    return buf.subarray(start, end);
}

/**
 * The archive's file entries as its central directory declares them, name and inflated size, with every bound and
 * refusal of `readZip`'s first pass and NOTHING inflated: what an archive holds, for the price of reading its directory
 * (the final review's exports-2: a stored bundle is asked whether it holds the author bio before anything of it is
 * inflated). Directory entries are left out. Throws `ZipRefusal`.
 */
export function readZipDirectory(bytes: Uint8Array, limits: ZipLimits): Array<{ name: string; size: number }> {
    const buf = Buffer.from(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    return readDirectory(buf, limits).entries.map((e) => ({ name: e.name, size: e.size }));
}

/**
 * Every file entry of the archive, by name, inflated and checked; directory
 * entries (a name ending in `/`) are left out. Throws `ZipRefusal`.
 */
export function readZip(bytes: Uint8Array, limits: ZipLimits): Map<string, Uint8Array> {
    const buf = Buffer.from(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    const { entries, directoryOffset } = readDirectory(buf, limits);

    // Pass 2: each entry's data, inflated no further than its declared size.
    const out = new Map<string, Uint8Array>();
    for (const e of entries) {
        const data = entryData(buf, e, directoryOffset);
        let content: Buffer;
        if (e.method === METHOD_STORED) {
            content = Buffer.from(data);
        } else {
            try {
                content = inflateRawSync(data, { maxOutputLength: Math.max(1, e.size) });
            } catch {
                throw new ZipRefusal('ENTRY_CORRUPT', e.name);
            }
        }
        if (content.length !== e.size || crc32(content) !== e.crc) throw new ZipRefusal('ENTRY_CORRUPT', e.name);
        out.set(e.name, new Uint8Array(content.buffer, content.byteOffset, content.byteLength));
    }
    return out;
}

/** Bytes of work (an entry copied, a CRC-32 computed) between two turns of the event loop in `readZipPaced`. */
export const ZIP_READ_SLICE_BYTES = 1024 * 1024;

/** The buffers `readZipPaced` allocated, each for ONE entry alone: nothing else in the process references them. */
const entryOwnedBuffers = new WeakSet<ArrayBufferLike>();

/**
 * Is this view an entry `readZipPaced` read, over a buffer allocated for it alone (so moving that buffer to another
 * thread takes nothing else with it)? Its buffer may be one byte longer than the entry: the inflate's room to show that
 * a stream ran past its declared size.
 */
export function isZipEntryOwnBuffer(view: Uint8Array): boolean {
    return view.byteOffset === 0 && entryOwnedBuffers.has(view.buffer);
}

const inflateRawAsync = promisify(inflateRaw);

/**
 * `readZip`'s entries, with the same checks and the same refusals, read WITHOUT holding the event loop (the A-41 /
 * A-42 review: a DOCX's inflate, entity scan and rebuild were one synchronous span on the request's thread, 2.8 s for
 * an 18 MB upload of 80 MiB of entries). The directory is read as `readZip` reads it (one pass over a few kilobytes);
 * then each entry, in turn:
 *
 *   stored      copied into a buffer of its own
 *   deflated    EVERY deflated entry is inflated by zlib on its thread pool, OFF this thread, and no further than its
 *               declared size (`maxOutputLength`, as `readZip` inflates): zlib stops one output chunk past the claim,
 *               however long the stream would run (the review of the second round: a small entry was inflated here by
 *               fflate into a fixed buffer, which neither grows nor stops, so an entry declaring 4,000 bytes over a
 *               megabyte of deflated zeros held the thread for every gigabyte of output it decoded and dropped). An
 *               entry of at least half Node's Buffer pool slab is inflated into one buffer of its declared size plus
 *               one byte (`chunkSize`), so no chunk is left behind as garbage and a stream that runs past its claim
 *               shows it; a smaller one is inflated in zlib's own chunks (which may sit in the shared pool) and copied
 *               into a buffer of its own. A stream that decodes to nothing for megabytes is zlib's thread's work too.
 *   checked     its length, and its CRC-32 computed a `ZIP_READ_SLICE_BYTES` slice at a time
 *
 * `turn` is awaited after every `ZIP_READ_SLICE_BYTES` of work. Every entry's buffer is allocated for it alone and
 * holds nothing else (`isZipEntryOwnBuffer`), so a reader on another thread can be handed the entries by MOVING their
 * buffers, with no copy left behind on this one. `tests/unit/platform/zip-paced-read.test.ts` holds it to `readZip`.
 */
export async function readZipPaced(bytes: Uint8Array, limits: ZipLimits, turn: () => Promise<void> = nextTurn): Promise<Map<string, Uint8Array>> {
    const buf = Buffer.from(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    const { entries, directoryOffset } = readDirectory(buf, limits);
    const out = new Map<string, Uint8Array>();
    let since = 0;
    const spent = async (n: number) => {
        since += n;
        if (since < ZIP_READ_SLICE_BYTES) return;
        since = 0;
        await turn();
    };
    for (const e of entries) {
        const data = entryData(buf, e, directoryOffset);
        let content: Uint8Array;
        if (e.method === METHOD_STORED) {
            content = new Uint8Array(e.size);
            for (let at = 0; at < e.size; at += ZIP_READ_SLICE_BYTES) {
                content.set(data.subarray(at, Math.min(e.size, at + ZIP_READ_SLICE_BYTES)), at);
                await spent(Math.min(ZIP_READ_SLICE_BYTES, e.size - at));
            }
        } else {
            // One chunk of its own for a large entry; zlib's own chunks for a small one, copied below.
            const ownChunk = e.size >= Buffer.poolSize >>> 1;
            let inflated: Buffer;
            try {
                inflated = await inflateRawAsync(data, ownChunk ? { maxOutputLength: Math.max(1, e.size), chunkSize: e.size + 1 } : { maxOutputLength: Math.max(1, e.size) });
            } catch {
                throw new ZipRefusal('ENTRY_CORRUPT', e.name);
            }
            if (inflated.byteLength !== e.size) throw new ZipRefusal('ENTRY_CORRUPT', e.name);
            if (inflated.byteOffset === 0 && inflated.buffer.byteLength <= e.size + 1) {
                content = new Uint8Array(inflated.buffer, 0, inflated.byteLength);
            } else {
                // A view of a buffer shared with something else (Node's pool, or a chunk zlib concatenated): copied, a
                // slice at a time, into one allocated for this entry alone.
                content = new Uint8Array(e.size);
                for (let at = 0; at < e.size; at += ZIP_READ_SLICE_BYTES) {
                    content.set(inflated.subarray(at, Math.min(e.size, at + ZIP_READ_SLICE_BYTES)), at);
                    await spent(Math.min(ZIP_READ_SLICE_BYTES, e.size - at));
                }
            }
        }
        if (content.byteLength !== e.size || content.byteOffset !== 0 || content.buffer.byteLength > e.size + 1) throw new ZipRefusal('ENTRY_CORRUPT', e.name);
        let crc = 0;
        for (let at = 0; at < e.size; at += ZIP_READ_SLICE_BYTES) {
            crc = crc32(content.subarray(at, Math.min(e.size, at + ZIP_READ_SLICE_BYTES)), crc);
            await spent(Math.min(ZIP_READ_SLICE_BYTES, e.size - at));
        }
        if (crc !== e.crc) throw new ZipRefusal('ENTRY_CORRUPT', e.name);
        entryOwnedBuffers.add(content.buffer);
        out.set(e.name, content);
        await spent(1);
    }
    return out;
}

function nextTurn(): Promise<void> {
    return new Promise<void>((resolve) => setImmediate(resolve));
}

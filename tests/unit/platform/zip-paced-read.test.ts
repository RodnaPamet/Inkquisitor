/**
 * `readZipPaced` (the A-41 / A-42 review): `readZip`'s entries, its checks and its refusals, read without holding the
 * event loop, every entry in a buffer allocated for it alone so a reader on another thread can be handed it by moving
 * that buffer. Held to `readZip` over a corpus of archives, valid and hostile, by result and by refusal; its turns are
 * counted, never timed.
 */
import { constants as zlibConstants, deflateRawSync } from 'node:zlib';
import { randomBytes } from 'node:crypto';
import { isZipEntryOwnBuffer, readZip, readZipPaced, writeZip, ZIP_READ_SLICE_BYTES, ZipRefusal, type ZipLimits } from '@/lib/archive/zip';
import { countZlibInflated, craftZip, deflatedZeros, type CraftedEntry } from '../../helpers/zip-craft';

const LIMITS: ZipLimits = { maxEntries: 40, maxEntryBytes: 8 * 1024 * 1024, maxTotalBytes: 12 * 1024 * 1024, maxRatio: 100 };

type Outcome = { entries: Array<[string, string]> } | { refused: string; entry?: string };

function outcomeOf(read: () => Map<string, Uint8Array>): Outcome {
    try {
        return { entries: [...read()].map(([name, data]) => [name, Buffer.from(data).toString('base64')]) };
    } catch (err) {
        if (err instanceof ZipRefusal) return { refused: err.reason, entry: err.entry };
        throw err;
    }
}

async function pacedOutcomeOf(bytes: Uint8Array, limits: ZipLimits = LIMITS): Promise<Outcome> {
    try {
        return { entries: [...(await readZipPaced(bytes, limits))].map(([name, data]) => [name, Buffer.from(data).toString('base64')]) };
    } catch (err) {
        if (err instanceof ZipRefusal) return { refused: err.reason, entry: err.entry };
        throw err;
    }
}

/** Three deflated blocks of zeros, each fully flushed, declared as `declared` bytes (a stream that runs past its claim). */
function liar(declared: number): Uint8Array {
    const block = deflateRawSync(Buffer.alloc(64 * 1024), { finishFlush: zlibConstants.Z_FULL_FLUSH });
    return craftZip([{ name: 'liar.md', body: Buffer.concat([block, block, block, Buffer.from([0x03, 0x00])]), size: declared, crc: 0 }]);
}

const big = (n: number) => Buffer.from(Array.from(randomBytes(n), (b) => 97 + (b % 26)));

/** The second round's review: an entry declaring 4,000 bytes (under the pool slab, ratio-exempt) over about a gigabyte of deflated zeros, a megabyte of stream. */
const SMALL_BOMB_DECLARED = 4000;
const SMALL_BOMB = craftZip([{ name: 'bomb.md', body: deflatedZeros(1024 * 1024 * 1024), size: SMALL_BOMB_DECLARED, crc: 0 }]);

const CORPUS: Array<[string, Uint8Array]> = [
    ['three files written by writeZip', writeZip(new Map([['manifest.json', '{"x":1}'], ['book.md', '# Book\n'], ['character/mara.md', 'Mara '.repeat(500)]]))],
    ['stored entries', writeZip(new Map<string, string | Uint8Array>([['a.md', 'hello'], ['b.md', big(200_000)]]), { store: true })],
    ['an empty entry, deflated and stored', craftZip([{ name: 'e.md', data: '' }, { name: 'f.md', data: '', method: 0 }])],
    ['an entry past half the Buffer pool slab, deflated (inflated off the thread)', craftZip([{ name: 'large.md', data: big(2 * 1024 * 1024) }])],
    ['an entry exactly half the pool slab, and one under it', craftZip([{ name: 'half.md', data: big(Buffer.poolSize >>> 1) }, { name: 'under.md', data: big((Buffer.poolSize >>> 1) - 1) }])],
    ['a directory entry', craftZip([{ name: 'character/', data: '', method: 0 }, { name: 'character/a.md', data: 'hi', method: 0 }])],
    ['not a zip', new TextEncoder().encode('not a zip at all, just some text that is long enough')],
    ['too many entries', craftZip(Array.from({ length: 41 }, (_, i): CraftedEntry => ({ name: `f${i}.md`, data: 'x' })))],
    ['an unsafe name', craftZip([{ name: '../escape.md', data: 'x' }])],
    ['two entries of one name', craftZip([{ name: 'a.md', data: 'x' }, { name: 'a.md', data: 'y' }])],
    ['an encrypted entry', craftZip([{ name: 'a.md', data: 'x', flags: 0x0801 }])],
    ['an unknown method', craftZip([{ name: 'a.md', data: 'x', method: 12 }])],
    ['an entry declaring past its bound', craftZip([{ name: 'a.md', data: 'x', size: LIMITS.maxEntryBytes + 1 }])],
    ['a zip bomb by its own declaration', craftZip([{ name: 'bomb.md', data: new Uint8Array(1024 * 1024) }])],
    ['a small entry that lies about its size', liar(100)],
    ['a large entry that lies about its size', liar(64 * 1024)],
    ['a CRC mismatch, small', craftZip([{ name: 'a.md', data: 'hello', crc: 1 }])],
    ['a CRC mismatch, large', craftZip([{ name: 'a.md', data: big(100_000), crc: 1 }])],
    ['a stored entry whose sizes disagree', craftZip([{ name: 'a.md', data: 'hello', method: 0, size: 4 }])],
    ['a local header naming another file', craftZip([{ name: 'a.md', data: 'hello', localName: 'b.md' }])],
    ['a local header disagreeing with the directory', craftZip([{ name: 'a.md', data: 'hello hello hello', local: { crc: 7 } }])],
    ['a data descriptor on both sides', craftZip([{ name: 'a.md', data: 'hello', flags: 0x0808, local: { crc: 0, size: 0, compressedSize: 0 } }])],
    ['a corrupt deflate stream, small', craftZip([{ name: 'a.md', body: Buffer.from([0xff, 0xff, 0xff, 0xff]), size: 10, crc: 0 }])],
    ['a corrupt deflate stream, large', craftZip([{ name: 'a.md', body: Buffer.from([0xff, 0xff, 0xff, 0xff]), size: 100_000, crc: 0 }])],
    ['a deflate stream cut short', craftZip([{ name: 'a.md', body: deflateRawSync(big(100_000)).subarray(0, 1000), size: 100_000, crc: 0 }])],
    ['a small entry declaring 4,000 bytes over a megabyte of deflated zeros (about a gigabyte of output)', SMALL_BOMB],
];

describe('readZipPaced', () => {
    it.each(CORPUS)('reads %s exactly as readZip does: the same entries, or the same refusal', async (_name, bytes) => {
        expect(await pacedOutcomeOf(bytes)).toEqual(outcomeOf(() => readZip(bytes, LIMITS)));
    });

    it('gives every entry a buffer of its own, holding nothing else, so moving it to another thread takes nothing with it', async () => {
        const bytes = writeZip(new Map<string, Uint8Array | string>([['a.md', 'hello'], ['b.md', big(200_000)], ['c.md', ''], ['d.md', big(Buffer.poolSize)]]));
        const entries = await readZipPaced(bytes, LIMITS);
        const buffers = new Set<ArrayBufferLike>();
        for (const [name, view] of entries) {
            expect([name, isZipEntryOwnBuffer(view), view.byteOffset, view.buffer.byteLength - view.byteLength <= 1]).toEqual([name, true, 0, true]);
            buffers.add(view.buffer);
        }
        expect(buffers.size).toBe(entries.size);
        // readZip's entries are not: a small one is a view of Node's shared pool.
        for (const view of readZip(bytes, LIMITS).values()) expect(isZipEntryOwnBuffer(view)).toBe(false);
    });

    it('inflates no entry past its declared size and one zlib chunk, however long its stream would run (the second round’s review)', async () => {
        // Before, a small entry was inflated on the request's thread by fflate into a fixed buffer, which neither grows
        // nor stops: this one decoded its whole gigabyte (a minute of one span for a 4 MB upload) before it was refused.
        const produced = countZlibInflated();
        try {
            expect(await pacedOutcomeOf(SMALL_BOMB)).toEqual({ refused: 'ENTRY_CORRUPT', entry: 'bomb.md' });
        } finally {
            produced.restore();
        }
        // zlib's engine did the work (more than the claim: it was stopped BY the claim) and stopped within one chunk of it.
        expect(produced.bytes).toBeGreaterThan(SMALL_BOMB_DECLARED);
        expect(produced.bytes).toBeLessThanOrEqual(SMALL_BOMB_DECLARED + zlibConstants.Z_DEFAULT_CHUNK);
    });

    it('stops a large entry that runs past its claim within one chunk of its declared size plus one byte, and inflates a true entry to exactly its size', async () => {
        const declared = 64 * 1024;
        let produced = countZlibInflated();
        try {
            expect(await pacedOutcomeOf(liar(declared))).toEqual({ refused: 'ENTRY_CORRUPT', entry: 'liar.md' });
        } finally {
            produced.restore();
        }
        expect(produced.bytes).toBeGreaterThan(declared);
        expect(produced.bytes).toBeLessThanOrEqual(declared + (declared + 1));
        // Small and large alike go through the same bounded engine, and a true entry costs exactly its own bytes.
        const small = big(1000);
        const large = big(200_000);
        produced = countZlibInflated();
        try {
            const entries = await readZipPaced(craftZip([{ name: 'small.md', data: small }, { name: 'large.md', data: large }]), LIMITS);
            expect([Buffer.from(entries.get('small.md')!).equals(small), Buffer.from(entries.get('large.md')!).equals(large)]).toEqual([true, true]);
        } finally {
            produced.restore();
        }
        expect(produced.bytes).toBe(small.length + large.length);
    });

    it('turns the event loop as it reads: a copy and a CRC a slice at a time, never one span over a large archive', async () => {
        const size = 4 * ZIP_READ_SLICE_BYTES;
        const bytes = writeZip(new Map([['a.md', big(size)], ['b.md', big(size)]]), { store: true });
        let turns = 0;
        const entries = await readZipPaced(bytes, { ...LIMITS, maxTotalBytes: 3 * size }, async () => {
            turns++;
        });
        expect(entries.size).toBe(2);
        // Each slice copied and each slice summed is a turn: two entries of four slices, twice each.
        expect(turns).toBeGreaterThanOrEqual(2 * 2 * (size / ZIP_READ_SLICE_BYTES));
    });
});

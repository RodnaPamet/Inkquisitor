/**
 * `writeZipPaced` builds `writeZip`'s archive BYTE FOR BYTE while giving the event loop back (audit A-58, A-115): a
 * bible's bundle is zipped in a web request, and its bytes are the bible export's own (the full export carries them,
 * an export imports back), so pacing may change when the work is done and nothing of what it writes. Every shape the
 * writer has is compared: text and binary entries, an entry stored for its ratio, an entry written first and stored,
 * a name outside ASCII, an empty archive.
 */
import { randomBytes } from 'node:crypto';
import { readZip, RATIO_EXEMPT_BYTES, writeZip, writeZipPaced, ZIP_YIELD_BYTES } from '@/lib/archive/zip';

const LIMITS = { maxEntries: 100, maxEntryBytes: 8 * 1024 * 1024, maxTotalBytes: 64 * 1024 * 1024, maxRatio: 100 };

async function same(files: Map<string, string | Uint8Array>, options: Parameters<typeof writeZip>[1] = {}) {
    const sync = writeZip(files, options);
    const paced = await writeZipPaced(files, options);
    expect(Buffer.compare(Buffer.from(paced), Buffer.from(sync))).toBe(0);
    return paced;
}

it('writes the same bytes as writeZip for text entries in any insertion order', async () => {
    const files = new Map<string, string>([
        ['character/mara.md', '---\nname: Mara\n---\n# Mara\n\nA ferrywoman.\n'],
        ['book.md', '# The Salt Roads\n'],
        ['manifest.json', '{\n  "format": "x"\n}\n'],
        ['character/_index.md', '# Characters\n'],
    ]);
    const bytes = await same(files);
    expect([...readZip(bytes, LIMITS).keys()]).toEqual(['book.md', 'character/_index.md', 'character/mara.md', 'manifest.json']);
});

it('stores an entry that would deflate past the ratio, as writeZip does, and deflates one that would not', async () => {
    const repetitive = 'a'.repeat(RATIO_EXEMPT_BYTES * 4);
    const noisy = randomBytes(RATIO_EXEMPT_BYTES * 2);
    const files = new Map<string, string | Uint8Array>([
        ['dense.md', repetitive],
        ['noise.bin', noisy],
        ['small.md', 'b'.repeat(1000)],
    ]);
    const bytes = await same(files, { maxRatio: 100 });
    // The reader with the same ratio takes it whole, which is why the writer stores what it stores.
    expect(readZip(bytes, LIMITS).get('dense.md')!.byteLength).toBe(repetitive.length);
    // Without a ratio both deflate everything, still alike.
    await same(files);
});

it('writes the entry named first, stored, before the rest, as writeZip does (an EPUB mimetype)', async () => {
    await same(new Map([['OEBPS/content.opf', '<package/>'], ['mimetype', 'application/epub+zip'], ['META-INF/container.xml', '<container/>']]), { firstStored: 'mimetype' });
});

it('flags a name outside ASCII the same way, and writes an empty archive the same way', async () => {
    await same(new Map([['notes/café.md', 'Crème'], ['a.md', 'x']]));
    await same(new Map());
});

it('gives the event loop a turn while it deflates many megabytes, never one run of them', async () => {
    const files = new Map<string, Uint8Array>(Array.from({ length: 8 }, (_, i) => [`part-${i}.bin`, randomBytes(ZIP_YIELD_BYTES)] as [string, Uint8Array]));
    let turns = 0;
    let running = true;
    const tick = () => {
        if (!running) return;
        turns++;
        setImmediate(tick);
    };
    setImmediate(tick);
    const paced = await writeZipPaced(files);
    running = false;
    expect(Buffer.compare(Buffer.from(paced), Buffer.from(writeZip(files)))).toBe(0);
    // One turn at least for each entry of a slice's bytes: written in one go, none would have run.
    expect(turns).toBeGreaterThanOrEqual(files.size - 1);
});

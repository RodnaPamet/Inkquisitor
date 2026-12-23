/**
 * A stored bible bundle served to a viewer who may not read the author bio (A-57) is bounded as a download built here
 * is (the final review's exports-2). It used to inflate the whole archive synchronously on every such download, and
 * DEFLATE it all again when it held the bio (a bundle built before A-57, kept for 30 days): seconds of every
 * workspace's requests held behind one download, which took no export slot and no bible build. The work is COUNTED
 * here (the zip calls made, the event loop's turns that ran while it was done, the slots it held), never timed.
 */
// The zip, counted: which readers and writers the strip calls.
jest.mock('@/lib/archive/zip', () => {
    const actual = jest.requireActual('@/lib/archive/zip');
    return {
        ...actual,
        readZip: jest.fn(actual.readZip),
        readZipPaced: jest.fn(actual.readZipPaced),
        writeZip: jest.fn(actual.writeZip),
        writeZipPaced: jest.fn(actual.writeZipPaced),
    };
});

import { bundleZipWithoutAuthorBio } from '@/app-layer/usecases/bible-export';
import { BUNDLE_STRIP_UNGATED_MAX_INFLATED_BYTES, BUNDLE_ZIP_LIMITS } from '@/app-layer/schemas/bible-transfer';
import type { WorkspaceRequestContext } from '@/app-layer/types';
import { readZip, readZipPaced, writeZip, writeZipPaced } from '@/lib/archive/zip';
import { bibleBuildSnapshot, tryTakeBibleBuild } from '@/lib/bible/build-gate';
import { materialPath } from '@/lib/bible/bundle-format';
import { __resetStreamCapacity, acquireStreamSlot, MAX_EXPORT_STREAMS_GLOBAL, streamCapacitySnapshot } from '@/lib/http/stream-capacity';

// The verdicts are counts and bytes; the timeout only has to outlast a loaded machine zipping a few megabytes.
jest.setTimeout(120_000);

const zipCalls = { readZip: readZip as jest.Mock, readZipPaced: readZipPaced as jest.Mock, writeZip: writeZip as jest.Mock, writeZipPaced: writeZipPaced as jest.Mock };
const ctx = { workspaceId: 'ws-strip', userId: 'u1' } as unknown as WorkspaceRequestContext;
const bio = materialPath('AUTHOR_BIO');

/** Seeded prose: compressible as prose is, so an archive of it is DEFLATE work, not stored bytes. */
function prose(chars: number, seed: number): string {
    const words = ['river', 'engineer', 'lantern', 'harbour', 'quiet', 'ledger', 'storm', 'orchard', 'signal', 'Wren', 'ash', 'tide'];
    let s = seed;
    let out = '';
    while (out.length < chars) {
        s = (s * 1_103_515_245 + 12_345) % 2 ** 31;
        out += `${words[s % words.length]} `;
    }
    return out.slice(0, chars);
}

/** A stored bundle as a build before A-57 left it (or, `withBio: false`, as every build since leaves it). */
function storedBundle(opts: { withBio: boolean; elementChars: number; elements?: number }): Uint8Array {
    const files = new Map<string, string>([
        ['manifest.json', JSON.stringify({ format: 'inkquisitor-bible', version: 1 })],
        ['book.md', '---\ntitle: Strip\n---\n'],
        [materialPath('QUERY_LETTER'), 'A query letter.'],
    ]);
    for (let i = 0; i < (opts.elements ?? 4); i++) files.set(`character/person-${i}.md`, prose(opts.elementChars, i + 1));
    if (opts.withBio) files.set(bio, 'The author is a river engineer.');
    const bytes = writeZip(files, { maxRatio: BUNDLE_ZIP_LIMITS.maxRatio });
    for (const m of Object.values(zipCalls)) m.mockClear();
    return bytes;
}

const inflatedOf = (bytes: Uint8Array) => [...readZip(bytes, BUNDLE_ZIP_LIMITS).values()].reduce((n, v) => n + v.byteLength, 0);

/** Run `work`, counting the event loop's turns that ran while it was under way. */
async function turnsDuring<T>(work: () => Promise<T>): Promise<{ result: T; turns: number }> {
    let turns = 0;
    let done = false;
    const tick = () => {
        if (done) return;
        turns += 1;
        setImmediate(tick);
    };
    setImmediate(tick);
    try {
        return { result: await work(), turns };
    } finally {
        done = true;
    }
}

beforeEach(() => {
    __resetStreamCapacity();
    for (const m of Object.values(zipCalls)) m.mockClear();
});

it('a stored bundle without the bio is served as it is: its directory read, nothing inflated or zipped, no slot taken', async () => {
    const bytes = storedBundle({ withBio: false, elementChars: 600_000 });
    expect(inflatedOf(bytes)).toBeGreaterThan(2 * 1024 * 1024);
    for (const m of Object.values(zipCalls)) m.mockClear();
    const served = await bundleZipWithoutAuthorBio(ctx, bytes);
    expect(served).toBe(bytes);
    for (const m of Object.values(zipCalls)) expect(m).not.toHaveBeenCalled();
    // And it needs no slot: the process's export slots all taken, it is still served.
    const leases = Array.from({ length: MAX_EXPORT_STREAMS_GLOBAL }, (_, i) => acquireStreamSlot(`other-${i}`, 'export'));
    expect(leases.every((l) => typeof l !== 'string')).toBe(true);
    expect(await bundleZipWithoutAuthorBio(ctx, bytes)).toBe(bytes);
});

it('a stored bundle with the bio is read and zipped again in slices that give the event loop back, the bio left out', async () => {
    const bytes = storedBundle({ withBio: true, elementChars: 600_000 });
    expect(inflatedOf(bytes)).toBeGreaterThan(BUNDLE_STRIP_UNGATED_MAX_INFLATED_BYTES);
    for (const m of Object.values(zipCalls)) m.mockClear();
    const { result, turns } = await turnsDuring(() => bundleZipWithoutAuthorBio(ctx, bytes));
    // The paced reader and writer, never the synchronous ones, and the event loop had its turns while they worked.
    expect(zipCalls.readZipPaced).toHaveBeenCalledTimes(1);
    expect(zipCalls.writeZipPaced).toHaveBeenCalledTimes(1);
    expect(zipCalls.readZip).not.toHaveBeenCalled();
    expect(zipCalls.writeZip).not.toHaveBeenCalled();
    expect(turns).toBeGreaterThan(4);
    // The bio is gone and every other file is as it was.
    const before = readZip(bytes, BUNDLE_ZIP_LIMITS);
    const after = readZip(result, BUNDLE_ZIP_LIMITS);
    expect(after.has(bio)).toBe(false);
    before.delete(bio);
    expect([...after.keys()]).toEqual([...before.keys()]);
    for (const [name, content] of before) expect(Buffer.from(after.get(name)!).equals(Buffer.from(content))).toBe(true);
    // Its export slot and its bible build were given back.
    expect(streamCapacitySnapshot().total).toBe(0);
    expect(bibleBuildSnapshot().held).toBe(0);
});

it('holds one of the process’s export slots: refused 429 STREAM_CAPACITY while every one is taken, nothing read', async () => {
    const bytes = storedBundle({ withBio: true, elementChars: 2_000 });
    const leases = Array.from({ length: MAX_EXPORT_STREAMS_GLOBAL }, (_, i) => acquireStreamSlot(`other-${i}`, 'export'));
    expect(leases.every((l) => typeof l !== 'string')).toBe(true);
    await expect(bundleZipWithoutAuthorBio(ctx, bytes)).rejects.toMatchObject({ status: 429, details: { reason: 'STREAM_CAPACITY', bound: 'EXPORTS_AT_CAPACITY' } });
    expect(zipCalls.readZipPaced).not.toHaveBeenCalled();
    for (const l of leases) if (typeof l !== 'string') l.release();
    const served = await bundleZipWithoutAuthorBio(ctx, bytes);
    expect(readZip(served, BUNDLE_ZIP_LIMITS).has(bio)).toBe(false);
    expect(streamCapacitySnapshot().total).toBe(0);
});

it('past its ungated size, holds the process’s one bible build: refused while it is taken, a small one not', async () => {
    const large = storedBundle({ withBio: true, elementChars: 600_000 });
    const small = storedBundle({ withBio: true, elementChars: 2_000 });
    expect(inflatedOf(large)).toBeGreaterThan(BUNDLE_STRIP_UNGATED_MAX_INFLATED_BYTES);
    expect(inflatedOf(small)).toBeLessThanOrEqual(BUNDLE_STRIP_UNGATED_MAX_INFLATED_BYTES);
    for (const m of Object.values(zipCalls)) m.mockClear();
    const build = tryTakeBibleBuild();
    expect(build).not.toBeNull();
    try {
        await expect(bundleZipWithoutAuthorBio(ctx, large)).rejects.toMatchObject({ status: 429, details: { reason: 'STREAM_CAPACITY', bound: 'BIBLE_BUILDS_AT_CAPACITY' } });
        expect(zipCalls.readZipPaced).not.toHaveBeenCalled();
        expect(readZip(await bundleZipWithoutAuthorBio(ctx, small), BUNDLE_ZIP_LIMITS).has(bio)).toBe(false);
    } finally {
        build!.release();
    }
    expect(readZip(await bundleZipWithoutAuthorBio(ctx, large), BUNDLE_ZIP_LIMITS).has(bio)).toBe(false);
    expect(bibleBuildSnapshot().held).toBe(0);
    expect(streamCapacitySnapshot().total).toBe(0);
});

/** Files and a made-up library for the tests of bringing files in (Phase 14.6). No test reaches the network: `fakeLibrary` is the fetch. */
import { createHash } from 'node:crypto';
import type { LibraryFetch } from '@/lib/game/asset/library';

export const hdrBytes = (width: number, height: number): Buffer => Buffer.from(`#?RADIANCE\nFORMAT=32-bit_rle_rgbe\n\n-Y ${height} +X ${width}\nxxxx`, 'latin1');

/** An OpenEXR header that says its window and nothing more. */
export function exrBytes(width: number, height: number, flags = 0): Buffer {
    const head = Buffer.alloc(8);
    head.writeUInt32LE(0x01312f76, 0);
    head.writeUInt32LE(2 | flags, 4);
    const window = Buffer.alloc(16);
    window.writeInt32LE(width - 1, 8);
    window.writeInt32LE(height - 1, 12);
    const length = Buffer.alloc(4);
    length.writeInt32LE(16);
    return Buffer.concat([head, Buffer.from('dataWindow\0box2i\0', 'latin1'), length, window, Buffer.from([0])]);
}

export const md5Of = (bytes: Uint8Array): string => createHash('md5').update(bytes).digest('hex');
export const libraryFileOf = (url: string, bytes: Uint8Array): { url: string; md5: string; size: number } => ({ url, md5: md5Of(bytes), size: bytes.length });

export interface FakeLibrary {
    fetch: LibraryFetch;
    /** Every address that was asked, in order. */
    asked: string[];
    hosts(): string[];
    headers: Array<Record<string, string>>;
}
type Answer = Response | Uint8Array | string | object | (() => Response);

/** A library that answers only what it was given, by the whole address. Anything else is a 404. */
export function fakeLibrary(answers: Record<string, Answer>): FakeLibrary {
    const asked: string[] = [];
    const headers: Array<Record<string, string>> = [];
    const fetch: LibraryFetch = async (url, init) => {
        asked.push(url);
        headers.push(init.headers);
        if (init.redirect !== 'manual' || init.method !== 'GET') throw new Error('the library is asked with GET, and follows nothing by itself');
        const answer = Object.hasOwn(answers, url) ? answers[url]! : null;
        if (answer === null) return new Response('no', { status: 404 });
        if (typeof answer === 'function') return answer();
        if (answer instanceof Response) return answer.clone();
        if (answer instanceof Uint8Array) return new Response(new Uint8Array(answer), { status: 200, headers: { 'content-length': String(answer.length) } });
        return new Response(typeof answer === 'string' ? answer : JSON.stringify(answer), { status: 200 });
    };
    return { fetch, asked, headers, hosts: () => [...new Set(asked.map((a) => new URL(a).hostname))].sort() };
}
export const redirectTo = (to: string): Response => new Response(null, { status: 302, headers: { location: to } });

/**
 * A REQUEST TO A PROGRAM ON THIS COMPUTER, and to nothing else (Phase 13.6). The address is a constant of ours, and it is
 * still resolved, held to loopback and pinned: a name such as `localhost` is what the computer's own settings say it is.
 *
 *   - `http:` and an address of 127/8 or ::1, every one the name leads to; the connection goes to those very addresses
 *     (the rule is `src/lib/ai/in-deployment-service.ts`'s, whose private networks are not enough here);
 *   - only this origin: no other host or port is ever asked, whatever an answer says;
 *   - a redirect is not followed, and the body is read no further than its bound.
 *
 * What is refused throws `LocalRefusal`; the caller passes the deadline in the request's own signal. Node only.
 */
import { Agent, fetch as undiciFetch } from 'undici';
import { resolvePerimeterAddresses } from '@/lib/ai/in-deployment-service';

export type LocalRefusalWhy = 'NOT_LOOPBACK' | 'OTHER_ORIGIN' | 'REDIRECT' | 'TOO_LARGE';
export class LocalRefusal extends Error {
    constructor(readonly why: LocalRefusalWhy) {
        super(why);
        this.name = 'LocalRefusal';
    }
}

const isLoopback = (address: string): boolean => address === '::1' || /^127\.\d{1,3}\.\d{1,3}\.\d{1,3}$/.test(address);

function counted(body: ReadableStream<Uint8Array>, maxBytes: number, refuse: (why: LocalRefusalWhy) => LocalRefusal): ReadableStream<Uint8Array> {
    let bytes = 0;
    return body.pipeThrough(
        new TransformStream<Uint8Array, Uint8Array>({
            transform(piece, out) {
                bytes += piece.byteLength;
                if (bytes > maxBytes) throw refuse('TOO_LARGE');
                out.enqueue(piece);
            },
        }),
    );
}

/** `onRefusal` is told too: a library between us and the answer may keep the reason to itself. */
export function localFetch(base: URL, o: { maxBytes: number; onRefusal?: (why: LocalRefusalWhy) => void }): (url: string | URL, init?: RequestInit) => Promise<Response> {
    const refuse = (why: LocalRefusalWhy): LocalRefusal => {
        o.onRefusal?.(why);
        return new LocalRefusal(why);
    };
    return async (url, init) => {
        const to = new URL(url);
        if (to.origin !== base.origin) throw refuse('OTHER_ORIGIN');
        const at = to.protocol === 'http:' ? await resolvePerimeterAddresses(to.href) : null;
        if (!at?.ok || !at.addresses.every((a) => isLoopback(a.address))) throw refuse('NOT_LOOPBACK');
        const pinned = at.addresses.map((a) => ({ address: a.address, family: a.family }));
        const dispatcher = new Agent({
            keepAliveTimeout: 1,
            keepAliveMaxTimeout: 1,
            connect: { lookup: (_host: string, _options: unknown, cb: (err: null, addresses: typeof pinned) => void) => cb(null, pinned) },
        } as unknown as ConstructorParameters<typeof Agent>[0]);
        const answer = (await undiciFetch(to, { ...init, redirect: 'manual', dispatcher } as unknown as Parameters<typeof undiciFetch>[1])) as unknown as Response;
        if (answer.status >= 300 && answer.status < 400) {
            await answer.body?.cancel().catch(() => undefined);
            throw refuse('REDIRECT');
        }
        if (!answer.body) return answer;
        return new Response(counted(answer.body, o.maxBytes, refuse), { status: answer.status, statusText: answer.statusText, headers: [...answer.headers] });
    };
}

/**
 * The research run's progress stream holds a stream slot (2.H item 4) for its
 * whole life and frees it however it ends: the run finishing, the client
 * leaving, or a refusal of the first read.
 */
import { NotFoundError } from '@/lib/errors/types';
import { __resetStreamCapacity, MAX_STREAMS_PER_WORKSPACE, streamCapacitySnapshot } from '@/lib/http/stream-capacity';
import { researchStreamResponse } from '@/lib/research/stream-response';
import type { RunView } from '@/app-layer/usecases/research-pages';

const run = (status: RunView['status']): RunView => ({ id: 'r1', status, progress: { phase: 'SEARCHING' } }) as unknown as RunView;
const req = (signal?: AbortSignal) => new Request('http://x/stream', { signal });
const tick = () => new Promise((r) => setTimeout(r, 0));

beforeEach(() => __resetStreamCapacity());

describe('researchStreamResponse and stream capacity', () => {
    it('a finished run streams to done and frees its slot', async () => {
        const res = await researchStreamResponse(req(), async () => run('DONE'), { workspaceId: 'w' });
        await res.text();
        expect(streamCapacitySnapshot().total).toBe(0);
    });

    it('a client that leaves frees the slot; the run is not touched', async () => {
        const abort = new AbortController();
        const res = await researchStreamResponse(req(abort.signal), async () => run('RUNNING'), { workspaceId: 'w', pollMs: 5 });
        expect(streamCapacitySnapshot().total).toBe(1);
        abort.abort();
        await tick();
        expect(streamCapacitySnapshot().total).toBe(0);
        await res.body?.cancel().catch(() => {});
    });

    it('a request aborted before the listener is attached (during the first read) frees its slot at once, reads nothing more and schedules nothing (issue #43 item 10)', async () => {
        const abort = new AbortController();
        let reads = 0;
        const res = await researchStreamResponse(
            req(abort.signal),
            async () => {
                reads++;
                // The client leaves while the first read is under way, before the stream exists.
                abort.abort();
                return run('RUNNING');
            },
            { workspaceId: 'w', pollMs: 5 },
        );
        // Freed on return, not when the run ends or the cap passes.
        expect(streamCapacitySnapshot().total).toBe(0);
        // The body ends at once with nothing in it, and no poll reads the run again.
        expect(await res.text()).toBe('');
        await new Promise((r) => setTimeout(r, 30));
        expect(reads).toBe(1);
        // Released exactly once: the workspace's full share is still there to take.
        const aborts = Array.from({ length: MAX_STREAMS_PER_WORKSPACE }, () => new AbortController());
        await Promise.all(aborts.map((a) => researchStreamResponse(req(a.signal), async () => run('RUNNING'), { workspaceId: 'w', pollMs: 5 })));
        expect(streamCapacitySnapshot().workspaces.w).toBe(MAX_STREAMS_PER_WORKSPACE);
        await expect(researchStreamResponse(req(), async () => run('RUNNING'), { workspaceId: 'w' })).rejects.toMatchObject({ status: 429 });
        for (const a of aborts) a.abort();
        await tick();
        expect(streamCapacitySnapshot().total).toBe(0);
    });

    it('a request already aborted when the stream is asked for frees its slot at once (issue #43 item 10)', async () => {
        const abort = new AbortController();
        abort.abort();
        const res = await researchStreamResponse(req(abort.signal), async () => run('RUNNING'), { workspaceId: 'w', pollMs: 5 });
        expect(streamCapacitySnapshot().total).toBe(0);
        expect(await res.text()).toBe('');
    });

    it('a client that leaves while a later poll’s read is in flight schedules no further poll when that read returns (issue #43 item 10)', async () => {
        const POLL_MS = 37;
        const abort = new AbortController();
        let reads = 0;
        let resolveSecond: (r: RunView) => void = () => {};
        let secondStarted: () => void = () => {};
        const second = new Promise<void>((r) => (secondStarted = r));
        const spy = jest.spyOn(global, 'setTimeout');
        try {
            const res = await researchStreamResponse(
                req(abort.signal),
                () => {
                    reads++;
                    if (reads === 1) return Promise.resolve(run('RUNNING'));
                    secondStarted();
                    return new Promise<RunView>((r) => (resolveSecond = r));
                },
                { workspaceId: 'w', pollMs: POLL_MS },
            );
            await second;
            const polls = () => spy.mock.calls.filter((c) => c[1] === POLL_MS).length;
            const scheduled = polls();
            expect(scheduled).toBe(1);
            abort.abort();
            expect(streamCapacitySnapshot().total).toBe(0);
            resolveSecond(run('RUNNING'));
            await tick();
            await new Promise((r) => setTimeout(r, POLL_MS * 2));
            // The read that came back after the client left scheduled nothing, and nothing read again.
            expect(polls()).toBe(scheduled);
            expect(reads).toBe(2);
            await res.body?.cancel().catch(() => {});
        } finally {
            spy.mockRestore();
        }
    });

    it('a refused first read frees the slot; a full workspace is a 429 before anything is read', async () => {
        await expect(
            researchStreamResponse(req(), async () => {
                throw new NotFoundError('gone');
            }, { workspaceId: 'w' }),
        ).rejects.toBeInstanceOf(NotFoundError);
        expect(streamCapacitySnapshot().total).toBe(0);

        const aborts = Array.from({ length: MAX_STREAMS_PER_WORKSPACE }, () => new AbortController());
        await Promise.all(aborts.map((a) => researchStreamResponse(req(a.signal), async () => run('RUNNING'), { workspaceId: 'w', pollMs: 5 })));
        let reads = 0;
        await expect(
            researchStreamResponse(req(), async () => {
                reads++;
                return run('RUNNING');
            }, { workspaceId: 'w' }),
        ).rejects.toMatchObject({ status: 429, details: { reason: 'STREAM_CAPACITY' } });
        expect(reads).toBe(0);
        for (const a of aborts) a.abort();
        await tick();
        expect(streamCapacitySnapshot().total).toBe(0);
    });
});

/**
 * The interview page waits out a full process (7.H-b; owner decision 2026-12-11): a start or round refused 429
 * `STREAM_CAPACITY` is tried again after the server's `Retry-After`, backing off, a bounded number of times, the page
 * saying it is waiting for a free slot; after the last try the refusal stands, worded as before. No other refusal is
 * ever tried again, and Cancel stops the wait.
 */
import { act, renderHook } from '@testing-library/react';
import { TextDecoder as NodeTextDecoder, TextEncoder as NodeTextEncoder } from 'node:util';
import { useInterviewStream } from '@/components/interview/use-interview-stream';
import {
    capacityRetryDelayMs,
    retryAfterMsOf,
    shouldRetryStream,
    STREAM_CAPACITY_RETRIES_MAX,
    STREAM_RETRY_DELAY_CEILING_MS,
    STREAM_RETRY_DELAY_MAX_MS,
    STREAM_RETRY_DEFAULT_MS,
} from '@/components/interview/stream-retry';
import en from '../../messages/en.json';

const g = globalThis as unknown as { TextDecoder?: unknown; TextEncoder?: unknown };
if (!g.TextDecoder) g.TextDecoder = NodeTextDecoder;
if (!g.TextEncoder) g.TextEncoder = NodeTextEncoder;

type FakeResponse = { ok: boolean; status: number; body: unknown; headers: { get(name: string): string | null }; json(): Promise<unknown> };

function refusal(status: number, reason: string, retryAfter: string | null = '5'): FakeResponse {
    return {
        ok: false,
        status,
        body: null,
        headers: { get: (name) => (name.toLowerCase() === 'retry-after' ? retryAfter : null) },
        json: async () => ({ error: { code: 'RATE_LIMITED', details: { reason, bound: 'PROCESS_AT_CAPACITY' } } }),
    };
}

function committedStream(): FakeResponse {
    const frames = [
        { type: 'started', sessionId: 's-1' },
        { type: 'committed', interview: { session: { id: 's-1' } } },
        { type: 'done' },
    ]
        .map((e) => `data: ${JSON.stringify(e)}\n\n`)
        .join('');
    let sent = false;
    return {
        ok: true,
        status: 200,
        headers: { get: () => null },
        json: async () => ({}),
        body: {
            getReader: () => ({
                read: async () => {
                    if (sent) return { done: true, value: undefined };
                    sent = true;
                    return { done: false, value: new NodeTextEncoder().encode(frames) };
                },
            }),
        },
    };
}

let fetchMock: jest.Mock;
beforeEach(() => {
    jest.useFakeTimers();
    jest.spyOn(Math, 'random').mockReturnValue(0);
    fetchMock = jest.fn();
    (globalThis as unknown as { fetch: unknown }).fetch = fetchMock;
});
afterEach(() => {
    jest.useRealTimers();
    jest.restoreAllMocks();
});

async function flush(ms = 0) {
    await act(async () => {
        await jest.advanceTimersByTimeAsync(ms);
    });
}

describe('the retry rule (pure)', () => {
    it('reads Retry-After as whole seconds only', () => {
        expect(retryAfterMsOf('5')).toBe(5_000);
        expect(retryAfterMsOf(' 12 ')).toBe(12_000);
        expect(retryAfterMsOf(null)).toBeNull();
        expect(retryAfterMsOf('Wed, 21 Oct 2026 07:28:00 GMT')).toBeNull();
        expect(retryAfterMsOf('-3')).toBeNull();
    });

    it('honours the server, doubles, caps, and never comes back sooner than asked', () => {
        const none = () => 0;
        expect(capacityRetryDelayMs(1, 5_000, none)).toBe(5_000);
        expect(capacityRetryDelayMs(2, 5_000, none)).toBe(10_000);
        expect(capacityRetryDelayMs(3, 5_000, none)).toBe(20_000);
        expect(capacityRetryDelayMs(4, 5_000, none)).toBe(STREAM_RETRY_DELAY_MAX_MS);
        expect(capacityRetryDelayMs(1, null, none)).toBe(STREAM_RETRY_DEFAULT_MS);
        expect(capacityRetryDelayMs(1, 5_000, () => 1)).toBe(6_000);
        for (let attempt = 1; attempt <= STREAM_CAPACITY_RETRIES_MAX; attempt += 1) {
            const d = capacityRetryDelayMs(attempt, 5_000, Math.random);
            expect(d).toBeGreaterThanOrEqual(5_000);
            expect(d).toBeLessThanOrEqual(STREAM_RETRY_DELAY_CEILING_MS);
        }
    });

    it('jitters AFTER the cap, so waits that have all reached it stay spread', () => {
        expect(capacityRetryDelayMs(5, 5_000, () => 0)).toBe(STREAM_RETRY_DELAY_MAX_MS);
        expect(capacityRetryDelayMs(5, 5_000, () => 1)).toBe(STREAM_RETRY_DELAY_CEILING_MS);
        expect(STREAM_RETRY_DELAY_CEILING_MS).toBeGreaterThan(STREAM_RETRY_DELAY_MAX_MS);
        const capped = new Set([0, 0.25, 0.5, 0.75, 1].map((r) => capacityRetryDelayMs(5, 5_000, () => r)));
        expect(capped.size).toBe(5);
    });

    it('retries STREAM_CAPACITY alone, and only while tries remain', () => {
        expect(shouldRetryStream(429, 'STREAM_CAPACITY', 0)).toBe(true);
        expect(shouldRetryStream(429, 'STREAM_CAPACITY', STREAM_CAPACITY_RETRIES_MAX - 1)).toBe(true);
        expect(shouldRetryStream(429, 'STREAM_CAPACITY', STREAM_CAPACITY_RETRIES_MAX)).toBe(false);
        for (const reason of ['MODEL_RATE_LIMITED', 'TOKEN_BUDGET', 'WORKSPACE_CEILING', null]) expect(shouldRetryStream(429, reason, 0)).toBe(false);
        expect(shouldRetryStream(503, 'STREAM_CAPACITY', 0)).toBe(false);
    });
});

describe('useInterviewStream on a full process', () => {
    it('waits as the server asks, says so, then streams the round', async () => {
        fetchMock.mockResolvedValueOnce(refusal(429, 'STREAM_CAPACITY')).mockResolvedValueOnce(committedStream());
        const { result } = renderHook(() => useInterviewStream());
        let done: Promise<unknown> = Promise.resolve();
        act(() => {
            done = result.current.run('/api/w/x/books/b/interviews/stream', {});
        });
        await flush();
        expect(fetchMock).toHaveBeenCalledTimes(1);
        expect(result.current.state.phase).toBe('waiting');
        expect(result.current.state.waiting).toEqual({ attempt: 1, of: STREAM_CAPACITY_RETRIES_MAX, seconds: 5 });
        expect(result.current.busy).toBe(true);
        expect(result.current.state.error).toBeNull();

        // The wait counts down, once a second.
        await flush(1_000);
        expect(result.current.state.waiting?.seconds).toBe(4);
        await flush(2_000);
        expect(result.current.state.waiting?.seconds).toBe(2);
        await flush(1_999);
        expect(fetchMock).toHaveBeenCalledTimes(1);
        await flush(1);
        await act(async () => {
            await done;
        });
        expect(fetchMock).toHaveBeenCalledTimes(2);
        expect(result.current.state.phase).toBe('done');
        expect(result.current.state.waiting).toBeNull();
        expect(result.current.state.error).toBeNull();
        expect(result.current.state.committed).not.toBeNull();
    });

    it('gives up after the last try and shows the refusal as before', async () => {
        fetchMock.mockImplementation(async () => refusal(429, 'STREAM_CAPACITY'));
        const { result } = renderHook(() => useInterviewStream());
        let done: Promise<unknown> = Promise.resolve();
        act(() => {
            done = result.current.run('/api/w/x/books/b/interviews/s/rounds/stream', {});
        });
        await flush(STREAM_RETRY_DELAY_CEILING_MS * (STREAM_CAPACITY_RETRIES_MAX + 1));
        await act(async () => {
            await done;
        });
        expect(fetchMock).toHaveBeenCalledTimes(STREAM_CAPACITY_RETRIES_MAX + 1);
        expect(result.current.state.phase).toBe('done');
        expect(result.current.state.waiting).toBeNull();
        expect(result.current.state.error).toMatchObject({ status: 429, reason: 'STREAM_CAPACITY' });
    });

    it.each([
        [429, 'MODEL_RATE_LIMITED'],
        [429, 'TOKEN_BUDGET'],
        [503, 'AI_UNAVAILABLE'],
        [409, 'INTERVIEW_NOT_ACTIVE'],
    ])('never tries a %i %s again', async (status, reason) => {
        fetchMock.mockImplementation(async () => refusal(status, reason));
        const { result } = renderHook(() => useInterviewStream());
        await act(async () => {
            await result.current.run('/api/w/x/books/b/interviews/stream', {});
        });
        await flush(STREAM_RETRY_DELAY_MAX_MS);
        expect(fetchMock).toHaveBeenCalledTimes(1);
        expect(result.current.state.error).toMatchObject({ status, reason });
    });

    it('Cancel stops the wait: nothing more is sent', async () => {
        fetchMock.mockImplementation(async () => refusal(429, 'STREAM_CAPACITY'));
        const { result } = renderHook(() => useInterviewStream());
        let done: Promise<unknown> = Promise.resolve();
        act(() => {
            done = result.current.run('/api/w/x/books/b/interviews/stream', {});
        });
        await flush();
        expect(result.current.state.phase).toBe('waiting');
        expect(jest.getTimerCount()).toBe(2); // the wait and its countdown
        act(() => result.current.cancel());
        expect(jest.getTimerCount()).toBe(0); // both cleared by Cancel
        await flush(STREAM_RETRY_DELAY_MAX_MS * 2);
        await act(async () => {
            await done;
        });
        expect(fetchMock).toHaveBeenCalledTimes(1);
        expect(result.current.state).toMatchObject({ phase: 'done', stopped: true, waiting: null });
    });
});

it('the countdown stops when the page that shows it unmounts', async () => {
    fetchMock.mockImplementation(async () => refusal(429, 'STREAM_CAPACITY'));
    const { result, unmount } = renderHook(() => useInterviewStream());
    act(() => {
        void result.current.run('/api/w/x/books/b/interviews/stream', {});
    });
    await flush();
    expect(jest.getTimerCount()).toBe(2);
    unmount();
    await flush(1_000);
    expect(jest.getTimerCount()).toBe(1); // the countdown has stopped; only the wait itself is left
});

it('the waiting state is worded, with the wait and the try', () => {
    const words = en.interview.session.waitingForSlot;
    expect(words).toMatch(/free slot/);
    for (const arg of ['{seconds', '{attempt}', '{of}']) expect(words).toContain(arg);
});

/**
 * collab-1 (audit A-118): a workspace page reached at the workspace's alias (the name-derived slug it had before A-118)
 * moves itself to the same place at the workspace's own slug — and ONLY once the new address is known to be admitted:
 * the session's claims are read again, then a read at the new slug must pass the proxy's gate, because a cookie minted
 * before the rename claims only the old slug and the gate would send the moved page to /no-workspace. When either step
 * fails the page stays at the alias (which that cookie's gate admits), tries again a bounded number of times, and then
 * stays.
 */
import { act, render, waitFor } from '@testing-library/react';

const replace = jest.fn();
jest.mock('next/navigation', () => ({
    useRouter: () => ({ push: jest.fn(), replace, back: jest.fn(), forward: jest.fn(), refresh: jest.fn(), prefetch: jest.fn() }),
}));

import { MOVE_RETRY_DELAYS_MS, WorkspaceAddressMoved } from '@/components/layout/WorkspaceAddressMoved';

const OLD = 'ada-quill-s-workspace';
const NEW = 'workspace-3fa9c1';
const PROBE = `/api/w/${NEW}/notifications/unread-count`;

const order: string[] = [];
/** How each attempt's session update and gate probe answer, in turn (the last answer repeats). */
let sessionAnswers: Array<'ok' | 'error' | 'throw'>;
let probeAnswers: Array<200 | 403>;

function answer(status: number, body: unknown) {
    return Promise.resolve({ ok: status >= 200 && status < 300, status, headers: new Headers({ 'content-type': 'application/json' }), json: async () => body, text: async () => JSON.stringify(body) });
}

function next<T>(answers: T[]): T {
    return answers.length > 1 ? answers.shift()! : answers[0]!;
}

beforeEach(() => {
    order.length = 0;
    sessionAnswers = ['ok'];
    probeAnswers = [200];
    replace.mockReset().mockImplementation((to: string) => order.push(`replace ${to}`));
    global.fetch = jest.fn((input: RequestInfo | URL, init?: RequestInit) => {
        const url = String(input);
        order.push(`${init?.method ?? 'GET'} ${url}`);
        if (url === '/api/auth/csrf') return answer(200, { csrfToken: 'csrf-1' });
        if (url === '/api/auth/session') {
            const a = next(sessionAnswers);
            if (a === 'throw') return Promise.reject(new TypeError('Failed to fetch'));
            return a === 'ok' ? answer(200, { user: { id: 'u' } }) : answer(500, { error: { code: 'INTERNAL' } });
        }
        if (url === PROBE) {
            const status = next(probeAnswers);
            return status === 200 ? answer(200, { unread: 0, capped: false }) : answer(403, { error: { code: 'FORBIDDEN' } });
        }
        return answer(404, {});
    }) as unknown as typeof fetch;
    window.history.replaceState(null, '', `/w/${OLD}/settings/billing?checkout=success#plan`);
});

afterEach(() => {
    jest.useRealTimers();
});

const attempts = () => order.filter((line) => line === 'POST /api/auth/session').length;
const probes = () => order.filter((line) => line === `GET ${PROBE}`).length;

/** Run every retry the component may make, to the end. */
async function runEveryRetry() {
    for (const delay of MOVE_RETRY_DELAYS_MS) {
        await act(async () => {
            await jest.advanceTimersByTimeAsync(delay);
        });
    }
    await act(async () => {
        await jest.advanceTimersByTimeAsync(60_000);
    });
}

it('reads the claims again, asks the gate at the new slug, then replaces the address with the same place there', async () => {
    render(<WorkspaceAddressMoved from={OLD} to={NEW} />);
    await waitFor(() => expect(replace).toHaveBeenCalledTimes(1));
    expect(replace).toHaveBeenCalledWith(`/w/${NEW}/settings/billing?checkout=success#plan`);
    expect(order).toEqual(['GET /api/auth/csrf', 'POST /api/auth/session', `GET ${PROBE}`, `replace /w/${NEW}/settings/billing?checkout=success#plan`]);
});

it('moves nothing when the address does not name the alias', async () => {
    window.history.replaceState(null, '', `/w/${NEW}/books`);
    render(<WorkspaceAddressMoved from={OLD} to={NEW} />);
    await waitFor(() => expect(order).toContain(`GET ${PROBE}`));
    expect(replace).not.toHaveBeenCalled();
});

describe('stays at the alias while the new address is not known to be admitted', () => {
    beforeEach(() => {
        jest.useFakeTimers();
    });

    it('the session update fails (an error answer): never moves, never asks the gate, and gives up after its retries', async () => {
        sessionAnswers = ['error'];
        render(<WorkspaceAddressMoved from={OLD} to={NEW} />);
        await runEveryRetry();
        expect(replace).not.toHaveBeenCalled();
        expect(probes()).toBe(0);
        expect(attempts()).toBe(MOVE_RETRY_DELAYS_MS.length + 1);
    });

    it('the session update gets no answer (the network): never moves', async () => {
        sessionAnswers = ['throw'];
        render(<WorkspaceAddressMoved from={OLD} to={NEW} />);
        await runEveryRetry();
        expect(replace).not.toHaveBeenCalled();
        expect(probes()).toBe(0);
        expect(attempts()).toBe(MOVE_RETRY_DELAYS_MS.length + 1);
    });

    it('the update answers 200 but the gate still refuses the new slug (the claims could not be read): never moves', async () => {
        probeAnswers = [403];
        render(<WorkspaceAddressMoved from={OLD} to={NEW} />);
        await runEveryRetry();
        expect(replace).not.toHaveBeenCalled();
        expect(probes()).toBe(MOVE_RETRY_DELAYS_MS.length + 1);
        expect(attempts()).toBe(MOVE_RETRY_DELAYS_MS.length + 1);
    });

    it('moves once a later attempt finds the new address admitted, and only then', async () => {
        sessionAnswers = ['error', 'ok'];
        probeAnswers = [403, 200];
        render(<WorkspaceAddressMoved from={OLD} to={NEW} />);
        await act(async () => {
            await jest.advanceTimersByTimeAsync(0);
        });
        expect(replace).not.toHaveBeenCalled();
        // The second attempt: the update answers, the gate still refuses.
        await act(async () => {
            await jest.advanceTimersByTimeAsync(MOVE_RETRY_DELAYS_MS[0]!);
        });
        expect(replace).not.toHaveBeenCalled();
        // The third: admitted, so the page moves.
        await act(async () => {
            await jest.advanceTimersByTimeAsync(MOVE_RETRY_DELAYS_MS[1]!);
        });
        expect(replace).toHaveBeenCalledTimes(1);
        expect(replace).toHaveBeenCalledWith(`/w/${NEW}/settings/billing?checkout=success#plan`);
        expect(order.slice(-2)).toEqual([`GET ${PROBE}`, `replace /w/${NEW}/settings/billing?checkout=success#plan`]);
    });

    it('a page left before a retry is due tries no more', async () => {
        sessionAnswers = ['error'];
        const { unmount } = render(<WorkspaceAddressMoved from={OLD} to={NEW} />);
        await act(async () => {
            await jest.advanceTimersByTimeAsync(0);
        });
        expect(attempts()).toBe(1);
        unmount();
        await runEveryRetry();
        expect(attempts()).toBe(1);
        expect(replace).not.toHaveBeenCalled();
    });
});

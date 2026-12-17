/**
 * The integration project's test environment: Node's, plus a check that a
 * test file leaves nothing holding the process open (Phase 0.H review).
 *
 * A file that forgets to close a Redis client, a Prisma pool, a server or a
 * timer used to cost nothing visible: in band, Jest just waited (or a later
 * file inherited the socket), and `--detectOpenHandles` only PRINTS. Here the
 * resources keeping the event loop alive (`process.getActiveResourcesInfo()`,
 * which leaves out anything `unref`'d) are counted per type when the file's
 * environment is set up and again after it is torn down — after every
 * `afterAll` the file registered. A type whose count grew is a leak, and the
 * environment's teardown throws, which fails THAT file ("Test suite failed to
 * run: …"), named.
 *
 * Closing is asynchronous (a socket is reported until its `close` callback
 * runs), so the check waits up to `SETTLE_MS` for the counts to come back
 * down before it decides.
 *
 * Not counted, because Jest and the stdio streams own them:
 *   PipeWrap, TTYWrap   the process's stdout / stderr
 *   FSReqCallback, FSReqPromise   Jest's own cache and reporter file I/O
 *   Immediate   a setImmediate is gone by the next turn; one left behind
 *               cannot hold the loop past it
 *
 * The check runs per FILE in the process that ran it, so it holds in band
 * (`npm run test:integration`) and in workers alike.
 *
 * A failure also says WHERE each socket or server it can see points
 * (`describeNewHandles`: a socket's peer address and port, a server's own),
 * for the handles that were not open when the file started (issue #114: a
 * count of `TCPSocketWrap ×1` alone cannot tell a Postgres pool's socket from
 * a Redis client's or an HTTP keep-alive). Timers cannot be named: Node lists
 * them only as a count.
 */
import * as net from 'node:net';
import { TestEnvironment } from 'jest-environment-node';

const IGNORED: ReadonlySet<string> = new Set(['PipeWrap', 'TTYWrap', 'FSReqCallback', 'FSReqPromise', 'Immediate']);
const SETTLE_MS = 3_000;
const POLL_MS = 25;

/** Live resources by type, Jest's and stdio's left out. */
export function liveResourceCounts(info: readonly string[] = process.getActiveResourcesInfo()): Map<string, number> {
    const counts = new Map<string, number>();
    for (const type of info) if (!IGNORED.has(type)) counts.set(type, (counts.get(type) ?? 0) + 1);
    return counts;
}

/** The types whose count exceeds the baseline's, as `Type ×n`, or [] when nothing grew. */
export function leakedSince(baseline: ReadonlyMap<string, number>, now: ReadonlyMap<string, number>): string[] {
    const leaked: string[] = [];
    for (const [type, n] of now) {
        const extra = n - (baseline.get(type) ?? 0);
        if (extra > 0) leaked.push(`${type} ×${extra}`);
    }
    return leaked.sort();
}

/** The live handle objects (sockets, servers, child processes …); timers are not among them. */
function activeHandles(): unknown[] {
    return (process as unknown as { _getActiveHandles?: () => unknown[] })._getActiveHandles?.() ?? [];
}

/** Each handle not in `before`, as what it is and where it points (`socket to 127.0.0.1:5432`). */
export function describeNewHandles(before: ReadonlySet<unknown>, handles: readonly unknown[] = activeHandles()): string[] {
    const described: string[] = [];
    for (const h of handles) {
        if (before.has(h)) continue;
        if (h instanceof net.Socket) {
            described.push(h.remotePort ? `socket to ${h.remoteAddress}:${h.remotePort}` : 'socket, not connected');
        } else if (h instanceof net.Server) {
            const at = h.address();
            described.push(at && typeof at === 'object' ? `server on ${at.address}:${at.port}` : 'server');
        } else if (h && typeof h === 'object') {
            described.push(h.constructor?.name ?? 'handle');
        }
    }
    return described.sort();
}

export default class OpenHandleEnvironment extends TestEnvironment {
    private baseline: Map<string, number> = new Map();
    private baselineHandles: ReadonlySet<unknown> = new Set();

    override async setup(): Promise<void> {
        this.baseline = liveResourceCounts();
        this.baselineHandles = new Set(activeHandles());
        await super.setup();
    }

    override async teardown(): Promise<void> {
        await super.teardown();
        // Not held past the check: a socket the file opened must not be kept alive by this set.
        const before = this.baselineHandles;
        this.baselineHandles = new Set();
        let leaked = leakedSince(this.baseline, liveResourceCounts());
        const deadline = Date.now() + SETTLE_MS;
        while (leaked.length > 0 && Date.now() < deadline) {
            await new Promise((resolve) => setTimeout(resolve, POLL_MS));
            leaked = leakedSince(this.baseline, liveResourceCounts());
        }
        if (leaked.length > 0) {
            const what = describeNewHandles(before);
            throw new Error(
                `This test file left resources holding the process open: ${leaked.join(', ')}. ` +
                    (what.length > 0 ? `Of those it can name: ${what.join('; ')}. ` : '') +
                    'Close every client, pool, server and timer it opened in an afterAll ' +
                    '(Redis: closeRedisClient; Prisma: $disconnect), or unref a timer that must outlive it.',
            );
        }
    }
}

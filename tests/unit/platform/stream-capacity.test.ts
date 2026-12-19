/**
 * The stream slots' bounds (`src/lib/http/stream-capacity.ts`), and the exports' own bound inside them (issue #125,
 * owner decision 2026-12-19: 8 a process).
 */
import {
    __resetStreamCapacity,
    acquireStreamSlot,
    MAX_EXPORT_STREAMS_GLOBAL,
    MAX_STREAMS_GLOBAL,
    MAX_STREAMS_PER_WORKSPACE,
    streamCapacitySnapshot,
    type CapacityLease,
} from '@/lib/http/stream-capacity';

beforeEach(() => __resetStreamCapacity());

function lease(slot: ReturnType<typeof acquireStreamSlot>): CapacityLease {
    if (typeof slot === 'string') throw new Error(`refused ${slot}`);
    return slot;
}

describe('exports hold at most MAX_EXPORT_STREAMS_GLOBAL slots in a process (#125)', () => {
    it('is 8, by owner decision, and smaller than the process bound it sits inside', () => {
        expect(MAX_EXPORT_STREAMS_GLOBAL).toBe(8);
        expect(MAX_EXPORT_STREAMS_GLOBAL).toBeLessThan(MAX_STREAMS_GLOBAL);
    });

    it('refuses the next export EXPORTS_AT_CAPACITY across workspaces, and still admits a stream that is not an export', () => {
        const held = Array.from({ length: MAX_EXPORT_STREAMS_GLOBAL }, (_, i) => lease(acquireStreamSlot(`ws-${i}`, 'export')));
        expect(acquireStreamSlot('ws-new', 'export')).toBe('EXPORTS_AT_CAPACITY');
        const round = lease(acquireStreamSlot('ws-new'));
        expect(streamCapacitySnapshot()).toMatchObject({ total: MAX_EXPORT_STREAMS_GLOBAL + 1, exports: MAX_EXPORT_STREAMS_GLOBAL });

        held[0].release();
        held[0].release(); // idempotent: a second release frees nothing more
        expect(streamCapacitySnapshot().exports).toBe(MAX_EXPORT_STREAMS_GLOBAL - 1);
        const again = lease(acquireStreamSlot('ws-new', 'export'));
        expect(acquireStreamSlot('ws-other', 'export')).toBe('EXPORTS_AT_CAPACITY');

        for (const l of [...held, round, again]) l.release();
        expect(streamCapacitySnapshot()).toEqual({ total: 0, exports: 0, workspaces: {} });
    });

    it('counts an export against the process bound and its workspace bound too', () => {
        const ws = Array.from({ length: MAX_STREAMS_PER_WORKSPACE - 1 }, () => lease(acquireStreamSlot('ws')));
        const exp = lease(acquireStreamSlot('ws', 'export'));
        expect(acquireStreamSlot('ws')).toBe('WORKSPACE_AT_CAPACITY');
        expect(acquireStreamSlot('ws', 'export')).toBe('WORKSPACE_AT_CAPACITY');
        exp.release();
        for (const l of ws) l.release();

        const streams = Array.from({ length: MAX_STREAMS_GLOBAL }, (_, i) => lease(acquireStreamSlot(`s-${i}`)));
        expect(acquireStreamSlot('ws-x', 'export')).toBe('PROCESS_AT_CAPACITY');
        for (const l of streams) l.release();
        expect(streamCapacitySnapshot().total).toBe(0);
    });

    it('a stream that is not an export never takes an export slot', () => {
        const streams = Array.from({ length: MAX_EXPORT_STREAMS_GLOBAL + 4 }, (_, i) => lease(acquireStreamSlot(`s-${i}`)));
        expect(streamCapacitySnapshot().exports).toBe(0);
        const exp = lease(acquireStreamSlot('ws-x', 'export'));
        expect(streamCapacitySnapshot().exports).toBe(1);
        for (const l of [...streams, exp]) l.release();
    });
});

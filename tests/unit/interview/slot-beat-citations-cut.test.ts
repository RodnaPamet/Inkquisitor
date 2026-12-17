/**
 * The cited answers a cleared beat field reads are bounded, and the cut is NAMED (#55 N-a): past
 * `BEAT_CITATIONS_MAX` a warning carries ids and counts, and only the rows within the bound are used.
 */
jest.mock('@/app-layer/repositories/enrichment.repository', () => ({
    EnrichmentProposalRepository: {
        slotHolders: jest.fn(),
        acceptedSlotBeatFieldKeys: jest.fn(),
        citationsOf: jest.fn(),
    },
}));
jest.mock('@/app-layer/repositories/bible.repository', () => ({
    BibleElementRepository: { listByIds: jest.fn() },
    BibleFieldRepository: { listForElements: jest.fn() },
}));
jest.mock('@/lib/observability/logger', () => ({ logger: { warn: jest.fn(), info: jest.fn(), error: jest.fn(), debug: jest.fn() } }));

import { EnrichmentProposalRepository } from '@/app-layer/repositories/enrichment.repository';
import { BibleElementRepository, BibleFieldRepository } from '@/app-layer/repositories/bible.repository';
import { logger } from '@/lib/observability/logger';
import { slotBeat } from '@/app-layer/usecases/story-slot';
import type { WorkspaceRequestContext } from '@/app-layer/types';
import type { PrismaTx } from '@/lib/db/rls-middleware';

const ctx = { workspaceId: 'ws-1' } as WorkspaceRequestContext;
const db = {} as PrismaTx;
const session = { id: 'session-1', bookId: 'book-1' };

/** An accepted beat whose `cause` (put there by field proposal f1) the author cleared, with `n` citations of f1. */
function cleared(n: number) {
    jest.mocked(EnrichmentProposalRepository.slotHolders).mockResolvedValue([
        { id: 'beat-1', status: 'ACCEPTED', createdElementId: 'el-1', proposedValue: null, newName: 'The quay goes dark' },
    ] as never);
    jest.mocked(BibleElementRepository.listByIds).mockResolvedValue([{ id: 'el-1', name: 'The quay goes dark' }] as never);
    jest.mocked(BibleFieldRepository.listForElements).mockResolvedValue([] as never);
    jest.mocked(EnrichmentProposalRepository.acceptedSlotBeatFieldKeys).mockResolvedValue([{ id: 'f1', fieldKey: 'cause' }] as never);
    jest.mocked(EnrichmentProposalRepository.citationsOf).mockImplementation(async (_db, _ws, _s, _ids, take) =>
        Array.from({ length: Math.min(n, take) }, (_, i) => ({ proposalId: 'f1', answerId: `a${i}` })) as never,
    );
}

beforeEach(() => jest.clearAllMocks());

it('within the bound: every cited answer is used up, and nothing is logged', async () => {
    cleared(3);
    const beat = await slotBeat(db, ctx, session);
    expect([...beat!.cleared.get('cause')!]).toEqual(['a0', 'a1', 'a2']);
    expect(logger.warn).not.toHaveBeenCalled();
});

it('past the bound: the cut is named with ids and counts, and only the rows within it are used', async () => {
    cleared(5_000);
    const beat = await slotBeat(db, ctx, session);
    const take = jest.mocked(EnrichmentProposalRepository.citationsOf).mock.calls[0][4];
    expect(beat!.cleared.get('cause')!.size).toBe(take - 1);
    expect(logger.warn).toHaveBeenCalledWith('interview.slot_beat_citations_cut', { component: 'interview', sessionId: 'session-1', proposals: 1, read: take - 1 });
});

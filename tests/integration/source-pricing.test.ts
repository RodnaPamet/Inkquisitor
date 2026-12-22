/**
 * PRICING A SOURCE (A-43), against a real PostgreSQL. Pricing neutralises each passage as its request would (about
 * 7 ms a full one), so it is counted here, never timed:
 *
 *   upload     the same text again (and a full library) is refused BEFORE anything is priced; the pricing runs
 *              outside every transaction, yielding to the event loop as it goes; each chunk's share is stored
 *   dispatch   prices the source from the stored shares and the book's names, priced once: no passage is
 *              neutralised again, however often a stale confirmation is refused; a chunk stored before A-43 (no
 *              share) is priced from its text, to the same figure
 */
import { prisma } from '@/lib/db';
import { getDbContext } from '@/lib/db/db-context';
import { createBook } from '@/app-layer/usecases/books';
import { createElement } from '@/app-layer/usecases/bible-elements';
import { dispatchIngestion, getSource, PRICE_YIELD_EVERY, uploadSource } from '@/app-layer/usecases/source-library';
import { AppError } from '@/lib/errors/types';
import { setFakeApiKey } from '../helpers/fake-anthropic';
import { createAccount, workspaceCtx } from '../helpers/workspaces';

// Every call of the fence's neutraliser, and what was true when it ran: the transaction open (if any), and how many
// turns of the event loop had passed (a loop that never yields runs every call in one turn).
const calls: Array<{ inTransaction: boolean; turn: number; length: number }> = [];
let turn = 0;
jest.mock('@/lib/ai/prompt', () => {
    const actual = jest.requireActual<typeof import('@/lib/ai/prompt')>('@/lib/ai/prompt');
    return {
        ...actual,
        neutralizeAuthorText: (value: string) => {
            calls.push({ inTransaction: getDbContext()?.source !== undefined, turn, length: value.length });
            return actual.neutralizeAuthorText(value);
        },
    };
});

afterAll(() => prisma.$disconnect());

let undoKey: () => void;
beforeAll(() => {
    undoKey = setFakeApiKey();
});
afterAll(() => undoKey());

const deps = { scan: async () => ({ status: 'CLEAN' as const, engine: 'test', durationMs: 1 }), enqueue: async () => undefined, gate: () => ({ mounted: true as const, recordKind: 'structural' as const }) };

/** A text of `chapters` chapters, each a full chunk. */
function longDraft(chapters: number, tag: string): Uint8Array {
    const parts: string[] = [];
    for (let i = 1; i <= chapters; i++) parts.push(`Chapter ${i}`, `Wren wants to find the keeper ${tag} number ${i}.`, Array.from({ length: 700 }, (_, k) => `filler${k}`).join(' ') + '.');
    return new TextEncoder().encode(parts.join('\n\n'));
}

async function refusal(p: Promise<unknown>): Promise<{ status: number; details: Record<string, unknown> }> {
    try {
        await p;
    } catch (err) {
        if (err instanceof AppError) return { status: err.status, details: (err.details ?? {}) as Record<string, unknown> };
        throw err;
    }
    throw new Error('expected a refusal');
}

/** Run `fn` while a turn counter advances once per turn of the event loop. */
async function countingTurns<T>(fn: () => Promise<T>): Promise<T> {
    let running = true;
    const spin = () => {
        turn++;
        if (running) setImmediate(spin);
    };
    spin();
    try {
        return await fn();
    } finally {
        running = false;
    }
}

describe('pricing a source (A-43)', () => {
    let ctx: ReturnType<typeof workspaceCtx>;
    let bookId: string;

    beforeAll(async () => {
        ctx = workspaceCtx(await createAccount());
        bookId = (await createBook(ctx, { title: 'The Lock Keeper' })).id;
        await createElement(ctx, bookId, { kind: 'CHARACTER', name: 'Wren' });
    });

    beforeEach(() => {
        calls.length = 0;
    });

    it('prices an upload outside every transaction, yielding to the event loop, and stores each chunk’s share', async () => {
        const chapters = 3 * PRICE_YIELD_EVERY;
        const source = await countingTurns(() => uploadSource(ctx, { kind: 'book', bookId }, { bytes: longDraft(chapters, 'a'), filename: 'long.txt' }, deps));
        expect(source.chunkCount).toBe(chapters);
        // Every passage and heading was neutralised once for its price, none inside a transaction...
        expect(calls.length).toBeGreaterThanOrEqual(chapters);
        expect(calls.filter((c) => c.inTransaction)).toEqual([]);
        // ...and not in one turn of the event loop: at least once every PRICE_YIELD_EVERY chunks, others ran.
        expect(new Set(calls.map((c) => c.turn)).size).toBeGreaterThanOrEqual(3);
        const shares = await prisma.sourceChunk.findMany({ where: { sourceId: source.id }, select: { requestBytes: true, requestChars: true }, take: chapters + 1 });
        expect(shares).toHaveLength(chapters);
        expect(shares.every((s) => s.requestBytes !== null && s.requestBytes > 0 && s.requestChars !== null && s.requestChars > 0)).toBe(true);
    });

    it('refuses the same text again before pricing anything', async () => {
        await uploadSource(ctx, { kind: 'book', bookId }, { bytes: longDraft(12, 'b'), filename: 'twice.txt' }, deps);
        calls.length = 0;
        expect((await refusal(uploadSource(ctx, { kind: 'book', bookId }, { bytes: longDraft(12, 'b'), filename: 'again.txt' }, deps))).details.reason).toBe('SOURCE_DUPLICATE');
        expect(calls).toEqual([]);
    });

    it('prices a dispatch from the stored shares: a stale confirmation refused any number of times neutralises no passage', async () => {
        const chapters = 12;
        const uploaded = await uploadSource(ctx, { kind: 'book', bookId }, { bytes: longDraft(chapters, 'c'), filename: 'dispatch.txt' }, deps);
        for (let i = 0; i < 3; i++) {
            calls.length = 0;
            const refused = await refusal(dispatchIngestion(ctx, uploaded.id, { confirmWorstCaseMicroUsd: 1 }, deps));
            expect(refused).toEqual({ status: 409, details: { reason: 'ESTIMATE_CHANGED', expectedMicroUsd: uploaded.estimateMicroUsd, worstCaseMicroUsd: uploaded.worstCaseMicroUsd, pendingChunks: chapters } });
            // The book's names block (and the empty passage beside it), priced once a dispatch: never a passage or a heading.
            expect(calls.length).toBeLessThanOrEqual(2);
            expect(calls.every((c) => c.length <= 'Wren'.length)).toBe(true);
        }
        // The figure the upload showed is the figure the dispatch accepts.
        expect(await dispatchIngestion(ctx, uploaded.id, { confirmWorstCaseMicroUsd: uploaded.worstCaseMicroUsd }, deps)).toMatchObject({ sourceId: uploaded.id });
    });

    it('prices a chunk stored before A-43 (no share) from its text, to the same figure', async () => {
        const uploaded = await uploadSource(ctx, { kind: 'book', bookId }, { bytes: longDraft(5, 'd'), filename: 'legacy.txt' }, deps);
        await prisma.$executeRaw`UPDATE "SourceChunk" SET "requestBytes" = NULL, "requestChars" = NULL WHERE "sourceId" = ${uploaded.id}`;
        calls.length = 0;
        const refused = await refusal(dispatchIngestion(ctx, uploaded.id, { confirmWorstCaseMicroUsd: 1 }, deps));
        expect(refused.details).toMatchObject({ reason: 'ESTIMATE_CHANGED', expectedMicroUsd: uploaded.estimateMicroUsd, worstCaseMicroUsd: uploaded.worstCaseMicroUsd, pendingChunks: 5 });
        expect(calls.length).toBeGreaterThanOrEqual(5);
        expect((await getSource(ctx, uploaded.id)).status).toBe('ESTIMATED');
    });

    it('holds a share only beside its other half (CHECK)', async () => {
        const uploaded = await uploadSource(ctx, { kind: 'book', bookId }, { bytes: longDraft(1, 'e'), filename: 'check.txt' }, deps);
        await expect(prisma.$executeRaw`UPDATE "SourceChunk" SET "requestBytes" = NULL WHERE "sourceId" = ${uploaded.id}`).rejects.toThrow(/SourceChunk_request_share_shape/);
        await expect(prisma.$executeRaw`UPDATE "SourceChunk" SET "requestChars" = -1 WHERE "sourceId" = ${uploaded.id}`).rejects.toThrow(/SourceChunk_request_share_shape/);
    });
});

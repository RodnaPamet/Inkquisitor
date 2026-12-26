/**
 * The pilot report's read against a real PostgreSQL (reasoning roadmap I5.1; package KC2): a contradiction the deep check
 * raised is counted under the author's decision, a deleted book, a sample book and another workspace are left out, a cut
 * read says so, and nothing the author wrote and no id reaches the report.
 */
import { prisma } from '@/lib/db';
import { runWithoutRls } from '@/lib/db/rls-middleware';
import { createElement } from '@/app-layer/usecases/bible-elements';
import { createBook, deleteBook } from '@/app-layer/usecases/books';
import type { ContinuityCheckDeps } from '@/app-layer/usecases/continuity-check';
import { readPilotReport } from '@/app-layer/usecases/continuity-report';
import { decideFactProposal } from '@/app-layer/usecases/fact-proposals';
import { pilotReportLines } from '@/lib/continuity/pilot-report';
import type { FactExtractor } from '@/lib/sources/extractor';
import { runNight } from '../helpers/continuity';
import { cloneFact, extractPending } from '../helpers/facts';
import { createAccount, workspaceCtx } from '../helpers/workspaces';

jest.setTimeout(120_000);
afterAll(() => prisma.$disconnect());

const SAID = [
    { predicate: 'WANT', sentence: 'Ada longs to leave Orrinmouth' },
    { predicate: 'TRAIT', sentence: 'Ada dreads leaving Orrinmouth' },
];
const extractor = (): FactExtractor => ({
    extract: async (r) => {
        const text = r.data.map((b) => b.text).join('\n');
        const facts = SAID.filter((s) => text.includes(s.sentence)).map((s) => ({ subject: 'Ada', predicate: s.predicate, object: '', statement: `${s.sentence}.`, quote: s.sentence, storyTimeFrom: '', storyTimeTo: '', contradicts: [] }));
        return { ok: true, output: { facts, threads: [] }, tokensUsed: 1, costMicroUsd: 1, callIds: [] };
    },
});
const PAGE: ContinuityCheckDeps = {
    nightlyCapMicroUsd: 1_000_000_000,
    checker: () => ({ extract: async () => ({ ok: true, output: { contradictions: [{ first: 1, second: 2, kind: 'OTHER' }] } as never, tokensUsed: 1, costMicroUsd: 700, callIds: [] }) }),
};

describe('the pilot report over real rows', () => {
    it('counts the night, the proposal and the author’s decision; leaves out what is not a live author’s book', async () => {
        const ctx = workspaceCtx(await createAccount());
        const { id: bookId } = await createBook(ctx, { title: 'The Orrin Tide' });
        await createElement(ctx, bookId, { kind: 'CHARACTER', name: 'Ada', summary: `${SAID.map((x) => x.sentence).join('. ')}.` });
        await extractPending(ctx, bookId, extractor);
        await runNight(ctx, PAGE);

        const before = await readPilotReport({ workspaceId: ctx.workspaceId });
        expect(before.totals).toMatchObject({ books: 1, passes: 1, finished: 1, costMicroUsd: 700, proposals: { PENDING: 1 }, usefulShare: null });

        const proposal = await runWithoutRls({ reason: 'test' }, (db) => db.storyFactProposal.findFirstOrThrow({ where: { bookId, basis: 'DEEP' }, select: { id: true } }));
        await decideFactProposal(ctx, bookId, proposal.id, { decision: 'INVALIDATE' });
        const after = await readPilotReport({ workspaceId: ctx.workspaceId });
        expect(after.totals).toMatchObject({ proposals: { INVALIDATED: 1 }, usefulShare: 1 });
        expect(after.books[0].passes[0]).toMatchObject({ nights: 1, facts: 2, calls: 1 });
        expect(JSON.stringify(after) + pilotReportLines(after).join('\n')).not.toMatch(new RegExp(`Ada|Orrin|${bookId}|${ctx.workspaceId}`));

        // Another workspace's report holds none of it, and this one's with every workspace read does.
        expect((await readPilotReport({ workspaceId: workspaceCtx(await createAccount()).workspaceId })).totals.books).toBe(0);
        expect((await readPilotReport({ workspaceId: null })).totals.books).toBeGreaterThanOrEqual(1);

        // A read past its bound says it was cut.
        await runWithoutRls({ reason: 'test' }, (db) => db.continuityRun.create({ data: { workspaceId: ctx.workspaceId, bookId, status: 'SKIPPED', outcome: 'NOTHING_NEW', finishedAt: new Date() } }));
        expect((await readPilotReport({ workspaceId: ctx.workspaceId }, { runs: 1 })).truncated).toBe(true);
        expect((await readPilotReport({ workspaceId: ctx.workspaceId })).truncated).toBe(false);

        await deleteBook(ctx, bookId);
        expect((await readPilotReport({ workspaceId: ctx.workspaceId })).totals.books).toBe(0);
    });

    it('one answer counts once: setting a fact aside closes its other open pairs, which nobody judged', async () => {
        const ctx = workspaceCtx(await createAccount());
        const { id: bookId } = await createBook(ctx, { title: 'One answer' });
        await createElement(ctx, bookId, { kind: 'CHARACTER', name: 'Ada', summary: `${SAID.map((x) => x.sentence).join('. ')}.` });
        await extractPending(ctx, bookId, extractor);
        await cloneFact((await runWithoutRls({ reason: 'test' }, (db) => db.storyFact.findFirstOrThrow({ where: { bookId }, select: { id: true } }))).id, 2);
        // The first fact shown is in three pairs; the second and the third make a fourth.
        const contradictions = [[1, 2], [1, 3], [1, 4], [2, 3]].map(([first, second]) => ({ first, second, kind: 'OTHER' }));
        await runNight(ctx, { ...PAGE, checker: () => ({ extract: async () => ({ ok: true, output: { contradictions } as never, tokensUsed: 1, costMicroUsd: 700, callIds: [] }) }) });
        const open = await runWithoutRls({ reason: 'test' }, (db) => db.storyFactProposal.findMany({ where: { bookId, basis: 'DEEP' }, select: { id: true, factId: true, newerFactId: true } }));
        expect(open).toHaveLength(4);
        const inPairs = (id: string) => open.filter((p) => p.factId === id || p.newerFactId === id);
        const shared = open.flatMap((p) => [p.factId, p.newerFactId!]).find((id) => inPairs(id).length === 3)!;

        // Two answers: the fourth pair is no contradiction, and one of the three sets the shared fact aside.
        await decideFactProposal(ctx, bookId, open.find((p) => !inPairs(shared).includes(p))!.id, { decision: 'REJECT' });
        const [answered] = inPairs(shared);
        await decideFactProposal(ctx, bookId, answered.id, { decision: answered.factId === shared ? 'INVALIDATE' : 'INVALIDATE_NEWER' });
        const status = answered.factId === shared ? 'INVALIDATED' : 'INVALIDATED_NEWER';
        const { totals } = await readPilotReport({ workspaceId: ctx.workspaceId });
        expect(totals.proposals).toEqual({ REJECTED: 1, [status]: 1, SETTLED_WITH_ANOTHER: 2 });
        expect(totals.usefulShare).toBe(0.5);
    });
});

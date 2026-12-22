/**
 * Accepting a research NEW_ELEMENT proposal asks the writability seam in the transaction that writes (A-35). The
 * accept reads the proposal's operation in a first transaction; a downgrade that commits after it and before the write
 * makes the book read-only, and the write's own first statement must see that, under the shared book lock, and refuse
 * BOOK_READ_ONLY_ON_PLAN with nothing created. Through the product's own usecases, the fake Messages API and a real
 * PostgreSQL; the downgrade lands exactly between the two transactions (a spy on the transaction runner).
 */
import { prisma } from '@/lib/db';
import * as rls from '@/lib/db/rls-middleware';
import { createBook } from '@/app-layer/usecases/books';
import { createElement } from '@/app-layer/usecases/bible-elements';
import { createResearchBrief, dispatchResearchRun } from '@/app-layer/usecases/research-briefs';
import { executeResearchRun } from '@/app-layer/usecases/research-run';
import { getResearchRunReview } from '@/app-layer/usecases/research-pages';
import { acceptResearchProposal } from '@/app-layer/usecases/research-review';
import { defaultResearcher } from '@/lib/research/model-seam';
import { AppError } from '@/lib/errors/types';
import { fakeAnthropic, setFakeApiKey, type FakeTurn } from '../helpers/fake-anthropic';
import { TEST_BILLING_ENV } from '../helpers/fake-stripe';
import { gatherEvents, MOUNTED_GATE, type FakePage } from '../helpers/research';
import { createAccount, workspaceCtx } from '../helpers/workspaces';

const SAAS_KEYS = Object.keys(TEST_BILLING_ENV).filter((k) => k !== 'NODE_ENV') as Array<Exclude<keyof typeof TEST_BILLING_ENV, 'NODE_ENV'>>;
let undoKey: () => void;
beforeAll(() => {
    undoKey = setFakeApiKey();
    for (const k of SAAS_KEYS) process.env[k] = TEST_BILLING_ENV[k];
});
afterAll(async () => {
    undoKey();
    for (const k of SAAS_KEYS) delete process.env[k];
    await prisma.$disconnect();
});

async function setPlan(workspaceId: string, plan: 'FREE' | 'PRO'): Promise<void> {
    await rls.runWithoutRls({ reason: 'test' }, (db) => db.billingAccount.upsert({ where: { workspaceId }, create: { workspaceId, plan, status: plan === 'FREE' ? 'NONE' : 'ACTIVE' }, update: { plan } }));
}

const PAGE: FakePage = {
    url: 'https://falconry.example.org/mews',
    title: 'The royal mews',
    text: 'The Royal Mews at Charing housed the king’s hawks from the reign of Edward I. Falconers lived beside the birds in the mews.',
};

const turns: FakeTurn[] = [
    { kind: 'events', events: gatherEvents({ query: 'medieval royal mews hawks', pages: [PAGE] }) },
    {
        kind: 'respond',
        answer: () => ({
            kind: 'text',
            text: JSON.stringify({
                findings: [
                    {
                        claim: 'The Royal Mews at Charing housed the king’s hawks.',
                        summary: 'The Royal Mews at Charing housed the king’s hawks from the reign of Edward I.',
                        confidence: 'HIGH',
                        citations: [{ ref: 'web.1', quote: 'The Royal Mews at Charing housed the king’s hawks from the reign of Edward I.' }],
                    },
                ],
            }),
        }),
    },
    {
        kind: 'respond',
        answer: () => ({
            kind: 'text',
            text: JSON.stringify({
                proposals: [
                    {
                        op: 'NEW_ELEMENT',
                        elementId: null,
                        fieldKey: null,
                        value: null,
                        newKind: 'SETTING',
                        newName: 'The Royal Mews',
                        newSummary: 'The Royal Mews at Charing housed the king’s hawks.',
                        rationale: 'Her falcons would be kept in a mews like this.',
                        cites: ['f1'],
                        sceneRef: null,
                    },
                ],
                noFit: [],
            }),
        }),
    },
];

it('a downgrade between reading the proposal and writing it refuses the accept, and nothing is created', async () => {
    const ctx = workspaceCtx(await createAccount());
    await setPlan(ctx.workspaceId, 'PRO');
    const bookId = (await createBook(ctx, { title: 'The Mews' })).id;
    const wren = await createElement(ctx, bookId, { kind: 'CHARACTER', name: 'Wren Ashdown' });
    const brief = await createResearchBrief(ctx, bookId, { question: 'Where were a medieval king’s hawks kept?', purpose: 'My falconer’s workplace.', scopeElementIds: [wren.id], depth: 'QUICK' });
    const fake = fakeAnthropic(turns);
    const { runId } = await dispatchResearchRun(ctx, bookId, brief.id, { gate: MOUNTED_GATE, enqueue: async () => undefined });
    await executeResearchRun({ workspaceId: ctx.workspaceId, runId }, { gate: MOUNTED_GATE, researcher: (c) => defaultResearcher(c, { fetch: fake.fetch }) });
    const proposal = (await getResearchRunReview(ctx, bookId, runId)).newElements[0];
    expect(proposal).toMatchObject({ status: 'PENDING', name: 'The Royal Mews' });
    // A second book, worked on last: on Free it is the one that stays writable.
    const other = (await createBook(ctx, { title: 'Worked on last' })).id;
    await createElement(ctx, other, { kind: 'CHARACTER', name: 'Bram Holt' });

    const real = rls.runInWorkspaceContext;
    let calls = 0;
    const spy = jest.spyOn(rls, 'runInWorkspaceContext').mockImplementation((async (...args: Parameters<typeof real>) => {
        // The accept's second transaction is the write: the downgrade lands just before it.
        if (++calls === 2) await setPlan(ctx.workspaceId, 'FREE');
        return real(...args);
    }) as typeof real);
    let reason: unknown = null;
    try {
        await acceptResearchProposal(ctx, bookId, proposal.id, {});
    } catch (e) {
        if (!(e instanceof AppError)) throw e;
        reason = (e.details as { reason?: unknown } | undefined)?.reason;
    } finally {
        spy.mockRestore();
    }
    expect(calls).toBeGreaterThanOrEqual(2);
    expect(reason).toBe('BOOK_READ_ONLY_ON_PLAN');
    expect(await prisma.bibleElement.count({ where: { bookId, name: 'The Royal Mews' } })).toBe(0);
    expect(await prisma.researchProposal.findUniqueOrThrow({ where: { id: proposal.id } })).toMatchObject({ status: 'PENDING', createdElementId: null });

    // Writable again, the same accept creates the element, one RESEARCH version naming the proposal.
    await setPlan(ctx.workspaceId, 'PRO');
    const accepted = await acceptResearchProposal(ctx, bookId, proposal.id, {});
    expect(accepted).toMatchObject({ status: 'ACCEPTED', elementId: expect.any(String) });
    expect(await prisma.bibleEntryVersion.findFirstOrThrow({ where: { elementId: accepted.elementId! } })).toMatchObject({ source: 'RESEARCH', sourceResearchProposalId: proposal.id });
});

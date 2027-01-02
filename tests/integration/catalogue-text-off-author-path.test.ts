/**
 * No catalogue text on an author path (Phase 8.4a; D55, D59): a marker planted in a pattern's label, definition and its
 * roles' and steps' labels is carried through proposing and accepting every kind of proposal, and then looked for
 * where an author's book and the model are: the bible (the bundle's whole read), the threads, the plan's proposals,
 * the audit trail, and the request an interview about the accepted beat sends to the model. It is in none of them.
 * The structural half is `tests/guards/catalogue-text-off-author-path.test.ts`.
 */
import { prisma } from '@/lib/db';
import { createBook } from '@/app-layer/usecases/books';
import { createElement } from '@/app-layer/usecases/bible-elements';
import { moveElementInOrder } from '@/app-layer/usecases/bible-order';
import { readBibleBundle } from '@/app-layer/usecases/bible-export';
import { getContinuityPage } from '@/app-layer/usecases/continuity';
import { callStructured } from '@/app-layer/usecases/model-calls';
import { startInterview } from '@/app-layer/usecases/interviews';
import { embedderFrom } from '@/app-layer/usecases/question-embeddings';
import { addPattern, bindRole, createPlan, getPlan, setStep } from '@/app-layer/usecases/recombination-plans';
import { acceptPatternProposal, listProposals, proposeStructure } from '@/app-layer/usecases/pattern-proposals';
import { StubEmbeddingProvider } from '@/lib/ai/embeddings/stub-provider';
import { runInWorkspaceContext } from '@/lib/db/rls-middleware';
import { questionGeneratorOver } from '@/lib/interview/model-seam';
import { fakeAnthropic, setFakeApiKey } from '../helpers/fake-anthropic';
import { questionModel } from '../helpers/fake-question-model';
import { PROPOSAL_MARKER, proposalPlanDeps } from '../helpers/pattern-proposals';
import { createAccount, workspaceCtx } from '../helpers/workspaces';

afterAll(() => prisma.$disconnect());

let restoreKey: () => void;
beforeEach(() => {
    restoreKey = setFakeApiKey();
});
afterEach(() => restoreKey());

it('a pattern’s wording reaches no bible column, thread, audit row or model request', async () => {
    const account = await createAccount({ workspaceName: 'Marker' });
    const ctx = workspaceCtx(account);
    const bookId = (await createBook(ctx, { title: 'The lighthouse' })).id;
    const deps = proposalPlanDeps();
    const guide = (await createElement(ctx, bookId, { kind: 'CHARACTER', name: 'Oriel' })).id;
    const ward = (await createElement(ctx, bookId, { kind: 'CHARACTER', name: 'Tamsin' })).id;
    const first = (await createElement(ctx, bookId, { kind: 'PLOT_BEAT', name: 'The boat leaves', fields: [{ key: 'act', value: 'opening' }] })).id;
    const last = (await createElement(ctx, bookId, { kind: 'PLOT_BEAT', name: 'The boat returns', fields: [{ key: 'act', value: 'crisis' }] })).id;
    await moveElementInOrder(ctx, bookId, first, { baseVersion: 1, after: null, before: null });
    await moveElementInOrder(ctx, bookId, last, { baseVersion: 1, after: first, before: null });

    const plan = await createPlan(ctx, bookId, { title: 'The warning' });
    let { version } = await addPattern(ctx, bookId, plan.id, { expectedVersion: plan.version, patternKey: 'FixtureWarnedWard' }, deps);
    ({ version } = await bindRole(ctx, bookId, plan.id, { expectedVersion: version, roleKey: 'p1:guide', elementId: guide }));
    ({ version } = await bindRole(ctx, bookId, plan.id, { expectedVersion: version, roleKey: 'p1:ward', elementId: ward }));
    ({ version } = await setStep(ctx, bookId, plan.id, { expectedVersion: version, stepKey: 'p1:led', beatId: first }));
    await setStep(ctx, bookId, plan.id, { expectedVersion: version, stepKey: 'p1:back', beatId: last });
    // The plan's own page shows the pattern's labels: the marker is planted where the catalogue's wording is.
    expect(JSON.stringify(await getPlan(ctx, bookId, plan.id, deps))).toContain(PROPOSAL_MARKER);

    await proposeStructure(ctx, bookId, plan.id, { strictTables: false });
    const pending = (await listProposals(ctx, bookId, plan.id)).pending;
    expect(pending.map((p) => p.kind).sort()).toEqual(['NEW_BEAT', 'NEW_ELEMENT', 'NEW_RELATION', 'NEW_THREAD']);
    expect(JSON.stringify(pending)).not.toContain(PROPOSAL_MARKER);
    const typed: Record<string, object> = { NEW_BEAT: { name: 'A word at the quay' }, NEW_ELEMENT: { name: 'The harbour' }, NEW_RELATION: {}, NEW_THREAD: { title: 'Will she listen?' } };
    let beatId = '';
    for (const p of pending) {
        const made = await acceptPatternProposal(ctx, bookId, plan.id, p.id, typed[p.kind]);
        if (p.kind === 'NEW_BEAT') beatId = made.createdEntityId;
    }

    // The bible, as the bundle reads it whole (every element, field, relation and note, decrypted).
    const bundle = await runInWorkspaceContext(ctx, (db) => readBibleBundle(db, ctx, bookId));
    expect(JSON.stringify(bundle.elements)).toMatch(/A word at the quay[\s\S]*The harbour|The harbour[\s\S]*A word at the quay/);
    expect(JSON.stringify(bundle)).not.toContain(PROPOSAL_MARKER);
    // The threads, and the whole Continuity page.
    const page = await getContinuityPage(ctx, bookId);
    expect(JSON.stringify(page)).toContain('Will she listen?');
    expect(JSON.stringify(page)).not.toContain(PROPOSAL_MARKER);
    // The proposals as stored, and every audit row of the workspace.
    expect(JSON.stringify(await prisma.patternProposal.findMany({ where: { planId: plan.id }, take: 20 }))).not.toContain(PROPOSAL_MARKER);
    const audit = await prisma.auditLog.findMany({ where: { workspaceId: account.workspaceId }, select: { action: true, detailsJson: true }, take: 500 });
    expect(audit.length).toBeGreaterThan(0);
    expect(JSON.stringify(audit)).not.toContain(PROPOSAL_MARKER);

    // An interview about the beat the plan proposed: the request the model is sent holds no word of the pattern.
    const api = fakeAnthropic([questionModel()]);
    const generator = questionGeneratorOver((input) => callStructured(ctx, input, { fetch: api.fetch }));
    await startInterview(ctx, bookId, { scope: 'ELEMENT', elementId: beatId, depth: 2, detail: 3 }, { generator, embedder: embedderFrom(new StubEmbeddingProvider()) });
    expect(api.requests.length).toBeGreaterThan(0);
    expect(JSON.stringify(api.requests)).toContain('A word at the quay');
    expect(JSON.stringify(api.requests)).not.toContain(PROPOSAL_MARKER);
});

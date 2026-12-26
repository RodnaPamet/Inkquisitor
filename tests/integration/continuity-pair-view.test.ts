/**
 * WHAT THE CONTINUITY PAGE SAYS OF A PAIR, AND OF WHAT NO CHECK HELD (reasoning roadmap I4, package KC2), against a real
 * PostgreSQL: facts, nights and decisions made through the product's own usecases, the checker scripted.
 *
 *   THE RULES’ CUT      an entry past the rule sweep's group is counted on the page and never reads complete, also after
 *                       a night that compared nothing
 *   TIME AND PLACE      each fact of a pair says when it holds: its own time, its beat, a draft fact its scene's
 *   A GONE SOURCE       a source file or an entry a stored pair names is deleted: the pair says so
 *   ANOTHER LANGUAGE    the product's interface is English; what the author wrote need not be, and goes through whole
 *   BOTH ARE TRUE       a lie explained by the author is not raised again, and the explanation reaches the next check
 */
import { prisma } from '@/lib/db';
import { runInWorkspaceContext, runWithoutRls } from '@/lib/db/rls-middleware';
import type { WorkspaceRequestContext } from '@/app-layer/types';
import { createElement, deleteElement, updateElement } from '@/app-layer/usecases/bible-elements';
import { moveElementInOrder } from '@/app-layer/usecases/bible-order';
import { createBook } from '@/app-layer/usecases/books';
import { getContinuityPage, saveContinuitySettings } from '@/app-layer/usecases/continuity';
import type { ContinuityCheckDeps } from '@/app-layer/usecases/continuity-check';
import { decideFactProposal } from '@/app-layer/usecases/fact-proposals';
import { executeDraftRead } from '@/app-layer/usecases/draft-read';
import { executeDraftReadDispatch } from '@/app-layer/usecases/draft-read-dispatch';
import { createChapter, createScene } from '@/app-layer/usecases/manuscript';
import { saveSceneText, updateSceneMeta } from '@/app-layer/usecases/manuscript-scenes';
import { decideFact, listBookFacts } from '@/app-layer/usecases/source-facts';
import { executeSourceIngest } from '@/app-layer/usecases/source-ingest';
import { dispatchIngestion, removeSource, uploadSource } from '@/app-layer/usecases/source-library';
import { StubEmbeddingProvider } from '@/lib/ai/embeddings/stub-provider';
import { detectRuleContradictions } from '@/lib/continuity/rules';
import type { FactExtractor } from '@/lib/sources/extractor';
import { nextTestNight, runNight } from '../helpers/continuity';
import { setFakeApiKey } from '../helpers/fake-anthropic';
import { cloneFact, extractPending } from '../helpers/facts';
import { CLEAN_SCAN } from '../helpers/research';
import { createAccount, workspaceCtx } from '../helpers/workspaces';

jest.setTimeout(120_000);
afterAll(() => prisma.$disconnect());

const PAGE: ContinuityCheckDeps = { callsPerNight: 2, factsPerCall: 4, nightlyCapMicroUsd: 1_000_000_000 };
const MOUNTED = () => ({ mounted: true as const, recordKind: 'structural' as const });
interface Said {
    subject: string;
    predicate: string;
    sentence: string;
    when?: string;
}
const factsIn = (text: string, said: readonly Said[]) =>
    said.filter((s) => text.includes(s.sentence)).map((s) => ({ subject: s.subject, predicate: s.predicate, object: '', statement: `${s.sentence}.`, quote: s.sentence, storyTimeFrom: s.when ?? '', storyTimeTo: '', contradicts: [] }));
/** A scripted extractor: each sentence the text holds is one fact. */
const says = (said: readonly Said[]) => (): FactExtractor => ({
    extract: async (r) => ({ ok: true, output: { facts: factsIn(r.data.map((b) => b.text).join('\n'), said), threads: [] }, tokensUsed: 1, costMicroUsd: 1, callIds: [] }),
});
/** The same of a source file's text (its extraction takes no thread and names no other fact). */
const fileSays = (said: readonly Said[]) => (): FactExtractor => ({
    extract: async (r) => ({ ok: true, output: { facts: factsIn(r.data.map((b) => b.text).join('\n'), said).map((f) => ({ subject: f.subject, predicate: f.predicate, object: f.object, statement: f.statement, quote: f.quote, storyTimeFrom: f.storyTimeFrom, storyTimeTo: f.storyTimeTo })) }, tokensUsed: 1, costMicroUsd: 1, callIds: [] }),
});
const checker = (seen: string[], pairs: Array<{ first: number; second: number; kind: string }> = []): ContinuityCheckDeps['checker'] => () => ({
    extract: async (r) => {
        seen.push(r.data.map((b) => b.text).join('\n'));
        return { ok: true, output: { contradictions: pairs as never }, tokensUsed: 1, costMicroUsd: 1, callIds: [] };
    },
});

async function book(title: string): Promise<{ ctx: WorkspaceRequestContext; bookId: string }> {
    const ctx = workspaceCtx(await createAccount());
    return { ctx, bookId: (await createBook(ctx, { title })).id };
}
/** The id of the live fact stating this (the statement is encrypted at rest: read in the workspace's context). */
async function factId(ctx: WorkspaceRequestContext, bookId: string, sentence: string): Promise<string> {
    const rows = await runInWorkspaceContext(ctx, (db) => db.storyFact.findMany({ where: { workspaceId: ctx.workspaceId, OR: [{ bookId }, { source: { library: { bookId } } }] }, orderBy: { createdAt: 'asc' }, select: { id: true, statement: true } }));
    return rows.find((r) => r.statement === `${sentence}.`)!.id;
}

const AGE: Said = { subject: 'Ada', predicate: 'AGE', sentence: 'Ada is 30 years old' };
const HIDES: Said = { subject: 'Ada', predicate: 'POSSESSION', sentence: 'On the night of The flood Ada hides the brass key in the well', when: 'The flood' };
const THROWS: Said = { subject: 'Ada', predicate: 'EVENT', sentence: 'At midsummer Ada throws the brass key into the sea', when: 'midsummer' };

/** Ada, whose age is stated ten times over: oversized at four facts a call. */
async function ada(ctx: WorkspaceRequestContext, bookId: string, first: readonly Said[], all: readonly Said[] = first): Promise<string> {
    const el = await createElement(ctx, bookId, { kind: 'CHARACTER', name: 'Ada', summary: first.map((s) => `${s.sentence}.`).join(' ') });
    expect(await extractPending(ctx, bookId, says(all))).toContain('OK');
    await cloneFact(await factId(ctx, bookId, AGE.sentence), 9);
    return el.id;
}

it('an entry with more comparable facts than the rules hold against each other: counted on the page, never complete, and a night that compared nothing does not clear it', async () => {
    const { ctx, bookId } = await book('Four hundred and one');
    await ada(ctx, bookId, [AGE]);
    // Ten now; 406 in all, against the sweep's 400.
    await cloneFact(await factId(ctx, bookId, AGE.sentence), 396);
    expect(await runNight(ctx, { ...PAGE, factsPerCall: 100, worstCase: () => 1, checker: checker([]) })).toEqual(['OK']);
    expect((await getContinuityPage(ctx, bookId)).nightly).toMatchObject({ outcome: 'OK', factsCut: false, ruleGroupCut: 6, complete: false });
    // One new fact, which the next night's call holds: nothing else is left out, and the rules' cut alone keeps it incomplete.
    await cloneFact(await factId(ctx, bookId, AGE.sentence), 1);
    expect(await runNight(ctx, { ...PAGE, factsPerCall: 100, worstCase: () => 1, checker: checker([]) })).toEqual(['OK']);
    expect((await getContinuityPage(ctx, bookId)).nightly).toMatchObject({ outcome: 'OK', newFactsUnchecked: 0, parkedSubjects: 0, ruleGroupCut: 7, complete: false });

    // A later night is skipped, having read nothing.
    await runWithoutRls({ reason: 'test' }, (db) =>
        db.continuityRun.create({ data: { workspaceId: ctx.workspaceId, bookId, status: 'SKIPPED', outcome: 'BOOK_READ_ONLY', nightKey: nextTestNight(), finishedAt: new Date(), metrics: {} } }),
    );
    expect((await getContinuityPage(ctx, bookId)).nightly).toMatchObject({ outcome: 'BOOK_READ_ONLY', ruleGroupCut: 7, complete: false });
});

it('one more fact than the group takes is one fact cut, and four hundred are none (the sweep’s own bound)', () => {
    const fact = (i: number) => ({ id: `f${i}`, predicate: 'AGE', subjectElementId: 'el', objectLiteral: '30 years old', statement: 'Ada is 30 years old.', storyTimeFrom: null, storyTimeTo: null, ownerElementId: null });
    const cut = (n: number) => detectRuleContradictions(Array.from({ length: n }, (_, i) => fact(i))).cut;
    expect([cut(400), cut(401)]).toEqual([0, 1]);
});

describe('when each fact of a pair holds', () => {
    it('is on both cards: the stated time, the beat it names, and a draft fact’s scene', async () => {
        const { ctx, bookId } = await book('Midsummer');
        const [wedding, flood] = [await createElement(ctx, bookId, { kind: 'PLOT_BEAT', name: 'The wedding' }), await createElement(ctx, bookId, { kind: 'PLOT_BEAT', name: 'The flood' })];
        await moveElementInOrder(ctx, bookId, wedding.id, { baseVersion: 1, after: null, before: null });
        await moveElementInOrder(ctx, bookId, flood.id, { baseVersion: 1, after: wedding.id, before: null });
        const adaId = await ada(ctx, bookId, [HIDES, AGE], [HIDES, AGE]);
        expect(await runNight(ctx, { ...PAGE, checker: checker([]) })).toEqual(['OK']);
        await updateElement(ctx, bookId, adaId, { summary: `${HIDES.sentence}. ${AGE.sentence}. ${THROWS.sentence}.`, baseVersion: 1 });
        expect(await extractPending(ctx, bookId, says([HIDES, AGE, THROWS]))).toContain('OK');
        // The new event is shown first, the old possession beside it: the model names the two.
        expect(await runNight(ctx, { ...PAGE, checker: checker([], [{ first: 1, second: 2, kind: 'OTHER' }]) })).toEqual(['OK']);

        const page = await getContinuityPage(ctx, bookId);
        const atFlood = { elementId: flood.id, elementName: 'The flood', order: 'PLOT_BEAT', position: 2 };
        const [pair] = page.selection.subjects[0].pairs;
        expect(pair).toMatchObject({
            newFact: { statement: `${THROWS.sentence}.`, moment: { storyTimeFrom: 'midsummer', storyTimeTo: null, at: null } },
            oldFact: { statement: `${HIDES.sentence}.`, moment: { storyTimeFrom: 'The flood', storyTimeTo: null, at: atFlood } },
            why: { predicates: ['EVENT', 'POSSESSION'], words: ['brass', 'key'] },
        });
        const [card] = page.contradictions.items;
        expect(card).toMatchObject({ basis: 'DEEP', timeDoubt: 'NOT_COMPARABLE' });
        const facts = [card.older, card.newer!];
        expect(facts.map((f) => [f.statement, f.at, f.origin]).sort()).toEqual([
            [`${THROWS.sentence}.`, null, expect.objectContaining({ kind: 'ELEMENT', elementId: adaId })],
            [`${HIDES.sentence}.`, atFlood, expect.objectContaining({ kind: 'ELEMENT', elementId: adaId })],
        ]);
    });

    it('a draft fact stands where its scene does', async () => {
        const { ctx, bookId } = await book('In the scene');
        const beat = await createElement(ctx, bookId, { kind: 'PLOT_BEAT', name: 'The sea crossing' });
        await moveElementInOrder(ctx, bookId, beat.id, { baseVersion: 1, after: null, before: null });
        await ada(ctx, bookId, [HIDES, AGE], [HIDES, AGE]);
        expect(await runNight(ctx, { ...PAGE, checker: checker([]) })).toEqual(['OK']);
        const chapterId = (await createChapter(ctx, bookId, { title: 'One' })).id;
        const sceneId = (await createScene(ctx, bookId, { chapterId, title: 'The boat' })).id;
        await saveSceneText(ctx, bookId, sceneId, { html: `<p>${THROWS.sentence}.</p>`, baseRevision: 0 });
        await updateSceneMeta(ctx, bookId, sceneId, { baseRevision: 1, beatElementIds: [beat.id], storyTime: 'at dawn' });
        const queued: string[] = [];
        await executeDraftReadDispatch({ enqueue: async (_n, p) => void queued.push((p as { runId: string }).runId), workspaceIds: [ctx.workspaceId], nightKey: nextTestNight() });
        const undo = setFakeApiKey();
        try {
            for (const runId of queued) await executeDraftRead({ workspaceId: ctx.workspaceId, runId }, { reader: () => ({ extract: async (r) => { const got = await fileSays([{ ...THROWS, when: undefined }])().extract(r); return got.ok ? { ...got, output: { ...(got.output as object), threads: [] } } : got; } }), charge: () => undefined, gate: MOUNTED, nightlyCapMicroUsd: 1_000_000_000 });
        } finally {
            undo();
        }
        await saveContinuitySettings(ctx, bookId, { deepReadsDraft: true });
        expect(await runNight(ctx, { ...PAGE, checker: checker([]) })).toEqual(['OK']);
        const [pair] = (await getContinuityPage(ctx, bookId)).selection.subjects[0].pairs;
        expect(pair.newFact).toMatchObject({ source: { kind: 'SCENE', title: 'The boat' }, moment: { storyTimeFrom: 'at dawn', at: { elementId: beat.id, position: 1 } } });
    });
});

it('a source file, then the entry itself, deleted after the night: the page says each fact is gone, and names nothing it cannot open', async () => {
    const { ctx, bookId } = await book('Deleted since');
    const adaId = await ada(ctx, bookId, [HIDES, AGE]);
    expect(await runNight(ctx, { ...PAGE, checker: checker([]) })).toEqual(['OK']);
    const undo = setFakeApiKey();
    let sourceId = '';
    try {
        const source = await uploadSource(ctx, { kind: 'book', bookId }, { bytes: new TextEncoder().encode(`Chapter one.\n\n${THROWS.sentence}.`), filename: 'notes.txt' }, { scan: CLEAN_SCAN });
        sourceId = source.id;
        await dispatchIngestion(ctx, source.id, { confirmWorstCaseMicroUsd: source.worstCaseMicroUsd }, { enqueue: async () => undefined });
        await executeSourceIngest({ workspaceId: ctx.workspaceId, sourceId }, { extractor: fileSays([{ ...THROWS, when: undefined }]), embedder: () => new StubEmbeddingProvider() });
    } finally {
        undo();
    }
    await decideFact(ctx, (await listBookFacts(ctx, bookId)).facts[0].id, 'CONFIRM');
    expect(await runNight(ctx, { ...PAGE, checker: checker([]) })).toEqual(['OK']);
    const pairOf = async () => (await getContinuityPage(ctx, bookId)).selection.subjects[0];
    expect((await pairOf()).pairs).toEqual([expect.objectContaining({ newFact: expect.objectContaining({ source: { kind: 'SOURCE', filename: 'notes.txt', series: false } }), why: expect.any(Object) })]);

    await removeSource(ctx, sourceId);
    expect((await pairOf()).pairs).toEqual([expect.objectContaining({ newFact: null, oldFact: expect.objectContaining({ statement: `${HIDES.sentence}.` }), why: null })]);

    await deleteElement(ctx, bookId, adaId);
    const gone = await getContinuityPage(ctx, bookId);
    expect(gone.selection.subjects).toEqual([expect.objectContaining({ elementName: null, pairs: [expect.objectContaining({ newFact: null, oldFact: null, why: null })] })]);
    expect(JSON.stringify(gone.selection)).not.toContain('brass');
});

it('statements in another language go through the selector and the page as written (the interface itself is English only)', async () => {
    const { ctx, bookId } = await book('На български');
    const said: Said[] = [
        { subject: 'Ада', predicate: 'AGE', sentence: 'Ада е на 30 години' },
        { subject: 'Ада', predicate: 'POSSESSION', sentence: 'Ада крие медния ключ под кладенеца' },
        { subject: 'Ада', predicate: 'EVENT', sentence: 'Ада хвърля медния ключ сред вълните' },
    ];
    const el = await createElement(ctx, bookId, { kind: 'CHARACTER', name: 'Ада', summary: `${said[0].sentence}. ${said[1].sentence}.` });
    expect(await extractPending(ctx, bookId, says(said))).toEqual(['OK']);
    await cloneFact(await factId(ctx, bookId, said[0].sentence), 9);
    expect(await runNight(ctx, { ...PAGE, checker: checker([]) })).toEqual(['OK']);
    await updateElement(ctx, bookId, el.id, { summary: said.map((s) => `${s.sentence}.`).join(' '), baseVersion: 1 });
    expect(await extractPending(ctx, bookId, says(said))).toEqual(['OK']);
    const seen: string[] = [];
    expect(await runNight(ctx, { ...PAGE, checker: checker(seen, [{ first: 1, second: 2, kind: 'OTHER' }]) })).toEqual(['OK']);
    expect([seen[0].includes(said[1].sentence), seen[0].includes(said[2].sentence)]).toEqual([true, true]);
    const page = await getContinuityPage(ctx, bookId);
    expect(page.selection.subjects[0].pairs).toEqual([expect.objectContaining({ shown: true, why: { predicates: ['EVENT', 'POSSESSION'], words: ['медния', 'ключ'] } })]);
    const explanation = 'Ада лъже: ключът още е под кладенеца.';
    await decideFactProposal(ctx, bookId, page.contradictions.items[0].id, { decision: 'KEEP_BOTH', explanation });
    // The explanation is a fact like any other: the next night's check is shown it, in the author's words.
    const next: string[] = [];
    expect(await runNight(ctx, { ...PAGE, checker: checker(next) })).toEqual(['OK']);
    expect(next[0]).toContain(explanation);
});

it('an unreliable narrator: "both are true" explained, the pair is never raised again, and the explanation is in the next call', async () => {
    const { ctx, bookId } = await book('She lies');
    const old: Said = { subject: 'Ada', predicate: 'BACKSTORY', sentence: 'Ada tells the keepers she has never seen the brass key' };
    const adaId = await ada(ctx, bookId, [old, AGE]);
    expect(await runNight(ctx, { ...PAGE, checker: checker([]) })).toEqual(['OK']);
    await updateElement(ctx, bookId, adaId, { summary: [old, AGE, THROWS].map((s) => `${s.sentence}.`).join(' '), baseVersion: 1 });
    expect(await extractPending(ctx, bookId, says([old, AGE, THROWS]))).toEqual(['OK']);
    /** The model names this pair on every night whose call holds both facts, and says which calls held the explanation. */
    const explanation = 'Ada lies to the keepers about the brass key.';
    const seen: Array<{ named: boolean; explained: boolean }> = [];
    const insistent: ContinuityCheckDeps['checker'] = () => ({
        extract: async (r) => {
            const lines = r.data.find((b) => b.label === 'facts')!.text.split('\n').filter((l) => l.trim() !== '');
            const [a, b] = [lines.findIndex((l) => l.includes(old.sentence)) + 1, lines.findIndex((l) => l.includes(THROWS.sentence)) + 1];
            const named = a > 0 && b > 0;
            seen.push({ named, explained: lines.some((l) => l.includes(explanation)) });
            return { ok: true, output: { contradictions: named ? [{ first: a, second: b, kind: 'OTHER' }] : [] }, tokensUsed: 1, costMicroUsd: 1, callIds: [] };
        },
    });
    const nights: ContinuityCheckDeps = { ...PAGE, factsPerCall: 8, checker: insistent };
    expect(await runNight(ctx, nights)).toEqual(['OK']);
    const [raised] = (await getContinuityPage(ctx, bookId)).contradictions.items;
    await decideFactProposal(ctx, bookId, raised.id, { decision: 'KEEP_BOTH', explanation });

    expect(await runNight(ctx, nights)).toEqual(['OK']);
    await cloneFact(await factId(ctx, bookId, THROWS.sentence), 1);
    expect(await runNight(ctx, nights)).toEqual(['OK']);
    // The explanation is new to the first night after it, so its call holds it.
    expect(seen).toHaveLength(3);
    expect(seen[1].explained).toBe(true);
    const all = await runWithoutRls({ reason: 'test' }, (db) => db.storyFactProposal.findMany({ where: { bookId, factId: { in: [raised.older.id, raised.newer!.id] }, newerFactId: { in: [raised.older.id, raised.newer!.id] } }, select: { status: true } }));
    expect(all).toEqual([{ status: 'KEPT' }]);
    const facts = await runWithoutRls({ reason: 'test' }, (db) => db.storyFact.findMany({ where: { id: { in: [raised.older.id, raised.newer!.id] } }, select: { supersededAt: true } }));
    expect(facts.map((f) => f.supersededAt)).toEqual([null, null]);
});

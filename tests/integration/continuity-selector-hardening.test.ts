/**
 * THE TYPED SELECTOR IN THE NIGHTLY CHECK, HARDENED (2026-12-24), against a real PostgreSQL. What a night hands the
 * selector, and what it keeps of the answer; the selection itself is `tests/unit/continuity/history-select.test.ts`.
 * The checker is scripted; nothing reaches a network.
 *
 *   NEW TO THE PASS   draft facts exposed by the author's switch, every fact of an entry passed over before, and never a
 *                     fact that arrived after the pass's target
 *   NEVER PAIRED      a pair that already has a proposal; anything of another entry, of the same name or not; a fact the
 *                     author superseded; a draft fact once the reading of the draft is off again
 *   THE READ          every subject's own newest draft facts, whatever its id; a newest fact survives a cut read and a
 *                     halving, a source fact read long ago and confirmed last included
 *   THE PAIR ROWS     one entry's many never leave the night's next entry with none
 *   A PAID CALL       keeps its cursor and its explanation, whatever happens to the run afterwards
 *   THE PAGE (K2)     never says every new fact was checked over one no call held, whichever night of the pass left it out;
 *                     withholds the words of a scene in Recently deleted
 */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { prisma } from '@/lib/db';
import { runInWorkspaceContext, runWithoutRls } from '@/lib/db/rls-middleware';
import type { WorkspaceRequestContext } from '@/app-layer/types';
import { ContinuityRunRepository } from '@/app-layer/repositories/continuity.repository';
import { FactProposalRepository } from '@/app-layer/repositories/fact-layer.repository';
import { createElement, updateElement } from '@/app-layer/usecases/bible-elements';
import { createBook } from '@/app-layer/usecases/books';
import { getContinuityPage, saveContinuitySettings } from '@/app-layer/usecases/continuity';
import { executeContinuityCheck, type ContinuityCheckDeps } from '@/app-layer/usecases/continuity-check';
import { executeContinuityDispatch } from '@/app-layer/usecases/continuity-dispatch';
import { decideDraftMismatch } from '@/app-layer/usecases/draft-mismatches';
import { decideFactProposal } from '@/app-layer/usecases/fact-proposals';
import { executeDraftRead } from '@/app-layer/usecases/draft-read';
import { executeDraftReadDispatch } from '@/app-layer/usecases/draft-read-dispatch';
import { createChapter, createScene, deleteScene, restoreScene } from '@/app-layer/usecases/manuscript';
import { saveSceneText } from '@/app-layer/usecases/manuscript-scenes';
import { decideFact, listBookFacts } from '@/app-layer/usecases/source-facts';
import { executeSourceIngest } from '@/app-layer/usecases/source-ingest';
import { dispatchIngestion, uploadSource } from '@/app-layer/usecases/source-library';
import type { AuthorDataBlock } from '@/lib/ai/prompt';
import { StubEmbeddingProvider } from '@/lib/ai/embeddings/stub-provider';
import { CONTINUITY_DRAFT_FACTS_PER_SUBJECT_MAX, CONTINUITY_FACTS_READ_MAX, CONTINUITY_PASS_SETTLE_MS, SELECTION_PAIRS_PER_RUN_MAX } from '@/lib/continuity/vocabulary';
import type { FactExtractor } from '@/lib/sources/extractor';
import { nextTestNight, runNight, selectionExtractor, selectionSentences } from '../helpers/continuity';
import { setFakeApiKey } from '../helpers/fake-anthropic';
import { cloneFact, extractPending } from '../helpers/facts';
import { CLEAN_SCAN } from '../helpers/research';
import { createAccount, workspaceCtx } from '../helpers/workspaces';

jest.setTimeout(60_000);
afterAll(() => prisma.$disconnect());

/** Four facts a call: a subject of more is oversized. */
const PAGE: ContinuityCheckDeps = { callsPerNight: 2, factsPerCall: 4, nightlyCapMicroUsd: 1_000_000_000 };
const MOUNTED = () => ({ mounted: true as const, recordKind: 'structural' as const });
const ANSWERED = { ok: true as const, output: { contradictions: [] }, tokensUsed: 1, costMicroUsd: 1, callIds: [] };
const lines = (data: readonly AuthorDataBlock[]) => data.filter((b) => b.label === 'facts' || b.label === 'draft-facts').flatMap((b) => b.text.split('\n')).filter((l) => l.trim() !== '');

/** A checker that records each call's facts and answers with no contradiction. */
const recording = (seen: string[][]): ContinuityCheckDeps['checker'] => () => ({
    extract: async (r) => {
        seen.push(lines(r.data));
        return ANSWERED;
    },
});

async function book(title: string): Promise<{ ctx: WorkspaceRequestContext; bookId: string }> {
    const ctx = workspaceCtx(await createAccount());
    return { ctx, bookId: (await createBook(ctx, { title })).id };
}

const factOf = (bookId: string, elementId: string, predicate: string) =>
    runWithoutRls({ reason: 'test' }, async (db) => (await db.storyFact.findFirstOrThrow({ where: { bookId, subjectElementId: elementId, predicate, supersededAt: null }, orderBy: [{ createdAt: 'asc' }, { id: 'asc' }], select: { id: true } })).id);

/** What the entry says: that its subject hides the key (which a new fact about the key could contradict) and how old they are. */
const saying = (name: string, hidesTheKey: boolean) => (hidesTheKey ? `${selectionSentences(name).hides}. ` : '') + `${selectionSentences(name).age}.`;

/** A CHARACTER who hides a key (unless told not to) and whose age is stated ten times (no night run yet). */
async function oversized(ctx: WorkspaceRequestContext, bookId: string, name: string, hidesTheKey = true): Promise<string> {
    const el = await createElement(ctx, bookId, { kind: 'CHARACTER', name, summary: saying(name, hidesTheKey) });
    expect(await extractPending(ctx, bookId, selectionExtractor(name))).toEqual(['OK']);
    await cloneFact(await factOf(bookId, el.id, 'AGE'), 9);
    return el.id;
}

/** The entry now also says its subject throws the key away: one new fact, and the old one it could contradict. */
async function throwsTheKey(ctx: WorkspaceRequestContext, bookId: string, elementId: string, name: string, hidesTheKey = true): Promise<void> {
    await updateElement(ctx, bookId, elementId, { summary: `${saying(name, hidesTheKey)} ${selectionSentences(name).throws}.`, baseVersion: 1 });
    expect(await extractPending(ctx, bookId, selectionExtractor(name))).toEqual(['OK']);
}

const has = (call: readonly string[], sentence: string) => call.some((l) => l.includes(sentence));
const checkState = (bookId: string) => runWithoutRls({ reason: 'test' }, (db) => db.continuityCheck.findFirstOrThrow({ where: { bookId }, select: { passTarget: true, passCursor: true, passedOver: true, coveredThrough: true } }));
const explained = (bookId: string) =>
    runWithoutRls({ reason: 'test' }, async (db) => ({
        subjects: await db.continuitySelectionSubject.findMany({ where: { bookId }, orderBy: { subjectKey: 'asc' } }),
        pairs: await db.continuitySelectionPair.findMany({ where: { bookId } }),
    }));

/** The draft reading's night: every sentence "<Name> …." of a scene is a fact (an EVENT) about one of `names`. */
async function readDraft(ctx: WorkspaceRequestContext, names: readonly string[], predicate = 'EVENT'): Promise<void> {
    const reader = (): FactExtractor => ({
        async extract(request) {
            const text = request.data.find((b) => b.label === 'scene.text')?.text ?? '';
            const facts = names.flatMap((name) => [...text.matchAll(new RegExp(`${name} [^.]+\\.`, 'g'))].map((m) => ({ subject: name, predicate, object: '', statement: m[0], quote: m[0].slice(0, -1), storyTimeFrom: '', storyTimeTo: '' })));
            return { ok: true, output: { facts, threads: [] }, tokensUsed: 1, costMicroUsd: 1, callIds: [] };
        },
    });
    const queued: string[] = [];
    await executeDraftReadDispatch({ enqueue: async (_n, p) => void queued.push((p as { runId: string }).runId), workspaceIds: [ctx.workspaceId], nightKey: nextTestNight() });
    const undo = setFakeApiKey();
    try {
        for (const runId of queued) expect((await executeDraftRead({ workspaceId: ctx.workspaceId, runId }, { reader, charge: () => undefined, gate: MOUNTED, nightlyCapMicroUsd: 1_000_000_000 })).outcome).toBe('OK');
    } finally {
        undo();
    }
}

async function scene(ctx: WorkspaceRequestContext, bookId: string, sentence: string): Promise<string> {
    const chapterId = (await createChapter(ctx, bookId, { title: 'One' })).id;
    const sceneId = (await createScene(ctx, bookId, { chapterId, title: 'The well' })).id;
    await saveSceneText(ctx, bookId, sceneId, { html: `<p>${sentence}.</p>`, baseRevision: 0 });
    return sceneId;
}

describe('what is new to the pass', () => {
    it('draft facts read before the author turned their reading on are new when it is on: each beside the bible fact it could contradict', async () => {
        const { ctx, bookId } = await book('Switched on');
        const t = selectionSentences('Ada');
        const el = await createElement(ctx, bookId, { kind: 'CHARACTER', name: 'Ada', summary: `${t.hides}. ${t.age}.` });
        expect(await extractPending(ctx, bookId, selectionExtractor('Ada'))).toEqual(['OK']);
        await scene(ctx, bookId, t.throws);
        await readDraft(ctx, ['Ada']);
        // Nine later facts: by arrival alone, neither the draft fact nor the possession is among the newest four.
        await cloneFact(await factOf(bookId, el.id, 'AGE'), 9);
        expect(await runNight(ctx, { ...PAGE, checker: recording([]) })).toEqual(['OK']);

        await saveContinuitySettings(ctx, bookId, { deepReadsDraft: true });
        const seen: string[][] = [];
        expect(await runNight(ctx, { ...PAGE, checker: recording(seen) })).toEqual(['OK']);
        expect(seen).toHaveLength(1);
        expect([has(seen[0], t.throws), has(seen[0], t.hides)]).toEqual([true, true]);
        expect((await explained(bookId)).subjects).toEqual([expect.objectContaining({ newFacts: 1, pairsShown: 1, reasons: [] })]);
    });

    it('an entry passed over before is new as a whole when it is retried, though the pass that went on past it covered its facts', async () => {
        const { ctx, bookId } = await book('Declined once');
        const t = selectionSentences('Ada');
        const adaId = await oversized(ctx, bookId, 'Ada');
        expect(await runNight(ctx, { ...PAGE, checker: recording([]) })).toEqual(['OK']);
        await throwsTheKey(ctx, bookId, adaId, 'Ada');
        // The model declines the page that holds the new fact and its witness; the pass completes past it.
        const declines: ContinuityCheckDeps['checker'] = () => ({ extract: async () => ({ ok: false, failure: 'PROVIDER_FAILURE', errorCode: 'MODEL_REFUSED', tokensUsed: 1, costMicroUsd: 1, callIds: [] }) });
        expect(await runNight(ctx, { ...PAGE, checker: declines })).toEqual(['OK']);
        expect((await checkState(bookId)).passedOver).toEqual([`CHARACTER:${adaId}`]);

        await cloneFact(await factOf(bookId, adaId, 'AGE'), 9);
        const seen: string[][] = [];
        expect(await runNight(ctx, { ...PAGE, checker: recording(seen) })).toEqual(['OK']);
        expect(seen).toHaveLength(1);
        expect([has(seen[0], t.throws), has(seen[0], t.hides)]).toEqual([true, true]);
        const { subjects } = await explained(bookId);
        expect(subjects).toEqual([expect.objectContaining({ newFacts: 21, pairsShown: 1 })]);
        expect(subjects[0].reasons).not.toContain('NO_WITNESS');
        expect((await checkState(bookId)).passedOver).toEqual([]);
    });

    it('in a pass that spans nights, what arrived after its target takes no place from the pass’s own facts', async () => {
        const { ctx, bookId } = await book('Two nights');
        // Neither says anything a new fact could contradict: a fact with a witness is kept whatever else counts as new.
        const ids = new Map([['Ada', await oversized(ctx, bookId, 'Ada', false)], ['Bo', await oversized(ctx, bookId, 'Bo', false)]]);
        expect(await runNight(ctx, { ...PAGE, checker: recording([]) })).toEqual(['OK']);
        for (const [name, id] of ids) await throwsTheKey(ctx, bookId, id, name, false);
        const oneCall = { ...PAGE, callsPerNight: 1 };
        const first: string[][] = [];
        expect(await runNight(ctx, { ...oneCall, checker: recording(first) })).toEqual(['PAGED']);
        const target = (await checkState(bookId)).passTarget;
        expect(target).not.toBeNull();

        // The author keeps writing about the one still to be checked: nine facts past the pass's target.
        const [name, id] = [...ids].find(([n]) => !has(first[0], n))!;
        await cloneFact(await factOf(bookId, id, 'AGE'), 9);
        const second: string[][] = [];
        expect(await runNight(ctx, { ...oneCall, checker: recording(second) })).toEqual(['OK']);
        // Counted as new, the nine (all newer) would fill the call's four places, and the pass would cover this unread.
        expect(has(second[0], selectionSentences(name).throws)).toBe(true);
        expect((await explained(bookId)).subjects).toEqual([expect.objectContaining({ subjectKey: `CHARACTER:${id}`, newFacts: 1, pairsShown: 0, reasons: ['NO_WITNESS'] })]);
        // They are the next pass's: the coverage stands at the target, before them.
        expect((await checkState(bookId)).coveredThrough).toEqual(target);
    });
});

describe('what is never paired', () => {
    it('a pair the author has already decided takes no place and is not explained', async () => {
        const { ctx, bookId } = await book('Decided');
        const adaId = await oversized(ctx, bookId, 'Ada');
        expect(await runNight(ctx, { ...PAGE, checker: recording([]) })).toEqual(['OK']);
        await throwsTheKey(ctx, bookId, adaId, 'Ada');
        const [older, newer] = [await factOf(bookId, adaId, 'POSSESSION'), await factOf(bookId, adaId, 'EVENT')];
        const run = await runWithoutRls({ reason: 'test' }, (db) => db.continuityRun.findFirstOrThrow({ where: { bookId }, select: { id: true } }));
        await runInWorkspaceContext(ctx, async (db) => {
            expect(await FactProposalRepository.raise(db, ctx.workspaceId, [{ bookId, factId: older, newerFactId: newer, reason: 'CONTRADICTED', basis: 'DEEP', kind: 'OTHER', checkRunId: run.id }])).toBe(1);
            const [row] = await FactProposalRepository.listForBook(db, ctx.workspaceId, bookId, 'PENDING', 1);
            expect(await FactProposalRepository.decide(db, ctx.workspaceId, row.id, { status: 'REJECTED', decidedById: ctx.userId, at: new Date() })).toBe(true);
        });
        const seen: string[][] = [];
        expect(await runNight(ctx, { ...PAGE, checker: recording(seen) })).toEqual(['OK']);
        // The new fact is still sent; the pair is not made again.
        expect(has(seen[0], selectionSentences('Ada').throws)).toBe(true);
        const { subjects, pairs } = await explained(bookId);
        expect(subjects).toEqual([expect.objectContaining({ newFacts: 1, pairsShown: 0, pairsOmitted: 0, reasons: [] })]);
        expect(pairs).toEqual([]);
    });

    it.each(['left open', 'answered "Both are true"'])('a draft mismatch %s, once its scene is edited and read again: the same claim is another fact, and still no pair', async (answer) => {
        const { ctx, bookId } = await book('Read again');
        const t = selectionSentences('Ada');
        const adaId = await oversized(ctx, bookId, 'Ada');
        expect(await runNight(ctx, { ...PAGE, checker: recording([]) })).toEqual(['OK']);
        const sceneId = await scene(ctx, bookId, t.throws);
        await readDraft(ctx, ['Ada']);
        await saveContinuitySettings(ctx, bookId, { deepReadsDraft: true });
        const numbered = (call: readonly string[], sentence: string) => Number(/^(\d+)\./.exec(call.find((l) => l.includes(sentence))!)![1]);
        const finds: ContinuityCheckDeps['checker'] = () => ({ extract: async (r) => ({ ...ANSWERED, output: { contradictions: [{ first: numbered(lines(r.data), t.hides), second: numbered(lines(r.data), t.throws), kind: 'OTHER' }] } }) });
        expect(await runNight(ctx, { ...PAGE, checker: finds })).toEqual(['OK']);
        const draftFact = () => runWithoutRls({ reason: 'test' }, (db) => db.storyFact.findFirstOrThrow({ where: { bookId, sourceKind: 'SCENE_TEXT', supersededAt: null }, select: { id: true } }));
        const mismatches = () => runWithoutRls({ reason: 'test' }, (db) => db.storyFactProposal.findMany({ where: { bookId, basis: 'DRAFT' }, select: { id: true, newerFactId: true } }));
        const [raised, ...none] = await mismatches();
        expect([raised.newerFactId, none]).toEqual([(await draftFact()).id, []]);
        if (answer !== 'left open') await decideDraftMismatch(ctx, bookId, raised.id, { decision: 'BOTH_TRUE', explanation: 'She finds another.' });

        await saveSceneText(ctx, bookId, sceneId, { html: `<p>${t.throws}. The wind rose.</p>`, baseRevision: 1 });
        await readDraft(ctx, ['Ada']);
        expect((await draftFact()).id).not.toBe(raised.newerFactId);
        const read = jest.spyOn(FactProposalRepository, 'proposedAmong');
        const seen: string[][] = [];
        expect(await runNight(ctx, { ...PAGE, checker: recording(seen) })).toEqual(['OK']);
        // Still one read for the night, whatever it is asked about.
        expect(read).toHaveBeenCalledTimes(1);
        read.mockRestore();
        // The claim is still sent; the bible fact it was already held against takes no place as its witness.
        expect(has(seen[0], t.throws)).toBe(true);
        const { subjects, pairs } = await explained(bookId);
        expect(subjects).toEqual([expect.objectContaining({ subjectKey: `CHARACTER:${adaId}`, pairsShown: 0, pairsOmitted: 0 })]);
        expect(pairs).toEqual([]);
        expect(await mismatches()).toEqual([raised]);
    });
});

describe('what the check may not compare', () => {
    it('two draft facts, or a draft fact and the author’s own explanation: the bible fact the new draft fact contradicts keeps its place', async () => {
        const { ctx, bookId } = await book('Draft siblings');
        const adaId = await oversized(ctx, bookId, 'Ada');
        const [hides, age] = [await factOf(bookId, adaId, 'POSSESSION'), await factOf(bookId, adaId, 'AGE')];
        await cloneFact(age, 20);
        // One predicate throughout, the explanation's own (OTHER): only the kind of each fact can keep two of them apart.
        await cloneFact(hides, 1, { predicate: 'OTHER' });
        const bible = await factOf(bookId, adaId, 'OTHER');
        await saveContinuitySettings(ctx, bookId, { deepReadsDraft: true });
        await scene(ctx, bookId, selectionSentences('Ada').throws);
        await readDraft(ctx, ['Ada'], 'OTHER');
        const draftIds = () => runWithoutRls({ reason: 'test' }, async (db) => (await db.storyFact.findMany({ where: { bookId, sourceKind: 'SCENE_TEXT' }, select: { id: true } })).map((f) => f.id));
        const [first] = await draftIds();
        await cloneFact(first, 2);
        const run = await (async () => {
            expect(await runNight(ctx, { ...PAGE, checker: recording([]) })).toEqual(['OK']);
            return runWithoutRls({ reason: 'test' }, (db) => db.continuityRun.findFirstOrThrow({ where: { bookId }, select: { id: true } }));
        })();
        // The author's explanation of a contradiction, as a fact of its own about the same key and sea.
        const proposalId = await runInWorkspaceContext(ctx, async (db) => {
            await FactProposalRepository.raise(db, ctx.workspaceId, [{ bookId, factId: hides, newerFactId: age, reason: 'CONTRADICTED', basis: 'DEEP', kind: 'OTHER', checkRunId: run.id }]);
            return (await FactProposalRepository.listForBook(db, ctx.workspaceId, bookId, 'PENDING', 1))[0].id;
        });
        const said = 'Ada lent the brass key to a captain at sea and had it back';
        await decideFactProposal(ctx, bookId, proposalId, { decision: 'KEEP_BOTH', explanation: said });
        expect(await runNight(ctx, { ...PAGE, checker: recording([]) })).toEqual(['OK']);

        const older = new Set(await draftIds());
        const drops = 'Ada drops the brass key into the sea';
        await scene(ctx, bookId, drops);
        await readDraft(ctx, ['Ada'], 'OTHER');
        const [fresh, ...none] = (await draftIds()).filter((id) => !older.has(id));
        expect([older.size, none]).toEqual([3, []]);

        const seen: string[][] = [];
        expect(await runNight(ctx, { ...PAGE, checker: recording(seen) })).toEqual(['OK']);
        // Four places: the new draft fact, and the one fact it may be held against. The three draft siblings and the
        // explanation share more words with it, and would take every place left.
        expect(seen).toHaveLength(1);
        expect([has(seen[0], drops), has(seen[0], selectionSentences('Ada').hides)]).toEqual([true, true]);
        const { subjects, pairs } = await explained(bookId);
        expect(subjects).toEqual([expect.objectContaining({ newFacts: 1, pairsShown: 1, pairsOmitted: 0, reasons: [] })]);
        expect(pairs.map((p) => [p.newFactId, p.oldFactId])).toEqual([[fresh, bible]]);
    });
});

describe('what is no longer, or never was, the entry’s own', () => {
    it('two entries of one name are two entries: neither’s facts reach the other’s call, and no pair crosses', async () => {
        const { ctx, bookId } = await book('Two Adas');
        const t = selectionSentences('Ada');
        // The larger one says nothing of the key; the fact that would complete the pair is the other Ada's.
        const large = await oversized(ctx, bookId, 'Ada', false);
        const small = await createElement(ctx, bookId, { kind: 'CHARACTER', name: 'Ada', summary: `${t.hides}.` });
        expect(await extractPending(ctx, bookId, selectionExtractor('Ada'))).toEqual(['OK']);
        expect(await runNight(ctx, { ...PAGE, checker: recording([]) })).toEqual(['OK']);
        await throwsTheKey(ctx, bookId, large, 'Ada', false);
        const seen: string[][] = [];
        expect(await runNight(ctx, { ...PAGE, checker: recording(seen) })).toEqual(['OK']);
        expect(seen).toHaveLength(1);
        expect([seen[0].length, has(seen[0], t.throws), has(seen[0], t.hides)]).toEqual([4, true, false]);
        const { subjects, pairs } = await explained(bookId);
        expect(subjects).toEqual([expect.objectContaining({ subjectKey: `CHARACTER:${large}`, newFacts: 1, pairsShown: 0, reasons: ['NO_WITNESS'] })]);
        expect(pairs).toEqual([]);
        expect(small.id).not.toBe(large);
    });

    it('a fact the author superseded is no witness, though it says what the new one contradicts', async () => {
        const { ctx, bookId } = await book('Superseded');
        const t = selectionSentences('Ada');
        const adaId = await oversized(ctx, bookId, 'Ada');
        expect(await runNight(ctx, { ...PAGE, checker: recording([]) })).toEqual(['OK']);
        const [hides, age] = [await factOf(bookId, adaId, 'POSSESSION'), await factOf(bookId, adaId, 'AGE')];
        const run = await runWithoutRls({ reason: 'test' }, (db) => db.continuityRun.findFirstOrThrow({ where: { bookId }, select: { id: true } }));
        const proposalId = await runInWorkspaceContext(ctx, async (db) => {
            await FactProposalRepository.raise(db, ctx.workspaceId, [{ bookId, factId: hides, newerFactId: age, reason: 'CONTRADICTED', basis: 'DEEP', kind: 'OTHER', checkRunId: run.id }]);
            return (await FactProposalRepository.listForBook(db, ctx.workspaceId, bookId, 'PENDING', 1))[0].id;
        });
        await decideFactProposal(ctx, bookId, proposalId, { decision: 'INVALIDATE' });
        // The entry no longer says it either: left in, the changed text would state it again, a new live fact.
        await throwsTheKey(ctx, bookId, adaId, 'Ada', false);
        const seen: string[][] = [];
        expect(await runNight(ctx, { ...PAGE, checker: recording(seen) })).toEqual(['OK']);
        expect([has(seen[0], t.throws), has(seen[0], t.hides)]).toEqual([true, false]);
        expect((await explained(bookId)).subjects).toEqual([expect.objectContaining({ newFacts: 1, pairsShown: 0, reasons: ['NO_WITNESS'] })]);
    });

    it('a draft fact stops being read the night after the author turns the reading of the draft off', async () => {
        const { ctx, bookId } = await book('Switched off again');
        const t = selectionSentences('Ada');
        const adaId = await oversized(ctx, bookId, 'Ada', false);
        // The one fact the new entry text contradicts is the draft's.
        await scene(ctx, bookId, t.hides);
        await readDraft(ctx, ['Ada']);
        await saveContinuitySettings(ctx, bookId, { deepReadsDraft: true });
        const on: string[][] = [];
        expect(await runNight(ctx, { ...PAGE, checker: recording(on) })).toEqual(['OK']);
        expect(has(on[0], t.hides)).toBe(true);

        await saveContinuitySettings(ctx, bookId, { deepReadsDraft: false });
        await throwsTheKey(ctx, bookId, adaId, 'Ada', false);
        const off: string[][] = [];
        expect(await runNight(ctx, { ...PAGE, checker: recording(off) })).toEqual(['OK']);
        expect(off).toHaveLength(1);
        expect([has(off[0], t.throws), has(off[0], t.hides)]).toEqual([true, false]);
        expect((await explained(bookId)).subjects).toEqual([expect.objectContaining({ newFacts: 1, pairsShown: 0, reasons: ['NO_WITNESS'] })]);
    });
});

/** A fact of the book's own library about `name`, read from a file and still waiting for the author. */
async function pendingSourceFact(ctx: WorkspaceRequestContext, bookId: string, name: string, sentence: string): Promise<string> {
    const extractor: FactExtractor = {
        extract: async () => ({ ok: true, output: { facts: [{ subject: name, predicate: 'EVENT', object: '', statement: `${sentence}.`, quote: `${sentence}.`, storyTimeFrom: '', storyTimeTo: '' }] }, tokensUsed: 1, costMicroUsd: 1, callIds: [] }),
    };
    const undo = setFakeApiKey();
    try {
        const source = await uploadSource(ctx, { kind: 'book', bookId }, { bytes: new TextEncoder().encode(`Chapter one.\n\n${sentence}.`), filename: 'notes.txt' }, { scan: CLEAN_SCAN });
        await dispatchIngestion(ctx, source.id, { confirmWorstCaseMicroUsd: source.worstCaseMicroUsd }, { enqueue: async () => undefined });
        await executeSourceIngest({ workspaceId: ctx.workspaceId, sourceId: source.id }, { extractor: () => extractor, embedder: () => new StubEmbeddingProvider() });
    } finally {
        undo();
    }
    return (await listBookFacts(ctx, bookId)).facts.find((f) => f.statement === `${sentence}.`)!.id;
}

describe('the pair rows of a night', () => {
    it('are shared between its calls: each of two entries that together pass the bound is explained, every new fact with a pair', async () => {
        const { ctx, bookId } = await book('Two imports');
        for (const name of ['Ada', 'Bo']) {
            const id = await oversized(ctx, bookId, name);
            await throwsTheKey(ctx, bookId, id, name);
            // Two hundred facts, 38 of them (under a fifth) about throwing the key: 741 pairs one call holds.
            await cloneFact(await factOf(bookId, id, 'AGE'), 151);
            await cloneFact(await factOf(bookId, id, 'EVENT'), 37);
        }
        const seen: string[][] = [];
        expect(await runNight(ctx, { callsPerNight: 2, factsPerCall: 100, nightlyCapMicroUsd: 1_000_000_000, worstCase: () => 1, checker: recording(seen) })).toEqual(['OK']);
        expect(seen.map((c) => c.length)).toEqual([100, 100]);
        const { subjects, pairs } = await explained(bookId);
        expect(subjects.map((s) => [s.pairsShown > SELECTION_PAIRS_PER_RUN_MAX, s.pairsCut])).toEqual([[true, true], [true, true]]);
        for (const s of subjects) {
            const own = pairs.filter((p) => p.subjectKey === s.subjectKey);
            expect(own).toHaveLength(SELECTION_PAIRS_PER_RUN_MAX / 2);
            // Each of the 38 has an older fact beside it (the hidden key is the oldest), and none is left out of the list.
            expect(new Set(own.map((p) => p.newFactId)).size).toBe(38);
        }
        const page = (await getContinuityPage(ctx, bookId)).selection;
        expect(page.truncated).toBe(false);
        expect(page.subjects.map((s) => s.pairs.length)).toEqual([SELECTION_PAIRS_PER_RUN_MAX / 2, SELECTION_PAIRS_PER_RUN_MAX / 2]);
    });
});

describe('what the read returns', () => {
    it('each subject’s newest draft facts, whatever its id: one entry’s many never push out another’s', async () => {
        const { ctx, bookId } = await book('Many scenes');
        const ada = await createElement(ctx, bookId, { kind: 'CHARACTER', name: 'Ada', summary: `${selectionSentences('Ada').hides}.` });
        const bo = await createElement(ctx, bookId, { kind: 'CHARACTER', name: 'Bo', summary: `${selectionSentences('Bo').hides}.` });
        await extractPending(ctx, bookId, () => ({
            extract: async (r) => {
                const name = ['Ada', 'Bo'].find((n) => (r.data.find((b) => b.label === 'entry.text')?.text ?? '').includes(selectionSentences(n).hides));
                return name ? selectionExtractor(name)().extract(r) : { ...ANSWERED, output: { facts: [] } };
            },
        }));
        await scene(ctx, bookId, `${selectionSentences('Ada').throws}. ${selectionSentences('Bo').throws}`);
        await readDraft(ctx, ['Ada', 'Bo']);
        // The entry whose id sorts first holds more draft facts than the whole read returns.
        const [first, second] = [ada, bo].map((e) => ({ id: e.id, name: e.name })).sort((a, b) => (a.id < b.id ? -1 : 1));
        const draftId = await runWithoutRls({ reason: 'test' }, async (db) => (await db.storyFact.findFirstOrThrow({ where: { bookId, sourceKind: 'SCENE_TEXT', subjectElementId: first.id }, select: { id: true } })).id);
        await cloneFact(draftId, CONTINUITY_DRAFT_FACTS_PER_SUBJECT_MAX + 5);
        await saveContinuitySettings(ctx, bookId, { deepReadsDraft: true });

        const wide = { callsPerNight: 2, factsPerCall: 100, nightlyCapMicroUsd: 1_000_000_000 };
        const seen: string[][] = [];
        expect(await runNight(ctx, { ...wide, checker: recording(seen), draftFactsRead: CONTINUITY_DRAFT_FACTS_PER_SUBJECT_MAX + 1 })).toEqual(['OK']);
        expect(seen.flat().filter((l) => l.includes(selectionSentences(second.name).throws))).toHaveLength(1);
        expect(seen.flat().filter((l) => l.includes(selectionSentences(first.name).throws))).toHaveLength(CONTINUITY_DRAFT_FACTS_PER_SUBJECT_MAX);
        const metrics = async () => (await runWithoutRls({ reason: 'test' }, (db) => db.continuityRun.findFirstOrThrow({ where: { bookId }, orderBy: { createdAt: 'desc' }, select: { metrics: true } }))).metrics;
        // Past an entry's own bound is by design, but those facts were in no call, so the page counts them and never says
        // the check is complete over them (KC2: it did, over the six, because the count was stored and read by nothing).
        expect(await metrics()).toMatchObject({ draftFactsRead: CONTINUITY_DRAFT_FACTS_PER_SUBJECT_MAX + 1, draftFactsCut: 6, draftReadCut: false });
        expect((await getContinuityPage(ctx, bookId)).nightly).toMatchObject({ outcome: 'OK', draftFactsCut: false, draftSubjectFactsCut: 6, complete: false });

        // More than the read itself returns: some were never looked at, and the page says so.
        await cloneFact(draftId, 1);
        expect(await runNight(ctx, { ...wide, checker: recording([]), draftFactsRead: 10 })).toEqual(['OK']);
        expect(await metrics()).toMatchObject({ draftFactsRead: 10, draftReadCut: true });
        expect((await getContinuityPage(ctx, bookId)).nightly).toMatchObject({ outcome: 'OK', factsCut: false, draftFactsCut: true, complete: false });

        // The author turns the reading of the draft off: that run's cut says nothing of a check that no longer reads it.
        await saveContinuitySettings(ctx, bookId, { deepReadsDraft: false });
        expect((await getContinuityPage(ctx, bookId)).nightly).toMatchObject({ outcome: 'OK', draftFactsCut: false, draftSubjectFactsCut: 0, complete: true });
    });

    it('the newest fact survives a read past its bound (the production order, not the benchmark’s copy of it)', async () => {
        const { ctx, bookId } = await book('Past the read');
        const adaId = await oversized(ctx, bookId, 'Ada');
        await cloneFact(await factOf(bookId, adaId, 'AGE'), CONTINUITY_FACTS_READ_MAX);
        await throwsTheKey(ctx, bookId, adaId, 'Ada');
        const seen: string[][] = [];
        expect(await runNight(ctx, { ...PAGE, checker: recording(seen) })).toEqual(['OK']);
        expect(has(seen[0], selectionSentences('Ada').throws)).toBe(true);
        expect((await getContinuityPage(ctx, bookId)).nightly).toMatchObject({ factsCut: true, factsRead: CONTINUITY_FACTS_READ_MAX });
    });

    it('and so does a source fact read before all of them and confirmed after: it arrived when the author confirmed it', async () => {
        const { ctx, bookId } = await book('Confirmed late');
        const t = selectionSentences('Ada');
        const adaId = await oversized(ctx, bookId, 'Ada');
        const pending = await pendingSourceFact(ctx, bookId, 'Ada', t.throws);
        await cloneFact(await factOf(bookId, adaId, 'AGE'), CONTINUITY_FACTS_READ_MAX);
        expect(await runNight(ctx, { ...PAGE, checker: recording([]) })).toEqual(['OK']);
        await decideFact(ctx, pending, 'CONFIRM');
        const seen: string[][] = [];
        expect(await runNight(ctx, { ...PAGE, checker: recording(seen) })).toEqual(['OK']);
        // Past the read, it would be covered by the pass and checked on no night.
        expect(seen).toHaveLength(1);
        expect(has(seen[0], t.throws)).toBe(true);
        expect((await explained(bookId)).subjects).toEqual([expect.objectContaining({ newFacts: 1 })]);
    });

    it('and a call the budget halves, for a subject that fitted by count: it keeps its old witness too, and is explained', async () => {
        const { ctx, bookId } = await book('Halved');
        const t = selectionSentences('Ada');
        const adaId = await oversized(ctx, bookId, 'Ada');
        await cloneFact(await factOf(bookId, adaId, 'AGE'), 8);
        const twenty = { ...PAGE, factsPerCall: 20 };
        expect(await runNight(ctx, { ...twenty, checker: recording([]) })).toEqual(['OK']);
        await throwsTheKey(ctx, bookId, adaId, 'Ada');
        const seen: string[][] = [];
        // Twenty facts fit the call by count; more than ten are over its budget.
        const worstCase: ContinuityCheckDeps['worstCase'] = (blocks) => (lines(blocks).length > 10 ? Number.MAX_SAFE_INTEGER : 1);
        expect(await runNight(ctx, { ...twenty, worstCase, checker: recording(seen) })).toEqual(['OK']);
        expect(seen.map((c) => c.length)).toEqual([10]);
        expect([has(seen[0], t.throws), has(seen[0], t.hides)]).toEqual([true, true]);
        expect((await explained(bookId)).subjects).toEqual([expect.objectContaining({ newFacts: 1, factsSent: 10, factsOmitted: 10, pairsShown: 1, reasons: [] })]);
    });
});

it('a night stopped before its first call stores no pair as shown, and the next night, which sends the pair, stores it', async () => {
    const { ctx, bookId } = await book('Capped');
    const adaId = await oversized(ctx, bookId, 'Ada');
    expect(await runNight(ctx, { ...PAGE, checker: recording([]) })).toEqual(['OK']);
    await throwsTheKey(ctx, bookId, adaId, 'Ada');
    const shown = async () => {
        const run = await runWithoutRls({ reason: 'test' }, (db) => db.continuityRun.findFirstOrThrow({ where: { bookId }, orderBy: { createdAt: 'desc' }, select: { callsMade: true, metrics: true } }));
        return [run.callsMade, (run.metrics as Record<string, unknown>).selection];
    };
    expect(await runNight(ctx, { ...PAGE, nightlyCapMicroUsd: 0, checker: recording([]) })).toEqual(['NIGHTLY_CAP']);
    expect(await shown()).toEqual([0, { witnessPairsShown: 0 }]);
    expect(await runNight(ctx, { ...PAGE, checker: recording([]) })).toEqual(['OK']);
    expect(await shown()).toEqual([1, { witnessPairsShown: 1, fill: { OTHER_EMBEDDER: 1 } }]);
});

describe('a paid call keeps what it did', () => {
    /** Two oversized entries, each with a new fact: two calls a night. */
    async function twoCalls(title: string) {
        const { ctx, bookId } = await book(title);
        const ids = [await oversized(ctx, bookId, 'Ada'), await oversized(ctx, bookId, 'Bo')].sort();
        expect(await runNight(ctx, { ...PAGE, checker: recording([]) })).toEqual(['OK']);
        for (const name of ['Ada', 'Bo']) {
            const el = await runWithoutRls({ reason: 'test' }, (db) => db.bibleElement.findMany({ where: { bookId }, select: { id: true, name: true } }));
            await throwsTheKey(ctx, bookId, el.find((e) => e.name === name)!.id, name);
        }
        return { ctx, bookId, keys: ids.map((id) => `CHARACTER:${id}`) };
    }

    it('an unexpected error on the second call leaves the first one done: its cursor stands and it is not paid for again', async () => {
        const { ctx, bookId, keys } = await twoCalls('Breaks');
        let calls = 0;
        const breaks: ContinuityCheckDeps['checker'] = () => ({
            extract: async () => {
                if (++calls === 2) throw new Error('unexpected');
                return ANSWERED;
            },
        });
        expect(await runNight(ctx, { ...PAGE, checker: breaks })).toEqual(['INTERNAL']);
        expect(calls).toBe(2);
        expect((await checkState(bookId)).passCursor).toBe(keys[0]);
        expect((await explained(bookId)).subjects.map((s) => s.subjectKey)).toEqual([keys[0]]);

        const seen: string[][] = [];
        expect(await runNight(ctx, { ...PAGE, checker: recording(seen) })).toEqual(['OK']);
        expect(seen).toHaveLength(1);
        expect((await explained(bookId)).subjects.map((s) => s.subjectKey)).toEqual([keys[1]]);
    });

    it('a worker lost after its first answer loses no explanation, and one given up for lost writes none', async () => {
        const { ctx, bookId, keys } = await twoCalls('Lost');
        const queued: string[] = [];
        await executeContinuityDispatch({ enqueue: async (_n, p) => void queued.push((p as { runId: string }).runId), workspaceIds: [ctx.workspaceId], nightKey: nextTestNight() });
        const undo = setFakeApiKey();
        try {
            let answerSecond: (r: typeof ANSWERED) => void = () => undefined;
            let reachedSecond: () => void = () => undefined;
            const waiting = new Promise<void>((resolve) => (reachedSecond = resolve));
            let calls = 0;
            const hangs: ContinuityCheckDeps['checker'] = () => ({
                extract: async () => {
                    if (++calls === 1) return ANSWERED;
                    reachedSecond();
                    return new Promise((resolve) => (answerSecond = resolve));
                },
            });
            const running = executeContinuityCheck({ workspaceId: ctx.workspaceId, runId: queued[0] }, { ...PAGE, checker: hangs, charge: () => undefined, gate: MOUNTED, now: () => new Date(Date.now() + CONTINUITY_PASS_SETTLE_MS) });
            await waiting;
            // The worker is taken for dead between the two calls: the next dispatch ends the run.
            const at = new Date(Date.now() + CONTINUITY_PASS_SETTLE_MS);
            expect(await runInWorkspaceContext(ctx, (db) => ContinuityRunRepository.expireStale(db, ctx.workspaceId, bookId, at, at))).toBe(1);
            const kept = await explained(bookId);
            expect(kept.subjects.map((s) => [s.runId, s.subjectKey])).toEqual([[queued[0], keys[0]]]);
            expect(kept.pairs).toEqual([expect.objectContaining({ runId: queued[0], subjectKey: keys[0] })]);
            // It was alive after all: what it still does is not this run's to explain any more.
            answerSecond(ANSWERED);
            await running;
            expect((await explained(bookId)).subjects.map((s) => s.subjectKey)).toEqual([keys[0]]);
        } finally {
            undo();
        }
    });
});

/** The K2 migration's UPDATE of a table, without its `;`, so a test can narrow it to its own book (the suites share a database). */
function migrationUpdate(table: string): string {
    const sql = readFileSync(join(process.cwd(), 'prisma/migrations/20261224100000_continuity_new_facts_unchecked/migration.sql'), 'utf8');
    const at = sql.indexOf(`UPDATE "${table}"`);
    if (at < 0) throw new Error(`the migration does not update ${table}`);
    return sql.slice(at, sql.indexOf(';', at));
}

describe('what the page says of the pass (K2)', () => {
    const nightly = async (ctx: WorkspaceRequestContext, bookId: string) => (await getContinuityPage(ctx, bookId)).nightly;

    it('counts the new facts no call held over the whole pass, though only its first night left any out, until a pass that holds every one', async () => {
        const { ctx, bookId } = await book('Two nights, one import');
        const names = ['Ada', 'Bo'];
        const made: Array<{ id: string; name: string }> = [];
        for (const name of names) made.push({ id: (await createElement(ctx, bookId, { kind: 'CHARACTER', name, summary: `${selectionSentences(name).age}.` })).id, name });
        await extractPending(ctx, bookId, () => ({
            extract: async (r) => {
                const text = r.data.find((b) => b.label === 'entry.text')?.text ?? '';
                return selectionExtractor(names.find((n) => text.includes(selectionSentences(n).age))!)().extract(r);
            },
        }));
        // The entry checked first holds ten facts, all new to a first pass; the other holds one.
        const [first, second] = made.sort((a, b) => (a.id < b.id ? -1 : 1));
        await cloneFact(await factOf(bookId, first.id, 'AGE'), 9);
        const oneCall = { ...PAGE, callsPerNight: 1, checker: recording([]) };

        expect(await runNight(ctx, oneCall)).toEqual(['PAGED']);
        expect(await nightly(ctx, bookId)).toMatchObject({ outcome: 'PAGED', newFactsUnchecked: 6, complete: false });
        expect(await runNight(ctx, oneCall)).toEqual(['OK']);
        // The second night left nothing out, and its own metrics say so; the pass did.
        const last = await runWithoutRls({ reason: 'test' }, (db) => db.continuityRun.findFirstOrThrow({ where: { bookId }, orderBy: { createdAt: 'desc' }, select: { metrics: true } }));
        expect(last.metrics).toMatchObject({ subjectFactsCut: 0 });
        expect(await nightly(ctx, bookId)).toMatchObject({ outcome: 'OK', passUnderWay: false, newFactsUnchecked: 6, complete: false });

        await throwsTheKey(ctx, bookId, second.id, second.name, false);
        expect(await runNight(ctx, oneCall)).toEqual(['OK']);
        expect(await nightly(ctx, bookId)).toMatchObject({ outcome: 'OK', newFactsUnchecked: 0, complete: true });
    });

    it('a book that finished its last pass before this was counted is told what its explanation already shows (the migration)', async () => {
        const { ctx, bookId } = await book('Before the column');
        await oversized(ctx, bookId, 'Ada');
        expect(await runNight(ctx, { ...PAGE, checker: recording([]) })).toEqual(['OK']);
        const backfill = migrationUpdate('ContinuityCheck');
        await runWithoutRls({ reason: 'test' }, async (db) => {
            await db.continuityCheck.updateMany({ where: { bookId }, data: { newFactsUnchecked: 0 } });
            // Eleven new facts, a call of four: seven at least. (This book alone: the suites share the database.)
            expect(await db.$executeRawUnsafe(`${backfill} AND c."bookId" = $1`, bookId)).toBe(1);
        });
        expect(await nightly(ctx, bookId)).toMatchObject({ newFactsUnchecked: 7, complete: false });
        // Nothing is said of an entry whose call may have held every new fact.
        const id = await runWithoutRls({ reason: 'test' }, async (db) => (await db.bibleElement.findFirstOrThrow({ where: { bookId }, select: { id: true } })).id);
        await throwsTheKey(ctx, bookId, id, 'Ada');
        expect(await runNight(ctx, { ...PAGE, checker: recording([]) })).toEqual(['OK']);
        expect(await runWithoutRls({ reason: 'test' }, (db) => db.$executeRawUnsafe(`${backfill} AND c."bookId" = $1`, bookId))).toBe(0);
    });

    it('reasons an earlier release stored, and its own counts prove false, are corrected by the migration; the rest stand', async () => {
        const { ctx, bookId } = await book('Explained before');
        await oversized(ctx, bookId, 'Ada');
        expect(await runNight(ctx, { ...PAGE, checker: recording([]) })).toEqual(['OK']);
        const corrected = async (stored: { newFacts: number; factsSent: number; factsOmitted: number; reasons: string[] }) => {
            await runWithoutRls({ reason: 'test' }, async (db) => {
                expect(await db.continuitySelectionSubject.updateMany({ where: { bookId }, data: stored })).toEqual({ count: 1 });
                await db.$executeRawUnsafe(`${migrationUpdate('ContinuitySelectionSubject')} AND "bookId" = $1`, bookId);
            });
            return (await getContinuityPage(ctx, bookId)).selection.subjects[0].reasons;
        };
        const both = ['NEW_FACTS_CUT', 'NO_WITNESS'];
        // A first pass over 150 facts, and one that new facts filled though older ones exist: no older fact was in the call.
        expect(await corrected({ newFacts: 150, factsSent: 100, factsOmitted: 50, reasons: both })).toEqual(['NEW_FACTS_CUT']);
        expect(await corrected({ newFacts: 120, factsSent: 100, factsOmitted: 50, reasons: both })).toEqual(['NEW_FACTS_CUT']);
        expect(await corrected({ newFacts: 100, factsSent: 100, factsOmitted: 40, reasons: both })).toEqual([]);
        // Nothing new: there was no new fact to share a topic with.
        expect(await corrected({ newFacts: 0, factsSent: 100, factsOmitted: 40, reasons: ['NO_WITNESS'] })).toEqual([]);
        // Sixty new of 140, with no pair: every one was sent, and the rest was the newest of the older facts.
        expect(await corrected({ newFacts: 60, factsSent: 100, factsOmitted: 40, reasons: both })).toEqual(['NO_WITNESS']);
        // True as stored, or not provable from the counts.
        expect(await corrected({ newFacts: 8, factsSent: 100, factsOmitted: 40, reasons: ['NO_WITNESS'] })).toEqual(['NO_WITNESS']);
        expect(await corrected({ newFacts: 60, factsSent: 100, factsOmitted: 40, reasons: ['NEW_FACTS_CUT'] })).toEqual(['NEW_FACTS_CUT']);
    });

    it('a fact read from a scene in Recently deleted keeps its source and loses its words until the scene is restored', async () => {
        const { ctx, bookId } = await book('A deleted scene');
        const t = selectionSentences('Ada');
        await oversized(ctx, bookId, 'Ada');
        const sceneId = await scene(ctx, bookId, t.throws);
        await readDraft(ctx, ['Ada']);
        await saveContinuitySettings(ctx, bookId, { deepReadsDraft: true });
        expect(await runNight(ctx, { ...PAGE, checker: recording([]) })).toEqual(['OK']);
        const facts = async () => {
            const [s] = (await getContinuityPage(ctx, bookId)).selection.subjects;
            return s.pairs.flatMap((p) => [p.newFact, p.oldFact]).map((f) => ({ statement: f?.statement, source: f?.source }));
        };
        const bible = { statement: `${t.hides}.`, source: expect.objectContaining({ kind: 'ELEMENT' }) };
        const before = [{ statement: `${t.throws}.`, source: { kind: 'SCENE', sceneId, title: 'The well' } }, bible];
        expect(await facts()).toEqual(before);

        await deleteScene(ctx, bookId, sceneId);
        expect(await facts()).toEqual([{ statement: null, source: { kind: 'SCENE', sceneId: null, title: 'The well' } }, bible]);
        expect(JSON.stringify(await getContinuityPage(ctx, bookId))).not.toContain(t.throws);

        await restoreScene(ctx, bookId, sceneId);
        expect(await facts()).toEqual(before);
    });
});

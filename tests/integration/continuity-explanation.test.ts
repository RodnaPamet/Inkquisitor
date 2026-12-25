/**
 * The explanation on the Continuity page (reasoning roadmap I4, owner decisions 2026-12-18). When a subject holds more
 * facts than one deep call carries, the typed selector chooses its call; the run's finish keeps WHY — one row a subject,
 * one a witness pair — in two tables of ids and counts only, never a word. Only the book's latest run that made a deep
 * call is explained, the page reads each pair's facts as they stand now (a fact gone reads unavailable), and the rows
 * are the workspace's and the book's alone (row-level security and the book scope).
 */
import { randomUUID } from 'node:crypto';
import { prisma } from '@/lib/db';
import { runInWorkspaceContext, runWithoutRls } from '@/lib/db/rls-middleware';
import { memberContext } from '@/app-layer/member-context';
import type { WorkspaceRequestContext } from '@/app-layer/types';
import { createBook } from '@/app-layer/usecases/books';
import { getContinuityPage } from '@/app-layer/usecases/continuity';
import { createInvite, redeemInvite } from '@/app-layer/usecases/invites';
import { runNight, SELECTION_NIGHT, seedSelection, selectionSentences } from '../helpers/continuity';
import { cloneFact } from '../helpers/facts';
import { addMember, createAccount, createBareUser, uniqueEmail, workspaceCtx } from '../helpers/workspaces';

afterAll(() => prisma.$disconnect());

const { age: AGE, hides: HIDES, throws: THROWS } = selectionSentences('Ada');
/** Words of the statements that no id, key or code can hold (capitalised, or longer than an id's chance spelling). */
const WORDS = ['Ada', 'hides', 'brass', 'throws', 'years', AGE, HIDES, THROWS];
const PAGE = SELECTION_NIGHT;

/** The FIRST live fact of a sentence (its predicate names it here; a clone is written later). Statements are encrypted, so ids are found by predicate. */
const PREDICATE_OF: Record<string, string> = { [`${AGE}.`]: 'AGE', [`${HIDES}.`]: 'POSSESSION', [`${THROWS}.`]: 'EVENT' };
const factId = (bookId: string, statement: string) =>
    runWithoutRls({ reason: 'test' }, async (db) => (await db.storyFact.findFirstOrThrow({ where: { bookId, supersededAt: null, predicate: PREDICATE_OF[statement] }, orderBy: [{ createdAt: 'asc' }, { id: 'asc' }], select: { id: true } })).id);

const latestRunId = (bookId: string) => runWithoutRls({ reason: 'test' }, async (db) => (await db.continuityRun.findFirstOrThrow({ where: { bookId }, orderBy: { createdAt: 'desc' }, select: { id: true } })).id);

const storedRows = (bookId: string) =>
    runWithoutRls({ reason: 'test' }, async (db) => ({
        subjects: await db.$queryRaw<Array<Record<string, unknown>>>`SELECT * FROM "ContinuitySelectionSubject" WHERE "bookId" = ${bookId}`,
        pairs: await db.$queryRaw<Array<Record<string, unknown>>>`SELECT * FROM "ContinuitySelectionPair" WHERE "bookId" = ${bookId}`,
    }));

let owner: WorkspaceRequestContext;
let bookId: string;
let adaId: string;

beforeAll(async () => {
    owner = workspaceCtx(await createAccount({ workspaceName: 'Explained' }));
    bookId = (await createBook(owner, { title: 'Explained' })).id;
    // Night 1 covers the history (the subject is already past one call, so it is explained too, and replaced by night 2).
    adaId = (await seedSelection(owner, bookId, 'Ada')).elementId;
}, 120_000);

/** The fixture's facts say nothing about when they hold. */
const NEVER = { storyTimeFrom: null, storyTimeTo: null, at: null };

describe('the run keeps why an oversized subject\'s facts were checked together', () => {
    it('stores one subject row and its witness pair, of this run only, with the counts of the call as made', async () => {
        const runId = await latestRunId(bookId);
        const { subjects, pairs } = await storedRows(bookId);
        expect(subjects).toHaveLength(1);
        expect(subjects[0]).toMatchObject({ runId, subjectKey: `CHARACTER:${adaId}`, newFacts: 1, factsSent: 4, factsOmitted: 8, pairsShown: 1, pairsOmitted: 0, reasons: [], pairsCut: false });
        expect(pairs).toEqual([expect.objectContaining({ runId, newFactId: await factId(bookId, `${THROWS}.`), oldFactId: await factId(bookId, `${HIDES}.`), shown: true })]);
    });

    it('holds ids, codes and counts only: no word of a statement is in any stored value', async () => {
        const { subjects, pairs } = await storedRows(bookId);
        const values = [...subjects, ...pairs].flatMap((r) => Object.values(r)).map((v) => (v instanceof Date ? v.toISOString() : JSON.stringify(v))).join('\n');
        // Control: the scan reads the rows (the subject's key is there).
        expect(values).toContain(adaId);
        for (const w of WORDS) expect(values).not.toContain(w);
    });

    it('the page reads the subject, its counts and the pair as the facts stand now, for a reader too', async () => {
        const page = await getContinuityPage(owner, bookId);
        expect(page.selection.truncated).toBe(false);
        expect(page.selection.checkedAt).not.toBeNull();
        expect(page.selection.subjects).toEqual([
            expect.objectContaining({
                elementId: adaId,
                elementName: 'Ada',
                newFacts: 1,
                pairsShown: 1,
                pairs: [
                    {
                        // I4.H: each fact names its source — here the bible entry both were read from.
                        newFact: { id: await factId(bookId, `${THROWS}.`), statement: `${THROWS}.`, source: { kind: 'ELEMENT', elementId: adaId, name: 'Ada' }, moment: NEVER },
                        oldFact: { id: await factId(bookId, `${HIDES}.`), statement: `${HIDES}.`, source: { kind: 'ELEMENT', elementId: adaId, name: 'Ada' }, moment: NEVER },
                        shown: true,
                        // KC2 (I4.1): recomputed from the two statements; the name they share says nothing.
                        why: { predicates: ['EVENT', 'POSSESSION'], words: ['brass', 'key'] },
                    },
                ],
            }),
        ]);
        const reader = await createBareUser();
        await addMember(owner.workspaceId, reader.id, 'READER');
        const readerPage = await getContinuityPage({ ...workspaceCtx({ userId: reader.id, workspaceId: owner.workspaceId, workspaceSlug: owner.workspaceSlug }, 'READER') }, bookId);
        expect(readerPage.selection).toEqual(page.selection);
    });
});

describe('who sees the rows', () => {
    it('another workspace reads none of them', async () => {
        const stranger = workspaceCtx(await createAccount({ workspaceName: 'Stranger' }));
        const seen = await runInWorkspaceContext(stranger, async (db) => ({
            subjects: await db.continuitySelectionSubject.count({ where: { bookId } }),
            pairs: await db.$queryRaw<Array<{ n: number }>>`SELECT count(*)::int AS n FROM "ContinuitySelectionPair"`,
        }));
        expect(seen.subjects).toBe(0);
        expect(seen.pairs[0].n).toBe(0);
    });

    it('a collaborator granted another book reads none of this book\'s rows, the owner reads them (control)', async () => {
        const otherBook = (await createBook(owner, { title: 'Elsewhere' })).id;
        const email = uniqueEmail('explain');
        const account = await createAccount({ email });
        const { link } = await createInvite(owner, { email, kind: 'CO_AUTHOR', bookIds: [otherBook] }, { send: async () => ({ delivered: true }) });
        await redeemInvite({ requestId: randomUUID(), userId: account.userId }, link.split('#t=')[1]);
        const m = await prisma.workspaceMembership.findFirstOrThrow({ where: { workspaceId: owner.workspaceId, userId: account.userId }, select: { role: true, collaboratorKind: true, bookGrants: { select: { bookId: true } } } });
        const coAuthor = memberContext({ requestId: randomUUID(), userId: account.userId, workspaceId: owner.workspaceId, workspaceSlug: owner.workspaceSlug }, m);
        const count = (ctx: WorkspaceRequestContext) =>
            runInWorkspaceContext(ctx, async (db) => (await db.$queryRaw<Array<{ n: number }>>`SELECT (SELECT count(*) FROM "ContinuitySelectionSubject") + (SELECT count(*) FROM "ContinuitySelectionPair") AS n`)[0].n);
        expect(Number(await count(coAuthor))).toBe(0);
        expect(Number(await count(owner))).toBe(2);
    });
});

describe('the latest run replaces the explanation, and the page reads the facts as they stand', () => {
    it('a later run that checks the subject again replaces the rows; a fact gone since reads unavailable', async () => {
        const before = await latestRunId(bookId);
        await cloneFact(await factId(bookId, `${THROWS}.`), 1);
        expect(await runNight(owner, PAGE)).toEqual(['OK']);
        const runId = await latestRunId(bookId);
        expect(runId).not.toBe(before);
        const { subjects, pairs } = await storedRows(bookId);
        expect(subjects.map((s) => s.runId)).toEqual([runId]);
        expect(pairs.length).toBeGreaterThan(0);
        expect(new Set(pairs.map((p) => p.runId))).toEqual(new Set([runId]));

        // The witness a pair names is superseded afterwards: the page says it is no longer available.
        const witness = pairs[0].oldFactId as string;
        const before2 = await getContinuityPage(owner, bookId);
        expect(before2.selection.subjects[0].pairs.every((p) => p.oldFact !== null && p.newFact !== null)).toBe(true);
        await runWithoutRls({ reason: 'test' }, (db) => db.storyFact.update({ where: { id: witness }, data: { supersededAt: new Date() } }));
        const page = await getContinuityPage(owner, bookId);
        const gone = page.selection.subjects[0].pairs.filter((p) => p.oldFact === null);
        expect(gone.length).toBe(pairs.filter((p) => p.oldFactId === witness).length);
        expect(gone.length).toBeGreaterThan(0);
        expect(page.selection.subjects[0].pairs.every((p) => p.newFact !== null)).toBe(true);
    });

    it('a run that made no deep call leaves the explanation standing', async () => {
        const { subjects: before } = await storedRows(bookId);
        // A new fact, but no evaluation record mounts: the rules run, the deep step makes no call.
        await cloneFact(await factId(bookId, `${THROWS}.`), 1);
        expect(await runNight(owner, { ...PAGE, gate: () => ({ mounted: false, reason: 'NO_PASSING_RECORD', detail: 'test' }) })).toEqual(['NOT_EVALUATED']);
        const { subjects: after } = await storedRows(bookId);
        expect(after.map((s) => s.runId)).toEqual(before.map((s) => s.runId));
    });
});

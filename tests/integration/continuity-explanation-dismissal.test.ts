/**
 * Dismissing an explanation on the Continuity page (reasoning roadmap I4.H, owner decision 2026-12-18). The
 * explanation's own rows are replaced by every run whose deep call is answered, so a dismissal is kept apart: the
 * subject's order key and a keyed hash of what was explained (its witness pairs and reason codes). It must hold while a
 * later run explains the SAME pairs (new rows, a new run), stop holding when the pairs change, refuse a reader, reach no
 * other workspace and no collaborator of another book, and store ids and a hash only — never a word.
 */
import { randomUUID } from 'node:crypto';
import { prisma } from '@/lib/db';
import { runInWorkspaceContext, runWithoutRls } from '@/lib/db/rls-middleware';
import { memberContext } from '@/app-layer/member-context';
import type { WorkspaceRequestContext } from '@/app-layer/types';
import { ContinuityExplanationDismissalRepository, ContinuitySelectionRepository } from '@/app-layer/repositories/continuity.repository';
import { createBook } from '@/app-layer/usecases/books';
import { clearContinuityExplanationDismissals, dismissContinuityExplanation, getContinuityPage } from '@/app-layer/usecases/continuity';
import { createInvite, redeemInvite } from '@/app-layer/usecases/invites';
import { explanationContentKey } from '@/lib/continuity/explanation-key';
import { runNight, SELECTION_NIGHT, seedSelection, selectionSentences } from '../helpers/continuity';
import { cloneFact } from '../helpers/facts';
import { addMember, createAccount, createBareUser, uniqueEmail, workspaceCtx } from '../helpers/workspaces';

afterAll(() => prisma.$disconnect());

const { age: AGE, hides: HIDES, throws: THROWS } = selectionSentences('Ada');
/** Words of the statements that no id, key, hash or code can hold. */
const WORDS = ['Ada', 'hides', 'brass', 'throws', 'years', AGE, HIDES, THROWS];

const dismissalRows = (bookId: string) => runWithoutRls({ reason: 'test' }, (db) => db.$queryRaw<Array<Record<string, unknown>>>`SELECT * FROM "ContinuityExplanationDismissal" WHERE "bookId" = ${bookId}`);
const storedSelection = (bookId: string) =>
    runWithoutRls({ reason: 'test' }, async (db) => ({
        subjects: await db.continuitySelectionSubject.findMany({ where: { bookId }, select: { runId: true, subjectKey: true, newFacts: true, factsSent: true, factsOmitted: true, pairsShown: true, pairsOmitted: true, reasons: true, pairsCut: true } }),
        pairs: await db.continuitySelectionPair.findMany({ where: { bookId }, select: { runId: true, subjectKey: true, newFactId: true, oldFactId: true, shown: true } }),
    }));
const auditActions = (workspaceId: string, bookId: string) =>
    runWithoutRls({ reason: 'test' }, (db) => db.auditLog.findMany({ where: { workspaceId, entityId: bookId, action: { startsWith: 'CONTINUITY_EXPLANATION' } }, orderBy: { createdAt: 'asc' }, select: { action: true, detailsJson: true } }));

/** What a dismissal names: the subject's explanation as the page shows it now. */
const shown = async (ctx: WorkspaceRequestContext, id: string, key: string) => {
    const s = (await getContinuityPage(ctx, id)).selection.subjects.find((x) => x.subjectKey === key);
    if (!s) throw new Error('the page explains no such subject');
    return { subjectKey: s.subjectKey, contentKey: s.contentKey };
};

/**
 * A later run that explains the SAME pairs: a new run whose finish stores the same subject and pairs (the repository's
 * replace, as the run's finish calls it), so every earlier row — the dismissed explanation's rows — is gone.
 */
async function reExplainSamePairs(ctx: WorkspaceRequestContext, bookId: string): Promise<string> {
    const before = await storedSelection(bookId);
    const run = await runWithoutRls({ reason: 'test' }, (db) => db.continuityRun.create({ data: { workspaceId: ctx.workspaceId, bookId, status: 'DONE', outcome: 'OK', finishedAt: new Date() }, select: { id: true } }));
    await runInWorkspaceContext(ctx, (db) =>
        ContinuitySelectionRepository.replace(db, ctx.workspaceId, bookId, run.id, {
            subjects: before.subjects.map((s) => ({ subjectKey: s.subjectKey, newFacts: s.newFacts, factsSent: s.factsSent, factsOmitted: s.factsOmitted, pairsShown: s.pairsShown, pairsOmitted: s.pairsOmitted, reasons: s.reasons as Array<'NEW_FACTS_CUT' | 'NO_WITNESS'>, pairsCut: s.pairsCut })),
            pairs: before.pairs.map((p) => ({ subjectKey: p.subjectKey, newFactId: p.newFactId, oldFactId: p.oldFactId, shown: p.shown })),
            at: new Date(),
        }),
    );
    return run.id;
}

let owner: WorkspaceRequestContext;
let bookId: string;
let adaId: string;
let subjectKey: string;
/** The first explanation, as the author read it. */
let firstRead: { subjectKey: string; contentKey: string };

beforeAll(async () => {
    owner = workspaceCtx(await createAccount({ workspaceName: 'Dismissed' }));
    bookId = (await createBook(owner, { title: 'Dismissed' })).id;
    adaId = (await seedSelection(owner, bookId, 'Ada')).elementId;
    subjectKey = `CHARACTER:${adaId}`;
}, 120_000);

describe('the author dismisses an explanation', () => {
    it('the page leaves the subject out and counts it dismissed; a repeat writes nothing more', async () => {
        const before = await getContinuityPage(owner, bookId);
        expect(before.selection.subjects.map((s) => s.subjectKey)).toEqual([subjectKey]);
        expect(before.selection.dismissed).toBe(0);
        firstRead = await shown(owner, bookId, subjectKey);

        expect(await dismissContinuityExplanation(owner, bookId, firstRead)).toEqual({ subjectKey, dismissed: true });
        const page = await getContinuityPage(owner, bookId);
        expect(page.selection.subjects).toEqual([]);
        expect(page.selection.dismissed).toBe(1);
        expect(page.selection.checkedAt).toBe(before.selection.checkedAt);

        await dismissContinuityExplanation(owner, bookId, firstRead);
        expect(await dismissalRows(bookId)).toHaveLength(1);
        expect((await auditActions(owner.workspaceId, bookId)).map((a) => a.action)).toEqual(['CONTINUITY_EXPLANATION_DISMISSED']);
    });

    it('stores ids and a keyed hash only: no word of a statement in the row or its audit entry', async () => {
        const rows = await dismissalRows(bookId);
        const audit = await auditActions(owner.workspaceId, bookId);
        const values = [...rows.flatMap((r) => Object.values(r)), ...audit.map((a) => a.detailsJson)].map((v) => (v instanceof Date ? v.toISOString() : JSON.stringify(v))).join('\n');
        // Control: the scan reads the rows (the subject's id is there).
        expect(values).toContain(adaId);
        for (const w of WORDS) expect(values).not.toContain(w);
        expect(rows[0]).toMatchObject({ subjectKey, dismissedById: owner.userId });
        expect(rows[0].contentKey).toMatch(/^[0-9a-f]{64}$/);
        // The key is the explanation's pairs and reasons under the workspace's subkey, not a plain digest of them.
        const { subjects, pairs } = await storedSelection(bookId);
        expect(rows[0].contentKey).toBe(explanationContentKey(owner.workspaceId, { pairs, reasons: subjects[0].reasons }));
        expect(explanationContentKey(`${owner.workspaceId}x`, { pairs, reasons: subjects[0].reasons })).not.toBe(rows[0].contentKey);
    });

    it('holds when a later run explains the same pairs (the explanation\'s rows replaced, the dismissal kept)', async () => {
        const before = await storedSelection(bookId);
        const runId = await reExplainSamePairs(owner, bookId);
        const after = await storedSelection(bookId);
        // Control: the explanation's rows are a new run's; the dismissed run's are gone.
        expect(new Set(after.subjects.map((s) => s.runId))).toEqual(new Set([runId]));
        expect(before.subjects[0].runId).not.toBe(runId);
        const page = await getContinuityPage(owner, bookId);
        expect(page.selection.subjects).toEqual([]);
        expect(page.selection.dismissed).toBe(1);
    });

    it('shows the explanation again when a later night checks other pairs together', async () => {
        const before = await storedSelection(bookId);
        const throwsFact = await runWithoutRls({ reason: 'test' }, (db) => db.storyFact.findFirstOrThrow({ where: { bookId, supersededAt: null, predicate: 'EVENT' }, orderBy: [{ createdAt: 'asc' }, { id: 'asc' }], select: { id: true } }));
        await cloneFact(throwsFact.id, 1);
        expect(await runNight(owner, SELECTION_NIGHT)).toEqual(['OK']);
        const after = await storedSelection(bookId);
        // Control: the night explained the same subject with other pairs.
        expect(after.subjects.map((s) => s.subjectKey)).toEqual([subjectKey]);
        const pairKey = (p: { newFactId: string; oldFactId: string }) => `${p.newFactId}:${p.oldFactId}`;
        expect(after.pairs.map(pairKey).sort()).not.toEqual(before.pairs.map(pairKey).sort());

        const page = await getContinuityPage(owner, bookId);
        expect(page.selection.subjects.map((s) => s.subjectKey)).toEqual([subjectKey]);
        expect(page.selection.dismissed).toBe(0);
        // The old dismissal is still stored: it no longer matches what is explained.
        expect(await dismissalRows(bookId)).toHaveLength(1);
    });

    it('a page left open since before that night cannot dismiss the explanation it never showed: 409, nothing written', async () => {
        const now = await shown(owner, bookId, subjectKey);
        expect(now.contentKey).not.toBe(firstRead.contentKey);
        await expect(dismissContinuityExplanation(owner, bookId, firstRead)).rejects.toMatchObject({ status: 409, details: { reason: 'EXPLANATION_CHANGED' } });
        expect(await dismissalRows(bookId)).toHaveLength(1);
        expect(await auditActions(owner.workspaceId, bookId)).toHaveLength(1);
        expect(await shown(owner, bookId, subjectKey)).toEqual(now);
    });

    it('showing the dismissed ones again clears the book\'s dismissals (audited once, a clear of none writes nothing)', async () => {
        await dismissContinuityExplanation(owner, bookId, await shown(owner, bookId, subjectKey));
        expect((await getContinuityPage(owner, bookId)).selection.dismissed).toBe(1);
        expect(await clearContinuityExplanationDismissals(owner, bookId)).toEqual({ cleared: 2 });
        const page = await getContinuityPage(owner, bookId);
        expect(page.selection.subjects.map((s) => s.subjectKey)).toEqual([subjectKey]);
        expect(page.selection.dismissed).toBe(0);
        expect(await clearContinuityExplanationDismissals(owner, bookId)).toEqual({ cleared: 0 });
        expect((await auditActions(owner.workspaceId, bookId)).map((a) => a.action)).toEqual([
            'CONTINUITY_EXPLANATION_DISMISSED',
            'CONTINUITY_EXPLANATION_DISMISSED',
            'CONTINUITY_EXPLANATION_DISMISSALS_CLEARED',
        ]);
    });

    it('a subject with no stored explanation is 404, a malformed key 400, and nothing is written', async () => {
        await expect(dismissContinuityExplanation(owner, bookId, { ...firstRead, subjectKey: 'CHARACTER:noSuchElement' })).rejects.toMatchObject({ status: 404, details: { reason: 'EXPLANATION_NOT_FOUND' } });
        await expect(dismissContinuityExplanation(owner, bookId, { ...firstRead, subjectKey: 'Ada hides the key' })).rejects.toMatchObject({ status: 400, details: { reason: 'EXPLANATION_INVALID' } });
        await expect(dismissContinuityExplanation(owner, bookId, { ...(await shown(owner, bookId, subjectKey)), extra: 1 })).rejects.toMatchObject({ status: 400 });
        // The explanation read must be named: without its key nothing says which one the author saw.
        await expect(dismissContinuityExplanation(owner, bookId, { subjectKey })).rejects.toMatchObject({ status: 400, details: { reason: 'EXPLANATION_INVALID' } });
        expect(await dismissalRows(bookId)).toHaveLength(0);
    });

    it('keeps at most the bound a book: past it the oldest go first', async () => {
        await runInWorkspaceContext(owner, async (db) => {
            for (const n of [1, 2, 3]) {
                await ContinuityExplanationDismissalRepository.dismiss(db, owner.workspaceId, bookId, { subjectKey: `CHARACTER:bound${n}`, contentKey: String(n).repeat(64), dismissedById: owner.userId, max: 2 });
            }
        });
        expect((await dismissalRows(bookId)).map((r) => r.subjectKey).sort()).toEqual(['CHARACTER:bound2', 'CHARACTER:bound3']);
        await clearContinuityExplanationDismissals(owner, bookId);
    });
});

describe('who may dismiss, and who sees a dismissal', () => {
    it('a READER is refused (403) and writes nothing; the page still reads for them', async () => {
        const reader = await createBareUser();
        await addMember(owner.workspaceId, reader.id, 'READER');
        const readerCtx = workspaceCtx({ userId: reader.id, workspaceId: owner.workspaceId, workspaceSlug: owner.workspaceSlug }, 'READER');
        await expect(dismissContinuityExplanation(readerCtx, bookId, await shown(readerCtx, bookId, subjectKey))).rejects.toMatchObject({ status: 403 });
        await expect(clearContinuityExplanationDismissals(readerCtx, bookId)).rejects.toMatchObject({ status: 403 });
        expect(await dismissalRows(bookId)).toHaveLength(0);
        expect((await getContinuityPage(readerCtx, bookId)).selection.subjects.map((s) => s.subjectKey)).toEqual([subjectKey]);
    });

    it('another workspace can neither dismiss this book\'s explanation nor read a dismissal of it', async () => {
        const read = await shown(owner, bookId, subjectKey);
        await dismissContinuityExplanation(owner, bookId, read);
        const stranger = workspaceCtx(await createAccount({ workspaceName: 'Stranger' }));
        await expect(dismissContinuityExplanation(stranger, bookId, read)).rejects.toMatchObject({ status: 404 });
        await expect(clearContinuityExplanationDismissals(stranger, bookId)).rejects.toMatchObject({ status: 404 });
        const seen = await runInWorkspaceContext(stranger, async (db) => (await db.$queryRaw<Array<{ n: number }>>`SELECT count(*)::int AS n FROM "ContinuityExplanationDismissal"`)[0].n);
        expect(seen).toBe(0);
        expect(await dismissalRows(bookId)).toHaveLength(1);
    });

    it('a collaborator granted another book cannot dismiss, clear, read or write this book\'s dismissals; the owner reads them (control)', async () => {
        const otherBook = (await createBook(owner, { title: 'Elsewhere' })).id;
        const email = uniqueEmail('dismiss');
        const account = await createAccount({ email });
        const { link } = await createInvite(owner, { email, kind: 'CO_AUTHOR', bookIds: [otherBook] }, { send: async () => ({ delivered: true }) });
        await redeemInvite({ requestId: randomUUID(), userId: account.userId }, link.split('#t=')[1]);
        const m = await prisma.workspaceMembership.findFirstOrThrow({ where: { workspaceId: owner.workspaceId, userId: account.userId }, select: { role: true, collaboratorKind: true, bookGrants: { select: { bookId: true } } } });
        const coAuthor = memberContext({ requestId: randomUUID(), userId: account.userId, workspaceId: owner.workspaceId, workspaceSlug: owner.workspaceSlug }, m);

        await expect(dismissContinuityExplanation(coAuthor, bookId, firstRead)).rejects.toMatchObject({ status: 404 });
        await expect(clearContinuityExplanationDismissals(coAuthor, bookId)).rejects.toMatchObject({ status: 404 });
        const count = (ctx: WorkspaceRequestContext) => runInWorkspaceContext(ctx, async (db) => (await db.$queryRaw<Array<{ n: number }>>`SELECT count(*)::int AS n FROM "ContinuityExplanationDismissal"`)[0].n);
        expect(await count(coAuthor)).toBe(0);
        expect(await count(owner)).toBe(1);
        // The database holds the book scope too: a write naming this book from the collaborator's transaction is refused.
        await expect(
            runInWorkspaceContext(coAuthor, (db) => db.continuityExplanationDismissal.create({ data: { workspaceId: owner.workspaceId, bookId, subjectKey: 'CHARACTER:forged', contentKey: 'a'.repeat(64) } })),
        ).rejects.toThrow();
        expect((await dismissalRows(bookId)).map((r) => r.subjectKey)).toEqual([subjectKey]);
    });
});

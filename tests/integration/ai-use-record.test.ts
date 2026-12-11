/**
 * The per-book AI-use record against a real database (Phase 7.4): its counts drawn from `AiCallLog` and the version
 * sources of the book's own rows (and no other book's or workspace's), the same bytes twice, `books.export` asked
 * (a READER refused, a co-author served for a granted book and a 404 for another), one audit row with counts only.
 */
const session: { userId: string | null } = { userId: null };
jest.mock('@/auth', () => ({
    auth: async () => (session.userId ? { user: { id: session.userId, email: 'x@example.test', name: null }, expires: '' } : null),
}));

import { randomBytes, randomUUID } from 'node:crypto';
import { NextRequest } from 'next/server';
import * as aiUseRoute from '@/app/api/w/[workspaceSlug]/books/[bookId]/export/ai-use/route';
import { prisma } from '@/lib/db';
import type { WorkspaceRequestContext } from '@/app-layer/types';
import { memberContext } from '@/app-layer/member-context';
import { createBook } from '@/app-layer/usecases/books';
import { createElement, updateElementFields } from '@/app-layer/usecases/bible-elements';
import { createChapter, createScene } from '@/app-layer/usecases/manuscript';
import { saveSceneText } from '@/app-layer/usecases/manuscript-scenes';
import { createInvite, redeemInvite } from '@/app-layer/usecases/invites';
import { exportAiUseRecord, readAiUseRecord } from '@/app-layer/usecases/ai-use-record';
import { runInWorkspaceContext } from '@/lib/db/rls-middleware';
import { answerAbout, citeAnswers } from '../helpers/continuity';
import { seedMaterials } from '../helpers/materials';
import { addMember, createAccount, createBareUser, uniqueEmail, workspaceCtx } from '../helpers/workspaces';

afterAll(() => prisma.$disconnect());

jest.setTimeout(120_000);

const decode = (b: Uint8Array) => new TextDecoder().decode(b);

async function seedCall(ctx: WorkspaceRequestContext, bookId: string | null, purpose: string, outcome: 'OK' | 'PROVIDER_ERROR', startedAt: Date, web = 0): Promise<void> {
    await runInWorkspaceContext(ctx, (db) =>
        db.aiCallLog.create({
            data: {
                id: randomUUID(),
                workspaceId: ctx.workspaceId,
                bookId,
                purpose,
                promptId: purpose,
                promptVersion: '1',
                tier: 'BALANCED',
                model: 'test-model',
                attempts: 1,
                inputTokens: 10,
                outputTokens: 10,
                cacheReadTokens: 0,
                cacheWriteTokens: 0,
                costMicroUsd: 1,
                costEstimated: false,
                worstCaseMicroUsd: 1,
                durationMs: 1,
                outcome,
                errorCode: outcome === 'OK' ? null : 'PROVIDER_HTTP_ERROR',
                guardRuleIds: [],
                guardReviewRequired: false,
                webSearchRequests: web,
                webFetchRequests: web,
                startedAt,
            },
        }),
    );
}

async function seededBook(ctx: WorkspaceRequestContext) {
    const book = await createBook(ctx, { title: `Record ${randomBytes(3).toString('hex')}` });
    const character = await createElement(ctx, book.id, { kind: 'CHARACTER', name: 'Wren' });
    await updateElementFields(ctx, book.id, character.id, { fields: [{ key: 'want', value: 'To keep the lamp lit' }], baseVersion: character.versionNumber });
    const answerId = await answerAbout(ctx, book.id, character.id);
    await citeAnswers(ctx, book.id, character.id, [answerId]);
    await createElement(ctx, book.id, { kind: 'SETTING', name: 'The quay' });
    const chapter = await createChapter(ctx, book.id, { title: 'One' });
    const scene = await createScene(ctx, book.id, { chapterId: chapter.id, title: 'Dusk' });
    await saveSceneText(ctx, book.id, scene.id, { html: '<p>The ferry crossed at dusk.</p>', baseRevision: 0, checkpoint: true });
    await seedMaterials(ctx, book.id, 'zqxmark');
    await seedCall(ctx, book.id, 'interview.questions', 'OK', new Date('2026-11-01T10:00:00Z'));
    await seedCall(ctx, book.id, 'interview.questions', 'OK', new Date('2026-11-03T10:00:00Z'));
    await seedCall(ctx, book.id, 'research.gather', 'PROVIDER_ERROR', new Date('2026-11-02T10:00:00Z'), 2);
    return { book, character, scene };
}

describe('the AI-use record', () => {
    let owner: WorkspaceRequestContext;
    let bookId: string;
    let title: string;

    beforeAll(async () => {
        owner = workspaceCtx(await createAccount());
        const seeded = await seededBook(owner);
        bookId = seeded.book.id;
        title = seeded.book.title;
        // Noise the record must not count: another book in the workspace, a call with no book, another workspace.
        const other = await createBook(owner, { title: 'Another' });
        await createElement(owner, other.id, { kind: 'CHARACTER', name: 'Elsewhere' });
        await seedCall(owner, other.id, 'interview.questions', 'OK', new Date('2026-10-01T10:00:00Z'));
        await seedCall(owner, null, 'materials.author-bio', 'OK', new Date('2026-10-01T10:00:00Z'));
        const stranger = workspaceCtx(await createAccount());
        await seededBook(stranger);
    });

    it('counts the book’s calls, versions and materials by source, and only the book’s', async () => {
        const d = await readAiUseRecord(owner, bookId);
        const calls = Object.fromEntries(d.calls.map((c) => [`${c.purpose}/${c.outcome}`, c]));
        expect(calls['interview.questions/OK']).toMatchObject({ count: 2, first: new Date('2026-11-01T10:00:00Z'), last: new Date('2026-11-03T10:00:00Z') });
        expect(calls['research.gather/PROVIDER_ERROR']).toMatchObject({ count: 1, webSearches: 2, webFetches: 2 });
        // The material draft's call is recorded by the model layer against the book too.
        expect(d.calls.every((c) => c.purpose !== 'materials.author-bio')).toBe(true);

        const bySource = Object.fromEntries(d.elementVersions.map((v) => [v.source, v.count]));
        expect(bySource).toEqual({ MANUAL: 3, INTERVIEW: 1 });
        expect(d.kinds.find((k) => k.kind === 'CHARACTER')).toMatchObject({ entries: 1, withSource: { MANUAL: 1, INTERVIEW: 1 } });
        expect(d.kinds.find((k) => k.kind === 'SETTING')).toMatchObject({ entries: 1, withSource: { MANUAL: 1 } });
        expect(d.liveScenes).toBe(1);
        expect(d.sceneVersions.map((v) => [v.source, v.count])).toEqual([['EDIT', 1]]);
        expect(d.materials.find((m) => m.kind === 'QUERY_LETTER')).toMatchObject({ drafts: 1, edits: 0, newestOrigin: 'DRAFT' });
        expect(d.materials.filter((m) => m.drafts + m.edits > 0).map((m) => m.kind)).toEqual(['QUERY_LETTER']);
        expect(d.title).toBeNull();
    });

    it('is the same bytes twice, names no text of the book, and writes one audit row of counts', async () => {
        const a = await exportAiUseRecord(owner, bookId);
        const b = await exportAiUseRecord(owner, bookId);
        expect(decode(a.bytes)).toBe(decode(b.bytes));
        expect(a.fileName).toBe(`ai-use-record-${bookId}.md`);
        expect(a.contentType).toBe('text/markdown; charset=utf-8');
        const md = decode(a.bytes);
        expect(md).toContain("Every one of the 1 saved versions of this book's scenes was made by the author");
        for (const text of ['Wren', 'quay', 'ferry', 'keep the lamp', 'zqxmark', 'Dusk', title]) expect(md).not.toContain(text);
        const rows = await prisma.auditLog.findMany({ where: { workspaceId: owner.workspaceId, action: 'AI_USE_RECORD_EXPORTED', entityId: bookId }, take: 5 });
        expect(rows).toHaveLength(2);
        expect(rows[0].detailsJson).toEqual({ calls: expect.any(Number), entryVersions: 4, sceneVersions: 1, titleIncluded: false });
    });

    it('asks books.export: a READER is refused', async () => {
        const reader = await createBareUser();
        await addMember(owner.workspaceId, reader.id, 'READER');
        const ctx = workspaceCtx({ userId: reader.id, workspaceId: owner.workspaceId, workspaceSlug: owner.workspaceSlug }, 'READER');
        await expect(exportAiUseRecord(ctx, bookId)).rejects.toMatchObject({ status: 403 });
    });

    it('serves a co-author for a granted book and answers 404 for another', async () => {
        const other = await createBook(owner, { title: 'Not granted' });
        const email = uniqueEmail('co-author');
        const account = await createAccount({ email });
        const { link } = await createInvite(owner, { email, kind: 'CO_AUTHOR', bookIds: [bookId] }, { send: async () => ({ delivered: true }) });
        await redeemInvite({ requestId: randomUUID(), userId: account.userId }, link.split('#t=')[1]);
        const m = await prisma.workspaceMembership.findFirstOrThrow({
            where: { workspaceId: owner.workspaceId, userId: account.userId },
            select: { role: true, collaboratorKind: true, bookGrants: { select: { bookId: true } } },
        });
        const ctx = memberContext({ requestId: randomUUID(), userId: account.userId, workspaceId: owner.workspaceId, workspaceSlug: owner.workspaceSlug }, m);
        expect(decode((await exportAiUseRecord(ctx, bookId)).bytes)).toBe(decode((await exportAiUseRecord(owner, bookId)).bytes));
        await expect(exportAiUseRecord(ctx, other.id)).rejects.toMatchObject({ status: 404 });
    });

    it('over an empty book says not assessed', async () => {
        const empty = await createBook(owner, { title: 'Empty' });
        const md = decode((await exportAiUseRecord(owner, empty.id)).bytes);
        expect(md).toContain('Not assessed: the book has no saved manuscript versions yet.');
        expect(md).toContain('Not assessed: the bible has no saved versions yet.');
    });
});

describe('the book’s title, only when the author asks (owner decision 2026-12-10)', () => {
    let account: Awaited<ReturnType<typeof createAccount>>;
    let bookId: string;
    let title: string;

    beforeAll(async () => {
        account = await createAccount();
        const seeded = await seededBook(workspaceCtx(account));
        bookId = seeded.book.id;
        title = seeded.book.title;
        session.userId = account.userId;
    });
    afterAll(() => {
        session.userId = null;
    });

    async function download(query: string) {
        const req = new NextRequest(`http://localhost/api/w/${account.workspaceSlug}/books/${bookId}/export/ai-use${query}`, { headers: { 'x-forwarded-for': '198.51.100.41' } });
        const res = await aiUseRoute.GET(req, { params: Promise.resolve({ workspaceSlug: account.workspaceSlug, bookId }) });
        return { status: res.status, text: await res.text() };
    }
    const audits = () =>
        prisma.auditLog.findMany({ where: { workspaceId: account.workspaceId, action: 'AI_USE_RECORD_EXPORTED', entityId: bookId }, orderBy: { createdAt: 'asc' }, take: 5 });

    it('leaves the title out by default and with title=false', async () => {
        for (const query of ['', '?title=false']) {
            const res = await download(query);
            expect(res.status).toBe(200);
            expect(res.text).toContain(`Book: reference ${bookId}  `);
            expect(res.text).not.toContain(title);
        }
        expect((await audits()).map((r) => (r.detailsJson as { titleIncluded: boolean }).titleIncluded)).toEqual([false, false]);
    });

    it('names the title with title=true, and the audit row says only that it was asked', async () => {
        const res = await download('?title=true');
        expect(res.status).toBe(200);
        expect(res.text).toContain(`Book: ${title} (reference ${bookId})  `);
        const rows = await audits();
        expect(rows).toHaveLength(3);
        expect(rows[2].detailsJson).toEqual({ calls: expect.any(Number), entryVersions: expect.any(Number), sceneVersions: 1, titleIncluded: true });
        expect(JSON.stringify(rows.map((r) => r.detailsJson))).not.toContain(title);
    });

    it('refuses any other value of the flag, writing nothing', async () => {
        for (const query of ['?title=1', '?title=TRUE', '?title=yes']) {
            const res = await download(query);
            expect(res.status).toBe(400);
            expect(JSON.parse(res.text)).toMatchObject({ error: { details: { reason: 'INVALID_TITLE_FLAG' } } });
        }
        expect(await audits()).toHaveLength(3);
    });
});

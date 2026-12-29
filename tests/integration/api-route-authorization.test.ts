/**
 * Every non-public API route refuses a caller it should refuse — called, not
 * read (Phase 0.H, brief item 1). The structural twin is
 * tests/guards/api-route-authorization.test.ts; both take the route list and
 * its classes from tests/helpers/api-routes.ts, so a new route is called here
 * the day it lands.
 *
 *   every workspace and account handler, no session      → 401
 *   every workspace handler, a signed-in non-member      → 404 (the answer a
 *                                                           missing workspace gets)
 *   every workspace handler, a member without the key    → 403, with an
 *                                                           AUTHZ_DENIED row
 *
 * The session is the one seam (`auth()`), as in members.test.ts; the database
 * membership check and everything behind it are real.
 */
const session: { userId: string | null } = { userId: null };
jest.mock('@/auth', () => ({
    auth: async () => (session.userId ? { user: { id: session.userId, email: 'x@example.test', name: null }, expires: '' } : null),
}));

import * as path from 'node:path';
import { NextRequest } from 'next/server';
import { prisma } from '@/lib/db';
import { ALL_PERMISSION_KEYS, getPermissionsForRole, hasPermission, permissionsFor, type PermissionKey } from '@/lib/permissions';
import { COLLABORATOR_KINDS, COLLABORATOR_ROLE, type CollaboratorKind } from '@/lib/collaboration/vocabulary';
import { createBook } from '@/app-layer/usecases/books';
import { classifyRoute, exportsOf, permissionKeyOf, readRoute, routeHandlerFiles, urlAndParamsFor } from '../helpers/api-routes';
import { REPO_ROOT } from '../helpers/repo-files';
import { addMember, createAccount, createBareUser, workspaceCtx } from '../helpers/workspaces';
import { seedBible } from '../helpers/bible';
import { seedInterview } from '../helpers/interview';
import { seedReconciledRound } from '../helpers/enrichment';
import { seedResearchRun } from '../helpers/research';
import { seedSourceLibrary } from '../helpers/sources';
import { seedFactLayer } from '../helpers/facts';
import { seedContinuity } from '../helpers/continuity';
import { seedInterrogation } from '../helpers/interrogation';
import { seedDraftAgainstBible, seedDraftMismatch, seedManuscript } from '../helpers/manuscript';
import { seedMaterials } from '../helpers/materials';
import { inLocalLane } from '../helpers/edition';
import { seedEngineRows } from '../helpers/engine-rows';
import { seedCollaboration } from '../helpers/collaboration';

afterAll(() => prisma.$disconnect());

type Handler = (req: NextRequest, ctx: { params: Promise<Record<string, string>> }) => Promise<Response>;

const routes = routeHandlerFiles()
    .map((file) => ({ file, cls: classifyRoute(file) }))
    .filter((r) => r.cls === 'workspace' || r.cls === 'account');

function load(file: string): Record<string, Handler> {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    return require(path.join(REPO_ROOT, file)) as Record<string, Handler>;
}

function call(handler: Handler, method: string, file: string, slug: string): Promise<Response> {
    const { url, params } = urlAndParamsFor(file, (p) => (p === 'workspaceSlug' ? slug : `probe-${p}`));
    const hasBody = !['GET', 'HEAD', 'DELETE', 'OPTIONS'].includes(method);
    const req = new NextRequest(`http://localhost${url}`, {
        method,
        headers: { 'content-type': 'application/json', 'x-forwarded-for': '198.51.100.30' },
        body: hasBody ? '{}' : undefined,
    });
    return handler(req, { params: Promise.resolve(params) });
}

const cases = routes.flatMap(({ file, cls }) =>
    exportsOf(readRoute(file), file).handlers.map((h) => ({ file, cls, method: h.method, key: permissionKeyOf(h.init) })),
);

it('there are routes to call (a list that found none would pass vacuously)', () => {
    expect(cases.length).toBeGreaterThanOrEqual(6);
    expect(cases.some((c) => c.cls === 'workspace')).toBe(true);
    expect(cases.some((c) => c.cls === 'account')).toBe(true);
});

describe('signed out', () => {
    it.each(cases.map((c) => [`${c.method} ${c.file}`, c] as const))('%s → 401', async (_label, c) => {
        session.userId = null;
        const res = await call(load(c.file)[c.method], c.method, c.file, 'any-workspace');
        expect(res.status).toBe(401);
    });
});

describe('workspace routes', () => {
    let owner: Awaited<ReturnType<typeof createAccount>>;
    let stranger: Awaited<ReturnType<typeof createAccount>>;
    let reader: { id: string };

    beforeAll(async () => {
        owner = await createAccount();
        stranger = await createAccount();
        reader = await createBareUser();
        await addMember(owner.workspaceId, reader.id, 'READER');
    });

    const workspaceCases = cases.filter((c) => c.cls === 'workspace');

    it.each(workspaceCases.map((c) => [`${c.method} ${c.file}`, c] as const))('%s → 404 for a signed-in non-member', async (_label, c) => {
        session.userId = stranger.userId;
        expect((await call(load(c.file)[c.method], c.method, c.file, owner.workspaceSlug)).status).toBe(404);
        expect((await call(load(c.file)[c.method], c.method, c.file, 'no-such-workspace-slug')).status).toBe(404);
    });

    const readerRefused = workspaceCases.filter(
        (c) => (ALL_PERMISSION_KEYS as readonly string[]).includes(c.key ?? '') && !hasPermission(getPermissionsForRole('READER'), c.key as PermissionKey),
    );

    it('some handler needs a key a READER lacks (else the next case checks nothing)', () => {
        expect(readerRefused.length).toBeGreaterThan(0);
    });

    it.each(readerRefused.map((c) => [`${c.method} ${c.file}`, c] as const))('%s → 403 and AUTHZ_DENIED for a READER', async (_label, c) => {
        session.userId = reader.id;
        const denied = () => prisma.auditLog.count({ where: { workspaceId: owner.workspaceId, action: 'AUTHZ_DENIED', actorUserId: reader.id } });
        const before = await denied();
        expect((await call(load(c.file)[c.method], c.method, c.file, owner.workspaceSlug)).status).toBe(403);
        expect(await denied()).toBe(before + 1);
    });
});

/**
 * Phase 7.3 (D46): collaborators. Each kind holds a membership granted ONE book. Every handler whose URL names a
 * book answers 404 for another book of the same workspace (the scope is checked before the handler runs, as a
 * missing book is), and every handler whose key the kind lacks answers 403 with an AUTHZ_DENIED row for its own book.
 */
describe('collaborator routes', () => {
    let owner: Awaited<ReturnType<typeof createAccount>>;
    let granted: string;
    let other: string;
    const people = new Map<CollaboratorKind, string>();

    beforeAll(async () => {
        owner = await createAccount();
        const ownerCtx = workspaceCtx(owner);
        granted = (await createBook(ownerCtx, { title: 'Granted' })).id;
        other = (await createBook(ownerCtx, { title: 'Not granted' })).id;
        for (const kind of COLLABORATOR_KINDS) {
            const user = await createBareUser();
            const m = await prisma.workspaceMembership.create({ data: { workspaceId: owner.workspaceId, userId: user.id, role: COLLABORATOR_ROLE[kind], collaboratorKind: kind }, select: { id: true } });
            await prisma.membershipBookGrant.create({ data: { workspaceId: owner.workspaceId, membershipId: m.id, bookId: granted } });
            people.set(kind, user.id);
        }
    });

    function callWith(c: (typeof cases)[number], bookId: string): Promise<Response> {
        const handler = load(c.file)[c.method];
        const { url, params } = urlAndParamsFor(c.file, (p) => (p === 'workspaceSlug' ? owner.workspaceSlug : p === 'bookId' ? bookId : `probe-${p}`));
        const hasBody = !['GET', 'HEAD', 'DELETE', 'OPTIONS'].includes(c.method);
        const req = new NextRequest(`http://localhost${url}`, { method: c.method, headers: { 'content-type': 'application/json', 'x-forwarded-for': '198.51.100.31' }, body: hasBody ? '{}' : undefined });
        return handler(req, { params: Promise.resolve(params) });
    }

    const bookRoutes = cases.filter((c) => c.cls === 'workspace' && c.file.includes('/[bookId]/'));

    it('some handlers name a book (else the next case checks nothing)', () => {
        expect(bookRoutes.length).toBeGreaterThan(50);
    });

    it.each(COLLABORATOR_KINDS.flatMap((kind) => bookRoutes.map((c) => [`${kind} ${c.method} ${c.file}`, kind, c] as const)))('%s → 404 for a book not granted', async (_label, kind, c) => {
        session.userId = people.get(kind)!;
        expect((await callWith(c, other)).status).toBe(404);
    });

    const refusedFor = (kind: CollaboratorKind) =>
        cases.filter((c) => c.cls === 'workspace' && (ALL_PERMISSION_KEYS as readonly string[]).includes(c.key ?? '') && !hasPermission(permissionsFor(COLLABORATOR_ROLE[kind], kind), c.key as PermissionKey));

    it('each kind lacks some key (else the next case checks nothing)', () => {
        for (const kind of COLLABORATOR_KINDS) expect(refusedFor(kind).length).toBeGreaterThan(0);
    });

    it.each(COLLABORATOR_KINDS.flatMap((kind) => refusedFor(kind).map((c) => [`${kind} ${c.method} ${c.file}`, kind, c] as const)))('%s → 403 and AUTHZ_DENIED', async (_label, kind, c) => {
        const userId = people.get(kind)!;
        session.userId = userId;
        const denied = () => prisma.auditLog.count({ where: { workspaceId: owner.workspaceId, action: 'AUTHZ_DENIED', actorUserId: userId } });
        const before = await denied();
        expect((await callWith(c, granted)).status).toBe(403);
        expect(await denied()).toBe(before + 1);
    });
});

/**
 * The 7.3 review: an id of a book OUTSIDE a collaborator's grant, passed to a route under a book it IS granted (or to
 * a workspace route that takes the id alone), is answered exactly as an id that names nothing: the same status and the
 * same refusal reason. The other book holds one real row of every kind a route takes by id (elements, relations,
 * parts, chapters and scenes, comment threads and comments, sources and facts, every kind of proposal, story threads
 * and plant links, share links, interviews, their questions and editor questions, research briefs, runs and
 * findings, stale flags, stress tests, query-letter variants, linked engine folders, runs and their calls), seeded through the product's own usecases.
 */
describe('collaborator routes, given an id of a book not granted', () => {
    let owner: Awaited<ReturnType<typeof createAccount>>;
    let granted: string;
    const people = new Map<CollaboratorKind, string>();
    const ids = new Map<string, string>();

    beforeAll(async () => {
        owner = await createAccount();
        const ctx = workspaceCtx(owner);
        granted = (await createBook(ctx, { title: 'Granted' })).id;
        const bible = await seedBible(ctx, 'scope-other');
        const other = bible.bookId;
        const interview = await seedInterview(ctx, other, bible.characterId, 'scope-other');
        await seedReconciledRound(ctx, other, bible.characterId);
        await seedResearchRun(ctx, other, bible.characterId);
        await seedSourceLibrary(ctx, other, 'scope-other');
        await seedFactLayer(ctx, other, 'scope-other');
        await seedContinuity(ctx, other, 'scope-other');
        await seedInterrogation(ctx, other, interview.sessionId, 'scope-other');
        const manuscript = await seedManuscript(ctx, other, 'scope-other');
        await seedDraftAgainstBible(ctx, other, manuscript.sceneId, 'scope-other');
        await seedDraftMismatch(ctx, other, manuscript.chapterId);
        const materials = await seedMaterials(ctx, other, 'scope-other');
        await seedCollaboration(ctx, { bookId: other, elementId: bible.characterId, sessionId: interview.sessionId }, 'scope-other');
        const engine = await seedEngineRows(ctx, other, 'scope-other');
        ids.set('agentRun', engine.runId);
        ids.set('toolCall', engine.callId);
        ids.set('projectLink', engine.projectLinkId);
        ids.set('asset', engine.assetId);
        ids.set('assetVersion', engine.versionId);
        for (const kind of COLLABORATOR_KINDS) {
            const user = await createBareUser();
            const m = await prisma.workspaceMembership.create({ data: { workspaceId: owner.workspaceId, userId: user.id, role: COLLABORATOR_ROLE[kind], collaboratorKind: kind }, select: { id: true } });
            await prisma.membershipBookGrant.create({ data: { workspaceId: owner.workspaceId, membershipId: m.id, bookId: granted } });
            people.set(kind, user.id);
        }
        const one = async (name: string, find: Promise<{ id: string } | null>) => {
            const row = await find;
            if (!row) throw new Error(`the scope fixture holds no ${name}`);
            ids.set(name, row.id);
        };
        const book = { bookId: other };
        await one('element', prisma.bibleElement.findFirst({ where: book, select: { id: true } }));
        await one('relation', prisma.bibleRelation.findFirst({ where: book, select: { id: true } }));
        ids.set('part', manuscript.partId);
        ids.set('chapter', manuscript.chapterId);
        ids.set('scene', manuscript.sceneId);
        await one('commentThread', prisma.commentThread.findFirst({ where: book, select: { id: true } }));
        await one('comment', prisma.comment.findFirst({ where: book, select: { id: true } }));
        await one('source', prisma.source.findFirst({ where: { library: { bookId: other } }, select: { id: true } }));
        await one('fact', prisma.storyFact.findFirst({ where: { source: { library: { bookId: other } } }, select: { id: true } }));
        await one('enrichmentProposal', prisma.enrichmentProposal.findFirst({ where: book, select: { id: true } }));
        await one('factProposal', prisma.storyFactProposal.findFirst({ where: { bookId: other, basis: { not: 'DRAFT' } }, select: { id: true } }));
        await one('draftMismatch', prisma.storyFactProposal.findFirst({ where: { bookId: other, basis: 'DRAFT' }, select: { id: true } }));
        await one('threadProposal', prisma.storyThreadProposal.findFirst({ where: book, select: { id: true } }));
        await one('researchProposal', prisma.researchProposal.findFirst({ where: book, select: { id: true } }));
        await one('researchBrief', prisma.researchBrief.findFirst({ where: book, select: { id: true } }));
        await one('researchRun', prisma.researchRun.findFirst({ where: book, select: { id: true } }));
        await one('researchFinding', prisma.researchFinding.findFirst({ where: book, select: { id: true } }));
        await one('storyThread', prisma.storyThread.findFirst({ where: book, select: { id: true } }));
        await one('threadSceneLink', prisma.storyThreadSceneLink.findFirst({ where: book, select: { id: true } }));
        await one('shareLink', prisma.shareLink.findFirst({ where: book, select: { id: true } }));
        await one('editorQuestion', prisma.editorQuestion.findFirst({ where: book, select: { id: true } }));
        await one('question', prisma.question.findFirst({ where: { sessionId: interview.sessionId }, select: { id: true } }));
        await one('staleFlag', prisma.staleFlag.findFirst({ where: book, select: { id: true } }));
        await one('stressTest', prisma.stressTest.findFirst({ where: book, select: { id: true } }));
        ids.set('session', interview.sessionId);
        ids.set('variant', materials.variantId);
    }, 120_000); // seeds every family of row through the usecases: well past Jest's 5 s default on a slower machine

    /** The real row of the other book a route's parameter names, by the route's path; null for a parameter no row stands for. */
    function realIdFor(file: string, param: string): string | null {
        const by: Record<string, string | undefined> = {
            elementId: 'element',
            relationId: 'relation',
            partId: 'part',
            chapterId: 'chapter',
            sceneId: 'scene',
            commentId: 'comment',
            threadId: file.includes('/comments/') ? 'commentThread' : 'storyThread',
            sourceId: 'source',
            factId: 'fact',
            proposalId: file.includes('/research/')
                ? 'researchProposal'
                : file.includes('/draft-mismatches/')
                  ? 'draftMismatch'
                  : file.includes('/fact-proposals/')
                    ? 'factProposal'
                    : file.includes('/thread-proposals/')
                      ? 'threadProposal'
                      : 'enrichmentProposal',
            linkId: file.includes('/share-links/') ? 'shareLink' : 'threadSceneLink',
            sessionId: 'session',
            questionId: file.includes('/editor-questions/') ? 'editorQuestion' : 'question',
            briefId: 'researchBrief',
            runId: file.includes('/engine/') ? 'agentRun' : 'researchRun',
            callId: 'toolCall',
            projectLinkId: 'projectLink',
            assetId: 'asset',
            versionId: 'assetVersion',
            findingId: 'researchFinding',
            flagId: 'staleFlag',
            stressTestId: 'stressTest',
            variantId: 'variant',
        };
        const name = by[param];
        return name ? (ids.get(name) ?? null) : null;
    }

    const idRoutes = cases.filter((c) => c.cls === 'workspace' && /\[(?!workspaceSlug|bookId)[a-zA-Z]+Id\]/.test(c.file));

    async function answer(c: (typeof cases)[number], real: boolean): Promise<{ status: number; reason: unknown }> {
        const handler = load(c.file)[c.method];
        const { url, params } = urlAndParamsFor(c.file, (p) => {
            if (p === 'workspaceSlug') return owner.workspaceSlug;
            if (p === 'bookId') return granted;
            if (p === 'versionNumber' || p === 'roundNumber' || p === 'version') return '1';
            const id = realIdFor(c.file, p);
            return real && id ? id : id ? `cl${'0'.repeat(23)}` : `probe-${p}`;
        });
        const hasBody = !['GET', 'HEAD', 'DELETE', 'OPTIONS'].includes(c.method);
        const req = new NextRequest(`http://localhost${url}`, { method: c.method, headers: { 'content-type': 'application/json', 'x-forwarded-for': '198.51.100.32' }, body: hasBody ? '{}' : undefined });
        const ask = async () => handler(req, { params: Promise.resolve(params) });
        // The engine routes, the tools' and the assets' are the desktop application's: anywhere else every id is a 404 whatever it names.
        const res = await (/\/(engine|tools|assets)\//.test(c.file) ? inLocalLane(ask) : ask());
        const body = (res.headers.get('content-type') ?? '').includes('application/json') ? ((await res.json()) as { details?: { reason?: unknown } }) : null;
        if (res.body && !body) await res.body.cancel();
        return { status: res.status, reason: body?.details?.reason ?? null };
    }

    it('routes take ids, and the fixture names a row for each of the review\'s families', () => {
        expect(idRoutes.length).toBeGreaterThan(60);
        for (const family of ['comments/threads', 'comments/messages', 'sources/[sourceId]', 'facts/[factId]', 'relations/[relationId]', 'proposals/[proposalId]', 'manuscript/scenes/[sceneId]', 'share-links/[linkId]', 'editor-questions/[questionId]']) {
            expect([family, idRoutes.some((c) => c.file.includes(family))]).toEqual([family, true]);
        }
    });

    it.each(COLLABORATOR_KINDS.flatMap((kind) => idRoutes.map((c) => [`${kind} ${c.method} ${c.file}`, kind, c] as const)))('%s: the other book\'s id is answered as an unknown id', async (_label, kind, c) => {
        session.userId = people.get(kind)!;
        const unknown = await answer(c, false);
        const real = await answer(c, true);
        expect(real).toEqual(unknown);
    });

    it('a co-author is answered 404 for the other book\'s rows across the families (the comparison above is not all 400s)', async () => {
        session.userId = people.get('CO_AUTHOR')!;
        const notFound: string[] = [];
        for (const c of idRoutes.filter((x) => x.method === 'GET' || x.method === 'DELETE')) {
            if ((await answer(c, true)).status === 404) notFound.push(`${c.method} ${c.file}`);
        }
        // (Share links are not here: no collaborator holds `books.share`, so each is the generic 403 for either id.)
        for (const family of ['comments/messages', 'sources/[sourceId]', 'relations/[relationId]', 'manuscript/scenes/[sceneId]', 'editor-questions/[questionId]', 'elements/[elementId]']) {
            expect([family, notFound.some((f) => f.includes(family))]).toEqual([family, true]);
        }
    });
});

/**
 * SUBMISSION AND LAUNCH MATERIALS END TO END (Phase 6.3, D40), against a real PostgreSQL. Every model call goes
 * to the fake Messages API (`tests/helpers/fake-anthropic.ts`); nothing reaches a network.
 *
 *   the interview, then a draft: its "at most" shown first and confirmed (less is 409 ESTIMATE_CHANGED), one
 *   call, author text only in fenced data, every kept sentence citing its answers, facts or book fields, every
 *   ungrounded sentence refused and counted, one AiCallLog row, an audit row of ids and counts
 *   rule 5: a book's logline answers its question; the draft cites the book field, never the answer
 *   the refusals, each writing nothing: NOT_READY, no key, D11 (MATERIAL_NOT_EVALUATED naming the material),
 *   the kill switch, the ceiling, CALL_OVER_BUDGET, NOTHING_GROUNDED
 *   edits: an edited sentence is the author's own and drops its citation, the others keep theirs; a stale base
 *   is 409; versions are append-only (a trigger, for every role)
 *   query letter variants, encrypted; the author bio reused by every book; who may do what; the export and
 *   the purge; D3: nothing here writes a book's fields, a bible entry or a scene
 */
import { prisma } from '@/lib/db';
import { runInWorkspaceContext, runWithoutRls } from '@/lib/db/rls-middleware';
import { createBook } from '@/app-layer/usecases/books';
import { patchBook } from '../helpers/books';
import { createElement } from '@/app-layer/usecases/bible-elements';
import {
    createQueryVariant,
    deleteQueryVariant,
    draftAuthorBio,
    draftMaterial,
    editAuthorBio,
    editMaterial,
    getAuthorBio,
    getMaterialsPage,
    getMaterialVersion,
    listMaterialVersions,
    saveAuthorBioAnswers,
    saveMaterialAnswers,
    updateQueryVariant,
    type MaterialCard,
    type MaterialsDeps,
} from '@/app-layer/usecases/materials';
import { startWorkspaceExport } from '@/app-layer/usecases/workspace-export';
import { purgeDeletedWorkspaces, requestWorkspaceDeletion } from '@/app-layer/usecases/workspace-deletion';
import { ROOT_FILES } from '@/lib/export/archive-layout';
import { AppError } from '@/lib/errors/types';
import type { MaterialKind } from '@/lib/materials/vocabulary';
import { fakeAnthropic, setFakeApiKey } from '../helpers/fake-anthropic';
import { materialDeps, materialModel } from '../helpers/materials';
import { ageExtractor, extractPending } from '../helpers/facts';
import { readAe2Zip } from '../helpers/ae2-zip';
import { addMember, createAccount, createBareUser, workspaceCtx } from '../helpers/workspaces';

afterAll(() => prisma.$disconnect());

type Ctx = ReturnType<typeof workspaceCtx>;
const MARKER = 'ZQX-materials-marker';

async function refusal(p: Promise<unknown>): Promise<{ status: number; reason: unknown; details: Record<string, unknown> }> {
    try {
        await p;
    } catch (err) {
        if (err instanceof AppError) return { status: err.status, reason: (err.details as { reason?: unknown } | undefined)?.reason, details: (err.details ?? {}) as Record<string, unknown> };
        throw err;
    }
    throw new Error('expected a refusal');
}

async function withEnv<T>(name: string, value: string, fn: () => Promise<T>): Promise<T> {
    const before = process.env[name];
    process.env[name] = value;
    try {
        return await fn();
    } finally {
        if (before === undefined) delete process.env[name];
        else process.env[name] = before;
    }
}

const model = materialModel;
const deps = materialDeps;

const cardOf = (page: { materials: MaterialCard[] }, kind: MaterialKind) => page.materials.find((m) => m.kind === kind)!;

/** Draft at the figure the page shows (the author's confirmation of the "at most"). */
async function draft(ctx: Ctx, bookId: string, kind: MaterialKind, d: MaterialsDeps): Promise<MaterialCard> {
    const card = cardOf(await getMaterialsPage(ctx, bookId, d), kind);
    if (!card.draft.available) throw new Error(`not available: ${card.draft.reason}`);
    return draftMaterial(ctx, bookId, kind, { confirmWorstCaseMicroUsd: card.draft.worstMicroUsd }, d);
}

async function counts(workspaceId: string) {
    return runWithoutRls({ reason: 'test' }, async (db) => ({
        answers: await db.materialAnswer.count({ where: { workspaceId } }),
        versions: await db.materialVersion.count({ where: { workspaceId } }),
        variants: await db.queryLetterVariant.count({ where: { workspaceId } }),
        bioAnswers: await db.authorBioAnswer.count({ where: { workspaceId } }),
        bioVersions: await db.authorBioVersion.count({ where: { workspaceId } }),
    }));
}

async function bookWithFact(ctx: Ctx, title = 'The Weir') {
    const bookId = (await createBook(ctx, { title })).id;
    await createElement(ctx, bookId, { kind: 'CHARACTER', name: 'Wren', summary: 'Wren is 12 years old. Wren keeps the lock at Harrow Weir.' });
    await extractPending(ctx, bookId, ageExtractor('Wren'));
    return bookId;
}

describe('a material, from interview to draft', () => {
    it('shows its "at most", refuses less, then drafts once: every kept sentence cited, the ungrounded refused, nothing in a prompt but data', async () => {
        const ctx = workspaceCtx(await createAccount());
        const bookId = await bookWithFact(ctx);
        const undo = setFakeApiKey();
        try {
            const api = model(() => [{ text: 'This book won the Booker Prize.', cites: ['A1'], newParagraph: false }]);
            const d = deps(api);
            let page = await getMaterialsPage(ctx, bookId, d);
            expect(cardOf(page, 'LOGLINE')).toMatchObject({ ready: false, latest: null, versionCount: 0, draft: { available: false, reason: 'NOT_READY', missing: ['core'] } });

            await saveMaterialAnswers(ctx, bookId, 'LOGLINE', { answers: [{ key: 'core', text: `Wren Holt must keep her village above water for one winter. ${MARKER}` }, { key: 'stakes', text: 'If she fails, the village goes under.' }] });
            page = await getMaterialsPage(ctx, bookId, d);
            const card = cardOf(page, 'LOGLINE');
            expect(card.ready).toBe(true);
            if (!card.draft.available) throw new Error('draft unavailable');
            const worst = card.draft.worstMicroUsd;
            expect(worst).toBeGreaterThan(0);

            // No confirmation, or less than the "at most": refused with the figure, nothing sent, nothing written.
            expect(await refusal(draftMaterial(ctx, bookId, 'LOGLINE', {}, d))).toMatchObject({ status: 409, reason: 'ESTIMATE_CHANGED', details: { worstCaseMicroUsd: worst } });
            expect(await refusal(draftMaterial(ctx, bookId, 'LOGLINE', { confirmWorstCaseMicroUsd: worst - 1 }, d))).toMatchObject({ status: 409, reason: 'ESTIMATE_CHANGED' });
            expect(api.requests).toHaveLength(0);
            expect((await counts(ctx.workspaceId)).versions).toBe(0);

            const drafted = await draftMaterial(ctx, bookId, 'LOGLINE', { confirmWorstCaseMicroUsd: worst }, d);
            expect(api.requests).toHaveLength(1);
            // Author text only in the fenced data blocks.
            expect(JSON.stringify(api.requests[0].system)).not.toContain(MARKER);
            expect(JSON.stringify(api.requests[0].messages)).toContain(MARKER);
            const latest = drafted.latest!;
            expect(latest).toMatchObject({ versionNumber: 1, origin: 'DRAFT', refusals: { NOT_GROUNDED: 1 } });
            expect(latest.items.map((i) => i.text)).toEqual(['Wren Holt must keep her village above water for one winter.', 'If she fails, the village goes under.']);
            for (const item of latest.items) {
                expect(item.author).toBe(false);
                expect(item.sources).toHaveLength(1);
                const cited = latest.citations[`${item.sources[0].type}:${item.sources[0].id}`];
                expect(cited).toMatchObject({ type: 'ANSWER', current: true });
            }
            expect(JSON.stringify(latest)).not.toContain('Booker');

            // One call record (numbers, no text) and one audit row of ids and counts.
            const calls = await prisma.aiCallLog.findMany({ where: { workspaceId: ctx.workspaceId, purpose: 'materials.logline' } });
            expect(calls).toHaveLength(1);
            expect(JSON.stringify(calls, (_k, v: unknown) => (typeof v === 'bigint' ? v.toString() : v))).not.toContain(MARKER);
            const audit = await prisma.auditLog.findMany({ where: { workspaceId: ctx.workspaceId, action: 'MATERIAL_DRAFTED' } });
            expect(audit).toHaveLength(1);
            expect(audit[0].detailsJson).toMatchObject({ bookId, kind: 'LOGLINE', versionNumber: 1, kept: 2, refused: 1 });
            expect(JSON.stringify(audit)).not.toMatch(/Wren|village|ZQX/);

            // Encrypted at rest: the stored answer and version are envelopes.
            const raw = await runWithoutRls({ reason: 'test' }, (db) => db.$queryRaw<Array<{ text: string }>>`SELECT "text" FROM "MaterialAnswer" WHERE "workspaceId" = ${ctx.workspaceId}`);
            for (const r of raw) expect(r.text.startsWith('v2:')).toBe(true);
            const rawV = await runWithoutRls({ reason: 'test' }, (db) => db.$queryRaw<Array<{ content: string }>>`SELECT "content" FROM "MaterialVersion" WHERE "workspaceId" = ${ctx.workspaceId}`);
            expect(rawV[0].content.startsWith('v2:')).toBe(true);
        } finally {
            undo();
        }
    });

    it('a synopsis on the deep tier, citing a bible fact by id', async () => {
        const ctx = workspaceCtx(await createAccount());
        const bookId = await bookWithFact(ctx);
        const undo = setFakeApiKey();
        try {
            const api = model((body) => {
                const tag = /(F[0-9]{1,3}) Wren keeps the lock at Harrow Weir\./.exec(JSON.stringify(body.messages))?.[1];
                return tag ? [{ text: 'Wren keeps the lock at Harrow Weir.', cites: [tag], newParagraph: true }] : [];
            });
            const d = deps(api);
            await saveMaterialAnswers(ctx, bookId, 'SYNOPSIS', {
                answers: [
                    { key: 'opening', text: 'Wren wakes to find the weir cracked.' },
                    { key: 'middle', text: 'She rallies the village to shore up the bank.' },
                    { key: 'climax', text: 'The bank fails on the longest night.' },
                    { key: 'ending', text: 'The village survives without her house.' },
                ],
            });
            const card = await draft(ctx, bookId, 'SYNOPSIS', d);
            const factItem = card.latest!.items.find((i) => i.sources.some((s) => s.type === 'FACT'))!;
            expect(factItem.text).toBe('Wren keeps the lock at Harrow Weir.');
            expect(card.latest!.citations[`FACT:${factItem.sources[0].id}`]).toMatchObject({ type: 'FACT', live: true, text: 'Wren keeps the lock at Harrow Weir.' });
            const call = await prisma.aiCallLog.findFirstOrThrow({ where: { workspaceId: ctx.workspaceId, purpose: 'materials.synopsis' } });
            expect(call.tier).toBe('DEEP');
        } finally {
            undo();
        }
    });

    it('rule 5: a book that holds a logline answers its question; the draft cites the book, and the book is never written (D3)', async () => {
        const ctx = workspaceCtx(await createAccount());
        const bookId = (await createBook(ctx, { title: 'The Weir', logline: 'A lock keeper’s daughter keeps a village above water for one winter.' })).id;
        const undo = setFakeApiKey();
        try {
            const api = model(() => [{ text: 'A lock keeper’s daughter keeps a village above water for one winter.', cites: ['B2'], newParagraph: false }]);
            const d = deps(api);
            const before = cardOf(await getMaterialsPage(ctx, bookId, d), 'LOGLINE');
            expect(before.ready).toBe(true);
            expect(before.questions.find((q) => q.key === 'core')).toMatchObject({ answeredByBook: 'logline' });
            // An answer to the question the book answers is kept, but not sent.
            await saveMaterialAnswers(ctx, bookId, 'LOGLINE', { answers: [{ key: 'core', text: `An older answer ${MARKER}.` }] });
            const card = await draft(ctx, bookId, 'LOGLINE', d);
            expect(JSON.stringify(api.requests[0].messages)).not.toContain(MARKER);
            expect(card.latest!.items[0].sources).toEqual([{ type: 'BOOK', id: 'logline' }]);
            const book = await runWithoutRls({ reason: 'test' }, (db) => db.book.findUniqueOrThrow({ where: { id: bookId } }));
            expect(book.updatedAt.getTime()).toBe(book.createdAt.getTime());
            // The logline changes only through the book's own PATCH; the draft is untouched by it.
            await patchBook(ctx, bookId, { logline: 'A new logline.' });
            const after = cardOf(await getMaterialsPage(ctx, bookId, d), 'LOGLINE');
            expect(after.latest!.items[0].text).toBe('A lock keeper’s daughter keeps a village above water for one winter.');
            expect(await runWithoutRls({ reason: 'test' }, (db) => db.bibleEntryVersion.count({ where: { bookId } }))).toBe(0);
        } finally {
            undo();
        }
    });
});

describe('the refusals, each writing nothing', () => {
    let ctx: Ctx;
    let bookId: string;
    beforeAll(async () => {
        ctx = workspaceCtx(await createAccount());
        bookId = (await createBook(ctx, { title: 'The Weir' })).id;
        await saveMaterialAnswers(ctx, bookId, 'BLURB', { answers: [{ key: 'hook', text: 'The water is rising.' }, { key: 'tension', text: 'Wren has one winter to save her village.' }] });
    });

    it('names what is missing, the missing key, the unevaluated material, the kill switch and the ceiling — before any call', async () => {
        const api = model();
        expect(await refusal(draftMaterial(ctx, bookId, 'LOGLINE', { confirmWorstCaseMicroUsd: 10_000_000 }, deps(api)))).toMatchObject({ status: 409, reason: 'NOT_READY', details: { missing: ['core'] } });
        // No key configured.
        expect(await refusal(draftMaterial(ctx, bookId, 'BLURB', { confirmWorstCaseMicroUsd: 10_000_000 }, deps(api)))).toMatchObject({ status: 503, reason: 'CREDENTIAL_NOT_CONFIGURED' });
        const undo = setFakeApiKey();
        try {
            const refused = await refusal(draftMaterial(ctx, bookId, 'BLURB', { confirmWorstCaseMicroUsd: 10_000_000 }, deps(api, { gate: () => ({ mounted: false, reason: 'STRUCTURAL_RECORD_REFUSED', detail: 'x' }) })));
            expect(refused).toMatchObject({ status: 503, reason: 'MATERIAL_NOT_EVALUATED', details: { material: 'BLURB' } });
            expect(cardOf(await getMaterialsPage(ctx, bookId, deps(api, { gate: () => ({ mounted: false, reason: 'NO_PASSING_RECORD', detail: 'x' }) })), 'BLURB').draft).toEqual({ available: false, reason: 'NOT_EVALUATED' });
            expect(await withEnv('AI_DISABLED', '1', () => refusal(draftMaterial(ctx, bookId, 'BLURB', { confirmWorstCaseMicroUsd: 10_000_000 }, deps(api))))).toMatchObject({ status: 503, reason: 'AI_DISABLED' });
            expect(await withEnv('AI_MONTHLY_CEILING_USD_DEFAULT', '0.0001', () => refusal(draftMaterial(ctx, bookId, 'BLURB', { confirmWorstCaseMicroUsd: 10_000_000 }, deps(api))))).toMatchObject({ status: 409, reason: 'WORKSPACE_CEILING' });
            expect(await refusal(draftMaterial(ctx, bookId, 'BLURB', { confirmWorstCaseMicroUsd: 10_000_000 }, deps(api, { worstCase: () => 10_000_000 })))).toMatchObject({ status: 409, reason: 'CALL_OVER_BUDGET' });
            expect(api.requests).toHaveLength(0);
        } finally {
            undo();
        }
        expect((await counts(ctx.workspaceId)).versions).toBe(0);
    });

    it('a draft with no grounded sentence is NOTHING_GROUNDED (rule 2: refused, never softened), and its call is still recorded', async () => {
        const undo = setFakeApiKey();
        try {
            const api = fakeAnthropic([{ kind: 'text', text: JSON.stringify({ items: [{ text: 'A sweeping saga of love and war.', cites: ['A1'], newParagraph: false }] }) }]);
            expect(await refusal(draftMaterial(ctx, bookId, 'BLURB', { confirmWorstCaseMicroUsd: 10_000_000 }, deps(api)))).toMatchObject({ status: 409, reason: 'NOTHING_GROUNDED', details: { refusals: { NOT_GROUNDED: 1 } } });
            expect(await prisma.aiCallLog.count({ where: { workspaceId: ctx.workspaceId, purpose: 'materials.blurb' } })).toBe(1);
        } finally {
            undo();
        }
        expect((await counts(ctx.workspaceId)).versions).toBe(0);
    });

    it('7.H-a: a draft the model DECLINES is 409 MODEL_REFUSED, worded plainly, with nothing written', async () => {
        const undo = setFakeApiKey();
        try {
            const api = fakeAnthropic([{ kind: 'text', text: '', stopReason: 'refusal' }]);
            expect(await refusal(draftMaterial(ctx, bookId, 'BLURB', { confirmWorstCaseMicroUsd: 10_000_000 }, deps(api)))).toMatchObject({ status: 409, reason: 'MODEL_REFUSED' });
            expect(await prisma.aiCallLog.findFirstOrThrow({ where: { workspaceId: ctx.workspaceId, purpose: 'materials.blurb' }, orderBy: { createdAt: 'desc' } })).toMatchObject({ errorCode: 'MODEL_REFUSED' });
        } finally {
            undo();
        }
        expect((await counts(ctx.workspaceId)).versions).toBe(0);
    });

    it('a kind that is not a book material, and a slug that names nothing, are 404', async () => {
        expect(await refusal(saveMaterialAnswers(ctx, bookId, 'AUTHOR_BIO', { answers: [{ key: 'credentials', text: 'x' }] }))).toMatchObject({ status: 404 });
        expect(await refusal(listMaterialVersions(ctx, bookId, 'logline', {}))).toMatchObject({ status: 404 });
        expect(await refusal(saveMaterialAnswers(ctx, bookId, 'BLURB', { answers: [{ key: 'nope', text: 'x' }] }))).toMatchObject({ status: 400, reason: 'QUESTION_UNKNOWN' });
    });
});

describe('edits and versions', () => {
    it('an edited sentence becomes the author’s own and drops its citation; the others keep theirs; versions are append-only', async () => {
        const ctx = workspaceCtx(await createAccount());
        const bookId = (await createBook(ctx, { title: 'The Weir' })).id;
        const undo = setFakeApiKey();
        try {
            await saveMaterialAnswers(ctx, bookId, 'BLURB', { answers: [{ key: 'hook', text: 'The water is rising.' }, { key: 'tension', text: 'Wren has one winter to save her village.' }] });
            const v1 = (await draft(ctx, bookId, 'BLURB', deps(model()))).latest!;
            const [s1, s2] = v1.items;

            // A stale base is refused, writing nothing.
            expect(await refusal(editMaterial(ctx, bookId, 'BLURB', { baseVersion: 0, items: [{ id: s1.id, text: 'x' }] }))).toMatchObject({ status: 409, reason: 'VERSION_CONFLICT', details: { currentVersion: 1 } });
            // An edit that changes nothing writes nothing.
            expect((await editMaterial(ctx, bookId, 'BLURB', { baseVersion: 1, items: v1.items.map((i) => ({ id: i.id, text: i.text, para: i.para })) })).versionCount).toBe(1);

            const v2 = (await editMaterial(ctx, bookId, 'BLURB', { baseVersion: 1, items: [{ id: s1.id, text: 'The water is rising fast.' }, { id: s2.id, text: s2.text }, { text: 'Nobody else will stay.', para: true }] })).latest!;
            expect(v2).toMatchObject({ versionNumber: 2, origin: 'EDIT', baseVersion: 1 });
            expect(v2.items[0]).toMatchObject({ id: s1.id, author: true, sources: [] });
            expect(v2.items[1]).toEqual({ ...s2 });
            expect(v2.items[2]).toMatchObject({ id: 's3', author: true, sources: [], para: true });

            // Version 1 still reads as drafted.
            expect((await getMaterialVersion(ctx, bookId, 'BLURB', 1)).items).toEqual(v1.items);
            expect((await listMaterialVersions(ctx, bookId, 'BLURB', {})).versions.map((v) => [v.versionNumber, v.origin])).toEqual([
                [2, 'EDIT'],
                [1, 'DRAFT'],
            ]);
            // Append-only for every role, the superuser included.
            await expect(runWithoutRls({ reason: 'test' }, (db) => db.$executeRaw`UPDATE "MaterialVersion" SET "versionNumber" = 9 WHERE "workspaceId" = ${ctx.workspaceId}`)).rejects.toThrow(/MATERIAL_APPEND_ONLY/);
            await expect(runWithoutRls({ reason: 'test' }, (db) => db.$executeRaw`DELETE FROM "MaterialAnswer" WHERE "workspaceId" = ${ctx.workspaceId}`)).rejects.toThrow(/MATERIAL_APPEND_ONLY/);
            // A re-answer is the next revision, never an overwrite.
            await saveMaterialAnswers(ctx, bookId, 'BLURB', { answers: [{ key: 'hook', text: 'The water keeps rising.' }] });
            expect(await runWithoutRls({ reason: 'test' }, (db) => db.materialAnswer.count({ where: { bookId, questionKey: 'hook' } }))).toBe(2);
            // The old answer is still cited by version 1, shown as no longer current.
            const page = await getMaterialsPage(ctx, bookId, deps(model()));
            const cited = Object.values(cardOf(page, 'BLURB').latest!.citations);
            expect(cited.some((c) => c.type === 'ANSWER')).toBe(true);
            const v1Again = await getMaterialVersion(ctx, bookId, 'BLURB', 1);
            expect(Object.values(v1Again.citations).find((c) => c.type === 'ANSWER' && c.text === 'The water is rising.')).toMatchObject({ current: false });
        } finally {
            undo();
        }
    });
});

describe('query letter variants', () => {
    it('need a query letter; are encrypted; edit at the version seen; rebase; delete', async () => {
        const ctx = workspaceCtx(await createAccount());
        const bookId = (await createBook(ctx, { title: 'The Weir' })).id;
        expect(await refusal(createQueryVariant(ctx, bookId, { agentName: 'Ada Lark', personalLine: 'Hi.' }))).toMatchObject({ status: 409, reason: 'NO_QUERY_LETTER' });
        const undo = setFakeApiKey();
        try {
            await saveMaterialAnswers(ctx, bookId, 'QUERY_LETTER', { answers: [{ key: 'hook', text: 'Wren must choose between her village and her brother.' }, { key: 'stakes', text: 'If she chooses wrong, the village drowns.' }] });
            await draft(ctx, bookId, 'QUERY_LETTER', deps(model()));
            expect(await refusal(createQueryVariant(ctx, bookId, { agentName: '  ', personalLine: 'Hi.' }))).toMatchObject({ status: 400, reason: 'AGENT_NAME_REQUIRED' });
            const v = await createQueryVariant(ctx, bookId, { agentName: `Ada <b>Lark</b> ${MARKER}`, personalLine: 'I heard your talk on rivers.' });
            expect(v).toMatchObject({ agentName: `Ada Lark ${MARKER}`, basedOnVersion: 1, version: 1, outdated: false });
            expect(v.letter.length).toBeGreaterThan(0);
            const raw = await runWithoutRls({ reason: 'test' }, (db) => db.$queryRaw<Array<{ agentName: string; personalLine: string }>>`SELECT "agentName", "personalLine" FROM "QueryLetterVariant" WHERE "id" = ${v.id}`);
            expect(raw[0].agentName.startsWith('v2:') && raw[0].personalLine.startsWith('v2:')).toBe(true);

            // A newer letter: the variant says it is outdated until rebased.
            const page = await getMaterialsPage(ctx, bookId, deps(model()));
            const letter = cardOf(page, 'QUERY_LETTER').latest!;
            await editMaterial(ctx, bookId, 'QUERY_LETTER', { baseVersion: 1, items: [...letter.items.map((i) => ({ id: i.id, text: i.text })), { text: 'It is complete at 90,000 words.' }] });
            expect((await getMaterialsPage(ctx, bookId, deps(model()))).queryVariants[0]).toMatchObject({ outdated: true, basedOnVersion: 1 });
            expect(await refusal(updateQueryVariant(ctx, bookId, v.id, { expectedVersion: 7, agentName: 'Ada Lark', personalLine: 'x' }))).toMatchObject({ status: 409, reason: 'VERSION_CONFLICT' });
            const rebased = await updateQueryVariant(ctx, bookId, v.id, { expectedVersion: 1, agentName: 'Ada Lark', personalLine: 'I heard your talk.', rebase: true });
            expect(rebased).toMatchObject({ basedOnVersion: 2, version: 2, outdated: false });
            await deleteQueryVariant(ctx, bookId, v.id);
            expect((await counts(ctx.workspaceId)).variants).toBe(0);
            expect(JSON.stringify(await prisma.auditLog.findMany({ where: { workspaceId: ctx.workspaceId, action: { startsWith: 'QUERY_VARIANT' } } }))).not.toMatch(/Ada|Lark|ZQX/);
        } finally {
            undo();
        }
    });
});

describe('comparable titles: this book’s bible names are not invented titles (owner decision, 2026-12-04)', () => {
    it('keeps a sentence naming this book’s character and refuses one naming another book’s', async () => {
        const ctx = workspaceCtx(await createAccount());
        const one = (await createBook(ctx, { title: 'The Weir' })).id;
        const two = (await createBook(ctx, { title: 'The Lock' })).id;
        await createElement(ctx, one, { kind: 'CHARACTER', name: 'Wren Holt' });
        await createElement(ctx, two, { kind: 'CHARACTER', name: 'Tamsin Vale' });
        const undo = setFakeApiKey();
        try {
            await saveMaterialAnswers(ctx, one, 'COMPARABLE_TITLES', {
                answers: [
                    { key: 'titles', text: 'The Lantern Fair by Ida Merrow' },
                    { key: 'why', text: 'Both follow one woman holding a community together through hard winters. Its heroines are Wren Holt and Tamsin Vale.' },
                ],
            });
            const api = model(() => [
                { text: 'Like The Lantern Fair, it follows Wren Holt holding a community together.', cites: ['A1', 'A2'], newParagraph: false },
                { text: 'Like The Lantern Fair, it follows Tamsin Vale holding a community together.', cites: ['A1', 'A2'], newParagraph: false },
                { text: 'Like Hard Winters, it follows Wren Holt holding a community together.', cites: ['A1', 'A2'], newParagraph: false },
            ]);
            const drafted = await draft(ctx, one, 'COMPARABLE_TITLES', deps(api));
            const texts = drafted.latest!.items.map((i) => i.text);
            expect(texts).toContain('Like The Lantern Fair, it follows Wren Holt holding a community together.');
            expect(texts.some((t) => t.includes('Tamsin Vale') || t.includes('Hard Winters'))).toBe(false);
            // Only the title rule refuses them: every word of both is grounded in the cited answers.
            expect(drafted.latest!.refusals).toEqual({ INVENTED_TITLE: 2 });
        } finally {
            undo();
        }
    });
});

describe('the author bio: once a workspace, reused by every book', () => {
    it('is written by the OWNER or an EDITOR (owner decision 2026-12-04), read by everyone, and shown on every book', async () => {
        const owner = await createAccount();
        const ctx = workspaceCtx(owner);
        const one = (await createBook(ctx, { title: 'The Weir' })).id;
        const two = (await createBook(ctx, { title: 'The Lock' })).id;
        const editor = await createBareUser();
        await addMember(owner.workspaceId, editor.id, 'EDITOR');
        const editorCtx = workspaceCtx({ ...owner, userId: editor.id }, 'EDITOR');
        const reader = await createBareUser();
        await addMember(owner.workspaceId, reader.id, 'READER');
        const readerCtx = workspaceCtx({ ...owner, userId: reader.id }, 'READER');
        const undo = setFakeApiKey();
        try {
            expect(await refusal(saveAuthorBioAnswers(readerCtx, { answers: [{ key: 'credentials', text: 'x' }] }))).toMatchObject({ status: 403 });
            // An EDITOR (a co-author) answers the interview; the OWNER drafts from it.
            await saveAuthorBioAnswers(editorCtx, { answers: [{ key: 'credentials', text: 'Maren Ilves worked for twenty years as a river engineer.' }] });
            await saveAuthorBioAnswers(ctx, { answers: [{ key: 'location', text: 'She lives in Tartu.' }] });
            const bioPage = await getAuthorBio(ctx, deps(model()));
            if (!bioPage.draft.available) throw new Error('bio draft unavailable');
            expect(await refusal(draftAuthorBio(readerCtx, { confirmWorstCaseMicroUsd: bioPage.draft.worstMicroUsd }, deps(model())))).toMatchObject({ status: 403 });
            const bio = await draftAuthorBio(ctx, { confirmWorstCaseMicroUsd: bioPage.draft.worstMicroUsd }, deps(model()));
            expect(bio.latest!.items.map((i) => i.text)).toEqual(['Maren Ilves worked for twenty years as a river engineer.', 'She lives in Tartu.']);
            expect(bio.canEdit).toBe(true);
            // The editor edits it; the reader reads it and cannot change it.
            expect((await getAuthorBio(editorCtx)).canEdit).toBe(true);
            const edited = await editAuthorBio(editorCtx, { baseVersion: 1, items: [{ id: 's1', text: bio.latest!.items[0].text }, { id: 's2', text: 'She lives and writes in Tartu.' }] });
            expect(edited.latest).toMatchObject({ versionNumber: 2, origin: 'EDIT' });
            expect(edited.latest!.items[1]).toMatchObject({ author: true, sources: [] });
            expect((await getAuthorBio(readerCtx)).canEdit).toBe(false);
            expect(await refusal(editAuthorBio(readerCtx, { baseVersion: 2, items: [{ text: 'x' }] }))).toMatchObject({ status: 403 });
            // Both books show the same bio.
            const p1 = await getMaterialsPage(ctx, one, deps(model()));
            const p2 = await getMaterialsPage(readerCtx, two, deps(model()));
            expect(p1.bio.latest!.items).toEqual(edited.latest!.items);
            expect(p2.bio).toMatchObject({ canEdit: false });
            expect(p2.bio.latest!.items).toEqual(edited.latest!.items);
            expect((await getMaterialsPage(editorCtx, two, deps(model()))).bio).toMatchObject({ canEdit: true });
            const raw = await runWithoutRls({ reason: 'test' }, (db) => db.$queryRaw<Array<{ content: string }>>`SELECT "content" FROM "AuthorBioVersion" WHERE "workspaceId" = ${ctx.workspaceId}`);
            expect(raw[0].content.startsWith('v2:')).toBe(true);
        } finally {
            undo();
        }
    });
});

describe('who may do what', () => {
    it('a READER reads but never answers, drafts or edits (403); a stranger sees no such book (404)', async () => {
        const owner = await createAccount();
        const ctx = workspaceCtx(owner);
        const bookId = (await createBook(ctx, { title: 'The Weir' })).id;
        const reader = await createBareUser();
        await addMember(owner.workspaceId, reader.id, 'READER');
        const readerCtx = workspaceCtx({ ...owner, userId: reader.id }, 'READER');
        const page = await getMaterialsPage(readerCtx, bookId);
        expect(page.canEdit).toBe(false);
        expect(await refusal(saveMaterialAnswers(readerCtx, bookId, 'BLURB', { answers: [{ key: 'hook', text: 'x' }] }))).toMatchObject({ status: 403 });
        expect(await refusal(draftMaterial(readerCtx, bookId, 'BLURB', { confirmWorstCaseMicroUsd: 1 }))).toMatchObject({ status: 403 });
        expect(await refusal(editMaterial(readerCtx, bookId, 'BLURB', { baseVersion: 0, items: [{ text: 'x' }] }))).toMatchObject({ status: 403 });
        expect(await refusal(createQueryVariant(readerCtx, bookId, { agentName: 'a', personalLine: 'b' }))).toMatchObject({ status: 403 });

        const stranger = workspaceCtx(await createAccount());
        expect(await refusal(getMaterialsPage(stranger, bookId))).toMatchObject({ status: 404 });
        expect(await refusal(saveMaterialAnswers(stranger, bookId, 'BLURB', { answers: [{ key: 'hook', text: 'x' }] }))).toMatchObject({ status: 404 });
        // Row-level security: the stranger's workspace context reads none of this workspace's rows.
        await saveMaterialAnswers(ctx, bookId, 'BLURB', { answers: [{ key: 'hook', text: 'The water is rising.' }] });
        expect(await runInWorkspaceContext(stranger, (db) => db.materialAnswer.count())).toBe(0);
    });
});

describe('the author’s data', () => {
    it('the workspace export carries every material row and the bio; the purge removes them all', async () => {
        const owner = await createAccount();
        const ctx = workspaceCtx(owner);
        const bookId = (await createBook(ctx, { title: 'The Weir' })).id;
        const undo = setFakeApiKey();
        try {
            await saveMaterialAnswers(ctx, bookId, 'QUERY_LETTER', { answers: [{ key: 'hook', text: 'Wren must choose between her village and her brother.' }, { key: 'stakes', text: 'If she chooses wrong, the village drowns.' }] });
            await draft(ctx, bookId, 'QUERY_LETTER', deps(model()));
            await createQueryVariant(ctx, bookId, { agentName: 'Ada Lark', personalLine: 'I heard your talk.' });
            await saveAuthorBioAnswers(ctx, { answers: [{ key: 'credentials', text: 'Maren Ilves maps rivers.' }] });
            const bioPage = await getAuthorBio(ctx, deps(model()));
            if (!bioPage.draft.available) throw new Error('bio unavailable');
            await draftAuthorBio(ctx, { confirmWorstCaseMicroUsd: bioPage.draft.worstMicroUsd }, deps(model()));
        } finally {
            undo();
        }
        const before = await counts(ctx.workspaceId);
        expect(Object.values(before).every((n) => n > 0)).toBe(true);

        const passphrase = 'the salt roads at low tide';
        const started = await startWorkspaceExport(ctx, { passphrase });
        const chunks: Buffer[] = [];
        const reader = started.stream.getReader();
        for (;;) {
            const { done, value } = await reader.read();
            if (done) break;
            chunks.push(Buffer.from(value));
        }
        const files = readAe2Zip(Buffer.concat(chunks), passphrase);
        const lines = (path: string) => files.get(path)!.toString('utf8').split('\n').filter((l) => l !== '');
        expect(lines('books/001-the-weir/materials/answers.jsonl')).toHaveLength(before.answers);
        const versions = lines('books/001-the-weir/materials/versions.jsonl').map((l) => JSON.parse(l));
        expect(versions).toHaveLength(before.versions);
        expect(versions[0].content.items[0].text).toBe('Wren must choose between her village and her brother.');
        expect(lines('books/001-the-weir/materials/query-letter-variants.jsonl')[0]).toContain('Ada Lark');
        expect(lines(ROOT_FILES.authorBioAnswers.path)).toHaveLength(before.bioAnswers);
        expect(lines(ROOT_FILES.authorBioVersions.path)[0]).toContain('Maren Ilves maps rivers.');

        const name = (await prisma.workspace.findUniqueOrThrow({ where: { id: ctx.workspaceId } })).name;
        await requestWorkspaceDeletion(ctx, { confirmName: name }, { removeJobs: async () => ({ removed: 0, active: 0, cut: false }) });
        await runWithoutRls({ reason: 'test' }, (db) => db.$executeRaw`UPDATE "Workspace" SET "deletedAt" = (now() AT TIME ZONE 'UTC') - make_interval(days => 31) WHERE "id" = ${ctx.workspaceId}`);
        await purgeDeletedWorkspaces({ removeJobs: async () => ({ removed: 0, active: 0, cut: false }) });
        expect(await counts(ctx.workspaceId)).toEqual({ answers: 0, versions: 0, variants: 0, bioAnswers: 0, bioVersions: 0 });
    });
});

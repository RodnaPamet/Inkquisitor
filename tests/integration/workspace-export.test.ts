/**
 * The full export (Phase 5.H-a, D36), against a real database: ONE AES-256 (WinZip AE-2) archive of everything the
 * workspace holds, read back here with the INDEPENDENT AE-2 reader (`tests/helpers/ae2-zip.ts`, node:crypto alone):
 *
 *   - every file the archive holds is described in its README, and every file the README names is there;
 *   - each book's bible bundle is byte for byte what the bible export writes (and imports back);
 *   - the manuscript is a DOCX a reader opens and Markdown, scenes in order, a deleted scene left out;
 *   - every history and decision is there as JSON Lines, its count in the manifest equal to the database's;
 *   - the passphrase opens it, a wrong one does not; it is judged (400) and never stored or audited;
 *   - only an OWNER may export (`workspace.export`), audited with counts only;
 *   - at most `MAX_EXPORT_STREAMS_GLOBAL` exports run at once in a process (issue #125), the next a 429 before anything
 *     is read or audited.
 */
import mammoth from 'mammoth';
import { prisma } from '@/lib/db';
import { createBook } from '@/app-layer/usecases/books';
import { createElement, updateElementFields } from '@/app-layer/usecases/bible-elements';
import { createChapter, createPart, createScene, deleteChapter, deletePart, deleteScene } from '@/app-layer/usecases/manuscript';
import { checkpointScene, saveSceneText } from '@/app-layer/usecases/manuscript-scenes';
import { exportBibleBundle } from '@/app-layer/usecases/bible-export';
import { importBibleBundle } from '@/app-layer/usecases/bible-import';
import { startWorkspaceExport } from '@/app-layer/usecases/workspace-export';
import { BOOK_FILES, BOOK_TABLE_FILES, ROOT_FILES } from '@/lib/export/archive-layout';
import { rebalancedRanks } from '@/lib/bible/story-order';
import { ForbiddenError, ValidationError } from '@/lib/errors/types';
import { acquireStreamSlot, MAX_EXPORT_STREAMS_GLOBAL, streamCapacitySnapshot, type CapacityLease } from '@/lib/http/stream-capacity';
import { dispatchIngestion, setSeriesOptIn, uploadSource } from '@/app-layer/usecases/source-library';
import { executeSourceIngest } from '@/app-layer/usecases/source-ingest';
import { decideFact, listBookFacts, setFactOverride } from '@/app-layer/usecases/source-facts';
import { runGapHunt } from '@/app-layer/usecases/gap-hunts';
import { defaultFactExtractor } from '@/lib/sources/model-seam';
import { StubEmbeddingProvider } from '@/lib/ai/embeddings/stub-provider';
import { runInWorkspaceContext } from '@/lib/db/rls-middleware';
import { seedEngineRows } from '../helpers/engine-rows';
import { readAe2Zip, readCentralDirectory } from '../helpers/ae2-zip';
import { fakeAnthropic, setFakeApiKey } from '../helpers/fake-anthropic';
import { threadExtractor } from '../helpers/continuity';
import { extractPending } from '../helpers/facts';
import { runStressTest, scriptedTester } from '../helpers/interrogation';
import { CLEAN_SCAN, seedResearchRun } from '../helpers/research';
import { addMember, createAccount, createBareUser, workspaceCtx } from '../helpers/workspaces';

afterAll(() => prisma.$disconnect());

const PASSPHRASE = 'the salt roads at low tide';

async function collect(stream: ReadableStream<Uint8Array>): Promise<Buffer> {
    const chunks: Buffer[] = [];
    const reader = stream.getReader();
    for (;;) {
        const { done, value } = await reader.read();
        if (done) break;
        chunks.push(Buffer.from(value));
    }
    return Buffer.concat(chunks);
}

async function workspace() {
    const owner = await createAccount();
    const ctx = workspaceCtx(owner);
    const book = await createBook(ctx, { title: 'The Salt Roads', logline: 'A run across a drowned country.' });
    const mara = await createElement(ctx, book.id, { kind: 'CHARACTER', name: 'Mara Quell' });
    await updateElementFields(ctx, book.id, mara.id, { fields: [{ key: 'want', value: 'To reach the cape before the tide.' }], baseVersion: mara.versionNumber });
    const chapter = await createChapter(ctx, book.id, { title: 'The Harbour' });
    const one = (await createScene(ctx, book.id, { chapterId: chapter.id, title: 'Low tide' })).id;
    const s1 = await saveSceneText(ctx, book.id, one, { html: '<p>Mara stood at the rail. <em>The boats</em> were gone.</p>', baseRevision: 0 }, { enqueueProseCheck: async () => undefined });
    await saveSceneText(ctx, book.id, one, { html: '<p>Mara stood at the rail. <em>The boats</em> were gone, all of them.</p>', baseRevision: s1.revision }, { enqueueProseCheck: async () => undefined });
    await checkpointScene(ctx, book.id, one, { revision: s1.revision + 1 });
    const two = (await createScene(ctx, book.id, { chapterId: chapter.id, title: 'High water' })).id;
    await saveSceneText(ctx, book.id, two, { html: '<p>The water came over the quay.</p>', baseRevision: 0 }, { enqueueProseCheck: async () => undefined });
    const gone = (await createScene(ctx, book.id, { chapterId: chapter.id, title: 'Cut scene' })).id;
    await saveSceneText(ctx, book.id, gone, { html: '<p>A scene the author cut.</p>', baseRevision: 0 }, { enqueueProseCheck: async () => undefined });
    await deleteScene(ctx, book.id, gone);
    const second = await createBook(ctx, { title: 'Second book', medium: 'GAME' });
    await seedEngineRows(ctx, second.id, 'gatehouse');
    return { owner, ctx, bookId: book.id, secondId: second.id, gone };
}

describe('the archive', () => {
    let f: Awaited<ReturnType<typeof workspace>>;
    let zip: Buffer;
    let files: Map<string, Buffer>;

    beforeAll(async () => {
        f = await workspace();
        const started = await startWorkspaceExport(f.ctx, { passphrase: PASSPHRASE }, new Date('2026-11-27T12:00:00.000Z'));
        expect(started.fileName).toMatch(/-inkquisitor-export-2026-11-27\.zip$/);
        zip = await collect(started.stream);
        files = readAe2Zip(zip, PASSPHRASE);
    });

    it('is AES-256 AE-2 throughout, and a wrong passphrase opens nothing', () => {
        for (const e of readCentralDirectory(zip)) expect(e).toMatchObject({ method: 99, crc: 0, aes: { vendorVersion: 2, vendorId: 'AE', strength: 3 } });
        expect(() => readAe2Zip(zip, 'not the passphrase at all')).toThrow(/wrong password|authentication/);
        expect(zip.includes(Buffer.from('Mara stood'))).toBe(false);
    });

    it('names no book in clear: entry names are not encrypted by AE-2, so a folder is its number alone (A-63)', () => {
        // Every name is in the central directory and the local headers, readable without the passphrase.
        const names = readCentralDirectory(zip).map((e) => e.name);
        expect(names.filter((n) => n.startsWith('books/')).length).toBeGreaterThan(0);
        for (const n of names) expect(n).toMatch(n.startsWith('books/') ? /^books\/\d{3}\/[a-z0-9/._-]+$/ : /^[A-Za-z0-9/._-]+$/);
        for (const word of ['salt-roads', 'Salt Roads', 'salt roads', 'second-book', 'Second book']) expect([word, zip.includes(Buffer.from(word))]).toEqual([word, false]);
        // Inside, encrypted, the manifest and the README still say which book each folder holds.
        const manifest = JSON.parse(files.get(ROOT_FILES.manifest.path)!.toString('utf8'));
        expect(manifest.books).toEqual([expect.objectContaining({ folder: 'books/001/', title: 'The Salt Roads' }), expect.objectContaining({ folder: 'books/002/', title: 'Second book' })]);
        expect(files.get(ROOT_FILES.readme.path)!.toString('utf8')).toContain('- `books/001/` — The Salt Roads');
        // Which is a book and which a game (12.1), as the README says the file tells.
        expect(['001', '002'].map((n) => (JSON.parse(files.get(`books/${n}/${BOOK_FILES.book.path}`)!.toString('utf8')) as { medium: string }).medium)).toEqual(['BOOK', 'GAME']);
    });

    it('describes every file it holds, and holds every file it describes', () => {
        const readme = files.get(ROOT_FILES.readme.path)!.toString('utf8');
        const names = [...files.keys()];
        const folder = names.find((n) => n.endsWith(`/${BOOK_FILES.book.path}`))!.replace(BOOK_FILES.book.path, '');
        expect(folder).toBe('books/001/');
        for (const n of names) {
            const rel = n.startsWith('books/') ? n.slice(n.indexOf('/', 'books/'.length) + 1) : n;
            expect(readme).toContain(`\`${rel}\``);
        }
        for (const p of [...Object.values(ROOT_FILES).map((r) => r.path)]) expect(names).toContain(p);
        for (const p of [...Object.values(BOOK_FILES).map((b) => b.path), ...BOOK_TABLE_FILES.map((b) => b.path)]) {
            expect(names).toContain(folder + p);
            expect(names).toContain(`books/002/${p}`);
        }
    });

    it('carries the bible bundle byte for byte, and it imports back', async () => {
        const bundle = files.get(`books/001/${BOOK_FILES.bundle.path}`)!;
        const direct = await exportBibleBundle(f.ctx, f.bookId);
        expect(bundle.equals(Buffer.from(direct.bytes))).toBe(true);
        const target = await createBook(f.ctx, { title: 'Imported' });
        await importBibleBundle(f.ctx, target.id, new Uint8Array(bundle), { bookDetails: 'apply' }, { scan: async () => ({ status: 'CLEAN', engine: 'test', durationMs: 0 }) });
        const again = await exportBibleBundle(f.ctx, target.id);
        expect(Buffer.from(again.bytes).equals(bundle)).toBe(true);
    });

    it('carries the manuscript as a DOCX a reader opens and as Markdown, in order, without the deleted scene', async () => {
        const docx = files.get(`books/001/${BOOK_FILES.docx.path}`)!;
        const { value: html } = await mammoth.convertToHtml({ buffer: docx });
        expect(html).toContain('<h2>The Harbour</h2>');
        expect(html).toContain('<h3>Low tide</h3>');
        expect(html).toContain('<em>The boats</em> were gone, all of them.');
        expect(html.indexOf('Low tide')).toBeLessThan(html.indexOf('High water'));
        expect(html).not.toContain('A scene the author cut');
        const md = files.get(`books/001/${BOOK_FILES.markdown.path}`)!.toString('utf8');
        expect(md).toContain('### Low tide\n\nMara stood at the rail. *The boats* were gone, all of them.');
        const outline = JSON.parse(files.get(`books/001/${BOOK_FILES.outline.path}`)!.toString('utf8'));
        expect(outline.parts[0].chapters[0].scenes.map((s: { title: string }) => s.title)).toEqual(['Low tide', 'High water']);
    });

    it('carries every history row the database holds, counted in the manifest; a deleted scene’s versions too', async () => {
        const manifest = JSON.parse(files.get(ROOT_FILES.manifest.path)!.toString('utf8'));
        const lines = (path: string) => files.get(path)!.toString('utf8').split('\n').filter((l) => l !== '').map((l) => JSON.parse(l));
        const versions = lines('books/001/history/scene-versions.jsonl');
        expect(versions.length).toBe(await prisma.sceneVersion.count({ where: { bookId: f.bookId } }));
        expect(versions.some((v: { sceneId: string; text: string }) => v.sceneId === f.gone && v.text.includes('A scene the author cut'))).toBe(true);
        const bible = lines('books/001/history/bible-versions.jsonl');
        expect(bible.length).toBe(await prisma.bibleEntryVersion.count({ where: { bookId: f.bookId } }));
        expect(JSON.stringify(bible)).toContain('To reach the cape before the tide.');
        expect(typeof bible[0].snapshot).toBe('object');
        for (const [path, n] of Object.entries(manifest.files as Record<string, number>)) {
            if (path.endsWith('.jsonl')) expect(lines(path).length).toBe(n);
        }
        expect(manifest).toMatchObject({ format: 'inkquisitor-export', formatVersion: 2, exportedAt: '2026-11-27T12:00:00.000Z' });
        // A game's engine work (13.2): what was handed over, the run, and what was asked and answered in it.
        for (const table of ['documents', 'runs', 'steps', 'tool-calls', 'approvals']) expect([table, lines(`books/002/engine/${table}.jsonl`).length, lines(`books/001/engine/${table}.jsonl`).length]).toEqual([table, 1, 0]);
        expect(lines('books/002/engine/runs.jsonl')[0]).toMatchObject({ goal: 'Raise the gate of gatehouse.', status: 'QUEUED' });
        expect(JSON.parse(lines('books/002/engine/documents.jsonl')[0].body)).toEqual({ title: 'gatehouse' });
        expect(JSON.stringify(lines('books/002/engine/tool-calls.jsonl'))).not.toContain('v2:');
        // A game's assets (14.1): the asset, and its version's file, readable.
        expect(['assets', 'versions'].map((t) => [lines(`books/002/assets/${t}.jsonl`).length, lines(`books/001/assets/${t}.jsonl`).length])).toEqual([[1, 0], [1, 0]]);
        expect(JSON.parse(lines('books/002/assets/versions.jsonl')[0].manifest)).toMatchObject({ format: 'inkquisitor-asset', author: 'Ana of gatehouse', licence: 'cc-by-4.0' });
        // 13.3: what was made in the engine is carried; the copies of a project are not.
        const receipts = lines('books/002/engine/receipts.jsonl');
        expect(receipts).toHaveLength(2);
        expect(receipts).toEqual(expect.arrayContaining([expect.objectContaining({ enginePath: 'Assets/gatehouse.asset', verdict: 'MATCHED', rolledBackAt: null })]));
        // And which version of an asset went there (14.1).
        expect(receipts.find((r: { subject: string }) => r.subject === 'ASSET_VERSION')).toMatchObject({ enginePath: 'Assets/gatehouse.fbx', documentId: null, assetVersionId: lines('books/002/assets/versions.jsonl')[0].id });
        // Never where the engine and its project are on this computer.
        for (const file of files.values()) for (const p of ['/projects/gatehouse', '/opt/gatehouse', '/copies/gatehouse', '/files/gatehouse']) expect(file.includes(p)).toBe(false);
        const audit = lines(ROOT_FILES.audit.path);
        expect(audit.length).toBeGreaterThan(0);
        expect(JSON.stringify(audit)).not.toContain(PASSPHRASE);
    });
});

describe('every table of author data (A-64)', () => {
    it('carries the book’s overrides of series facts, research runs, queries, citations and the findings a proposal cites, proposed threads, weak points and gap hunts, and the series sources the book draws on', async () => {
        const owner = await createAccount();
        const ctx = workspaceCtx(owner);
        const book = await createBook(ctx, { title: 'Hawks' });
        const falconer = await createElement(ctx, book.id, { kind: 'CHARACTER', name: 'Falconer' });

        // Research: a run, its queries, a finding per source with its citation, a proposal citing findings.
        await seedResearchRun(ctx, book.id, falconer.id);
        // A thread the product proposed from a saved entry.
        const vow = 'Mara swears to find the lost hawk before spring.';
        await createElement(ctx, book.id, { kind: 'CHARACTER', name: 'Mara', summary: vow });
        await extractPending(ctx, book.id, threadExtractor(vow, 'Mara will find the hawk'));
        // A stress test's weak point, and a gap hunt.
        expect((await runStressTest(ctx, book.id, { tester: scriptedTester({ weakPoints: [{ kind: 'OTHER', title: 'A thin place', questions: ['What does the hood cost her?'], cites: ['E1'] }] }) })).outcome).toBe('OK');
        await runGapHunt(ctx, book.id, {});
        // A series source, its fact confirmed, the book opted in and its own answer overriding the fact.
        const sentence = 'Falconer wants the hawk trained by spring.';
        const series = await uploadSource(ctx, { kind: 'series' }, { bytes: new TextEncoder().encode(`Chapter one\n\n${sentence}`), filename: 'book-one.txt' }, { scan: CLEAN_SCAN });
        const extraction = fakeAnthropic([{ kind: 'text', text: JSON.stringify({ facts: [{ subject: 'Falconer', predicate: 'WANT', object: 'the hawk trained', statement: sentence, quote: sentence, storyTimeFrom: '', storyTimeTo: '' }] }) }]);
        const undo = setFakeApiKey();
        try {
            await dispatchIngestion(ctx, series.id, { confirmWorstCaseMicroUsd: series.worstCaseMicroUsd }, { enqueue: async () => undefined });
            expect((await executeSourceIngest({ workspaceId: ctx.workspaceId, sourceId: series.id }, { extractor: (c) => defaultFactExtractor(c, { fetch: extraction.fetch }), embedder: () => new StubEmbeddingProvider() })).outcome).toBe('OK');
        } finally {
            undo();
        }
        await setSeriesOptIn(ctx, book.id, series.id, true);
        const fact = (await listBookFacts(ctx, book.id)).facts[0];
        await decideFact(ctx, fact.id, 'CONFIRM');
        await setFactOverride(ctx, book.id, fact.id, { text: 'In this book he wants it flown by midsummer.' });

        const db = await runInWorkspaceContext(ctx, async (tx) => ({
            overrides: await tx.storyFactOverride.findMany({ where: { bookId: book.id }, take: 10 }),
            citations: await tx.researchCitation.findMany({ where: { finding: { bookId: book.id } }, take: 50 }),
            queries: await tx.researchEgress.count({ where: { bookId: book.id } }),
            runs: await tx.researchRun.count({ where: { bookId: book.id } }),
            threadProposals: await tx.storyThreadProposal.count({ where: { bookId: book.id } }),
            weakPoints: await tx.stressWeakPoint.count({ where: { stressTest: { bookId: book.id } } }),
            gapHunts: await tx.gapHunt.count({ where: { bookId: book.id } }),
            proposalFindings: await tx.researchProposalFinding.count({ where: { proposal: { bookId: book.id } } }),
        }));
        // The fixture is not empty where it matters (a file of nothing proves nothing).
        for (const n of [db.overrides.length, db.citations.length, db.queries, db.runs, db.threadProposals, db.weakPoints, db.gapHunts, db.proposalFindings]) expect(n).toBeGreaterThan(0);

        const files = readAe2Zip(await collect((await startWorkspaceExport(ctx, { passphrase: PASSPHRASE })).stream), PASSPHRASE);
        const rows = (path: string) => files.get(`books/001/${path}`)!.toString('utf8').split('\n').filter((l) => l !== '').map((l) => JSON.parse(l));
        const overrides = rows('decisions/fact-overrides.jsonl');
        expect(overrides.map((o: { text: string; factId: string }) => [o.factId, o.text])).toEqual([[fact.id, 'In this book he wants it flown by midsummer.']]);
        const citations = rows('research/citations.jsonl');
        expect(citations.map((c: { id: string; quotedSpan: string }) => [c.id, c.quotedSpan]).sort()).toEqual(db.citations.map((c) => [c.id, c.quotedSpan]).sort());
        expect(citations.every((c: { quotedSpan: string }) => c.quotedSpan.length > 0)).toBe(true);
        expect(rows('research/queries.jsonl')).toHaveLength(db.queries);
        expect(rows('research/runs.jsonl')).toHaveLength(db.runs);
        expect(rows('decisions/thread-proposals.jsonl')).toHaveLength(db.threadProposals);
        expect(rows('decisions/thread-proposals.jsonl')[0].quote).toBe(vow);
        expect(rows('interviews/stress-weak-points.jsonl').map((w: { title: string }) => w.title)).toEqual(['A thin place']);
        expect(rows('interviews/gap-hunts.jsonl')).toHaveLength(db.gapHunts);
        const proposals = rows('decisions/research-proposals.jsonl');
        expect(proposals.flatMap((p: { findings: Array<{ findingId: string }> }) => p.findings)).toHaveLength(db.proposalFindings);
        const details = JSON.parse(files.get(`books/001/${BOOK_FILES.book.path}`)!.toString('utf8'));
        expect(details.seriesSources.map((x: { sourceId: string }) => x.sourceId)).toEqual([series.id]);
    }, 60_000);
});

describe('who and what', () => {
    it('refuses a weak passphrase (400, its reason) and anyone but an OWNER (403, audited); the passphrase is never stored', async () => {
        const owner = await createAccount();
        const ctx = workspaceCtx(owner);
        await expect(startWorkspaceExport(ctx, { passphrase: 'short' })).rejects.toMatchObject({ details: { reason: 'PASSPHRASE_TOO_SHORT' } });
        await expect(startWorkspaceExport(ctx, { passphrase: 'short' })).rejects.toBeInstanceOf(ValidationError);
        await expect(startWorkspaceExport(ctx, { passphrase: 'x', extra: 1 })).rejects.toThrow();
        const editor = await createBareUser();
        await addMember(owner.workspaceId, editor.id, 'EDITOR');
        await expect(startWorkspaceExport(workspaceCtx({ ...owner, userId: editor.id }, 'EDITOR'), { passphrase: PASSPHRASE })).rejects.toBeInstanceOf(ForbiddenError);
        const started = await startWorkspaceExport(ctx, { passphrase: PASSPHRASE });
        await collect(started.stream);
        const rows = await prisma.auditLog.findMany({ where: { workspaceId: owner.workspaceId }, select: { action: true, detailsJson: true } });
        expect(rows.find((r) => r.action === 'WORKSPACE_EXPORTED')?.detailsJson).toEqual({ bookCount: 0, formatVersion: 2 });
        expect(rows.find((r) => r.action === 'AUTHZ_DENIED')?.detailsJson).toMatchObject({ permission: 'workspace.export' });
        expect(JSON.stringify(rows)).not.toContain(PASSPHRASE);
        const [{ hit }] = await prisma.$queryRaw<Array<{ hit: number }>>`SELECT count(*)::int AS hit FROM "AuditLog" WHERE "detailsJson"::text LIKE ${'%' + PASSPHRASE + '%'}`;
        expect(hit).toBe(0);
    });
});

describe('a large manuscript', () => {
    it('carries EVERY scene’s links in the outline, past any fixed cap on a whole book’s links (read with the scenes, a batch at a time)', async () => {
        const owner = await createAccount();
        const ctx = workspaceCtx(owner);
        const book = await createBook(ctx, { title: 'Many links' });
        // Seeded in bulk (as the superuser): 100 elements, 101 untitled scenes in one chapter.
        const elements = Array.from({ length: 100 }, (_, i) => `el_many_${owner.workspaceId}_${i}`);
        await prisma.bibleElement.createMany({ data: elements.map((id, i) => ({ id, workspaceId: owner.workspaceId, bookId: book.id, kind: 'CHARACTER' as const, name: `Sailor ${i}`, slug: `sailor-${i}` })) });
        const chapter = await createChapter(ctx, book.id, { title: 'Crowded' });
        const scenes = Array.from({ length: 101 }, (_, i) => `sc_many_${owner.workspaceId}_${i}`);
        const ranks = rebalancedRanks(scenes.length);
        await prisma.manuscriptScene.createMany({ data: scenes.map((id, i) => ({ id, workspaceId: owner.workspaceId, bookId: book.id, chapterId: chapter.id, rank: ranks[i] })) });
        // 101 scenes × 100 explicit links: 10,100 links, past the 10,000 a whole-book read used to take.
        await prisma.sceneElementLink.createMany({ data: scenes.flatMap((sceneId) => elements.map((elementId) => ({ workspaceId: owner.workspaceId, bookId: book.id, sceneId, elementId, explicit: true }))) });
        const files = readAe2Zip(await collect((await startWorkspaceExport(ctx, { passphrase: PASSPHRASE })).stream), PASSPHRASE);
        const outline = JSON.parse(files.get(`books/001/${BOOK_FILES.outline.path}`)!.toString('utf8'));
        const exported = outline.parts.flatMap((p: { chapters: Array<{ scenes: Array<{ elementLinks: unknown[] }> }> }) => p.chapters.flatMap((c) => c.scenes.map((s) => s.elementLinks.length)));
        expect(exported).toHaveLength(101);
        expect(exported.every((n: number) => n === 100)).toBe(true);
    }, 60_000);
});

describe('deleted chapters and parts (the D36 addendum, decision D)', () => {
    it('leaves a deleted chapter and a deleted part out of the manuscript files and the outline; their history stays', async () => {
        const owner = await createAccount();
        const ctx = workspaceCtx(owner);
        const book = await createBook(ctx, { title: 'Cuts' });
        const kept = await createChapter(ctx, book.id, { title: 'Kept chapter' });
        const a = (await createScene(ctx, book.id, { chapterId: kept.id, title: 'Kept scene' })).id;
        await saveSceneText(ctx, book.id, a, { html: '<p>Still here.</p>', baseRevision: 0 }, { enqueueProseCheck: async () => undefined });
        const cut = await createChapter(ctx, book.id, { title: 'Cut chapter' });
        const b = (await createScene(ctx, book.id, { chapterId: cut.id, title: 'Cut with its chapter' })).id;
        await saveSceneText(ctx, book.id, b, { html: '<p>Gone with the chapter.</p>', baseRevision: 0 }, { enqueueProseCheck: async () => undefined });
        await deleteChapter(ctx, book.id, cut.id);
        const part = await createPart(ctx, book.id, { title: 'Cut part' });
        const pc = await createChapter(ctx, book.id, { title: 'In the cut part', partId: part.id });
        const c = (await createScene(ctx, book.id, { chapterId: pc.id, title: 'Cut with its part' })).id;
        await saveSceneText(ctx, book.id, c, { html: '<p>Gone with the part.</p>', baseRevision: 0 }, { enqueueProseCheck: async () => undefined });
        await deletePart(ctx, book.id, part.id, 1);

        const files = readAe2Zip(await collect((await startWorkspaceExport(ctx, { passphrase: PASSPHRASE })).stream), PASSPHRASE);
        const md = files.get(`books/001/${BOOK_FILES.markdown.path}`)!.toString('utf8');
        expect(md).toContain('Still here.');
        for (const gone of ['Cut chapter', 'Gone with the chapter', 'Cut part', 'In the cut part', 'Gone with the part']) expect(md).not.toContain(gone);
        const outline = JSON.parse(files.get(`books/001/${BOOK_FILES.outline.path}`)!.toString('utf8'));
        expect(outline.parts.flatMap((p: { chapters: Array<{ title: string }> }) => p.chapters.map((ch) => ch.title))).toEqual(['Kept chapter']);
        const versions = files.get(`books/001/history/scene-versions.jsonl`)!.toString('utf8');
        expect(versions).toContain(b);
        expect(versions).toContain(c);
    });
});

describe('how many at once (issue #125)', () => {
    it('takes an EXPORT slot, refuses the export past MAX_EXPORT_STREAMS_GLOBAL with a 429 naming the bound, and frees its slot when the archive ends', async () => {
        const owner = await createAccount();
        const ctx = workspaceCtx(owner);
        const before = streamCapacitySnapshot();
        const held: CapacityLease[] = [];
        for (let i = 0; i < MAX_EXPORT_STREAMS_GLOBAL - before.exports; i += 1) {
            const slot = acquireStreamSlot(`elsewhere-${i}`, 'export');
            if (typeof slot === 'string') throw new Error(slot);
            held.push(slot);
        }
        try {
            await expect(startWorkspaceExport(ctx, { passphrase: PASSPHRASE })).rejects.toMatchObject({ status: 429, details: { reason: 'STREAM_CAPACITY', bound: 'EXPORTS_AT_CAPACITY', retryAfterSeconds: 5 } });
            const audited = await prisma.auditLog.count({ where: { workspaceId: owner.workspaceId, action: 'WORKSPACE_EXPORTED' } });
            expect(audited).toBe(0);
        } finally {
            held.pop()?.release();
        }
        const started = await startWorkspaceExport(ctx, { passphrase: PASSPHRASE });
        expect(streamCapacitySnapshot().exports).toBe(MAX_EXPORT_STREAMS_GLOBAL);
        await collect(started.stream);
        for (let i = 0; i < 50 && streamCapacitySnapshot().exports !== MAX_EXPORT_STREAMS_GLOBAL - 1; i += 1) await new Promise((r) => setTimeout(r, 10));
        expect(streamCapacitySnapshot().exports).toBe(MAX_EXPORT_STREAMS_GLOBAL - 1);
        for (const l of held) l.release();
    });
});

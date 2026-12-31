/**
 * THE EVIDENCE ROOM (Phase 17.1; D81, D82), against a real PostgreSQL:
 *
 *   - an ordinary workspace transaction reads none of its own evidence and can write none; the room reads its own
 *     workspace's and no other's; a writer of evidence takes a grant for that very study and nothing else;
 *   - a study is declared on a ground, and a declaration that says no, or contradicts its ground, is refused by its own
 *     code, audited, and never stored; a declaration is appended and never edited; a ground never changes;
 *   - no word of a studied game is in a column as itself, in the audit trail, the workspace export, a book's bundle or
 *     its search;
 *   - a dump taken with the one spelling that works holds no evidence row, and with either wrong spelling holds them;
 *     the backup script's own dump holds none either, its row counts leave the same tables out, and a restore of it
 *     agrees with them;
 *   - deleting a study removes its rows, its key and its folder, keeps its audit rows, and leaves an old copy of a
 *     sealed column that nothing can open;
 *   - the hosted edition refuses every write, and where studies are not offered every route is a 404.
 *
 * Every table's isolation and the room's policy, by its exact text, are `rls-coverage.test.ts`'s; the purge of a
 * workspace and its folders, `workspace-deletion.test.ts`'s; every sink, `privacy-sinks.test.ts`'s.
 */
const session: { userId: string | null } = { userId: null };
jest.mock('@/auth', () => ({
    auth: async () => (session.userId ? { user: { id: session.userId, email: 'x@example.test', name: null }, expires: '' } : null),
}));

import { spawnSync } from 'node:child_process';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { NextRequest } from 'next/server';
import { createDatabase, prisma } from '@/lib/db';
import { runInWorkspaceContext } from '@/lib/db/rls-middleware';
import { EvidenceClaimRepository, EvidenceItemRepository, EvidenceNotGrantedError, EvidenceStudyRepository, EvidenceUnitRepository } from '@/app-layer/repositories/evidence.repository';
import { exportBibleBundle } from '@/app-layer/usecases/bible-export';
import { searchBook } from '@/app-layer/usecases/book-search';
import { actGrantInRoom, createGameStudy, declareGameStudy, deleteGameStudy, getGameStudy, listGameStudies, withActGrant } from '@/app-layer/usecases/game-studies';
import { startWorkspaceExport } from '@/app-layer/usecases/workspace-export';
import { playTarget, type ActGrant } from '@/lib/game/evidence/acts';
import { evidenceFolder } from '@/lib/game/evidence/folders';
import { STUDY_BASES } from '@/lib/game/evidence/rights';
import { EVIDENCE_DUMP_EXCLUDE, EVIDENCE_DUMP_PATTERN, EVIDENCE_TABLES, isEvidenceTable, runInEvidenceRoom, type EvidenceTx } from '@/lib/game/evidence/room';
import { newStudyKey, openEvidence, SealedFileError } from '@/lib/game/evidence/seal';
import { CLAIMS_PER_STUDY_MAX, ITEMS_PER_STUDY_MAX, STUDIES_PER_WORKSPACE_MAX, UNITS_PER_STUDY_MAX } from '@/lib/game/evidence/vocabulary';
import { GAME_STUDIES_RELEASED } from '@/lib/game/release';
import { readAe2Zip } from '../helpers/ae2-zip';
import { exportsOf, readRoute, routeHandlerFiles, urlAndParamsFor } from '../helpers/api-routes';
import { seedBible } from '../helpers/bible';
import { LOCAL, LOCAL_LANE, ONLINE, runInLocalLane } from '../helpers/edition';
import { seedEvidence, type EvidenceRows } from '../helpers/evidence';
import { REPO_ROOT } from '../helpers/repo-files';
import { addMember, createAccount, createBareUser, workspaceCtx } from '../helpers/workspaces';

jest.setTimeout(5 * 60 * 1000);

const MARKER = 'Quillowharbourmark';
const FOLDER = 'src/app/api/w/[workspaceSlug]/game-studies';
const routes = routeHandlerFiles()
    .filter((f) => f.startsWith(`${FOLDER}/`))
    .flatMap((file) => exportsOf(readRoute(file), file).handlers.map((h) => ({ file, method: h.method, tail: `${h.method} ${file.slice(FOLDER.length).replace('/route.ts', '') || '/'}` })));

type Account = Awaited<ReturnType<typeof createAccount>>;
let a: Account;
let b: Account;
let mine: EvidenceRows;
let theirs: EvidenceRows;
let bookId: string;

const kept = { ...process.env };
const put = (k: string, v: string | undefined): void => {
    if (v === undefined) delete process.env[k];
    else Object.assign(process.env, { [k]: v });
};
const HOSTED = { NODE_ENV: 'production', APP_URL: 'https://app.example.test', NEXTAUTH_URL: 'https://app.example.test' };

runInLocalLane();
beforeAll(async () => {
    a = await createAccount();
    b = await createAccount();
    mine = await seedEvidence(workspaceCtx(a), MARKER);
    theirs = await seedEvidence(workspaceCtx(b), 'theirs');
    bookId = (await seedBible(workspaceCtx(a), 'evidence')).bookId;
    session.userId = a.userId;
});
afterEach(() => {
    for (const k of ['NODE_ENV', 'APP_URL', 'NEXTAUTH_URL']) put(k, kept[k]);
    for (const [k, v] of Object.entries(LOCAL_LANE)) put(k, v);
    session.userId = a.userId;
});
afterAll(() => prisma.$disconnect());

/**
 * What of a study is in the room and nowhere else: the ids of its rows below the study, its folder's name and every
 * sealed column as it is stored. (The study's own id and a declaration's are in the audit trail, which stays: an id
 * names no game.)
 */
const inTheRoomAlone = (rows: EvidenceRows): string[] => [rows.unitId, rows.itemId, rows.claimId, rows.runId, rows.folderId];
async function sealedOf(workspaceId: string): Promise<string[]> {
    const rows = await everyRow(workspaceId);
    return Object.values(rows).flatMap((list) => list.flatMap((r) => (typeof r.sealed === 'string' ? [r.sealed] : typeof r.studyKey === 'string' ? [r.studyKey] : [])));
}

/** Every row of a study in every table of the room, as the owner reads them. */
async function everyRow(workspaceId: string): Promise<Record<string, Array<Record<string, unknown>>>> {
    const out: Record<string, Array<Record<string, unknown>>> = {};
    for (const table of EVIDENCE_TABLES) {
        out[table] = (await prisma.$queryRawUnsafe<Array<{ row: Record<string, unknown> }>>(`SELECT row_to_json(t) AS row FROM "${table}" t WHERE "workspaceId" = $1`, workspaceId)).map((r) => r.row);
    }
    return out;
}
const counts = async (workspaceId: string): Promise<number[]> => Object.values(await everyRow(workspaceId)).map((rows) => rows.length);
const refusals = async (workspaceId: string): Promise<unknown[]> => (await prisma.auditLog.findMany({ where: { workspaceId, action: 'GAME_STUDY_REFUSED' }, orderBy: { createdAt: 'asc' }, select: { detailsJson: true } })).map((r) => r.detailsJson);

async function call(r: (typeof routes)[number], studyId: string, body: unknown = {}): Promise<{ status: number; body: Record<string, unknown> | null }> {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const handler = (require(path.join(REPO_ROOT, r.file)) as Record<string, (req: NextRequest, c: { params: Promise<Record<string, string>> }) => Promise<Response>>)[r.method];
    const { url, params } = urlAndParamsFor(r.file, (p) => ({ workspaceSlug: a.workspaceSlug, studyId })[p] ?? `probe-${p}`);
    const sends = r.method === 'POST' || r.method === 'PUT' || r.method === 'PATCH';
    const res = await handler(new NextRequest(`http://localhost${url}`, { method: r.method, headers: { 'content-type': 'application/json', 'x-forwarded-for': '198.51.100.171' }, body: sends ? JSON.stringify(body) : undefined }), { params: Promise.resolve(params) });
    return { status: res.status, body: res.status === 204 ? null : ((await res.json()) as Record<string, unknown>) };
}
const route = (tail: string) => {
    const found = routes.find((r) => r.tail === tail);
    if (!found) throw new Error(`no route ${tail}`);
    return found;
};

describe('the room', () => {
    it('holds a row in every table for each workspace (zero rows would prove nothing below)', async () => {
        for (const n of [...(await counts(a.workspaceId)), ...(await counts(b.workspaceId))]) expect(n).toBeGreaterThan(0);
    });

    it('an ordinary workspace transaction reads none of its own evidence, through any table, and can write none', async () => {
        const ctx = workspaceCtx(a);
        const seen = await runInWorkspaceContext(ctx, async (db) => [
            await db.evidenceStudy.count(),
            await db.evidenceDeclaration.count(),
            await db.evidenceUnit.count(),
            await db.evidenceItem.count(),
            await db.evidenceClaim.count(),
            await db.evidenceCitation.count(),
            await db.evidenceRun.count(),
            await db.evidenceKey.count(),
            (await db.evidenceStudy.findFirst({ where: { id: mine.studyId } })) === null ? 0 : 1,
        ]);
        expect(seen).toEqual([0, 0, 0, 0, 0, 0, 0, 0, 0]);
        const before = await counts(a.workspaceId);
        // The repository is typed to refuse this transaction; handed one all the same, the database refuses it.
        await expect(
            runInWorkspaceContext(ctx, (db) => EvidenceStudyRepository.create(db as EvidenceTx, a.workspaceId, { sealed: 'ev1:AAAA', folderId: 'a'.repeat(32), basis: 'OWN_WORK', mode: 'PLAY', oneGameKey: 'b'.repeat(64) })),
        ).rejects.toThrow(/row-level security/);
        // Nor does it change or delete a row it cannot see.
        expect(await runInWorkspaceContext(ctx, (db) => db.evidenceStudy.updateMany({ where: { id: mine.studyId }, data: { state: 'CLOSED' } }))).toEqual({ count: 0 });
        expect(await runInWorkspaceContext(ctx, (db) => db.evidenceStudy.deleteMany({ where: { id: mine.studyId } }))).toEqual({ count: 0 });
        expect(await counts(a.workspaceId)).toEqual(before);
    });

    it('the room reads its own workspace\'s rows and none of another\'s', async () => {
        const seen = await runInEvidenceRoom(workspaceCtx(a), async (db) => ({
            studies: (await db.evidenceStudy.findMany({ select: { id: true } })).map((s) => s.id),
            items: (await db.evidenceItem.findMany({ select: { id: true } })).map((s) => s.id),
            keys: await db.evidenceKey.count(),
            theirs: await EvidenceStudyRepository.find(db, b.workspaceId, theirs.studyId),
            theirsUnderMyName: await EvidenceStudyRepository.find(db, a.workspaceId, theirs.studyId),
        }));
        expect(seen).toEqual({ studies: [mine.studyId], items: [mine.itemId], keys: 1, theirs: null, theirsUnderMyName: null });
        await expect(getGameStudy(workspaceCtx(a), theirs.studyId)).rejects.toMatchObject({ status: 404 });
        expect((await listGameStudies(workspaceCtx(a))).studies.map((s) => s.id)).toEqual([mine.studyId]);
    });

    it('evidence is written only against a grant for that very study: a made-up one, and another study\'s, store nothing', async () => {
        const ctx = workspaceCtx(a);
        const second = await createGameStudy(ctx, { title: 'A second game', version: '2', basis: 'OBSERVE_ONLY', mode: 'PLAY' });
        await declareGameStudy(ctx, second.id, { lawfulCopy: true, noDuty: true, country: 'OTHER_EU' });
        const before = await counts(a.workspaceId);
        await runInEvidenceRoom(ctx, async (db) => {
            const real = await actGrantInRoom(db, a.workspaceId, mine.studyId, 'PLAY_NOTES', playTarget('2026-12-30'));
            const forged = { studyId: second.id, act: 'PLAY_NOTES', basis: 'OBSERVE_ONLY' } as unknown as ActGrant;
            const row = { kind: 'PLAY_NOTE' as const, sealed: 'ev1:AAAA' };
            await expect(EvidenceItemRepository.create(db, forged, a.workspaceId, second.id, row)).rejects.toBeInstanceOf(EvidenceNotGrantedError);
            await expect(EvidenceItemRepository.create(db, { ...real } as ActGrant, a.workspaceId, mine.studyId, row)).rejects.toBeInstanceOf(EvidenceNotGrantedError);
            await expect(EvidenceItemRepository.create(db, real, a.workspaceId, second.id, row)).rejects.toBeInstanceOf(EvidenceNotGrantedError);
        });
        expect(await counts(a.workspaceId)).toEqual(before);
        // On someone else's game only notes of play are open: anything else names its cell and waits for counsel.
        await expect(runInEvidenceRoom(ctx, (db) => actGrantInRoom(db, a.workspaceId, second.id, 'SCREEN_CAPTURE', playTarget('2026-12-30')))).rejects.toMatchObject({
            status: 403,
            details: { reason: 'RIGHTS_AWAITS_COUNSEL', basis: 'OBSERVE_ONLY', act: 'SCREEN_CAPTURE' },
        });
        await deleteGameStudy(ctx, second.id, { appData: null });
    });

    it('a writer comes in through one door: a granted act writes, a refused one writes nothing and is audited by its code, ground and act', async () => {
        const ctx = workspaceCtx(a);
        const bought = await createGameStudy(ctx, { title: 'A game I bought', version: '3', basis: 'OBSERVE_ONLY', mode: 'PLAY' });
        await declareGameStudy(ctx, bought.id, { lawfulCopy: true, noDuty: true, country: 'OTHER_EU' });
        const row = { kind: 'PLAY_NOTE' as const, sealed: 'ev1:AAAA' };
        const note = await withActGrant(ctx, bought.id, 'PLAY_NOTES', playTarget('2026-12-30'), (db, grant) => EvidenceItemRepository.create(db, grant, a.workspaceId, bought.id, row));
        expect(await prisma.evidenceItem.count({ where: { studyId: bought.id } })).toBe(1);
        const before = [await counts(a.workspaceId), (await refusals(a.workspaceId)).length];
        // The work is never reached: the refusal comes first, and what the transaction held is rolled back.
        let reached = false;
        await expect(
            withActGrant(ctx, bought.id, 'SCREEN_CAPTURE', playTarget('2026-12-30'), async (db, grant) => {
                reached = true;
                return EvidenceItemRepository.create(db, grant, a.workspaceId, bought.id, row);
            }),
        ).rejects.toMatchObject({ status: 403, details: { reason: 'RIGHTS_AWAITS_COUNSEL', basis: 'OBSERVE_ONLY', act: 'SCREEN_CAPTURE' } });
        expect(reached).toBe(false);
        expect(await counts(a.workspaceId)).toEqual(before[0]);
        const audited = await prisma.auditLog.findMany({ where: { workspaceId: a.workspaceId, action: 'GAME_STUDY_REFUSED', entityId: bought.id }, select: { detailsJson: true } });
        expect(audited.map((r) => r.detailsJson)).toEqual([{ code: 'RIGHTS_AWAITS_COUNSEL', basis: 'OBSERVE_ONLY', act: 'SCREEN_CAPTURE' }]);
        // A study that is not there, and another workspace's, are a 404 and no refusal of an act: nothing is audited.
        for (const id of ['cl00000000000000000000000', theirs.studyId]) await expect(withActGrant(ctx, id, 'PLAY_NOTES', playTarget('2026-12-30'), async () => null)).rejects.toMatchObject({ status: 404 });
        expect((await refusals(a.workspaceId)).length).toBe((before[1] as number) + 1);
        // A reader comes in nowhere, and the hosted edition keeps nothing: the door asks both before the room is opened.
        const reader = await createBareUser();
        await addMember(a.workspaceId, reader.id, 'READER');
        await expect(withActGrant(workspaceCtx({ ...a, userId: reader.id }, 'READER'), bought.id, 'PLAY_NOTES', playTarget('2026-12-30'), async () => null)).rejects.toMatchObject({ status: 403 });
        for (const [k, v] of Object.entries(ONLINE)) put(k, v);
        await expect(withActGrant(ctx, bought.id, 'PLAY_NOTES', playTarget('2026-12-30'), async () => null)).rejects.toMatchObject({ status: 403, details: { reason: 'STUDY_LOCAL_ONLY' } });
        for (const [k, v] of Object.entries(LOCAL_LANE)) put(k, v);
        expect(note.id).toBeTruthy();
        await deleteGameStudy(ctx, bought.id, { appData: null });
    });

    it('a citation joins a claim and an item of ONE study: the database refuses any other pair', async () => {
        const other = await seedEvidence(workspaceCtx(a), 'another study');
        await expect(prisma.evidenceCitation.create({ data: { workspaceId: a.workspaceId, studyId: mine.studyId, claimId: mine.claimId, itemId: other.itemId } })).rejects.toThrow(/foreign key|Foreign key/);
        await deleteGameStudy(workspaceCtx(a), other.studyId, { appData: null });
    });
});

describe('declaring a study', () => {
    it('nothing may be recorded before anything is declared, and notes of play after it, on every ground', async () => {
        const ctx = workspaceCtx(a);
        for (const basis of STUDY_BASES) {
            const study = await createGameStudy(ctx, { title: `On ${basis}`, version: '1', basis, mode: 'PLAY' });
            expect((await getGameStudy(ctx, study.id)).notes).toEqual({ allowed: false, reason: 'RIGHTS_BASIS_MISSING' });
            await expect(runInEvidenceRoom(ctx, (db) => actGrantInRoom(db, a.workspaceId, study.id, 'PLAY_NOTES', playTarget('2026-12-30')))).rejects.toMatchObject({ details: { reason: 'RIGHTS_BASIS_MISSING' } });
            await declareGameStudy(ctx, study.id, { lawfulCopy: true, noDuty: true, country: 'US' });
            expect((await getGameStudy(ctx, study.id)).notes).toEqual({ allowed: true });
            await deleteGameStudy(ctx, study.id, { appData: null });
        }
    });

    it('a study says whether notes may be taken as a writer would be told: never where no evidence is kept, nor on a closed study', async () => {
        const ctx = workspaceCtx(a);
        const study = await createGameStudy(ctx, { title: 'Shut later', version: '1', basis: 'OWN_WORK', mode: 'PLAY' });
        await declareGameStudy(ctx, study.id, { lawfulCopy: true, noDuty: true, country: 'US' });
        expect((await getGameStudy(ctx, study.id)).notes).toEqual({ allowed: true });
        // The same row, read by a hosted server that offers the routes (a test server does) and keeps no evidence.
        for (const [k, v] of Object.entries(ONLINE)) put(k, v);
        expect((await getGameStudy(ctx, study.id)).notes).toEqual({ allowed: false, reason: 'STUDY_LOCAL_ONLY' });
        await expect(withActGrant(ctx, study.id, 'PLAY_NOTES', playTarget('2026-12-30'), async () => 'written')).rejects.toMatchObject({ details: { reason: 'STUDY_LOCAL_ONLY' } });
        for (const [k, v] of Object.entries(LOCAL_LANE)) put(k, v);
        await prisma.evidenceStudy.update({ where: { id: study.id }, data: { state: 'CLOSED' } });
        expect((await getGameStudy(ctx, study.id)).notes).toEqual({ allowed: false, reason: 'STUDY_CLOSED' });
        await expect(withActGrant(ctx, study.id, 'PLAY_NOTES', playTarget('2026-12-30'), async () => 'written')).rejects.toMatchObject({ details: { reason: 'STUDY_CLOSED' } });
        await deleteGameStudy(ctx, study.id, { appData: null });
    });

    it('a study of files stands only on a ground a file may be opened on; anything else names its cell, is audited and stores nothing', async () => {
        const ctx = workspaceCtx(a);
        const before = [await counts(a.workspaceId), (await refusals(a.workspaceId)).length];
        const asked: Array<[string, string]> = [['OBSERVE_ONLY', 'RIGHTS_AWAITS_COUNSEL'], ['WRITTEN_PERMISSION', 'RIGHTS_AWAITS_OWNER'], ['OPEN_SOURCE', 'RIGHTS_AWAITS_OWNER'], ['PUBLIC_DOMAIN', 'RIGHTS_AWAITS_OWNER']];
        for (const [basis, reason] of asked) {
            await expect(createGameStudy(ctx, { title: `${MARKER} files`, version: '1', basis, mode: 'FILES' })).rejects.toMatchObject({ status: 403, details: { reason, basis, act: 'PLAIN_FILES' } });
        }
        expect(await counts(a.workspaceId)).toEqual(before[0]);
        expect((await refusals(a.workspaceId)).slice(before[1] as number)).toEqual(asked.map(([basis, code]) => ({ code, basis, act: 'PLAIN_FILES' })));
    });

    it('a copy not come by properly, a duty not to look, and "my own work" held by someone else are refused by their own codes, audited and never stored', async () => {
        const ctx = workspaceCtx(a);
        const play = await createGameStudy(ctx, { title: 'A game I bought', version: '1', basis: 'OBSERVE_ONLY', mode: 'PLAY' });
        const before = (await refusals(a.workspaceId)).length;
        const files = { rightsHolder: 'ME', protection: 'NO', antiCheat: 'NO', online: 'NO', termsBarAnalysis: 'NOT_STATED' };
        await expect(declareGameStudy(ctx, play.id, { lawfulCopy: false, noDuty: true, country: 'BULGARIA' })).rejects.toMatchObject({ status: 403, details: { reason: 'COPY_NOT_LAWFUL' } });
        await expect(declareGameStudy(ctx, play.id, { lawfulCopy: true, noDuty: false, country: 'BULGARIA' })).rejects.toMatchObject({ status: 403, details: { reason: 'DUTY_NOT_TO_LOOK' } });
        // Both wrong: the copy is asked first.
        await expect(declareGameStudy(ctx, play.id, { lawfulCopy: false, noDuty: false, country: 'BULGARIA' })).rejects.toMatchObject({ details: { reason: 'COPY_NOT_LAWFUL' } });
        await expect(declareGameStudy(ctx, mine.studyId, { lawfulCopy: true, noDuty: true, country: 'BULGARIA', ...files, rightsHolder: 'SOMEONE_ELSE', details: { rightsHolderName: `${MARKER} Studio` } })).rejects.toMatchObject({
            status: 403,
            details: { reason: 'RIGHTS_BASIS_MISMATCH', basis: 'OWN_WORK' },
        });
        expect((await refusals(a.workspaceId)).slice(before)).toEqual([{ code: 'COPY_NOT_LAWFUL' }, { code: 'DUTY_NOT_TO_LOOK' }, { code: 'COPY_NOT_LAWFUL' }, { code: 'RIGHTS_BASIS_MISMATCH', basis: 'OWN_WORK' }]);
        expect(await prisma.evidenceDeclaration.count({ where: { studyId: play.id } })).toBe(0);
        expect(await prisma.evidenceDeclaration.count({ where: { studyId: mine.studyId } })).toBe(1);
        // The database holds the same line for every writer.
        await expect(prisma.evidenceDeclaration.create({ data: { workspaceId: a.workspaceId, studyId: play.id, lawfulCopy: false, noDuty: true, country: 'OTHER', sealed: 'ev1:AAAA' } })).rejects.toThrow(/EvidenceDeclaration_answers_yes/);
        // A study of files leaves no answer out; a play study asks only the two and the country.
        await expect(declareGameStudy(ctx, mine.studyId, { lawfulCopy: true, noDuty: true, country: 'BULGARIA', rightsHolder: 'ME' })).rejects.toMatchObject({ status: 400, details: { reason: 'DECLARATION_INCOMPLETE', missing: ['protection', 'antiCheat', 'online', 'termsBarAnalysis'] } });
        await deleteGameStudy(ctx, play.id, { appData: null });
    });

    it('terms that bar analysis refuse a tool act by their own code, audited, and leave notes of play open; a newer declaration that does not say so opens it again', async () => {
        const ctx = workspaceCtx(a);
        const study = await createGameStudy(ctx, { title: `${MARKER} barred`, version: '1', basis: 'OWN_WORK', mode: 'FILES' });
        const files = { lawfulCopy: true, noDuty: true, country: 'BULGARIA', rightsHolder: 'ME', protection: 'NO', antiCheat: 'NO', online: 'NO' };
        // Declaring it is stored: the yes is an answer the rules read, not a reason to keep nothing.
        const declared = await declareGameStudy(ctx, study.id, { ...files, termsBarAnalysis: 'YES' });
        expect(declared.termsBarAnalysis).toBe('YES');
        const before = [await counts(a.workspaceId), (await refusals(a.workspaceId)).length];
        let reached = false;
        // Capturing the screen opens no file, so nothing but the terms stands in its way here.
        await expect(
            withActGrant(ctx, study.id, 'SCREEN_CAPTURE', playTarget('2026-12-30'), async () => {
                reached = true;
                return null;
            }),
        ).rejects.toMatchObject({ status: 403, details: { reason: 'TERMS_BAR_ANALYSIS', act: 'SCREEN_CAPTURE' } });
        expect(reached).toBe(false);
        expect(await counts(a.workspaceId)).toEqual(before[0]);
        expect((await refusals(a.workspaceId)).slice(before[1] as number)).toEqual([{ code: 'TERMS_BAR_ANALYSIS', act: 'SCREEN_CAPTURE' }]);
        expect((await getGameStudy(ctx, study.id)).notes).toEqual({ allowed: true });
        await expect(withActGrant(ctx, study.id, 'PLAY_NOTES', playTarget('2026-12-30'), async () => 'written')).resolves.toBe('written');
        for (const answer of ['NO', 'NOT_STATED']) {
            await declareGameStudy(ctx, study.id, { ...files, termsBarAnalysis: answer });
            await expect(withActGrant(ctx, study.id, 'SCREEN_CAPTURE', playTarget('2026-12-30'), async (_db, grant) => grant.act)).resolves.toBe('SCREEN_CAPTURE');
        }
        await deleteGameStudy(ctx, study.id, { appData: null });
    });

    it('a declaration is appended and the newest counts; none is ever edited, and a study\'s ground, way and folder never change', async () => {
        const ctx = workspaceCtx(a);
        const study = await createGameStudy(ctx, { title: 'Twice declared', version: '1', basis: 'OWN_WORK', mode: 'PLAY' });
        const first = await declareGameStudy(ctx, study.id, { lawfulCopy: true, noDuty: true, country: 'BULGARIA' });
        const second = await declareGameStudy(ctx, study.id, { lawfulCopy: true, noDuty: true, country: 'OTHER_EU' });
        expect((await getGameStudy(ctx, study.id)).declaration).toMatchObject({ id: second.id, country: 'OTHER_EU' });
        expect(await prisma.evidenceDeclaration.count({ where: { studyId: study.id } })).toBe(2);
        // For every role, the owner included.
        await expect(prisma.$executeRaw`UPDATE "EvidenceDeclaration" SET "country" = 'US' WHERE "id" = ${first.id}`).rejects.toThrow(/EVIDENCE_DECLARATION_APPEND_ONLY/);
        // And app_user holds neither the update nor the delete.
        const asAppUser = (sql: string) =>
            prisma.$transaction(async (tx) => {
                await tx.$executeRaw`SET LOCAL ROLE app_user`;
                await tx.$executeRaw`SELECT set_config('app.workspace_id', ${a.workspaceId}, true), set_config('app.evidence_room', 'open', true)`;
                await tx.$executeRawUnsafe(sql, first.id);
            });
        await expect(asAppUser(`UPDATE "EvidenceDeclaration" SET "country" = 'US' WHERE "id" = $1`)).rejects.toThrow(/permission denied/);
        await expect(asAppUser(`DELETE FROM "EvidenceDeclaration" WHERE "id" = $1`)).rejects.toThrow(/permission denied/);
        for (const change of [`"basis" = 'OBSERVE_ONLY'`, `"mode" = 'FILES'`, `"folderId" = '${'c'.repeat(32)}'`]) {
            await expect(prisma.$executeRawUnsafe(`UPDATE "EvidenceStudy" SET ${change} WHERE "id" = $1`, study.id)).rejects.toThrow(/EVIDENCE_STUDY_FIXED/);
        }
        await deleteGameStudy(ctx, study.id, { appData: null });
    });

    it('a workspace holds so many studies and no more, and a reader or a collaborator none at all', async () => {
        const crowded = await createAccount();
        const ctx = workspaceCtx(crowded);
        for (let i = 0; i < STUDIES_PER_WORKSPACE_MAX; i += 1) await createGameStudy(ctx, { title: `Study ${i}`, version: '1', basis: 'OBSERVE_ONLY', mode: 'PLAY' });
        await expect(createGameStudy(ctx, { title: 'One too many', version: '1', basis: 'OBSERVE_ONLY', mode: 'PLAY' })).rejects.toMatchObject({ status: 409, details: { reason: 'STUDIES_FULL', max: STUDIES_PER_WORKSPACE_MAX } });
        const listed = await listGameStudies(ctx);
        expect([listed.studies.length, listed.truncated]).toEqual([STUDIES_PER_WORKSPACE_MAX, false]);
        const reader = await createBareUser();
        await addMember(crowded.workspaceId, reader.id, 'READER');
        await expect(listGameStudies(workspaceCtx({ ...crowded, userId: reader.id }, 'READER'))).rejects.toMatchObject({ status: 403 });
        await expect(createGameStudy(workspaceCtx({ ...crowded, userId: reader.id }, 'READER'), { title: 'x', version: '1', basis: 'OWN_WORK', mode: 'PLAY' })).rejects.toMatchObject({ status: 403 });
    });

    it('a study holds so many parts, pieces of evidence and claims and no more: the writer itself counts, and the bound names what and how many', async () => {
        const ctx = workspaceCtx(a);
        const full = await createGameStudy(ctx, { title: 'A full game', version: '1', basis: 'OBSERVE_ONLY', mode: 'PLAY' });
        await declareGameStudy(ctx, full.id, { lawfulCopy: true, noDuty: true, country: 'OTHER_EU' });
        const own = { workspaceId: a.workspaceId, studyId: full.id };
        // Filled to one short of each bound as the owner, then the last place taken through the door, then one more refused.
        await prisma.evidenceUnit.createMany({ data: Array.from({ length: UNITS_PER_STUDY_MAX - 1 }, (_, i) => ({ ...own, state: 'READ', position: i, sealed: 'ev1:AAAA' })) });
        await prisma.evidenceItem.createMany({ data: Array.from({ length: ITEMS_PER_STUDY_MAX - 1 }, () => ({ ...own, kind: 'PLAY_NOTE', sealed: 'ev1:AAAA' })) });
        await prisma.evidenceClaim.createMany({ data: Array.from({ length: CLAIMS_PER_STUDY_MAX - 1 }, () => ({ ...own, code: 'game:EARN', status: 'INTENT_UNKNOWN', sealed: 'ev1:AAAA', madeBy: 'AUTHOR' })) });
        const write = (what: 'unit' | 'item' | 'claim') =>
            withActGrant(ctx, full.id, 'PLAY_NOTES', playTarget('2026-12-30'), async (db, grant): Promise<string> =>
                what === 'unit'
                    ? (await EvidenceUnitRepository.create(db, grant, a.workspaceId, full.id, { state: 'READ', position: UNITS_PER_STUDY_MAX, sealed: 'ev1:AAAA' })).id
                    : what === 'item'
                      ? (await EvidenceItemRepository.create(db, grant, a.workspaceId, full.id, { kind: 'PLAY_NOTE', sealed: 'ev1:AAAA' })).id
                      : (await EvidenceClaimRepository.create(db, grant, a.workspaceId, full.id, { code: 'game:EARN', status: 'INTENT_UNKNOWN', sealed: 'ev1:AAAA', madeBy: 'AUTHOR', itemIds: [] })).id,
            );
        for (const [what, plural, max] of [['unit', 'units', UNITS_PER_STUDY_MAX], ['item', 'items', ITEMS_PER_STUDY_MAX], ['claim', 'claims', CLAIMS_PER_STUDY_MAX]] as const) {
            await write(what);
            await expect(write(what)).rejects.toMatchObject({ status: 409, details: { reason: 'STUDY_FULL', what: plural, max } });
        }
        expect([await prisma.evidenceUnit.count({ where: own }), await prisma.evidenceItem.count({ where: own }), await prisma.evidenceClaim.count({ where: own })]).toEqual([UNITS_PER_STUDY_MAX, ITEMS_PER_STUDY_MAX, CLAIMS_PER_STUDY_MAX]);
        await deleteGameStudy(ctx, full.id, { appData: null });
    });
});

describe('no word of a studied game leaves the room', () => {
    it('is read back by its author, whole', async () => {
        const study = await getGameStudy(workspaceCtx(a), mine.studyId);
        expect(study).toMatchObject({ title: `Lanternfall ${MARKER}`, version: `1.0 ${MARKER}`, platform: `desk ${MARKER}`, store: `shop ${MARKER}`, basis: 'OWN_WORK', mode: 'FILES', counts: { units: 1, items: 1, claims: 1 } });
        expect(study.declaration?.details).toEqual({ rightsHolderName: `holder ${MARKER}`, thirdPartyParts: [`plugin ${MARKER}`], codeLicence: `licence ${MARKER}`, files: [{ path: `game/${MARKER}.pak`, sha256: 'ab'.repeat(32) }] });
    });

    it('no column of any table holds a word of it, a file\'s plain hash or the study\'s key as themselves', async () => {
        const rows = await everyRow(a.workspaceId);
        const text = JSON.stringify(rows);
        expect(text.toLowerCase()).not.toContain(MARKER.toLowerCase());
        expect(text).not.toContain('ab'.repeat(32));
        for (const table of ['EvidenceStudy', 'EvidenceDeclaration', 'EvidenceUnit', 'EvidenceItem', 'EvidenceClaim']) {
            for (const row of rows[table]) expect(String(row.sealed)).toMatch(/^ev1:[A-Za-z0-9+/=]+$/);
        }
        // The key is under the workspace's data key, like any column of the manifest.
        for (const row of rows.EvidenceKey) expect(String(row.studyKey)).toMatch(/^v2:/);
        // The same title in another workspace keys differently: the hash is the workspace's own.
        const twin = await createGameStudy(workspaceCtx(b), { title: `Lanternfall ${MARKER}`, version: '9', basis: 'OWN_WORK', mode: 'PLAY' });
        const again = await createGameStudy(workspaceCtx(a), { title: `  LANTERNFALL — ${MARKER}! `, version: '9', basis: 'OWN_WORK', mode: 'PLAY' });
        const keyOf = async (id: string) => (await prisma.evidenceStudy.findUniqueOrThrow({ where: { id }, select: { oneGameKey: true } })).oneGameKey;
        expect(await keyOf(again.id)).toBe(await keyOf(mine.studyId));
        expect(await keyOf(twin.id)).not.toBe(await keyOf(mine.studyId));
        await deleteGameStudy(workspaceCtx(b), twin.id, { appData: null });
        await deleteGameStudy(workspaceCtx(a), again.id, { appData: null });
    });

    it('nor the audit trail, which holds a ground, a country, a code and counts', async () => {
        const trail = await prisma.auditLog.findMany({ where: { workspaceId: a.workspaceId, action: { startsWith: 'GAME_STUDY_' } }, select: { action: true, entityType: true, detailsJson: true } });
        expect(new Set(trail.map((r) => r.action))).toEqual(new Set(['GAME_STUDY_CREATED', 'GAME_STUDY_DECLARED', 'GAME_STUDY_REFUSED', 'GAME_STUDY_DELETED']));
        const text = JSON.stringify(trail);
        expect(text.toLowerCase()).not.toContain(MARKER.toLowerCase());
        expect(text).not.toContain('ab'.repeat(32));
        expect(trail.find((r) => r.action === 'GAME_STUDY_DECLARED')?.detailsJson).toEqual({ basis: 'OWN_WORK', country: 'BULGARIA', declarationId: mine.declarationId });
        const keys = new Set(trail.flatMap((r) => Object.keys((r.detailsJson ?? {}) as object)));
        expect([...keys].sort()).toEqual(['act', 'basis', 'claims', 'code', 'country', 'declarationId', 'items', 'mode']);
    });

    it('nor the workspace export, a book\'s bundle or its search', async () => {
        const ctx = workspaceCtx(a);
        const passphrase = 'correct horse battery staple'; // pragma: allowlist secret
        const chunks: Buffer[] = [];
        const reader = (await startWorkspaceExport(ctx, { passphrase })).stream.getReader();
        for (;;) {
            const { done, value } = await reader.read();
            if (done) break;
            chunks.push(Buffer.from(value));
        }
        const files = readAe2Zip(Buffer.concat(chunks), passphrase);
        expect(files.size).toBeGreaterThan(3);
        for (const [name, bytes] of files) {
            expect(name.toLowerCase()).not.toContain('evidence');
            const text = bytes.toString('utf8');
            expect([name, text.toLowerCase().includes(MARKER.toLowerCase())]).toEqual([name, false]);
            for (const id of inTheRoomAlone(mine)) expect([name, text.includes(id)]).toEqual([name, false]);
        }
        // The archive says what it leaves out.
        expect([...files].find(([name]) => /readme/i.test(name))?.[1].toString('utf8')).toMatch(/stud(y|ies) of (a )?games?/i);
        const bundle = await exportBibleBundle(ctx, bookId);
        expect(Buffer.from(bundle.bytes).toString('latin1').toLowerCase()).not.toContain(MARKER.toLowerCase());
        const found = await searchBook(ctx, bookId, { q: MARKER });
        expect([found.emptyQuery, found.hits, found.totalHits]).toEqual([false, [], 0]);
    });
});

describe('a dump', () => {
    const url = (() => {
        const u = new URL(process.env.DATABASE_URL!);
        u.searchParams.delete('schema');
        return u.toString();
    })();
    const container = process.env.PG_TOOLS_CONTAINER || null;
    /** pg_dump and pg_restore of the server's major version: from PATH, or in CI's Postgres container. Missing tools fail the test. */
    function tool(name: 'pg_dump' | 'pg_restore', args: string[], input?: Buffer): Buffer {
        const r = container ? spawnSync('docker', ['exec', '-i', container, name, ...args], { input, maxBuffer: 4 * 1024 * 1024 * 1024 }) : spawnSync(name, args, { input, maxBuffer: 4 * 1024 * 1024 * 1024 });
        if (r.error) throw new Error(`${name} could not run (${container ? `in container ${container}` : 'from PATH'}): ${r.error.message}`);
        if (r.status !== 0) throw new Error(`${name} failed (${r.status}): ${r.stderr.toString('utf8').slice(0, 2000)}`);
        return r.stdout;
    }
    /** A custom-format dump is compressed, so a search of the file proves nothing: its text is what `pg_restore -f -` writes. */
    const textOf = (dump: Buffer): string => tool('pg_restore', ['--file=-'], dump).toString('utf8');
    /** A row's own text is sealed, so it is looked for by what only the room holds of it: ids, the folder's name, and each sealed column and key exactly as stored. */
    const planted = async (): Promise<string[]> => [...inTheRoomAlone(mine), ...(await sealedOf(a.workspaceId))];

    it('the pattern is the one spelling, and the flag is made from it', () => {
        expect(EVIDENCE_DUMP_PATTERN).toBe('"Evidence"*');
        expect(EVIDENCE_DUMP_EXCLUDE).toBe('--exclude-table-data="Evidence"*');
    });

    it('of the whole database, taken with that spelling, holds the tables and not one of their rows; every other table\'s rows are there', async () => {
        const text = textOf(tool('pg_dump', ['--format=custom', '--no-password', EVIDENCE_DUMP_EXCLUDE, `--dbname=${url}`]));
        for (const table of EVIDENCE_TABLES) {
            expect([table, text.includes(`CREATE TABLE public."${table}"`)]).toEqual([table, true]);
            expect([table, new RegExp(`^COPY public\\."${table}" `, 'm').test(text)]).toEqual([table, false]);
        }
        const rows = await planted();
        expect(rows.length).toBeGreaterThan(10);
        for (const id of rows) expect([id.slice(0, 24), text.includes(id)]).toEqual([id.slice(0, 24), false]);
        // A dump that held nothing would pass the lines above: this workspace's own row is in it.
        expect(text).toMatch(/^COPY public\."Workspace" /m);
        expect(text.includes(a.workspaceId)).toBe(true);
    });

    it.each([
        ['folded to lower case', `--exclude-table-data=Evidence*`],
        ['the star taken as a letter', `--exclude-table-data="Evidence*"`],
    ])('taken with the wrong spelling (%s) prints no error and holds every planted row', async (_why, wrong) => {
        // Narrowed to the room's own tables, which is where the difference is; the flag under test is the same.
        const text = textOf(tool('pg_dump', ['--format=custom', '--no-password', '--table="Evidence"*', wrong, `--dbname=${url}`]));
        for (const table of EVIDENCE_TABLES) expect([table, new RegExp(`^COPY public\\."${table}" `, 'm').test(text)]).toEqual([table, true]);
        const rows = await planted();
        for (const id of rows) expect([id.slice(0, 24), text.includes(id)]).toEqual([id.slice(0, 24), true]);
        // And the right spelling over the same narrowed dump holds none: the two differ in the pattern alone.
        const right = textOf(tool('pg_dump', ['--format=custom', '--no-password', '--table="Evidence"*', EVIDENCE_DUMP_EXCLUDE, `--dbname=${url}`]));
        for (const id of rows) expect([id.slice(0, 24), right.includes(id)]).toEqual([id.slice(0, 24), false]);
    });

    /**
     * deploy/backup/backup.sh's own `snapshot_dump`, run with its database tools pointed here: the dump it takes holds no
     * evidence row, its row counts name no evidence table, and a restore of the dump holds exactly the counted rows (what
     * the restore drill's scripts/restore-verify.ts compares) with every evidence table there and empty.
     */
    it('taken by the backup script holds none of their rows, its counts leave the same tables out, and a restore of it agrees with the counts', async () => {
        const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'ink-evidence-backup-'));
        const scratch = `${new URL(process.env.DATABASE_URL!).pathname.slice(1)}_evidence_${process.pid}`;
        const scratchUrl = (() => {
            const u = new URL(url);
            u.pathname = `/${scratch}`;
            return u.toString();
        })();
        let restored: ReturnType<typeof createDatabase>['client'] | null = null;
        try {
            const dumpFile = path.join(dir, 'db.dump');
            // The tools as the other tests take them (PATH, or CI's container), the dump read from its file: pg_restore stops
            // reading a large dump on a pipe once it has what it needs.
            const bash = (body: string, ...args: string[]) => {
                const tools = 'tool() { if [[ -n "${PG_TOOLS_CONTAINER:-}" ]]; then docker exec -i "$PG_TOOLS_CONTAINER" "$@"; else "$@"; fi; }';
                const run = spawnSync('bash', ['-c', ['set -euo pipefail', tools, body].join('\n'), 'evidence', ...args], { cwd: dir, encoding: 'utf8', env: { ...process.env, DUMP_URL: url } });
                expect([run.status, run.stderr]).toEqual([0, '']);
            };
            bash(
                [
                    `source "${path.join(REPO_ROOT, 'deploy/backup/backup.sh')}"`,
                    // The script's own two, as it defines them but for where they connect.
                    'db_psql() { tool psql -X -q -A -t -v ON_ERROR_STOP=1 "--dbname=$DUMP_URL"; }',
                    'db_pg_dump() { tool pg_dump --format=custom --no-password "--dbname=$DUMP_URL" "$@"; }',
                    'snapshot_dump "$1" "$2"',
                ].join('\n'),
                dumpFile,
                path.join(dir, 'counts.tsv'),
            );
            const counts = new Map(
                (await fs.readFile(path.join(dir, 'counts.tsv'), 'utf8'))
                    .split('\n')
                    .filter(Boolean)
                    .map((l) => l.split('\t'))
                    .map(([t, n]) => [t, Number(n)] as const),
            );
            const migrations = counts.get('migrations');
            counts.delete('migrations');
            expect(migrations).toBeGreaterThan(0);

            // The counts name every table of the schema but the room's, and none of the room's.
            const tables = (await prisma.$queryRaw<Array<{ t: string }>>`SELECT c.relname AS t FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace WHERE n.nspname = 'public' AND c.relkind IN ('r', 'p') ORDER BY 1`).map((x) => x.t);
            expect([...counts.keys()].sort()).toEqual(tables.filter((t) => !isEvidenceTable(t)).sort());
            expect(tables.filter(isEvidenceTable).sort()).toEqual([...EVIDENCE_TABLES].sort());
            expect(counts.get('Workspace')).toBeGreaterThan(1);

            bash('tool pg_restore --file=- < "$1" > "$2"', dumpFile, path.join(dir, 'dump.sql'));
            const text = await fs.readFile(path.join(dir, 'dump.sql'), 'utf8');
            for (const table of EVIDENCE_TABLES) expect([table, new RegExp(`^COPY public\\."${table}" `, 'm').test(text)]).toEqual([table, false]);
            const rows = await planted();
            for (const id of rows) expect([id.slice(0, 24), text.includes(id)]).toEqual([id.slice(0, 24), false]);

            // Restored, as the drill restores it: every counted table holds its count, and the room's tables are there, empty.
            await prisma.$executeRawUnsafe(`DROP DATABASE IF EXISTS "${scratch}" WITH (FORCE)`);
            await prisma.$executeRawUnsafe(`CREATE DATABASE "${scratch}"`);
            bash('tool pg_restore --exit-on-error --no-password "--dbname=$2" < "$1"', dumpFile, scratchUrl);
            restored = createDatabase(`${scratchUrl}?schema=public`).client;
            for (const [table, n] of counts) {
                const [{ c }] = await restored.$queryRawUnsafe<Array<{ c: number }>>(`SELECT count(*)::int AS c FROM "${table}"`);
                expect([table, c]).toEqual([table, n]);
            }
            for (const table of EVIDENCE_TABLES) {
                const [{ c }] = await restored.$queryRawUnsafe<Array<{ c: number }>>(`SELECT count(*)::int AS c FROM "${table}"`);
                expect([table, c]).toEqual([table, 0]);
            }
            // While the database dumped holds the planted study.
            const [{ here }] = await prisma.$queryRaw<Array<{ here: number }>>`SELECT count(*)::int AS here FROM "EvidenceStudy" WHERE "id" = ${mine.studyId}`;
            expect(here).toBe(1);
        } finally {
            await restored?.$disconnect();
            await prisma.$executeRawUnsafe(`DROP DATABASE IF EXISTS "${scratch}" WITH (FORCE)`);
            await fs.rm(dir, { recursive: true, force: true });
        }
    });
});

describe('deleting a study', () => {
    it('removes its rows, its key and its folder, keeps its audit rows, and leaves an old copy of a sealed column that nothing opens', async () => {
        const ctx = workspaceCtx(a);
        const doomed = await seedEvidence(ctx, 'doomed');
        const appData = await fs.mkdtemp(path.join(os.tmpdir(), 'ink-evidence-'));
        try {
            for (const id of [doomed.folderId, mine.folderId]) {
                await fs.mkdir(path.join(evidenceFolder(appData, id), 'captures'), { recursive: true });
                await fs.writeFile(path.join(evidenceFolder(appData, id), 'captures', 'raw.bin'), 'a large raw file');
            }
            // An old copy, as a dump or a disk image taken before the deletion would hold it: the sealed text, and the key's row.
            const copy = await prisma.evidenceStudy.findUniqueOrThrow({ where: { id: doomed.studyId }, select: { sealed: true } });
            const key = await runInEvidenceRoom(ctx, (db) => db.evidenceKey.findFirstOrThrow({ where: { studyId: doomed.studyId }, select: { studyKey: true } }));
            expect(openEvidence(copy.sealed, key.studyKey)).toMatchObject({ title: 'Lanternfall doomed' });
            const before = await prisma.auditLog.count({ where: { workspaceId: a.workspaceId, entityId: doomed.studyId } });
            expect(before).toBeGreaterThan(0);

            await deleteGameStudy(ctx, doomed.studyId, { appData });

            for (const table of EVIDENCE_TABLES) {
                const [{ n }] = await prisma.$queryRawUnsafe<Array<{ n: number }>>(`SELECT count(*)::int AS n FROM "${table}" WHERE ${table === 'EvidenceStudy' ? '"id"' : '"studyId"'} = $1`, doomed.studyId);
                expect([table, n]).toEqual([table, 0]);
            }
            expect(await fs.readdir(path.join(appData, 'evidence'))).toEqual([mine.folderId]);
            // The audit rows stay, and say that it went, in counts.
            const trail = await prisma.auditLog.findMany({ where: { workspaceId: a.workspaceId, entityId: doomed.studyId }, select: { action: true, detailsJson: true } });
            expect(trail.length).toBe(before + 1);
            expect(trail.find((r) => r.action === 'GAME_STUDY_DELETED')?.detailsJson).toEqual({ items: 1, claims: 1 });
            // The copy opens under no key that still exists: not a fresh one, not another study's.
            expect(() => openEvidence(copy.sealed, newStudyKey())).toThrow(SealedFileError);
            const others = await runInEvidenceRoom(ctx, (db) => db.evidenceKey.findMany({ select: { studyKey: true } }));
            expect(others.length).toBeGreaterThan(0);
            for (const other of others) expect(() => openEvidence(copy.sealed, other.studyKey)).toThrow(SealedFileError);
            await expect(getGameStudy(ctx, doomed.studyId)).rejects.toMatchObject({ status: 404 });
            await expect(deleteGameStudy(ctx, doomed.studyId, { appData })).rejects.toMatchObject({ status: 404 });
        } finally {
            await fs.rm(appData, { recursive: true, force: true });
        }
    });

    it('a study whose key is gone is answered as gone, never half-read', async () => {
        const ctx = workspaceCtx(a);
        const keyless = await createGameStudy(ctx, { title: 'Keyless', version: '1', basis: 'OWN_WORK', mode: 'PLAY' });
        await prisma.evidenceKey.deleteMany({ where: { studyId: keyless.id } });
        await expect(getGameStudy(ctx, keyless.id)).rejects.toMatchObject({ status: 404 });
        expect((await listGameStudies(ctx)).studies.map((s) => s.id)).not.toContain(keyless.id);
        await prisma.evidenceStudy.delete({ where: { id: keyless.id } });
    });

    it('the owning role, with no room opened, deletes every row of a workspace (the purge\'s way)', async () => {
        const gone = await createAccount();
        await seedEvidence(workspaceCtx(gone), 'purged');
        for (const n of await counts(gone.workspaceId)) expect(n).toBeGreaterThan(0);
        await prisma.evidenceStudy.deleteMany({ where: { workspaceId: gone.workspaceId } });
        expect(await counts(gone.workspaceId)).toEqual(EVIDENCE_TABLES.map(() => 0));
    });
});

describe('the routes', () => {
    it('these are all of them', () => {
        expect(routes.map((r) => r.tail).sort()).toEqual(
            [
                'DELETE /[studyId]',
                'GET /',
                'GET /[studyId]',
                'GET /[studyId]/declaration',
                'POST /',
                'POST /[studyId]/declaration',
                // 17.2's, the play interview (`game-study-play.test.ts`).
                'GET /[studyId]/play',
                'GET /[studyId]/notes/download',
                'PATCH /[studyId]/units/[unitId]',
                'POST /[studyId]/asks/[askId]/answer',
                'POST /[studyId]/asks/[askId]/skip',
                'POST /[studyId]/claims',
                'POST /[studyId]/claims/[claimId]/decision',
                'POST /[studyId]/claims/[claimId]/experiment',
                'POST /[studyId]/notes/[itemId]/correction',
                'POST /[studyId]/sessions',
                'POST /[studyId]/sessions/[sessionId]/stop',
                'POST /[studyId]/units',
                'POST /[studyId]/web-pages',
            ].sort(),
        );
    });

    it('declare, read and delete a study', async () => {
        const made = await call(route('POST /'), '', { title: 'By the routes', version: '1.2', basis: 'OBSERVE_ONLY', mode: 'PLAY' });
        expect(made.status).toBe(201);
        const id = (made.body!.study as { id: string }).id;
        expect((await call(route('GET /[studyId]/declaration'), id)).body).toEqual({ declaration: null });
        const declared = await call(route('POST /[studyId]/declaration'), id, { lawfulCopy: true, noDuty: true, country: 'OTHER' });
        expect([declared.status, (declared.body!.declaration as { country: string }).country]).toEqual([201, 'OTHER']);
        expect((await call(route('GET /[studyId]'), id)).body).toMatchObject({ study: { id, title: 'By the routes', notes: { allowed: true }, declaration: { country: 'OTHER' } } });
        expect(((await call(route('GET /'), '')).body!.studies as Array<{ id: string }>).map((s) => s.id)).toContain(id);
        const unknown = await call(route('POST /'), '', { title: 'x', version: '1', basis: 'OTHER', mode: 'PLAY' });
        expect(unknown.status).toBe(400);
        const loose = await call(route('POST /'), '', { title: 'x', version: '1', basis: 'OWN_WORK', mode: 'PLAY', because: 'I say so' });
        expect(loose.status).toBe(400);
        const refused = await call(route('POST /[studyId]/declaration'), id, { lawfulCopy: true, noDuty: false, country: 'OTHER' });
        expect([refused.status, (refused.body!.error as { details: unknown }).details]).toEqual([403, { reason: 'DUTY_NOT_TO_LOOK' }]);
        expect((await call(route('DELETE /[studyId]'), id)).status).toBe(204);
        expect((await call(route('GET /[studyId]'), id)).status).toBe(404);
        for (const r of routes.filter((x) => x.tail.includes('[studyId]'))) expect([r.tail, (await call(r, theirs.studyId, { lawfulCopy: true, noDuty: true, country: 'OTHER' })).status]).toEqual([r.tail, 404]);
    });

    it('the hosted edition reads and refuses every write STUDY_LOCAL_ONLY, audited: its tables stay empty', async () => {
        const hosted = await createAccount();
        session.userId = hosted.userId;
        const ask = async (tail: string, studyId: string, body?: unknown) => {
            // eslint-disable-next-line @typescript-eslint/no-require-imports
            const handler = (require(path.join(REPO_ROOT, route(tail).file)) as Record<string, (req: NextRequest, c: { params: Promise<Record<string, string>> }) => Promise<Response>>)[route(tail).method];
            const { url, params } = urlAndParamsFor(route(tail).file, (p) => ({ workspaceSlug: hosted.workspaceSlug, studyId })[p] ?? `probe-${p}`);
            const res = await handler(new NextRequest(`http://localhost${url}`, { method: route(tail).method, headers: { 'content-type': 'application/json', 'x-forwarded-for': '198.51.100.172' }, body: body === undefined ? undefined : JSON.stringify(body) }), { params: Promise.resolve(params) });
            return { status: res.status, body: (await res.json()) as Record<string, unknown> };
        };
        for (const [k, v] of Object.entries(ONLINE)) put(k, v);
        expect((await ask('GET /', '')).body).toMatchObject({ studies: [], truncated: false });
        const made = await ask('POST /', '', { title: 'Hosted', version: '1', basis: 'OWN_WORK', mode: 'PLAY' });
        expect([made.status, (made.body.error as { details: unknown }).details]).toEqual([403, { reason: 'STUDY_LOCAL_ONLY' }]);
        // The id is whatever the caller typed: nothing has looked it up, so the trail does not hold it.
        const typed = `${MARKER}-typed-by-the-caller`;
        const declared = await ask('POST /[studyId]/declaration', typed, { lawfulCopy: true, noDuty: true, country: 'OTHER' });
        expect([declared.status, (declared.body.error as { details: unknown }).details]).toEqual([403, { reason: 'STUDY_LOCAL_ONLY' }]);
        expect(await counts(hosted.workspaceId)).toEqual(EVIDENCE_TABLES.map(() => 0));
        expect(await refusals(hosted.workspaceId)).toEqual([{ code: 'STUDY_LOCAL_ONLY' }, { code: 'STUDY_LOCAL_ONLY' }]);
        const trail = await prisma.auditLog.findMany({ where: { workspaceId: hosted.workspaceId, action: 'GAME_STUDY_REFUSED' }, select: { entityId: true } });
        expect(trail.map((r) => r.entityId)).toEqual([null, null]);
        expect(JSON.stringify(await prisma.auditLog.findMany({ where: { workspaceId: hosted.workspaceId } }))).not.toContain(typed);
    });

    it.each([
        ['the hosted service', { ...HOSTED, ...ONLINE }],
        ['somebody\'s own desktop application', { ...LOCAL, NODE_ENV: 'production', APP_URL: 'http://localhost:3000', NEXTAUTH_URL: 'http://localhost:3000' }],
        ['a packaged build that names the test lane', { ...LOCAL_LANE, INKQUISITOR_PACKAGED: '1', NODE_ENV: 'production', APP_URL: 'http://localhost:3000', NEXTAUTH_URL: 'http://localhost:3000' }],
    ] as Array<[string, Record<string, string | undefined>]>)('while studies are not released, on %s every route is a 404 for the owner of a study, and nothing is written', async (_what, e) => {
        expect(GAME_STUDIES_RELEASED).toBe(false);
        const before = [await counts(a.workspaceId), await prisma.auditLog.count({ where: { workspaceId: a.workspaceId } })];
        for (const [k, v] of Object.entries(e)) put(k, v);
        try {
            for (const r of routes) expect([r.tail, (await call(r, mine.studyId, { title: 'x', version: '1', basis: 'OWN_WORK', mode: 'PLAY', lawfulCopy: true, noDuty: true, country: 'OTHER' })).status]).toEqual([r.tail, 404]);
        } finally {
            put('INKQUISITOR_PACKAGED', kept.INKQUISITOR_PACKAGED);
        }
        expect([await counts(a.workspaceId), await prisma.auditLog.count({ where: { workspaceId: a.workspaceId } })]).toEqual(before);
    });
});

/**
 * THE PLAY INTERVIEW (Phase 17.2; D81, D75), against a real PostgreSQL, in the local edition's test lane:
 *
 *   - a whole sitting: the author plays a game they bought (OBSERVE_ONLY), answers, skips and stops; each answer is a
 *     note of the evidence room, and the interview engine's tables and the bible gain no row; no request leaves the
 *     process, and no model call is logged;
 *   - the next question follows a resource the author marked as got and never as given up, and never asks again what
 *     this study asked in the same words;
 *   - a mark rests on the note's exact words (QUOTE_NOT_IN_NOTE otherwise); a figure needs its unit and a count; a
 *     question about why is stored as not known, "my own reading" a mark the author may add;
 *   - an experiment is offered for a mark that says one thing leads to another, and is three notes and one experiment;
 *   - a note of what a page says keeps its address and never fetches it;
 *   - a correction is a new note; the old one stands;
 *   - "no" to either question of the declaration refuses by its code and no sitting starts; every tool act on a game
 *     someone else sells is refused; a co-author gets the API's ordinary 403, the pages' 404 and no link;
 *   - the author's own copy holds every note and is stored nowhere;
 *   - the hosted edition refuses every play write STUDY_LOCAL_ONLY, before the body is read.
 */
const session: { userId: string | null } = { userId: null };
jest.mock('@/auth', () => ({
    auth: async () => (session.userId ? { user: { id: session.userId, email: 'x@example.test', name: null }, expires: '' } : null),
}));
jest.mock('next-intl/server', () => ({
    getTranslations: async () => (key: string) => `t:${key}`,
    getMessages: async () => ({}),
}));
jest.mock('next/navigation', () => ({
    notFound: () => {
        throw Object.assign(new Error('NEXT_HTTP_ERROR_FALLBACK;404'), { digest: 'NEXT_HTTP_ERROR_FALLBACK;404' });
    },
    redirect: (to: string) => {
        throw Object.assign(new Error('NEXT_REDIRECT'), { digest: `NEXT_REDIRECT;${to}` });
    },
}));

import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { isValidElement, type ReactNode } from 'react';
import { NextRequest } from 'next/server';
import StudiesPage from '@/app/w/[workspaceSlug]/game-studies/page';
import StudyPage from '@/app/w/[workspaceSlug]/game-studies/[studyId]/page';
import SettingsPage from '@/app/w/[workspaceSlug]/settings/page';
import { prisma } from '@/lib/db';
import { EvidenceAskRepository, EvidenceKeyRepository, EvidenceSessionRepository } from '@/app-layer/repositories/evidence.repository';
import { runInEvidenceRoom } from '@/lib/game/evidence/room';
import { sealEvidence } from '@/lib/game/evidence/seal';
import { askForStorage } from '@/lib/game/evidence/storage';
import { ASKS_PER_STUDY_MAX, SESSIONS_PER_STUDY_MAX } from '@/lib/game/evidence/vocabulary';
import { createGameStudy, declareGameStudy, deleteGameStudy, withActGrant } from '@/app-layer/usecases/game-studies';
import {
    addStudyUnit,
    addStudyWebNote,
    answerStudyQuestion,
    correctStudyNote,
    decideStudyClaim,
    downloadStudyNotes,
    getStudyWorkbook,
    markStudyNote,
    recordStudyExperiment,
    setStudyUnitState,
    skipStudyQuestion,
    startStudySession,
    stopStudySession,
    type StudyWorkbook,
} from '@/app-layer/usecases/game-study-play';
import { playTarget } from '@/lib/game/evidence/acts';
import { wordTemplate, playTemplate } from '@/lib/game/evidence/play-questions';
import { STUDY_ACTS } from '@/lib/game/evidence/rights';
import { EVIDENCE_TABLES } from '@/lib/game/evidence/room';
import { exportsOf, readRoute, routeHandlerFiles, urlAndParamsFor } from '../helpers/api-routes';
import { ONLINE, LOCAL_LANE, runInLocalLane } from '../helpers/edition';
import { REPO_ROOT } from '../helpers/repo-files';
import { createAccount, createBareUser, workspaceCtx } from '../helpers/workspaces';

jest.setTimeout(5 * 60 * 1000);

const FOLDER = 'src/app/api/w/[workspaceSlug]/game-studies';
const routes = routeHandlerFiles()
    .filter((f) => f.startsWith(`${FOLDER}/`))
    .flatMap((file) => exportsOf(readRoute(file), file).handlers.map((h) => ({ file, method: h.method, tail: `${h.method} ${file.slice(FOLDER.length).replace('/route.ts', '') || '/'}` })));
const PLAY_ROUTES = routes.filter((r) => !['GET /', 'POST /', 'GET /[studyId]', 'DELETE /[studyId]', 'GET /[studyId]/declaration', 'POST /[studyId]/declaration'].includes(r.tail));

type Account = Awaited<ReturnType<typeof createAccount>>;
let a: Account;
const kept = { ...process.env };
const put = (k: string, v: string | undefined): void => {
    if (v === undefined) delete process.env[k];
    else Object.assign(process.env, { [k]: v });
};

runInLocalLane();
beforeAll(async () => {
    a = await createAccount();
    session.userId = a.userId;
});
afterEach(() => {
    for (const [k, v] of Object.entries(LOCAL_LANE)) put(k, v);
    put('NODE_ENV', kept.NODE_ENV);
    session.userId = a.userId;
});
afterAll(() => prisma.$disconnect());

const DAY = '2026-12-29';

/** A study of a game the author bought, declared: two yeses. */
async function boughtGame(ctx = workspaceCtx(a), title = 'Saltmarsh Lanterns'): Promise<string> {
    const study = await createGameStudy(ctx, { title, version: '1.4', platform: 'desk', store: 'a shop', basis: 'OBSERVE_ONLY', mode: 'PLAY' });
    await declareGameStudy(ctx, study.id, { lawfulCopy: true, noDuty: true, country: 'OTHER_EU' });
    return study.id;
}

const askNow = (w: StudyWorkbook) => {
    if (!w.open?.ask) throw new Error('no question asked now');
    return w.open.ask;
};
const noteOf = (w: StudyWorkbook, askId: string) => w.notes.find((n) => n.askId === askId)!;

/** Every row of the workspace in every table that is not the room's and that a sitting must leave alone. */
async function designRoom(workspaceId: string): Promise<number[]> {
    return [
        await prisma.interviewSession.count({ where: { workspaceId } }),
        await prisma.question.count({ where: { workspaceId } }),
        await prisma.answer.count({ where: { workspaceId } }),
        await prisma.bibleEntryVersion.count({ where: { workspaceId } }),
        await prisma.aiCallLog.count({ where: { workspaceId } }),
    ];
}
const roomCounts = async (workspaceId: string): Promise<Record<string, number>> =>
    Object.fromEntries(await Promise.all(EVIDENCE_TABLES.map(async (t) => [t, Number((await prisma.$queryRawUnsafe<Array<{ n: bigint }>>(`SELECT count(*) AS n FROM "${t}" WHERE "workspaceId" = $1`, workspaceId))[0]!.n)] as const)));

async function call(account: Account, tail: string, studyId: string, body?: unknown, raw?: string): Promise<{ status: number; body: Record<string, unknown> | null; text: string }> {
    const r = routes.find((x) => x.tail === tail);
    if (!r) throw new Error(`no route ${tail}`);
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const handler = (require(path.join(REPO_ROOT, r.file)) as Record<string, (req: NextRequest, c: { params: Promise<Record<string, string>> }) => Promise<Response>>)[r.method];
    const { url, params } = urlAndParamsFor(r.file, (p) => ({ workspaceSlug: account.workspaceSlug, studyId })[p] ?? `probe-${p}`);
    const res = await handler(new NextRequest(`http://localhost${url}`, { method: r.method, headers: { 'content-type': 'application/json', 'x-forwarded-for': '198.51.100.181' }, body: r.method === 'GET' ? undefined : (raw ?? (body === undefined ? undefined : JSON.stringify(body))) }), { params: Promise.resolve(params) });
    const text = await res.text();
    let parsed: Record<string, unknown> | null = null;
    try {
        parsed = text ? (JSON.parse(text) as Record<string, unknown>) : null;
    } catch {
        parsed = null;
    }
    return { status: res.status, body: parsed, text };
}

function elementsOf(node: ReactNode): Array<{ props: Record<string, unknown> }> {
    const out: Array<{ props: Record<string, unknown> }> = [];
    const walk = (n: unknown): void => {
        if (Array.isArray(n)) return n.forEach(walk);
        if (!isValidElement(n)) return;
        const props = n.props as Record<string, unknown>;
        out.push({ props });
        walk(props.children);
    };
    walk(node);
    return out;
}
const digestOf = (e: unknown): string | undefined => (e as { digest?: string }).digest;

describe('a sitting', () => {
    it('asks, keeps each answer as a note of the room, and leaves the interview engine, the bible and the network alone', async () => {
        const ctx = workspaceCtx(a);
        const studyId = await boughtGame(ctx);
        const fetchSpy = jest.spyOn(globalThis, 'fetch');
        const before = await designRoom(a.workspaceId);
        try {
            let w = await addStudyUnit(ctx, studyId, { name: 'the salt flats' });
            expect(w.units).toMatchObject([{ name: 'the salt flats', state: 'CUT', discussed: false }]);
            w = await startStudySession(ctx, studyId, { unitId: w.units[0]!.id, lengthMode: 'QUESTIONS', questions: 5, captured: DAY });
            expect(w.open?.session).toMatchObject({ lengthMode: 'QUESTIONS', questionsMax: 5, captured: DAY, state: 'OPEN' });
            const first = askNow(w);
            expect([first.templateKey, first.text]).toEqual(['ten.most_often', 'What did you do most often in the last ten minutes?']);
            await expect(startStudySession(ctx, studyId, { unitId: null, lengthMode: 'UNTIL_STOPPED', captured: DAY })).rejects.toMatchObject({ status: 409, details: { reason: 'SESSION_OPEN' } });
            // The day of the play is the author's own: UTC's tomorrow is someone's today, the day after is nobody's.
            const utcDay = (ahead: number) => new Date(Date.now() + ahead * 86_400_000).toISOString().slice(0, 10);
            await expect(addStudyWebNote(ctx, studyId, { address: 'https://example.test/x', readOn: utcDay(2), words: 'ahead' })).rejects.toMatchObject({ status: 400, details: { reason: 'SESSION_DATE_AHEAD' } });
            expect((await addStudyWebNote(ctx, studyId, { address: 'https://example.test/x', readOn: utcDay(1), words: 'east of here it is already today' })).notes.some((n) => n.kind === 'WEB_PAGE')).toBe(true);

            w = await answerStudyQuestion(ctx, studyId, first.id, { text: 'I gathered reeds and sold them at the jetty for copper.' });
            const second = askNow(w);
            expect(second.templateKey).toBe('ten.cost');
            await expect(answerStudyQuestion(ctx, studyId, first.id, { text: 'again' })).rejects.toMatchObject({ status: 409, details: { reason: 'QUESTION_ANSWERED' } });
            w = await answerStudyQuestion(ctx, studyId, second.id, { text: 'Each bundle of reeds took a lantern of oil to find in the fog.', marks: { gameWords: ['a lantern of oil'], othersWords: [] }, picture: { at: '00:41', file: '' } });
            const third = askNow(w);
            w = await skipStudyQuestion(ctx, studyId, third.id);
            const fourth = askNow(w);
            w = await answerStudyQuestion(ctx, studyId, fourth.id, { text: 'Copper, and once a map of the marsh.' });
            const fifth = askNow(w);
            w = await answerStudyQuestion(ctx, studyId, fifth.id, { text: 'The fifth answer ends the sitting.' });
            // Five questions asked: the sitting is over by itself.
            expect(w.open).toBeNull();
            expect(w.sessions[0]).toMatchObject({ state: 'DONE', asked: 5, answered: 4 });
            expect(w.asks.map((x) => x.state)).toEqual(['ANSWERED', 'ANSWERED', 'SKIPPED', 'ANSWERED', 'ANSWERED']);
            expect(new Set(w.asks.map((x) => x.text)).size).toBe(5);
            const marked = noteOf(w, second.id);
            expect(marked).toMatchObject({ kind: 'PLAY_NOTE', question: 'What did it cost?', date: DAY, picture: { at: '00:41', file: '' } });
            expect(marked.marks.gameWords.map((s) => marked.text.slice(s.start, s.end))).toEqual(['a lantern of oil']);
            await expect(answerStudyQuestion(ctx, studyId, fifth.id, { text: 'late' })).rejects.toMatchObject({ status: 409, details: { reason: 'SESSION_ENDED' } });
            // Words the author says the game showed must be in the note.
            const again = await startStudySession(ctx, studyId, { unitId: null, lengthMode: 'UNTIL_STOPPED', captured: DAY });
            await expect(answerStudyQuestion(ctx, studyId, askNow(again).id, { text: 'The tide came in.', marks: { gameWords: ['the moon came out'], othersWords: [] } })).rejects.toMatchObject({ status: 400, details: { reason: 'QUOTE_NOT_IN_NOTE' } });
            w = await stopStudySession(ctx, studyId, again.open!.session.id);
            expect(w.sessions.map((s) => s.state)).toEqual(['DONE', 'STOPPED']);
            // The rows are the room's: a sitting, its questions, the notes.
            const counts = await roomCounts(a.workspaceId);
            expect([counts.EvidenceSession, counts.EvidenceAsk, counts.EvidenceItem]).toEqual([2, 6, 5]);
            const sealed = await prisma.evidenceAsk.findMany({ where: { studyId }, select: { sealed: true, templateKey: true } });
            expect(sealed.every((r) => r.sealed.startsWith('ev1:') && !r.sealed.includes('ten minutes'))).toBe(true);
            expect(JSON.stringify(await prisma.evidenceItem.findMany({ where: { studyId } }))).not.toContain('reeds');
        } finally {
            fetchSpy.mockRestore();
        }
        expect(fetchSpy).not.toHaveBeenCalled();
        expect(await designRoom(a.workspaceId)).toEqual(before);
        await deleteGameStudy(ctx, studyId, { appData: null });
    });
});

describe('the next question', () => {
    it('follows a resource the author got and never gave up, and never asks again what this study asked in the same words', async () => {
        const ctx = workspaceCtx(a);
        const studyId = await boughtGame(ctx, 'Copper Fog');
        let w = await startStudySession(ctx, studyId, { unitId: null, lengthMode: 'UNTIL_STOPPED', captured: DAY });
        w = await answerStudyQuestion(ctx, studyId, askNow(w).id, { text: 'I sold reeds at the jetty and got copper tokens for them.' });
        const note = w.notes[0]!;
        w = await markStudyNote(ctx, studyId, { itemId: note.id, quote: 'got copper tokens', move: 'EARN', slots: { gives: { name: 'copper tokens', kind: 'RESOURCE' } } });
        expect(w.claims).toMatchObject([{ code: 'game:EARN', status: 'OBSERVED', decision: 'PENDING', text: 'got copper tokens', cites: [note.id] }]);
        w = await decideStudyClaim(ctx, studyId, w.claims[0]!.id, { decision: 'KEPT' });
        await expect(decideStudyClaim(ctx, studyId, w.claims[0]!.id, { decision: 'REJECTED' })).rejects.toMatchObject({ status: 409, details: { reason: 'CLAIM_DECIDED' } });
        // The question shown now was picked before the mark; answering it, the picker reads the mark.
        w = await skipStudyQuestion(ctx, studyId, askNow(w).id);
        const follow = askNow(w);
        expect([follow.templateKey, follow.text]).toEqual(['follow.unspent', wordTemplate(playTemplate('follow.unspent')!, 'copper tokens')]);
        w = await skipStudyQuestion(ctx, studyId, follow.id);
        // Skipped, it is not asked again: in this sitting or the next.
        w = await stopStudySession(ctx, studyId, w.open!.session.id);
        w = await startStudySession(ctx, studyId, { unitId: null, lengthMode: 'UNTIL_STOPPED', captured: DAY });
        for (let i = 0; i < 12 && w.open?.ask; i++) w = await skipStudyQuestion(ctx, studyId, askNow(w).id);
        const texts = w.asks.map((x) => x.text.toLowerCase().replace(/\s+/g, ' '));
        expect(texts.length).toBeGreaterThan(14);
        expect(new Set(texts).size).toBe(texts.length);
        await deleteGameStudy(ctx, studyId, { appData: null });
    });
});

describe('a mark', () => {
    it('rests on the note\'s own words, fills its move\'s slots, and a figure carries its unit, its count, the version and the platform', async () => {
        const ctx = workspaceCtx(a);
        const studyId = await boughtGame(ctx, 'Reed Ledger');
        let w = await startStudySession(ctx, studyId, { unitId: null, lengthMode: 'UNTIL_STOPPED', captured: DAY });
        w = await answerStudyQuestion(ctx, studyId, askNow(w).id, { text: 'A lantern refill cost 12 copper every time I tried.' });
        const note = w.notes[0]!;
        const mark = (over: Record<string, unknown>) => markStudyNote(ctx, studyId, { itemId: note.id, quote: 'cost 12 copper', move: 'SPEND', slots: { takes: { name: 'copper', kind: 'RESOURCE' } }, ...over });
        await expect(mark({ quote: 'cost thirteen copper' })).rejects.toMatchObject({ status: 400, details: { reason: 'QUOTE_NOT_IN_NOTE' } });
        await expect(mark({ number: { value: 12, samples: 3 } })).rejects.toMatchObject({ status: 400, details: { reason: 'NUMBER_INCOMPLETE', missing: ['unit'] } });
        await expect(mark({ number: { value: 12, unit: 'copper' } })).rejects.toMatchObject({ status: 400, details: { reason: 'NUMBER_INCOMPLETE', missing: ['samples'] } });
        await expect(mark({ slots: {} })).rejects.toMatchObject({ status: 400, details: { reason: 'SLOT_REQUIRED', slots: ['takes'] } });
        await expect(mark({ slots: { takes: { name: 'copper', kind: 'PLACE' } } })).rejects.toMatchObject({ status: 400, details: { reason: 'SLOT_KIND_NOT_ACCEPTED' } });
        await expect(mark({ slots: { takes: { name: 'copper', kind: 'RESOURCE' }, nonsense: { name: 'x', kind: 'RESOURCE' } } })).rejects.toMatchObject({ status: 400, details: { reason: 'SLOT_UNKNOWN' } });
        await expect(mark({ move: 'TURN_INTO', slots: { takes: { name: 'Copper  coin', kind: 'RESOURCE' }, gives: { name: 'copper coin', kind: 'RESOURCE' } } })).rejects.toMatchObject({ status: 400, details: { reason: 'SAME_TAKES_AND_GIVES' } });
        expect(await prisma.evidenceClaim.count({ where: { studyId } })).toBe(0);
        // Folded, the words are found too (quotes and spaces aside), and the claim's words are the note's own.
        w = await mark({ quote: 'A lantern  refill cost 12 copper', number: { value: 12, unit: 'copper', samples: 3 } });
        expect(w.claims[0]).toMatchObject({ text: 'A lantern refill cost 12 copper', number: { value: 12, unit: 'copper', samples: 3, gameVersion: '1.4', platform: 'desk' }, quote: { itemId: note.id, start: 0 } });
        await deleteGameStudy(ctx, studyId, { appData: null });
    });

    it('on an answer about why is not known, and "my own reading" is the author\'s to add', async () => {
        const ctx = workspaceCtx(a);
        const studyId = await boughtGame(ctx, 'Why Marsh');
        let w = await startStudySession(ctx, studyId, { unitId: null, lengthMode: 'UNTIL_STOPPED', captured: DAY });
        w = await answerStudyQuestion(ctx, studyId, askNow(w).id, { text: 'I spent copper on oil and it gave me light.' });
        w = await markStudyNote(ctx, studyId, { itemId: w.notes[0]!.id, quote: 'spent copper on oil', move: 'TURN_INTO', slots: { takes: { name: 'copper', kind: 'RESOURCE' }, gives: { name: 'oil', kind: 'RESOURCE' } } });
        await decideStudyClaim(ctx, studyId, w.claims[0]!.id, { decision: 'KEPT' });
        // Skip on until the questions about why come round.
        w = await getStudyWorkbook(ctx, studyId);
        for (let i = 0; i < 60 && w.open?.ask && w.open.ask.group !== 'WHY'; i++) w = await skipStudyQuestion(ctx, studyId, askNow(w).id);
        const why = askNow(w);
        expect([why.group, why.intent]).toEqual(['WHY', true]);
        w = await answerStudyQuestion(ctx, studyId, why.id, { text: 'I think the fog is there so that oil always runs short.' });
        const note = noteOf(w, why.id);
        w = await markStudyNote(ctx, studyId, { itemId: note.id, quote: 'oil always runs short', move: 'RAISE_THE_PRESSURE', slots: { cause: { name: 'the fog', kind: 'RULE' } }, ownReading: true });
        expect(w.claims.find((c) => c.quote?.itemId === note.id)).toMatchObject({ status: 'INTENT_UNKNOWN', ownReading: true, cites: [note.id] });
        await deleteGameStudy(ctx, studyId, { appData: null });
    });
});

describe('a study\'s bounds', () => {
    it('holds so many sittings and questions and no more: the writers count, and no sitting starts that could ask nothing', async () => {
        const ctx = workspaceCtx(a);
        const studyId = await boughtGame(ctx, 'Crowded Marsh');
        const own = { workspaceId: a.workspaceId, studyId };
        const key = await runInEvidenceRoom(ctx, (db) => EvidenceKeyRepository.find(db, a.workspaceId, studyId));
        const ended = { lengthMode: 'UNTIL_STOPPED', state: 'STOPPED', endedAt: new Date(), captured: new Date(`${DAY}T00:00:00.000Z`) };
        await prisma.evidenceSession.createMany({ data: Array.from({ length: SESSIONS_PER_STUDY_MAX - 2 }, (_, i) => ({ ...own, ...ended, id: `${studyId}s${i}`, position: i })) });
        // Every question but one asked already, in the first sitting.
        const asked = sealEvidence(askForStorage({ text: 'What was asked before?' }), key!);
        await prisma.evidenceAsk.createMany({ data: Array.from({ length: ASKS_PER_STUDY_MAX - 1 }, (_, i) => ({ ...own, sessionId: `${studyId}s0`, position: i, templateKey: 'ten.most_often', sealed: asked, state: 'SKIPPED' })) });
        // The last question there is room for is asked; the sitting then ends, and the next is refused before it is written.
        let w = await startStudySession(ctx, studyId, { unitId: null, lengthMode: 'UNTIL_STOPPED', captured: DAY });
        expect(w.open?.ask).not.toBeNull();
        w = await skipStudyQuestion(ctx, studyId, w.open!.ask!.id);
        expect([w.open, w.sessions.at(-1)?.state]).toEqual([null, 'DONE']);
        await expect(startStudySession(ctx, studyId, { unitId: null, lengthMode: 'UNTIL_STOPPED', captured: DAY })).rejects.toMatchObject({ status: 409, details: { reason: 'STUDY_FULL', what: 'asks', max: ASKS_PER_STUDY_MAX } });
        expect(await prisma.evidenceSession.count({ where: own })).toBe(SESSIONS_PER_STUDY_MAX - 1);
        // The writers themselves: a sitting past its bound, and a question past its, whoever calls.
        const write = (what: 'session' | 'ask') =>
            withActGrant(ctx, studyId, 'PLAY_NOTES', playTarget(DAY), async (db, grant) =>
                what === 'session'
                    ? EvidenceSessionRepository.create(db, grant, a.workspaceId, studyId, { position: SESSIONS_PER_STUDY_MAX + 5, unitId: null, lengthMode: 'UNTIL_STOPPED', questionsMax: null, captured: new Date(`${DAY}T00:00:00.000Z`) })
                    : EvidenceAskRepository.create(db, grant, a.workspaceId, studyId, { sessionId: `${studyId}s0`, position: ASKS_PER_STUDY_MAX + 5, templateKey: 'ten.cost', sealed: asked }),
            );
        await expect(write('ask')).rejects.toMatchObject({ status: 409, details: { reason: 'STUDY_FULL', what: 'asks', max: ASKS_PER_STUDY_MAX } });
        await prisma.evidenceSession.updateMany({ where: { ...own, state: 'OPEN' }, data: { state: 'STOPPED', endedAt: new Date() } });
        await write('session');
        await expect(write('session')).rejects.toMatchObject({ status: 409, details: { reason: 'STUDY_FULL', what: 'sessions', max: SESSIONS_PER_STUDY_MAX } });
        await deleteGameStudy(ctx, studyId, { appData: null });
    });
});

describe('an experiment', () => {
    it('is offered where a mark says one thing leads to another: three notes and one experiment, the strongest evidence for a cause', async () => {
        const ctx = workspaceCtx(a);
        const studyId = await boughtGame(ctx, 'Tide Trials');
        let w = await startStudySession(ctx, studyId, { unitId: null, lengthMode: 'UNTIL_STOPPED', captured: DAY });
        w = await answerStudyQuestion(ctx, studyId, askNow(w).id, { text: 'Reeds turned into copper at the jetty. Someone showed me the knot.' });
        const note = w.notes[0]!;
        w = await markStudyNote(ctx, studyId, { itemId: note.id, quote: 'Reeds turned into copper', move: 'TURN_INTO', slots: { takes: { name: 'reeds', kind: 'RESOURCE' }, gives: { name: 'copper', kind: 'RESOURCE' } } });
        w = await markStudyNote(ctx, studyId, { itemId: note.id, quote: 'Someone showed me the knot', move: 'SHOW_HOW', slots: { skill: { name: 'the knot', kind: 'SKILL' } } });
        const [cause, lesson] = [w.claims.find((c) => c.move === 'TURN_INTO')!, w.claims.find((c) => c.move === 'SHOW_HOW')!];
        expect([cause.offersExperiment, lesson.offersExperiment]).toEqual([true, false]);
        await expect(recordStudyExperiment(ctx, studyId, lesson.id, { question: 'Does it?', steps: ['tie it'], tries: ['a', 'b', 'c'] })).rejects.toMatchObject({ status: 409, details: { reason: 'EXPERIMENT_NOT_OFFERED' } });
        const utcDay = (ahead: number) => new Date(Date.now() + ahead * 86_400_000).toISOString().slice(0, 10);
        await expect(recordStudyExperiment(ctx, studyId, cause.id, { question: 'Later?', steps: ['sell'], tries: ['a', 'b', 'c'], on: utcDay(2) })).rejects.toMatchObject({ status: 400, details: { reason: 'SESSION_DATE_AHEAD' } });
        w = await recordStudyExperiment(ctx, studyId, cause.id, { question: 'Do reeds always turn into copper there?', steps: ['Bring ten reeds to the jetty', 'Sell them'], tries: ['Ten reeds, four copper.', 'Ten reeds, four copper.', 'Ten reeds, four copper again.'], on: '2026-12-28' });
        const tested = w.claims.find((c) => c.id === cause.id)!;
        expect([tested.hasExperiment, tested.kindsBehind, tested.cites.length]).toEqual([true, 2, 2]);
        const experiment = w.notes.find((n) => n.kind === 'EXPERIMENT')!;
        expect(experiment.experiment).toMatchObject({ question: 'Do reeds always turn into copper there?', steps: ['Bring ten reeds to the jetty', 'Sell them'] });
        expect(experiment.experiment!.parts.map((id) => w.notes.find((n) => n.id === id)?.kind)).toEqual(['PLAY_NOTE', 'PLAY_NOTE', 'PLAY_NOTE']);
        // The tries are dated by the day the author names: their own clock, not the server's; and the notes stand in the
        // order they were tried (ids drawn in order, for a tie of the time they were written).
        expect(experiment.experiment!.parts.map((id) => w.notes.find((n) => n.id === id)?.date)).toEqual(['2026-12-28', '2026-12-28', '2026-12-28']);
        expect(w.notes.filter((n) => experiment.experiment!.parts.includes(n.id)).map((n) => n.text)).toEqual(['Ten reeds, four copper.', 'Ten reeds, four copper.', 'Ten reeds, four copper again.']);
        expect(w.notes.filter((n) => experiment.experiment!.parts.includes(n.id)).map((n) => n.id)).toEqual(experiment.experiment!.parts);
        // One experiment a mark: what a claim cites stays within its shape, and a second is refused before it is written.
        const items = await prisma.evidenceItem.count({ where: { studyId } });
        await expect(recordStudyExperiment(ctx, studyId, cause.id, { question: 'Again?', steps: ['sell'], tries: ['a', 'b', 'c'] })).rejects.toMatchObject({ status: 409, details: { reason: 'EXPERIMENT_DONE' } });
        // Nor is a rejected mark tested: it counts for nothing.
        w = await markStudyNote(ctx, studyId, { itemId: note.id, quote: 'turned into copper at the jetty', move: 'TURN_INTO', slots: { takes: { name: 'reeds', kind: 'RESOURCE' }, gives: { name: 'coin', kind: 'RESOURCE' } } });
        const dropped = w.claims.find((c) => c.slots.gives?.name === 'coin')!;
        await decideStudyClaim(ctx, studyId, dropped.id, { decision: 'REJECTED' });
        await expect(recordStudyExperiment(ctx, studyId, dropped.id, { question: 'Coin?', steps: ['sell'], tries: ['a', 'b', 'c'] })).rejects.toMatchObject({ status: 409, details: { reason: 'EXPERIMENT_NOT_OFFERED' } });
        expect(await prisma.evidenceItem.count({ where: { studyId } })).toBe(items);
        await deleteGameStudy(ctx, studyId, { appData: null });
    });
});

describe('published writing', () => {
    it('keeps the address, the day and the author\'s words, quotes at most twenty-five words, and fetches nothing', async () => {
        const ctx = workspaceCtx(a);
        const studyId = await boughtGame(ctx, 'Guide Marsh');
        const fetchSpy = jest.spyOn(globalThis, 'fetch');
        try {
            await expect(addStudyWebNote(ctx, studyId, { address: 'http://example.test/guide', readOn: DAY, words: 'It says the fog lifts at dusk.' })).rejects.toMatchObject({ status: 400, details: { reason: 'ADDRESS_INVALID' } });
            await expect(addStudyWebNote(ctx, studyId, { address: 'https://reader:secret@example.test/guide', readOn: DAY, words: 'x' })).rejects.toMatchObject({ status: 400, details: { reason: 'ADDRESS_INVALID' } });
            await expect(addStudyWebNote(ctx, studyId, { address: 'https://example.test/guide', readOn: DAY, words: 'x', quote: Array.from({ length: 26 }, (_, i) => `w${i}`).join(' ') })).rejects.toMatchObject({ status: 400, details: { reason: 'QUOTE_TOO_LONG', max: 25 } });
            const w = await addStudyWebNote(ctx, studyId, { address: 'https://example.test/guide/fog', readOn: DAY, words: 'A guide says the fog lifts at dusk.', quote: 'the fog lifts when the bell rings' });
            expect(w.notes).toMatchObject([{ kind: 'WEB_PAGE', date: DAY, text: 'A guide says the fog lifts at dusk.', web: { address: 'https://example.test/guide/fog', quote: 'the fog lifts when the bell rings', checked: false } }]);
            const stored = await prisma.evidenceItem.findFirstOrThrow({ where: { studyId, kind: 'WEB_PAGE' }, select: { sealed: true } });
            expect(stored.sealed).not.toContain('example.test');
        } finally {
            fetchSpy.mockRestore();
        }
        expect(fetchSpy).not.toHaveBeenCalled();
        await deleteGameStudy(ctx, studyId, { appData: null });
    });
});

describe('a correction', () => {
    it('is a new note naming the old one, which stands; the question now names the new one, and the old one takes no other', async () => {
        const ctx = workspaceCtx(a);
        const studyId = await boughtGame(ctx, 'Second Thoughts');
        let w = await startStudySession(ctx, studyId, { unitId: null, lengthMode: 'UNTIL_STOPPED', captured: DAY });
        const ask = askNow(w);
        w = await answerStudyQuestion(ctx, studyId, ask.id, { text: 'I fished all evening.' });
        const old = w.notes[0]!;
        w = await correctStudyNote(ctx, studyId, old.id, { text: 'I fished all evening, and the bell said "Low tide".', marks: { gameWords: ['Low tide'], othersWords: [] } });
        const fresh = w.notes.find((n) => n.corrects === old.id)!;
        expect(w.notes.find((n) => n.id === old.id)).toMatchObject({ text: 'I fished all evening.', correctedBy: fresh.id });
        expect(w.asks.find((x) => x.id === ask.id)?.noteId).toBe(fresh.id);
        expect([fresh.askId, fresh.sessionId, fresh.date, fresh.question]).toEqual([ask.id, old.sessionId, old.date, old.question]);
        await expect(correctStudyNote(ctx, studyId, old.id, { text: 'again' })).rejects.toMatchObject({ status: 409, details: { reason: 'NOTE_CORRECTED' } });
        await expect(markStudyNote(ctx, studyId, { itemId: old.id, quote: 'I fished all evening', move: 'EARN', slots: { gives: { name: 'fish', kind: 'RESOURCE' } } })).rejects.toMatchObject({ status: 409, details: { reason: 'NOTE_CORRECTED' } });
        expect(await prisma.evidenceItem.count({ where: { studyId } })).toBe(2);
        await deleteGameStudy(ctx, studyId, { appData: null });
    });
});

describe('who may play, and on what ground', () => {
    it('"no" to either question refuses by its code, and no sitting starts until both are yes', async () => {
        const ctx = workspaceCtx(a);
        const study = await createGameStudy(ctx, { title: 'Not Mine', version: '2', basis: 'OBSERVE_ONLY', mode: 'PLAY' });
        await expect(declareGameStudy(ctx, study.id, { lawfulCopy: false, noDuty: true, country: 'US' })).rejects.toMatchObject({ status: 403, details: { reason: 'COPY_NOT_LAWFUL' } });
        await expect(declareGameStudy(ctx, study.id, { lawfulCopy: true, noDuty: false, country: 'US' })).rejects.toMatchObject({ status: 403, details: { reason: 'DUTY_NOT_TO_LOOK' } });
        await expect(startStudySession(ctx, study.id, { unitId: null, lengthMode: 'QUESTIONS', questions: 5, captured: DAY })).rejects.toMatchObject({ status: 403, details: { reason: 'RIGHTS_BASIS_MISSING' } });
        expect(await prisma.evidenceSession.count({ where: { studyId: study.id } })).toBe(0);
        await deleteGameStudy(ctx, study.id, { appData: null });
    });

    it('a game someone else sells is played and noted; every tool act on it is still refused', async () => {
        const ctx = workspaceCtx(a);
        const studyId = await boughtGame(ctx, 'Shop Bought');
        const w = await startStudySession(ctx, studyId, { unitId: null, lengthMode: 'QUESTIONS', questions: 5, captured: DAY });
        expect(w.study).toMatchObject({ basis: 'OBSERVE_ONLY', notes: { allowed: true } });
        for (const act of STUDY_ACTS.filter((x) => x !== 'PLAY_NOTES')) {
            await expect(withActGrant(ctx, studyId, act, playTarget(DAY), async () => 'reached')).rejects.toMatchObject({ status: 403, details: { basis: 'OBSERVE_ONLY', act } });
        }
        await deleteGameStudy(ctx, studyId, { appData: null });
    });

    it('a co-author, a reader and a stranger get the API\'s ordinary answers, and a part is read only when the author says so', async () => {
        const ctx = workspaceCtx(a);
        const studyId = await boughtGame(ctx, 'Shared Shelf');
        let w = await addStudyUnit(ctx, studyId, { name: 'the bell tower' });
        w = await setStudyUnitState(ctx, studyId, w.units[0]!.id, { state: 'READ' });
        expect(w.units[0]!.state).toBe('READ');
        await expect(setStudyUnitState(ctx, studyId, 'cl00000000000000000000000', { state: 'READ' })).rejects.toMatchObject({ status: 400, details: { reason: 'UNIT_UNKNOWN' } });
        const coAuthor = await createBareUser();
        await prisma.workspaceMembership.create({ data: { workspaceId: a.workspaceId, userId: coAuthor.id, role: 'EDITOR', collaboratorKind: 'CO_AUTHOR' } });
        const reader = await createBareUser();
        await prisma.workspaceMembership.create({ data: { workspaceId: a.workspaceId, userId: reader.id, role: 'READER' } });
        for (const who of [coAuthor.id, reader.id]) {
            session.userId = who;
            for (const r of PLAY_ROUTES) expect([who === reader.id ? 'reader' : 'co-author', r.tail, (await call(a, r.tail, studyId, {})).status]).toEqual([who === reader.id ? 'reader' : 'co-author', r.tail, 403]);
        }
        // Another workspace's study is the 404 a study that is not there gets, whatever is sent.
        const stranger = await createAccount();
        session.userId = stranger.userId;
        for (const r of PLAY_ROUTES) expect([r.tail, (await call(stranger, r.tail, studyId, { lawfulCopy: true })).status]).toEqual([r.tail, 404]);
        // The pages: the same 404 a missing page gets, and Settings offers no link.
        for (const who of [coAuthor.id, reader.id]) {
            session.userId = who;
            expect(digestOf(await StudiesPage({ params: Promise.resolve({ workspaceSlug: a.workspaceSlug }) }).catch((e: unknown) => e))).toBe('NEXT_HTTP_ERROR_FALLBACK;404');
            expect(digestOf(await StudyPage({ params: Promise.resolve({ workspaceSlug: a.workspaceSlug, studyId }) }).catch((e: unknown) => e))).toBe('NEXT_HTTP_ERROR_FALLBACK;404');
            const settings = elementsOf(await SettingsPage({ params: Promise.resolve({ workspaceSlug: a.workspaceSlug }) }));
            expect([settings.some((e) => e.props['data-testid'] === 'settings-page'), settings.some((e) => e.props['data-testid'] === 'game-studies-link')]).toEqual([true, false]);
        }
        session.userId = a.userId;
        expect((await call(a, 'GET /[studyId]/play', studyId)).status).toBe(200);
        const mine = elementsOf(await SettingsPage({ params: Promise.resolve({ workspaceSlug: a.workspaceSlug }) }));
        expect(mine.some((e) => e.props['data-testid'] === 'game-studies-link')).toBe(true);
        expect(elementsOf(await StudyPage({ params: Promise.resolve({ workspaceSlug: a.workspaceSlug, studyId }) })).some((e) => (e.props.initial as { study?: { id: string } } | undefined)?.study?.id === studyId)).toBe(true);
        expect(digestOf(await StudyPage({ params: Promise.resolve({ workspaceSlug: a.workspaceSlug, studyId: 'cl00000000000000000000000' }) }).catch((e: unknown) => e))).toBe('NEXT_HTTP_ERROR_FALLBACK;404');
        await deleteGameStudy(ctx, studyId, { appData: null });
    });
});

describe('the author\'s own copy', () => {
    it('holds every note and claim, as Markdown that cannot become markup, and is stored nowhere', async () => {
        const ctx = workspaceCtx(a);
        const studyId = await boughtGame(ctx, 'Copy Marsh');
        let w = await startStudySession(ctx, studyId, { unitId: null, lengthMode: 'QUESTIONS', questions: 5, captured: DAY });
        w = await answerStudyQuestion(ctx, studyId, askNow(w).id, { text: 'I lit the *beacon* and <b>waited</b> for the boat.', marks: { gameWords: ['the boat'], othersWords: [] } });
        w = await answerStudyQuestion(ctx, studyId, askNow(w).id, { text: 'It cost one lantern of oil.\n===\nAnd &lt;b&gt; besides.' });
        w = await markStudyNote(ctx, studyId, { itemId: w.notes[1]!.id, quote: 'one lantern of oil', move: 'SPEND', slots: { takes: { name: 'oil', kind: 'RESOURCE' } } });
        w = await addStudyWebNote(ctx, studyId, { address: 'https://example.test/beacons', readOn: DAY, words: 'A forum says beacons draw the boat.' });
        const before = [await roomCounts(a.workspaceId), await prisma.auditLog.count({ where: { workspaceId: a.workspaceId } })] as const;
        // A folder of app data, as the desktop application has one: the download writes nothing in it.
        const appData = await fs.mkdtemp(path.join(os.tmpdir(), 'inkq-study-notes-'));
        const keptRoot = process.env.FILE_STORAGE_ROOT;
        put('FILE_STORAGE_ROOT', appData);
        let downloaded: Awaited<ReturnType<typeof downloadStudyNotes>>;
        try {
            downloaded = await downloadStudyNotes(ctx, studyId);
            expect(await fs.readdir(appData, { recursive: true })).toEqual([]);
        } finally {
            put('FILE_STORAGE_ROOT', keptRoot);
            await fs.rm(appData, { recursive: true, force: true });
        }
        const { fileName, markdown } = downloaded;
        expect(fileName).toBe('study-notes.md');
        for (const n of w.notes) for (const line of n.text.split('\n')) expect(markdown).toContain(line.replace(/([\\`*_{}[\]()#+\-.!|<>~=&])/g, '\\$1'));
        expect(markdown).toContain('one lantern of oil');
        expect(markdown).toContain('not checked by Inkquisitor');
        expect(markdown.includes('<b>')).toBe(false);
        expect(markdown).not.toMatch(/(?<!\\)\*beacon|^> ={3}|(?<!\\)&lt;/m);
        // Nothing is written but the one audit row, which holds counts.
        expect(await roomCounts(a.workspaceId)).toEqual(before[0]);
        const trail = await prisma.auditLog.findMany({ where: { workspaceId: a.workspaceId }, orderBy: { createdAt: 'asc' }, skip: before[1] });
        expect(trail.map((r) => [r.action, r.detailsJson])).toEqual([['GAME_STUDY_NOTES_DOWNLOADED', { noteCount: 3, claimCount: 1 }]]);
        // By the route: a file, never cached.
        const res = await call(a, 'GET /[studyId]/notes/download', studyId);
        expect(res.status).toBe(200);
        expect(res.text).toContain('beacon');
        await deleteGameStudy(ctx, studyId, { appData: null });
    });
});

describe('the hosted edition', () => {
    it('refuses every play write STUDY_LOCAL_ONLY before the body is read, and keeps nothing', async () => {
        const hosted = await createAccount();
        session.userId = hosted.userId;
        for (const [k, v] of Object.entries(ONLINE)) put(k, v);
        const writes = PLAY_ROUTES.filter((r) => r.method !== 'GET');
        expect(writes.length).toBe(11);
        for (const r of writes) {
            const res = await call(hosted, r.tail, 'cl00000000000000000000000', { anything: 'at all' });
            expect([r.tail, res.status, (res.body?.error as { details?: unknown } | undefined)?.details]).toEqual([r.tail, 403, { reason: 'STUDY_LOCAL_ONLY' }]);
            // A body that is no JSON at all gets the same answer: the door is asked before the body is read.
            const unread = await call(hosted, r.tail, 'cl00000000000000000000000', undefined, '{"not json');
            expect([r.tail, unread.status, (unread.body?.error as { details?: unknown } | undefined)?.details]).toEqual([r.tail, 403, { reason: 'STUDY_LOCAL_ONLY' }]);
        }
        expect(Object.values(await roomCounts(hosted.workspaceId))).toEqual(EVIDENCE_TABLES.map(() => 0));
    });
});

/**
 * The browser's side of the study pages (Phase 17.2), over the bible's `bibleFetch`. Types only from the usecases.
 * Every write answers the study's whole workbook, so a page shows what the server holds after it. Client-safe.
 */
import { bibleDownload, bibleFetch } from '@/lib/bible/api-client';
import type { GameStudyDeclarationView, GameStudyDetail, GameStudyView } from '@/app-layer/usecases/game-studies';
import type { AskView, ClaimView, NoteView, SessionView, StudyWorkbook, UnitView } from '@/app-layer/usecases/game-study-play';

export type { AskView, ClaimView, GameStudyDeclarationView, GameStudyDetail, GameStudyView, NoteView, SessionView, StudyWorkbook, UnitView };

const enc = encodeURIComponent;
const studies = (slug: string) => `/api/w/${enc(slug)}/game-studies`;

export interface NoteBody {
    text: string;
    marks?: { gameWords: string[]; othersWords: string[] };
    picture?: { at: string; file: string };
}

export interface MarkBody {
    itemId: string;
    quote: string;
    move: string;
    slots: Record<string, { name: string; kind: string }>;
    number?: { value: number; unit?: string; samples?: number; platform?: string };
    ownReading?: boolean;
}

type W = { workbook: StudyWorkbook };

export const studiesApi = (slug: string) => {
    const one = (studyId: string) => `${studies(slug)}/${enc(studyId)}`;
    const post = (url: string, body?: unknown) => bibleFetch<W>(url, { method: 'POST', body }).then((r) => r.workbook);
    return {
        list: () => bibleFetch<{ studies: GameStudyView[]; truncated: boolean; max: number }>(studies(slug)),
        create: (body: { title: string; version: string; platform: string; store: string; basis: string; mode: string }) => bibleFetch<{ study: GameStudyView }>(studies(slug), { method: 'POST', body }),
        declare: (studyId: string, body: { lawfulCopy: boolean; noDuty: boolean; country: string }) => bibleFetch<{ declaration: GameStudyDeclarationView }>(`${one(studyId)}/declaration`, { method: 'POST', body }),
        remove: (studyId: string) => bibleFetch<unknown>(one(studyId), { method: 'DELETE' }),
        workbook: (studyId: string) => bibleFetch<W>(`${one(studyId)}/play`).then((r) => r.workbook),
        addUnit: (studyId: string, name: string) => post(`${one(studyId)}/units`, { name }),
        setUnit: (studyId: string, unitId: string, state: 'READ' | 'CUT') => bibleFetch<W>(`${one(studyId)}/units/${enc(unitId)}`, { method: 'PATCH', body: { state } }).then((r) => r.workbook),
        start: (studyId: string, body: { unitId: string | null; lengthMode: 'QUESTIONS' | 'UNTIL_STOPPED'; questions?: number; captured: string }) => post(`${one(studyId)}/sessions`, body),
        stop: (studyId: string, sessionId: string) => post(`${one(studyId)}/sessions/${enc(sessionId)}/stop`),
        answer: (studyId: string, askId: string, body: NoteBody) => post(`${one(studyId)}/asks/${enc(askId)}/answer`, body),
        skip: (studyId: string, askId: string) => post(`${one(studyId)}/asks/${enc(askId)}/skip`),
        correct: (studyId: string, itemId: string, body: NoteBody) => post(`${one(studyId)}/notes/${enc(itemId)}/correction`, body),
        webNote: (studyId: string, body: { address: string; readOn: string; words: string; quote?: string }) => post(`${one(studyId)}/web-pages`, body),
        mark: (studyId: string, body: MarkBody) => post(`${one(studyId)}/claims`, body),
        decide: (studyId: string, claimId: string, decision: 'KEPT' | 'REJECTED') => post(`${one(studyId)}/claims/${enc(claimId)}/decision`, { decision }),
        experiment: (studyId: string, claimId: string, body: { question: string; steps: string[]; tries: string[]; on?: string }) => post(`${one(studyId)}/claims/${enc(claimId)}/experiment`, body),
        download: (studyId: string) => bibleDownload(`${one(studyId)}/notes/download`, 'study-notes.md'),
    };
};

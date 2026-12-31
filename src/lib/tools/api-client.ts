/**
 * The browser's side of the engine API (Phase 13.2): the URL table over the bible's `bibleFetch` (a refusal throws
 * `BibleApiError` with its `details.reason`). Types only from the usecases. Client-safe.
 */
import { bibleFetch } from '@/lib/bible/api-client';
import type { CheckpointView, RunSummary, RunView, ToolCallView } from '@/app-layer/usecases/agent-runs';
import type { GameProjectView } from '@/app-layer/usecases/game-projects';
import type { RollbackChoice } from './checkpoint-view';
import type { Tool } from './contract';

export type { CheckpointView, GameProjectView, RunSummary, RunView, ToolCallView };
/** The one approval of a rollback: what the page showed, and an answer for each file that needs one. */
export interface GoBack {
    checkpointId: string;
    previewSha256: string;
    bytes: number;
    files: Record<string, RollbackChoice>;
    others: RollbackChoice | null;
}
/** What may stand in the folder, and whether its files are trusted (left out, that stays as it is). */
export type FolderAnswers = { filesAllowed: boolean; bibleAllowed: boolean; filesTrusted?: boolean };
export interface ProjectList {
    projects: GameProjectView[];
    truncated: boolean;
}
export interface RunList {
    runs: RunSummary[];
    truncated: boolean;
}

const enc = encodeURIComponent;
const engine = (slug: string, bookId: string) => `/api/w/${enc(slug)}/books/${enc(bookId)}/engine`;
const project = (slug: string, bookId: string, id: string) => `${engine(slug, bookId)}/projects/${enc(id)}`;
const run = (slug: string, bookId: string, id: string) => `${engine(slug, bookId)}/runs/${enc(id)}`;
const call = (slug: string, bookId: string, runId: string, callId: string) => `${run(slug, bookId, runId)}/calls/${enc(callId)}`;

const post = <T>(url: string, body?: unknown) => bibleFetch<T>(url, { method: 'POST', body });

/** Every request of one game's Engine page. */
export const engineApi = (slug: string, bookId: string) => ({
    projects: () => bibleFetch<ProjectList>(`${engine(slug, bookId)}/projects`),
    link: async (tool: Tool, rootPath: string) => (await post<{ project: GameProjectView }>(`${engine(slug, bookId)}/projects`, { tool, rootPath })).project,
    unlink: (id: string) => post<unknown>(`${project(slug, bookId, id)}/unlink`),
    lookAgain: (id: string) => post<unknown>(`${project(slug, bookId, id)}/folder`),
    allow: (id: string, answers: FolderAnswers) => bibleFetch<unknown>(`${project(slug, bookId, id)}/folder`, { method: 'PUT', body: answers }),
    writeBible: (id: string) => post<unknown>(`${project(slug, bookId, id)}/bible`),
    keepCopiesIn: (id: string, folder: string | null) => bibleFetch<unknown>(`${project(slug, bookId, id)}/checkpoints`, { method: 'PUT', body: { folder } }),
    runs: () => bibleFetch<RunList>(`${engine(slug, bookId)}/runs`),
    run: async (id: string) => (await bibleFetch<{ run: RunView }>(run(slug, bookId, id))).run,
    start: async (projectLinkId: string) => (await post<{ run: RunSummary }>(`${engine(slug, bookId)}/runs`, { projectLinkId })).run,
    stop: async (id: string) => (await post<{ run: RunView }>(`${run(slug, bookId, id)}/stop`)).run,
    decide: async (runId: string, callId: string, body: { decision: 'APPROVED' | 'REFUSED'; commandSha256: string; stateSha256: string; checkpointBytes?: number; forRun?: boolean }) =>
        (await post<{ run: RunView }>(`${call(slug, bookId, runId, callId)}/decision`, body)).run,
    check: (runId: string, callId: string) => post<unknown>(`${call(slug, bookId, runId, callId)}/check`),
    lookBack: async (runId: string, checkpointId: string) => (await post<{ run: RunView }>(`${run(slug, bookId, runId)}/rollback`, { do: 'LOOK', checkpointId })).run,
    goBack: async (runId: string, body: GoBack) => (await post<{ run: RunView }>(`${run(slug, bookId, runId)}/rollback`, { do: 'GO_BACK', ...body })).run,
    close: async (runId: string, callId: string) => (await post<{ run: RunView }>(`${call(slug, bookId, runId, callId)}/close`)).run,
});
export type EngineApi = ReturnType<typeof engineApi>;

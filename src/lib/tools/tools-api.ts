/** The browser's side of the Tools page (Phase 13.4), over the bible's `bibleFetch`. Types only from the usecases. Client-safe. */
import { bibleFetch } from '@/lib/bible/api-client';
import type { FoundProgramView, ToolsView } from '@/app-layer/usecases/tools';
import type { Tool } from './contract';

export type { FoundProgramView, ToolsView };

const tools = (slug: string) => `/api/w/${encodeURIComponent(slug)}/tools`;

export const toolsApi = (slug: string) => ({
    read: () => bibleFetch<ToolsView>(tools(slug)),
    look: () => bibleFetch<unknown>(`${tools(slug)}/look`, { method: 'POST' }),
    choose: (tool: Tool, path: string) => bibleFetch<unknown>(tools(slug), { method: 'POST', body: { tool, path } }),
    /** Whether this computer may ask the free library (14.6). */
    library: (on: boolean) => bibleFetch<{ on: boolean }>(`${tools(slug)}/library`, { method: 'PUT', body: { on } }),
    use: (id: string, use: boolean) => bibleFetch<unknown>(`${tools(slug)}/${encodeURIComponent(id)}`, { method: 'PUT', body: { use } }),
});

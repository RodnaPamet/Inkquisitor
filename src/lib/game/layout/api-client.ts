/** The browser's side of the layout API (Phase 14.3), over the bible's `bibleFetch`. Types only from the usecase. Client-safe. */
import type { LayoutAsset, LayoutSubject, LevelLayoutView } from '@/app-layer/usecases/game-layouts';
import type { LevelBuildPlace, LevelBuildsView } from '@/app-layer/usecases/level-builds';
import { bibleFetch } from '@/lib/bible/api-client';
import type { HandEditChoice } from '@/lib/tools/catalogue';
import type { PinDecision } from './edit';
import { authorsRow, type LayoutPart } from './schema';

export type { HandEditChoice, LayoutAsset, LayoutSubject, LevelBuildPlace, LevelLayoutView };
export type HandEdit = LevelBuildPlace['handEdits'][number];
export interface LevelBuildAsked {
    projectLinkId: string;
    documentId: string;
    buildPartly: boolean;
    handEdits: { inkId: string; choice: HandEditChoice }[];
}
export interface TypedSize {
    width: number;
    length: number;
    height: number;
}

export function layoutApi(slug: string, bookId: string, levelId: string) {
    const base = `/api/w/${encodeURIComponent(slug)}/books/${encodeURIComponent(bookId)}/elements/${encodeURIComponent(levelId)}/layout`;
    return {
        read: () => bibleFetch<LevelLayoutView>(base),
        start: (baseNumber: number, size?: TypedSize) => bibleFetch<LevelLayoutView>(`${base}/start`, { method: 'POST', body: { baseNumber, ...(size ? { size } : {}) } }),
        save: (baseNumber: number, { pieces, markers, rules, seed }: LayoutPart) => bibleFetch<LevelLayoutView>(base, { method: 'PUT', body: { baseNumber, seed, pieces: pieces.map(authorsRow), markers: markers.map(authorsRow), rules } }),
        decide: (baseNumber: number, id: string, decision: PinDecision) => bibleFetch<LevelLayoutView>(`${base}/pins`, { method: 'POST', body: { baseNumber, id, decision } }),
        /** The grey level in each linked Blender folder. `game.run`, as asking for one is. */
        builds: () => bibleFetch<LevelBuildsView>(`${base}/builds`),
        build: (asked: LevelBuildAsked) => bibleFetch<unknown>(`${base}/builds`, { method: 'POST', body: asked }),
    };
}

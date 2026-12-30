/** The browser's side of the assets API (Phase 14.1), over the bible's `bibleFetch`. Types only from the usecases. Client-safe. */
import { bibleFetch } from '@/lib/bible/api-client';
import type { AssetList, AssetsPageData } from '@/app-layer/usecases/asset-page';
import type { AskView, AssetDetail, AssetListItem, AssetView, VersionMetaView, VersionView } from '@/app-layer/usecases/game-assets';
import type { AssetAsk } from './ask';
import type { PreviewView } from './preview-list';
import type { AssetDecision, AssetState } from './states';
import type { TargetProfile } from './vocabulary';

export type { AskView, AssetDetail, AssetList, AssetListItem, AssetsPageData, AssetView, VersionMetaView, VersionView };

const enc = encodeURIComponent;

export const assetsApi = (slug: string, bookId: string) => {
    const all = `/api/w/${enc(slug)}/books/${enc(bookId)}/assets`;
    const one = (id: string) => `${all}/${enc(id)}`;
    const version = (id: string, versionId: string) => `${one(id)}/versions/${enc(versionId)}`;
    const preview = (versionId: string) => `${all}/versions/${enc(versionId)}/preview`;
    const post = <T>(url: string, body?: unknown) => bibleFetch<T>(url, { method: 'POST', body });
    return {
        list: () => bibleFetch<AssetList>(all),
        create: async (elementId: string) => (await post<{ asset: AssetView }>(all, { elementId })).asset,
        open: (id: string) => bibleFetch<AssetDetail>(one(id)),
        change: (id: string, body: { baseVersion: number; state?: AssetState; budgetClass?: string | null; targetProfiles?: TargetProfile[] }) => bibleFetch<unknown>(one(id), { method: 'PATCH', body }),
        addFiles: (id: string, ask: AssetAsk) => post<unknown>(`${one(id)}/files`, ask),
        version: async (id: string, versionId: string) => (await bibleFetch<{ version: VersionView }>(version(id, versionId))).version,
        check: (id: string, versionId: string) => post<{ sent: boolean }>(`${version(id, versionId)}/check`),
        previews: async (versionId: string) => (await bibleFetch<{ files: PreviewView[] }>(preview(versionId))).files,
        makePreview: (versionId: string, sha256: string) => post<{ sent: boolean }>(preview(versionId), { sha256 }),
        previewFile: (versionId: string, name: string) => `${preview(versionId)}/${enc(name)}`,
        decide: (id: string, versionId: string, body: { decision: AssetDecision; sha256: string; shareAlikeSeen?: boolean }) => post<unknown>(`${version(id, versionId)}/decision`, body),
    };
};
export type AssetsApi = ReturnType<typeof assetsApi>;

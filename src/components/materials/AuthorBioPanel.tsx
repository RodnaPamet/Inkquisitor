'use client';

/**
 * The workspace's author bio (Phase 6.3, D40), under Settings: a short interview about the AUTHOR, stored once a
 * workspace and shown on every book's Materials page. Personal data: it is encrypted, never logged, carried in the
 * workspace export and removed with the workspace. The OWNER and every EDITOR answer, draft and edit it
 * (`authorBio.edit`, owner decision 2026-12-04); every member reads it. The card is the book materials' own (`MaterialCard`).
 */
import { useState } from 'react';
import { materialsApi, type AuthorBioPage, type MaterialActions } from '@/lib/materials/api-client';
import { MaterialCard } from './MaterialCard';

export function AuthorBioPanel({ workspaceSlug, initial }: { workspaceSlug: string; initial: AuthorBioPage }) {
    const [view, setView] = useState(initial);
    const reload = async () => {
        try {
            setView(await materialsApi.bio(workspaceSlug));
        } catch {
            // The page stays as it was; the next load reads it again.
        }
    };
    const actions: MaterialActions = {
        saveAnswers: async (answers) => void (await materialsApi.saveBioAnswers(workspaceSlug, answers)),
        draft: async (confirm) => void (await materialsApi.draftBio(workspaceSlug, confirm)),
        edit: async (base, items) => void (await materialsApi.editBio(workspaceSlug, base, items)),
        versions: (before) => materialsApi.bioVersions(workspaceSlug, before),
        version: (n) => materialsApi.bioVersion(workspaceSlug, n),
    };
    return (
        <MaterialCard
            key={view.versionCount}
            kind="AUTHOR_BIO"
            questions={view.questions}
            ready={view.ready}
            latest={view.latest}
            versionCount={view.versionCount}
            draft={view.draft}
            canEdit={view.canEdit}
            actions={actions}
            onChanged={reload}
        />
    );
}

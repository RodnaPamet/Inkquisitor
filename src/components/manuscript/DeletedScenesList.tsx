'use client';

/**
 * A manuscript's Recently deleted (Phase 5.H-a, issue #71; the D36 addendum, decision D), on the lifted
 * `<EntityListPage>`: each part, chapter and scene deleted in the last 30 days, where it came from, what it brings
 * back, when it was deleted and until when it can be restored. Restore brings it back WHOLE — a chapter with the scenes
 * its deletion hid, a part with its chapters and scenes, each scene with its text, note, card, links, history and
 * research proposals — at its place, or at the end when that place is taken; a restored scene opens. A scene or
 * chapter deleted on its own inside something deleted later is not listed until that is restored. Past the date the
 * daily purge deletes it for good. Everyone who reads the manuscript sees the list; restoring is for those who may edit
 * it (`bible.edit`).
 */
import { useMemo, useState } from 'react';
import { useRouter } from 'next/navigation';
import { useTranslations } from 'next-intl';
import { toast } from 'sonner';
import { RotateCcw, Trash2 } from 'lucide-react';
import { EntityListPage } from '@/components/layout/EntityListPage';
import { Button } from '@/components/ui/button';
import { EmptyState } from '@/components/ui/empty-state';
import { createColumns } from '@/components/ui/table';
import { formatDate } from '@inkquisitor/ui/lib/format-date';
import { APP_ROUTES } from '@/lib/app-routes';
import type { ProjectMedium } from '@/lib/bible/kinds';
import { bibleFetch, reasonOf } from '@/lib/bible/api-client';
import { MANUSCRIPT_API, type DeletedItemView } from '@/lib/manuscript/api-client';
import { SCENE_RESTORE_DAYS } from '@/lib/manuscript/scene-retention';
import { useManuscriptReason } from './messages';

export interface DeletedScenesListProps {
    workspaceSlug: string;
    book: { id: string; title: string; medium: ProjectMedium };
    items: DeletedItemView[];
    truncated?: boolean;
    canEdit: boolean;
}

type RestoreAnswer = { id: string; placement: 'ORIGINAL' | 'END_OF_CHAPTER' | 'AT_END'; sceneCount?: number; chapterCount?: number };

export function DeletedScenesList({ workspaceSlug, book, items, truncated = false, canEdit }: DeletedScenesListProps) {
    const t = useTranslations('manuscript.deletedScenes');
    const tGame = useTranslations('game.project');
    const reasonText = useManuscriptReason();
    const router = useRouter();
    const [restoring, setRestoring] = useState<string | null>(null);
    const [restored, setRestored] = useState<ReadonlySet<string>>(new Set());

    const columns = useMemo(() => {
        const nameOf = (s: DeletedItemView) => s.title ?? (s.level === 'part' ? t('untitledPart') : s.level === 'chapter' ? t('untitledChapter') : t('untitled'));
        async function restore(s: DeletedItemView) {
            setRestoring(s.id);
            try {
                const r = await bibleFetch<RestoreAnswer>(MANUSCRIPT_API.restoreDeleted(workspaceSlug, book.id, s.level, s.id), { method: 'POST' });
                if (s.level === 'scene') {
                    toast.success(r.placement === 'ORIGINAL' ? t('restored', { title: nameOf(s) }) : t('restoredAtEnd', { title: nameOf(s) }));
                    router.push(APP_ROUTES.scene(workspaceSlug, book.id, r.id));
                    return;
                }
                toast.success(s.level === 'chapter' ? t('restoredChapter', { title: nameOf(s), scenes: r.sceneCount ?? 0 }) : t('restoredPart', { title: nameOf(s), chapters: r.chapterCount ?? 0, scenes: r.sceneCount ?? 0 }));
                setRestored((done) => new Set([...done, s.id]));
                setRestoring(null);
                router.refresh();
            } catch (err) {
                toast.error(reasonText(reasonOf(err)));
                setRestoring(null);
            }
        }
        const contents = (s: DeletedItemView) =>
            s.level === 'scene'
                ? t('words', { count: s.wordCount })
                : s.level === 'chapter'
                  ? `${t('scenes', { count: s.sceneCount })} · ${t('words', { count: s.wordCount })}`
                  : `${t('chapters', { count: s.chapterCount })} · ${t('scenes', { count: s.sceneCount })} · ${t('words', { count: s.wordCount })}`;
        return createColumns<DeletedItemView>([
            { id: 'title', header: t('columns.title'), cell: ({ row }) => <span className="font-medium text-content-emphasis">{nameOf(row.original)}</span> },
            { id: 'level', header: t('columns.level'), cell: ({ row }) => t(`level.${row.original.level}`) },
            {
                id: 'where',
                header: t('columns.where'),
                cell: ({ row }) =>
                    row.original.level === 'part' ? t('manuscriptTop') : (row.original.parentTitle ?? (row.original.level === 'scene' ? t('untitledChapter') : t('untitledPart'))),
            },
            { id: 'contents', header: t('columns.contents'), cell: ({ row }) => contents(row.original) },
            { id: 'deleted', header: t('columns.deleted'), cell: ({ row }) => formatDate(row.original.deletedAt) },
            { id: 'until', header: t('columns.until'), cell: ({ row }) => formatDate(row.original.restorableUntil) },
            ...(canEdit
                ? [
                      {
                          id: 'restore',
                          header: t('columns.action'),
                          cell: ({ row }: { row: { original: DeletedItemView } }) => (
                              <Button
                                  variant="secondary"
                                  size="sm"
                                  icon={<RotateCcw className="size-3.5" aria-hidden="true" />}
                                  loading={restoring === row.original.id}
                                  disabled={restoring !== null || restored.has(row.original.id)}
                                  onClick={() => void restore(row.original)}
                                  aria-label={t('restoreAria', { title: nameOf(row.original) })}
                                  data-testid={`restore-${row.original.level}-${row.original.id}`}
                              >
                                  {t('restore')}
                              </Button>
                          ),
                      },
                  ]
                : []),
        ]);
    }, [t, workspaceSlug, book.id, router, reasonText, restoring, restored, canEdit]);

    return (
        <EntityListPage<DeletedItemView>
            header={{
                breadcrumbs: [{ label: book.title, href: APP_ROUTES.book(workspaceSlug, book.id) }, { label: book.medium === 'GAME' ? tGame('script') : t('breadcrumbManuscript'), href: APP_ROUTES.manuscript(workspaceSlug, book.id) }, { label: t('title') }],
                title: t('title'),
                description: truncated ? t('truncated', { count: items.length, days: SCENE_RESTORE_DAYS }) : t('description', { days: SCENE_RESTORE_DAYS }),
            }}
            table={{
                data: items.filter((i) => !restored.has(i.id)),
                columns,
                getRowId: (s) => `${s.level}:${s.id}`,
                selectionEnabled: false,
                emptyState: <EmptyState icon={Trash2} title={t('empty')} description={t('emptyHint', { days: SCENE_RESTORE_DAYS })} />,
                resourceName: (plural) => (plural ? t('resourcePlural') : t('resourceSingular')),
                'data-testid': 'deleted-scenes-table',
            }}
        />
    );
}

'use client';

/**
 * A book's manuscript (Phase 5.1, D33): the outline — parts, chapters, scenes —
 * with word counts at every level, and for an author who may edit: add, rename,
 * move (earlier / later, by keyboard as by pointer) and delete, and the import.
 *
 * One untitled part is shown as no part level at all (`singleDefaultPart`).
 * Deleting a scene or a chapter goes through `useToastWithUndo` (the row hides
 * at once and the delete waits out the toast), and the deleted one then waits
 * in Recently deleted for 30 days, restorable whole (5.H-a; the D36 addendum,
 * decision D). Deleting a PART that holds scenes first says how many it hides —
 * a part is a large thing to hide by one click — then waits out the toast too.
 * Refusals are worded from their reasons. A reader reads the outline and opens
 * scenes to read.
 *
 * Phase 5.2 (D34): each chapter can have its prose checks re-run, and the
 * book's prose-check settings (rules, the inclusive-language switch, dismissed
 * notes, names that look alike) sit below the outline.
 *
 * Phase 5.H-b (roadmap 5.H item 1): past `OUTLINE_VIRTUALIZE_SCENES` scenes the
 * outline is ONE windowed list of rows (part, chapter, scene, "add a scene"),
 * through the UI platform's `VirtualizedList`: a 150,000-word manuscript puts a
 * screenful of rows in the page, whatever its length. Every row keeps its
 * controls; below the threshold the nested outline is unchanged.
 */
import { useState, type FormEvent } from 'react';
import Link from 'next/link';
import { useTranslations } from 'next-intl';
import { toast } from 'sonner';
import { ArrowDown, ArrowUp, FilePlus2, FolderPlus, Pencil, SpellCheck, Trash2, Upload } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { EmptyState } from '@/components/ui/empty-state';
import { Input } from '@/components/ui/input';
import { Modal } from '@/components/ui/modal';
import { useToastWithUndo } from '@/components/ui/hooks';
import { VirtualizedList } from '@/components/ui/virtualized-list';
import { APP_ROUTES } from '@/lib/app-routes';
import { bibleFetch, reasonOf } from '@/lib/bible/api-client';
import { MANUSCRIPT_API, type OutlineView } from '@/lib/manuscript/api-client';
import type { ProjectMedium } from '@/lib/bible/kinds';
import { ImportManuscriptModal } from './ImportManuscriptModal';
import { ProseCheckSettings } from './ProseCheckSettings';
import { useManuscriptReason } from './messages';

export interface ManuscriptPageProps {
    workspaceSlug: string;
    book: { id: string; title: string; medium: ProjectMedium };
    initial: OutlineView;
    canEdit: boolean;
    /**
     * Deleting a part, chapter or scene: as `canEdit`, and also in a book read-only on the plan, which may lose parts
     * to make room (owner decision 2026-12-05). Defaults to `canEdit`.
     */
    canDelete?: boolean;
}

type Level = 'part' | 'chapter' | 'scene';

/** Scenes past which the outline is one windowed list (5.H-b, roadmap 5.H item 1); below it the nested outline. */
export const OUTLINE_VIRTUALIZE_SCENES = 150;
/** The windowed outline's viewport. */
const OUTLINE_VIEWPORT_PX = 640;
/** Each row kind's height in the windowed outline (fixed, so react-window places rows without measuring). */
const ROW_HEIGHT = { part: 64, chapter: 64, empty: 40, scene: 48, add: 44 } as const;

type OutlinePart = OutlineView['parts'][number];
type OutlineChapter = OutlinePart['chapters'][number];
type OutlineScene = OutlineChapter['scenes'][number];
type OutlineRow =
    | { kind: 'part'; key: string; part: OutlinePart; pi: number }
    | { kind: 'chapter'; key: string; part: OutlinePart; chapter: OutlineChapter; ci: number; chapters: readonly OutlineChapter[]; sceneCount: number }
    | { kind: 'empty'; key: string }
    | { kind: 'scene'; key: string; chapter: OutlineChapter; scene: OutlineScene; si: number; scenes: readonly OutlineScene[] }
    | { kind: 'add'; key: string; chapter: OutlineChapter; chapterName: string };

/** A non-empty part waiting for the author's confirmation (how many scenes it hides with it). */
interface PendingDelete {
    id: string;
    title: string;
    scenes: number;
}

function InlineTitle({ id, value, placeholder, label, onSave }: { id: string; value: string | null; placeholder: string; label: string; onSave: (title: string | null) => Promise<void> }) {
    const t = useTranslations('manuscript.outline');
    const [editing, setEditing] = useState(false);
    const [draft, setDraft] = useState(value ?? '');
    if (!editing) {
        return (
            <Button variant="secondary" size="sm" icon={<Pencil className="size-4" aria-hidden="true" />} onClick={() => {
                setDraft(value ?? '');
                setEditing(true);
            }} aria-label={t('rename', { what: label })} id={`${id}-rename`} />
        );
    }
    async function submit(e: FormEvent) {
        e.preventDefault();
        await onSave(draft.trim() || null);
        setEditing(false);
    }
    return (
        <form className="flex items-center gap-tight" onSubmit={(e) => void submit(e)}>
            <Input id={`${id}-title`} value={draft} onChange={(e) => setDraft(e.target.value)} placeholder={placeholder} aria-label={t('titleOf', { what: label })} autoFocus />
            <Button type="submit" size="sm" variant="primary">
                {t('save')}
            </Button>
            <Button type="button" size="sm" variant="secondary" onClick={() => setEditing(false)}>
                {t('cancel')}
            </Button>
        </form>
    );
}

export function ManuscriptPage({ workspaceSlug, book, initial, canEdit, canDelete = canEdit }: ManuscriptPageProps) {
    const t = useTranslations('manuscript.outline');
    const tGame = useTranslations('game.project');
    const tAi = useTranslations('aiUse');
    // A game has a script, never an imported novel, and no prose checks over it (12.1).
    const game = book.medium === 'GAME';
    const reasonText = useManuscriptReason();
    const triggerUndo = useToastWithUndo();
    const [outline, setOutline] = useState<OutlineView>(initial);
    const [hidden, setHidden] = useState<ReadonlySet<string>>(new Set());
    const [busy, setBusy] = useState(false);
    const [importOpen, setImportOpen] = useState(false);
    const [confirm, setConfirm] = useState<PendingDelete | null>(null);
    const slug = workspaceSlug;

    async function act<T extends { outline?: OutlineView }>(work: () => Promise<T>): Promise<T | null> {
        setBusy(true);
        try {
            const r = await work();
            if (r.outline) setOutline(r.outline);
            return r;
        } catch (err) {
            toast.error(reasonText(reasonOf(err)));
            return null;
        } finally {
            setBusy(false);
        }
    }

    const reload = () => act(() => bibleFetch<{ outline: OutlineView }>(MANUSCRIPT_API.outline(slug, book.id)));
    const addPart = () => act(() => bibleFetch<{ outline: OutlineView }>(MANUSCRIPT_API.parts(slug, book.id), { method: 'POST', body: {} }));
    const addChapter = (partId?: string) => act(() => bibleFetch<{ outline: OutlineView }>(MANUSCRIPT_API.chapters(slug, book.id), { method: 'POST', body: partId ? { partId } : {} }));
    const addScene = (chapterId: string) => act(() => bibleFetch<{ outline: OutlineView }>(MANUSCRIPT_API.scenes(slug, book.id), { method: 'POST', body: { chapterId } }));
    const rename = (level: Level, id: string, title: string | null) =>
        act(async () => {
            if (level === 'scene') return {};
            const url = level === 'part' ? MANUSCRIPT_API.part(slug, book.id, id) : MANUSCRIPT_API.chapter(slug, book.id, id);
            return bibleFetch<{ outline: OutlineView }>(url, { method: 'PATCH', body: { title } });
        }).then(() => undefined);

    /** Re-run a chapter's prose checks (5.2): every scene queued for the worker. */
    async function rerunChecks(chapterId: string, name: string) {
        try {
            const r = await bibleFetch<{ queued: number; notQueued: number; scheduled: 'SCHEDULED' | 'UNAVAILABLE' | 'OFF' }>(MANUSCRIPT_API.chapterProseChecks(slug, book.id, chapterId), { method: 'POST' });
            if (r.scheduled === 'OFF') toast.message(t('recheckOff'));
            else if (r.scheduled === 'UNAVAILABLE' && r.queued === 0) toast.error(t('recheckUnavailable'));
            else toast.success(t('recheckQueued', { what: name, count: r.queued }));
        } catch (err) {
            toast.error(reasonText(reasonOf(err)));
        }
    }

    function move(level: Level, id: string, parentId: string, siblings: ReadonlyArray<{ id: string }>, delta: -1 | 1) {
        const at = siblings.findIndex((s) => s.id === id);
        const target = siblings[at + delta];
        if (!target) return;
        const placement = delta < 0 ? { before: target.id } : { after: target.id };
        const url = level === 'part' ? MANUSCRIPT_API.movePart(slug, book.id, id) : level === 'chapter' ? MANUSCRIPT_API.moveChapter(slug, book.id, id) : MANUSCRIPT_API.moveScene(slug, book.id, id);
        const body = level === 'part' ? placement : level === 'chapter' ? { partId: parentId, ...placement } : { chapterId: parentId, ...placement };
        void act(() => bibleFetch<{ outline: OutlineView }>(url, { method: 'POST', body }));
    }

    function hide(id: string, on: boolean) {
        setHidden((h) => {
            const next = new Set(h);
            if (on) next.add(id);
            else next.delete(id);
            return next;
        });
    }

    function deleteWithUndo(level: Level, id: string, title: string, confirmScenes?: number) {
        hide(id, true);
        const url = level === 'part' ? MANUSCRIPT_API.part(slug, book.id, id, confirmScenes) : level === 'chapter' ? MANUSCRIPT_API.chapter(slug, book.id, id) : MANUSCRIPT_API.scene(slug, book.id, id);
        triggerUndo({
            message: t(`deleted.${level}`, { title }),
            undoMessage: t('undo'),
            action: () => bibleFetch<{ outline: OutlineView }>(url, { method: 'DELETE' }),
            undoAction: () => hide(id, false),
            onCommit: (r) => {
                setOutline(r.outline);
                hide(id, false);
            },
            onError: (err) => {
                hide(id, false);
                toast.error(reasonText(reasonOf(err)));
            },
        });
    }

    const parts = outline.parts.filter((p) => !hidden.has(p.id));
    const hasChapters = parts.some((p) => p.chapters.length > 0);

    type Part = OutlinePart;
    type Chapter = OutlineChapter;
    type Scene = OutlineScene;

    const partName = (part: Part, pi: number) => part.title ?? t('untitledPart', { n: pi + 1 });

    function partHeader(part: Part, pi: number) {
        const name = partName(part, pi);
        return (
            <div className="flex flex-wrap items-center justify-between gap-tight">
                <h2 className="text-lg font-semibold text-content-emphasis">
                    {name} <span className="text-sm font-normal text-content-muted">· {t('words', { count: part.wordCount })}</span>
                </h2>
                {canEdit || canDelete ? (
                    <div className="flex flex-wrap items-center gap-tight">
                        {canEdit ? (
                            <>
                                <InlineTitle id={`part-${part.id}`} value={part.title} placeholder={t('partTitlePlaceholder')} label={name} onSave={(v) => rename('part', part.id, v)} />
                                <Button variant="secondary" size="sm" icon={<ArrowUp className="size-4" aria-hidden="true" />} disabled={busy || pi === 0} onClick={() => move('part', part.id, '', parts, -1)} aria-label={t('earlier', { what: name })} />
                                <Button variant="secondary" size="sm" icon={<ArrowDown className="size-4" aria-hidden="true" />} disabled={busy || pi === parts.length - 1} onClick={() => move('part', part.id, '', parts, 1)} aria-label={t('later', { what: name })} />
                                <Button variant="secondary" size="sm" icon={<FilePlus2 className="size-4" aria-hidden="true" />} onClick={() => void addChapter(part.id)} disabled={busy}>
                                    {t('addChapterHere')}
                                </Button>
                            </>
                        ) : null}
                        {canDelete ? (
                            <Button
                                variant="secondary"
                                size="sm"
                                icon={<Trash2 className="size-4" aria-hidden="true" />}
                                onClick={() => {
                                    const scenes = part.chapters.reduce((n, c) => n + c.scenes.length, 0);
                                    if (scenes > 0) setConfirm({ id: part.id, title: name, scenes });
                                    else deleteWithUndo('part', part.id, name);
                                }}
                                aria-label={t('delete', { what: name })}
                            />
                        ) : null}
                    </div>
                ) : null}
            </div>
        );
    }

    function chapterHeader(part: Part, chapter: Chapter, ci: number, chapters: readonly Chapter[], sceneCount: number) {
        const chapterName = chapter.title ?? t('untitledChapter', { n: ci + 1 });
        return (
            <div className="flex flex-wrap items-center justify-between gap-tight">
                <h3 className="text-base font-semibold text-content-emphasis">
                    {chapterName} <span className="text-sm font-normal text-content-muted">· {t('words', { count: chapter.wordCount })}</span>
                </h3>
                {canEdit || canDelete ? (
                    <div className="flex flex-wrap items-center gap-tight">
                        {canEdit ? (
                            <>
                                <InlineTitle id={`chapter-${chapter.id}`} value={chapter.title} placeholder={t('chapterTitlePlaceholder')} label={chapterName} onSave={(v) => rename('chapter', chapter.id, v)} />
                                {sceneCount > 0 && !game ? (
                                    <Button
                                        variant="secondary"
                                        size="sm"
                                        icon={<SpellCheck className="size-4" aria-hidden="true" />}
                                        onClick={() => void rerunChecks(chapter.id, chapterName)}
                                        aria-label={t('recheck', { what: chapterName })}
                                        data-testid="chapter-recheck"
                                    />
                                ) : null}
                                <Button variant="secondary" size="sm" icon={<ArrowUp className="size-4" aria-hidden="true" />} disabled={busy || ci === 0} onClick={() => move('chapter', chapter.id, part.id, chapters, -1)} aria-label={t('earlier', { what: chapterName })} />
                                <Button variant="secondary" size="sm" icon={<ArrowDown className="size-4" aria-hidden="true" />} disabled={busy || ci === chapters.length - 1} onClick={() => move('chapter', chapter.id, part.id, chapters, 1)} aria-label={t('later', { what: chapterName })} />
                            </>
                        ) : null}
                        {canDelete ? (
                            <Button variant="secondary" size="sm" icon={<Trash2 className="size-4" aria-hidden="true" />} onClick={() => deleteWithUndo('chapter', chapter.id, chapterName)} aria-label={t('delete', { what: chapterName })} />
                        ) : null}
                    </div>
                ) : null}
            </div>
        );
    }

    function sceneRow(chapter: Chapter, scene: Scene, si: number, scenes: readonly Scene[]) {
        const sceneName = scene.title ?? t('untitledScene', { n: si + 1 });
        return (
            <>
                <Link href={APP_ROUTES.scene(slug, book.id, scene.id)} className="text-sm font-medium text-content-brand hover:underline">
                    {sceneName}
                </Link>
                <div className="flex items-center gap-tight">
                    <span className="text-xs text-content-muted">{t('words', { count: scene.wordCount })}</span>
                    {canEdit ? (
                        <>
                            <Button variant="secondary" size="sm" icon={<ArrowUp className="size-4" aria-hidden="true" />} disabled={busy || si === 0} onClick={() => move('scene', scene.id, chapter.id, scenes, -1)} aria-label={t('earlier', { what: sceneName })} />
                            <Button variant="secondary" size="sm" icon={<ArrowDown className="size-4" aria-hidden="true" />} disabled={busy || si === scenes.length - 1} onClick={() => move('scene', scene.id, chapter.id, scenes, 1)} aria-label={t('later', { what: sceneName })} />
                        </>
                    ) : null}
                    {canDelete ? (
                        <Button variant="secondary" size="sm" icon={<Trash2 className="size-4" aria-hidden="true" />} onClick={() => deleteWithUndo('scene', scene.id, sceneName)} aria-label={t('delete', { what: sceneName })} />
                    ) : null}
                </div>
            </>
        );
    }

    function addSceneButton(chapterId: string, chapterName: string) {
        return (
            <Button variant="secondary" size="sm" icon={<FilePlus2 className="size-4" aria-hidden="true" />} onClick={() => void addScene(chapterId)} disabled={busy} aria-label={t('addSceneTo', { chapter: chapterName })}>
                {t('addScene')}
            </Button>
        );
    }

    // 5.H-b (roadmap 5.H item 1): a long outline is ONE windowed list of rows (`VirtualizedList`, the UI platform's
    // primitive), so a 150,000-word manuscript's hundreds of scenes put a screenful in the page, not every row.
    const rows: OutlineRow[] = [];
    for (const [pi, part] of parts.entries()) {
        if (!outline.singleDefaultPart) rows.push({ kind: 'part', key: `p:${part.id}`, part, pi });
        const chapters = part.chapters.filter((c) => !hidden.has(c.id));
        for (const [ci, chapter] of chapters.entries()) {
            const scenes = chapter.scenes.filter((x) => !hidden.has(x.id));
            rows.push({ kind: 'chapter', key: `c:${chapter.id}`, part, chapter, ci, chapters, sceneCount: scenes.length });
            if (scenes.length === 0) rows.push({ kind: 'empty', key: `e:${chapter.id}` });
            for (const [si, scene] of scenes.entries()) rows.push({ kind: 'scene', key: `s:${scene.id}`, chapter, scene, si, scenes });
            if (canEdit) rows.push({ kind: 'add', key: `a:${chapter.id}`, chapter, chapterName: chapter.title ?? t('untitledChapter', { n: ci + 1 }) });
        }
    }
    const virtual = rows.filter((r) => r.kind === 'scene').length > OUTLINE_VIRTUALIZE_SCENES;

    function renderRow(row: OutlineRow) {
        switch (row.kind) {
            case 'part':
                return <div data-testid="manuscript-part" data-part={row.part.id} className="px-3 py-2">{partHeader(row.part, row.pi)}</div>;
            case 'chapter':
                return (
                    <div data-testid="manuscript-chapter" data-chapter={row.chapter.id} className="border-t border-border-subtle px-3 py-2">
                        {chapterHeader(row.part, row.chapter, row.ci, row.chapters, row.sceneCount)}
                    </div>
                );
            case 'empty':
                return <p className="px-5 py-2 text-sm text-content-muted">{t('noScenes')}</p>;
            case 'scene':
                return (
                    <div className="flex items-center justify-between gap-tight px-5 py-2" data-testid="manuscript-scene" data-scene={row.scene.id}>
                        {sceneRow(row.chapter, row.scene, row.si, row.scenes)}
                    </div>
                );
            case 'add':
                return <div className="px-5 py-1">{addSceneButton(row.chapter.id, row.chapterName)}</div>;
        }
    }

    return (
        <div className="space-y-section" data-testid="manuscript-page">
            <div className="flex flex-wrap items-start justify-between gap-default">
                <div className="space-y-tight">
                    <h1 className="text-2xl font-semibold text-content-emphasis">{game ? tGame('script') : t('title')}</h1>
                    <p className="text-sm text-content-muted" data-testid="manuscript-totals">
                        {outline.totals.scenes === 0 ? t('notStarted') : t('totals', { words: outline.totals.words, chapters: outline.totals.chapters, scenes: outline.totals.scenes })}
                    </p>
                    {outline.totals.recentlyDeleted > 0 ? (
                        <Link href={APP_ROUTES.recentlyDeleted(slug, book.id)} className="text-sm font-medium text-content-brand hover:underline" id="manuscript-recently-deleted">
                            {t('recentlyDeleted', { count: outline.totals.recentlyDeleted })}
                        </Link>
                    ) : null}
                    <p className="text-xs text-content-muted" data-testid="manuscript-d3-line">
                        {tAi('editorLine')}
                    </p>
                </div>
                {canEdit ? (
                    <div className="flex flex-wrap gap-tight">
                        {game ? null : (
                            <Button variant="secondary" icon={<Upload className="size-4" aria-hidden="true" />} onClick={() => setImportOpen(true)} id="manuscript-import">
                                {t('import')}
                            </Button>
                        )}
                        <Button variant="secondary" icon={<FolderPlus className="size-4" aria-hidden="true" />} onClick={() => void addPart()} disabled={busy} id="manuscript-add-part">
                            {t('addPart')}
                        </Button>
                        <Button variant="primary" icon={<FilePlus2 className="size-4" aria-hidden="true" />} onClick={() => void addChapter(parts[parts.length - 1]?.id)} disabled={busy} id="manuscript-add-chapter">
                            {t('addChapter')}
                        </Button>
                    </div>
                ) : null}
            </div>

            {!hasChapters && parts.length === 0 ? (
                <EmptyState title={t('emptyTitle')} description={canEdit ? (game ? tGame('scriptEmptyHelp') : t('emptyHelp')) : t('emptyReader')} />
            ) : null}

            {virtual ? (
                <VirtualizedList
                    itemCount={rows.length}
                    itemSize={(i) => ROW_HEIGHT[rows[i].kind]}
                    itemKey={(i) => rows[i].key}
                    height={Math.min(OUTLINE_VIEWPORT_PX, rows.reduce((n, r) => n + ROW_HEIGHT[r.kind], 0))}
                    renderItem={({ index, style }) => (
                        <div style={style} role="listitem" className="overflow-hidden" data-row-kind={rows[index].kind}>
                            {renderRow(rows[index])}
                        </div>
                    )}
                    aria-label={t('outline')}
                    data-testid="manuscript-outline-virtual"
                    className="rounded-lg border border-border-subtle"
                />
            ) : (
                <ol className="space-y-section" aria-label={t('outline')}>
                    {parts.map((part, pi) => (
                        <li key={part.id} data-testid="manuscript-part" data-part={part.id} className="space-y-default">
                            {!outline.singleDefaultPart ? partHeader(part, pi) : null}
                            <ol className="space-y-default" aria-label={part.title ?? t('chapters')}>
                                {part.chapters.filter((c) => !hidden.has(c.id)).map((chapter, ci, chapters) => {
                                    const chapterName = chapter.title ?? t('untitledChapter', { n: ci + 1 });
                                    const scenes = chapter.scenes.filter((s) => !hidden.has(s.id));
                                    return (
                                        <li key={chapter.id} data-testid="manuscript-chapter" data-chapter={chapter.id}>
                                            <Card className="space-y-default p-4">
                                                {chapterHeader(part, chapter, ci, chapters, scenes.length)}
                                                {scenes.length === 0 ? <p className="text-sm text-content-muted">{t('noScenes')}</p> : null}
                                                <ol className="divide-y divide-[var(--border-subtle)]" aria-label={t('scenesOf', { chapter: chapterName })}>
                                                    {scenes.map((scene, si) => (
                                                        <li key={scene.id} className="flex flex-wrap items-center justify-between gap-tight py-2" data-testid="manuscript-scene" data-scene={scene.id}>
                                                            {sceneRow(chapter, scene, si, scenes)}
                                                        </li>
                                                    ))}
                                                </ol>
                                                {canEdit ? addSceneButton(chapter.id, chapterName) : null}
                                            </Card>
                                        </li>
                                    );
                                })}
                            </ol>
                        </li>
                    ))}
                </ol>
            )}

            {confirm ? (
                <Modal
                    showModal
                    setShowModal={(v) => {
                        if (!(typeof v === 'function' ? v(true) : v)) setConfirm(null);
                    }}
                    title={t('confirmTitle', { title: confirm.title })}
                >
                    <Modal.Header
                        title={t('confirmTitle', { title: confirm.title })}
                        description={t('confirmHelp.part', { scenes: confirm.scenes })}
                    />
                    <Modal.Actions>
                        <Button type="button" variant="secondary" onClick={() => setConfirm(null)}>
                            {t('cancel')}
                        </Button>
                        <Button
                            type="button"
                            variant="destructive"
                            icon={<Trash2 className="size-4" aria-hidden="true" />}
                            onClick={() => {
                                const c = confirm;
                                setConfirm(null);
                                deleteWithUndo('part', c.id, c.title, c.scenes);
                            }}
                            id="manuscript-confirm-delete"
                        >
                            {t('confirmDelete', { scenes: confirm.scenes })}
                        </Button>
                    </Modal.Actions>
                </Modal>
            ) : null}

            {game ? null : <ProseCheckSettings workspaceSlug={slug} bookId={book.id} canEdit={canEdit} />}

            {canEdit && !game ? <ImportManuscriptModal open={importOpen} setOpen={setImportOpen} workspaceSlug={slug} bookId={book.id} onImported={() => void reload()} /> : null}
        </div>
    );
}

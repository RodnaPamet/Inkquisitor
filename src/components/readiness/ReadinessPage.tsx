'use client';

/**
 * A book's Readiness page (Phase 6.1, D38): a checklist per stage — Concept, Outline, Draft, Revision — and the final
 * checklist of the book's publishing path (both side by side while none is chosen). Every item was computed from the
 * book's rows by the server on this read; the page shows its status, what was counted and what is missing, each entry a
 * link to the place that closes it. There is NO score (rule 6): an item over nothing reads "not assessed" and says why.
 *
 * `canEdit` (`bible.edit`, passed down) chooses the path and edits the book details the Concept items read (the
 * logline, genre and audience, through the book's own PATCH); a reader reads them as text. After a change the page
 * reads readiness again from the server: nothing is computed or kept in the browser. Refusals are worded from their
 * `details.reason`.
 */
import { useState } from 'react';
import Link from 'next/link';
import { useFormatter, useTranslations } from 'next-intl';
import { toast } from 'sonner';
import { EntityDetailLayout } from '@/components/layout/EntityDetailLayout';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { FormField } from '@/components/ui/form-field';
import { Input } from '@/components/ui/input';
import { StatusBadge } from '@/components/ui/status-badge';
import { Textarea } from '@/components/ui/textarea';
import { ToggleGroup } from '@/components/ui/toggle-group';
import { APP_ROUTES } from '@/lib/app-routes';
import { BIBLE_API, bibleFetch, type BookView } from '@/lib/bible/api-client';
import { readinessApi } from '@/lib/readiness/api-client';
import { BOOK_DETAILS_ANCHOR, readinessHref } from '@/lib/readiness/links';
import {
    PUBLISHING_PATHS,
    type BookReadinessView,
    type ItemStatus,
    type MissingEntry,
    type PublishingPath,
    type ReadinessItemResult,
    type StageCounts,
} from '@/lib/readiness/vocabulary';
import { useApiErrorMessage } from '@/components/bible/error-messages';
import { conflictVersionOf, reasonOf } from '@/lib/bible/api-client';

export interface ReadinessPageProps {
    workspaceSlug: string;
    book: { id: string; title: string };
    initial: BookReadinessView;
    canEdit: boolean;
}

const STATUS_VARIANT: Record<ItemStatus, 'success' | 'warning' | 'neutral'> = { DONE: 'success', MISSING: 'warning', NOT_ASSESSED: 'neutral' };

function Counts({ counts }: { counts: StageCounts }) {
    const t = useTranslations('readiness');
    return <span className="text-sm text-content-muted">{t('counts', { done: counts.done, missing: counts.missing, notAssessed: counts.notAssessed })}</span>;
}

function MissingLine({ entry, workspaceSlug, bookId }: { entry: MissingEntry; workspaceSlug: string; bookId: string }) {
    const t = useTranslations('readiness.missing');
    let text: string;
    switch (entry.kind) {
        case 'BOOK_FIELD':
            text = t(`bookField.${entry.key}`);
            break;
        case 'ELEMENT':
            text = t('element', { name: entry.name, count: entry.missingFields });
            break;
        case 'BEAT':
            text = t('beat', { name: entry.name });
            break;
        case 'SCENE': {
            const scene = entry.title ? t('sceneTitled', { position: entry.position, title: entry.title }) : t('scene', { position: entry.position });
            text = `${scene} — ${entry.lacks.map((l) => (l === 'NOTES' ? t('lacks.NOTES', { count: entry.notes }) : t(`lacks.${l}`))).join(', ')}`;
            break;
        }
        case 'THREAD':
            text = t(entry.state === 'DROPPED' ? 'thread.DROPPED' : 'thread.OPEN', { title: entry.title ?? t('untitledThread') });
            break;
        case 'STALE':
            text = t('stale', { element: entry.elementName ?? t('unknownElement'), upstream: entry.upstreamName ?? t('unknownElement') });
            break;
        case 'MATERIAL':
            text = t(`material.${entry.state}`);
            break;
    }
    return (
        <li>
            <Link href={readinessHref(workspaceSlug, bookId, entry.link)} className="text-sm text-content-default underline" data-testid="readiness-missing-link">
                {text}
            </Link>
        </li>
    );
}

function MeasureText({ item }: { item: ReadinessItemResult }) {
    const t = useTranslations('readiness.measure');
    const format = useFormatter();
    const m = item.measure;
    if (!m) return null;
    if (m.kind === 'ratio') return <span>{t('ratio', { done: m.done, total: m.total })}</span>;
    if (m.kind === 'open') return <span>{t('open', { count: m.open })}</span>;
    if (m.kind === 'material') return <span data-testid="readiness-material-state">{m.state === 'NONE' ? t('materialNone') : t(`material${m.state}`, { version: m.versionNumber })}</span>;
    return (
        <span>
            {t('words', { words: format.number(m.words), range: m.range.label, min: format.number(m.range.minWords), max: format.number(m.range.maxWords) })} · {t(m.position)}
            {m.range.reviewed ? null : (
                <>
                    {' '}
                    <StatusBadge variant="neutral" data-testid="readiness-range-unreviewed">
                        {t('unreviewed')}
                    </StatusBadge>
                </>
            )}
        </span>
    );
}

function ItemRow({ item, scope, workspaceSlug, bookId }: { item: ReadinessItemResult; scope: string; workspaceSlug: string; bookId: string }) {
    const t = useTranslations('readiness');
    const labelId = `${scope}-${item.id.split('.').join('-')}`;
    return (
        <li className="space-y-tight py-default" data-testid="readiness-item" data-item={item.id} data-status={item.status} aria-labelledby={labelId}>
            <div className="flex flex-wrap items-baseline justify-between gap-tight">
                <p id={labelId} className="text-sm font-medium text-content-emphasis">
                    {t(`item.${item.id}`)}
                </p>
                <StatusBadge variant={STATUS_VARIANT[item.status]} data-testid="readiness-item-status">
                    {t(`status.${item.status}`)}
                </StatusBadge>
            </div>
            <p className="text-sm text-content-muted">
                {item.status === 'NOT_ASSESSED' && item.reason ? t(`notAssessed.${item.reason}`) : <MeasureText item={item} />}
            </p>
            {item.missing.entries.length > 0 ? (
                <div className="space-y-tight">
                    <p className="text-xs font-semibold uppercase tracking-wide text-content-muted">{t('missing.title')}</p>
                    <ul className="list-disc space-y-tight pl-default" aria-label={t('missing.title')}>
                        {item.missing.entries.map((e, i) => (
                            <MissingLine key={`${e.kind}-${i}`} entry={e} workspaceSlug={workspaceSlug} bookId={bookId} />
                        ))}
                    </ul>
                    {item.missing.cut ? <p className="text-xs text-content-muted">{t('missing.more', { count: item.missing.total - item.missing.entries.length })}</p> : null}
                </div>
            ) : null}
            {item.readCut ? <p className="text-xs text-content-muted">{t('missing.readCut')}</p> : null}
            {item.status !== 'DONE' ? (
                <Link href={readinessHref(workspaceSlug, bookId, item.link)} className="text-sm text-content-default underline" data-testid="readiness-item-link">
                    {t(`link.${item.link.to}`)}
                </Link>
            ) : null}
        </li>
    );
}

function Checklist({ title, id, counts, items, workspaceSlug, bookId, children }: { title: string; id: string; counts: StageCounts; items: ReadinessItemResult[]; workspaceSlug: string; bookId: string; children?: React.ReactNode }) {
    return (
        <Card className="space-y-tight p-default" aria-labelledby={`${id}-title`} data-testid={id}>
            <div className="flex flex-wrap items-baseline justify-between gap-tight">
                <h2 id={`${id}-title`} className="text-base font-semibold text-content-emphasis">
                    {title}
                </h2>
                <Counts counts={counts} />
            </div>
            {children}
            <ul className="divide-y divide-[var(--border-subtle)]">
                {items.map((item) => (
                    <ItemRow key={item.id} item={item} scope={id} workspaceSlug={workspaceSlug} bookId={bookId} />
                ))}
            </ul>
        </Card>
    );
}

function BookDetails({ workspaceSlug, bookId, details, canEdit, onSaved }: { workspaceSlug: string; bookId: string; details: BookReadinessView['details']; canEdit: boolean; onSaved: () => Promise<void> }) {
    const t = useTranslations('readiness.details');
    const errorMessage = useApiErrorMessage();
    const [logline, setLogline] = useState(details.logline ?? '');
    const [genre, setGenre] = useState(details.genre ?? '');
    const [audience, setAudience] = useState(details.audience ?? '');
    const [penName, setPenName] = useState(details.penName ?? '');
    const [saving, setSaving] = useState(false);
    // #82: the version the edit began from. A save refused VERSION_CONFLICT holds the edits and asks: reload (the
    // edits go) or keep them (re-based onto the version that stands, sent only when the author saves again). Never a
    // silent retry over a newer version.
    const [baseVersion, setBaseVersion] = useState(details.version);
    const [conflict, setConflict] = useState<number | null>(null);
    const orNull = (v: string) => (v.trim() === '' ? null : v);
    return (
        <Card className="space-y-default p-default" aria-labelledby={`${BOOK_DETAILS_ANCHOR}-title`} id={BOOK_DETAILS_ANCHOR}>
            <div className="space-y-tight">
                <h2 id={`${BOOK_DETAILS_ANCHOR}-title`} className="text-base font-semibold text-content-emphasis">
                    {t('title')}
                </h2>
                <p className="text-sm text-content-muted">{t('help')}</p>
            </div>
            {canEdit && conflict !== null ? (
                <div role="alert" className="space-y-tight rounded-md border border-border-emphasis p-default text-sm" data-testid="readiness-details-conflict">
                    <p className="text-content-default">{t('conflict')}</p>
                    <div className="flex flex-wrap gap-tight">
                        <Button
                            type="button"
                            variant="secondary"
                            id="readiness-details-reload"
                            onClick={() => {
                                setConflict(null);
                                void onSaved();
                            }}
                        >
                            {t('conflictReload')}
                        </Button>
                        <Button
                            type="button"
                            variant="secondary"
                            id="readiness-details-keep"
                            onClick={() => {
                                setBaseVersion(conflict);
                                setConflict(null);
                            }}
                        >
                            {t('conflictKeep')}
                        </Button>
                    </div>
                </div>
            ) : null}
            {canEdit ? (
                <form
                    className="space-y-default"
                    onSubmit={async (e) => {
                        e.preventDefault();
                        // Only the fields the author changed, with the version the edit began from (#82): a newer one
                        // is refused, and a field the author left alone is never sent back over a change made elsewhere.
                        if (conflict !== null) return;
                        const body: Record<string, string | number | null> = {};
                        if (orNull(logline) !== details.logline) body.logline = orNull(logline);
                        if (orNull(genre) !== details.genre) body.genre = orNull(genre);
                        if (orNull(audience) !== details.audience) body.audience = orNull(audience);
                        if (orNull(penName) !== details.penName) body.penName = orNull(penName);
                        if (Object.keys(body).length === 0) {
                            toast.success(t('saved'));
                            return;
                        }
                        body.baseVersion = baseVersion;
                        setSaving(true);
                        try {
                            await bibleFetch<{ book: BookView }>(BIBLE_API.book(workspaceSlug, bookId), { method: 'PATCH', body });
                            toast.success(t('saved'));
                            await onSaved();
                        } catch (err) {
                            const current = conflictVersionOf(err);
                            if (current !== null) setConflict(current);
                            else toast.error(errorMessage(reasonOf(err)));
                        } finally {
                            setSaving(false);
                        }
                    }}
                >
                    <FormField label={t('logline')}>
                        <Textarea id="readiness-logline" value={logline} onChange={(e) => setLogline(e.target.value)} rows={2} />
                    </FormField>
                    <div className="grid gap-default md:grid-cols-2">
                        <FormField label={t('genre')}>
                            <Input id="readiness-genre" value={genre} onChange={(e) => setGenre(e.target.value)} autoComplete="off" />
                        </FormField>
                        <FormField label={t('audience')} description={t('audienceHelp')}>
                            <Input id="readiness-audience" value={audience} onChange={(e) => setAudience(e.target.value)} autoComplete="off" />
                        </FormField>
                    </div>
                    <FormField label={t('penName')} description={t('penNameHelp')}>
                        <Input id="readiness-pen-name" value={penName} onChange={(e) => setPenName(e.target.value)} autoComplete="off" />
                    </FormField>
                    <Button type="submit" variant="primary" loading={saving} disabled={conflict !== null} id="readiness-details-save">
                        {t('save')}
                    </Button>
                </form>
            ) : (
                <dl className="grid gap-tight text-sm md:grid-cols-[auto_1fr]">
                    <dt className="text-content-muted">{t('logline')}</dt>
                    <dd className="text-content-default">{details.logline ?? t('unset')}</dd>
                    <dt className="text-content-muted">{t('genre')}</dt>
                    <dd className="text-content-default">{details.genre ?? t('unset')}</dd>
                    <dt className="text-content-muted">{t('audience')}</dt>
                    <dd className="text-content-default">{details.audience ?? t('unset')}</dd>
                    <dt className="text-content-muted">{t('penName')}</dt>
                    <dd className="text-content-default">{details.penName ?? t('penNameUnset')}</dd>
                </dl>
            )}
        </Card>
    );
}

export function ReadinessPage({ workspaceSlug, book, initial, canEdit }: ReadinessPageProps) {
    const t = useTranslations('readiness');
    const errorMessage = useApiErrorMessage();
    const [view, setView] = useState(initial);
    const [savingPath, setSavingPath] = useState(false);

    const reload = async () => {
        try {
            setView(await readinessApi.read(workspaceSlug, book.id));
        } catch {
            // The page stays as it was; the next load reads it again.
        }
    };

    const choosePath = async (value: string) => {
        const path = (PUBLISHING_PATHS as readonly string[]).includes(value) ? (value as PublishingPath) : null;
        if (path === view.path) return;
        setSavingPath(true);
        try {
            await readinessApi.setPath(workspaceSlug, book.id, path);
            toast.success(t('path.saved'));
            await reload();
        } catch (err) {
            toast.error(errorMessage(reasonOf(err)));
        } finally {
            setSavingPath(false);
        }
    };

    const pathOptions = [{ value: 'NONE', label: t('path.NONE') }, ...PUBLISHING_PATHS.map((p) => ({ value: p, label: t(`path.${p}`), disabled: savingPath }))];
    return (
        <EntityDetailLayout
            id="readiness-page"
            breadcrumbs={[{ label: book.title, href: APP_ROUTES.book(workspaceSlug, book.id) }, { label: t('title') }]}
            title={t('title')}
            meta={
                <span className="text-sm text-content-muted" data-testid="readiness-path">
                    {t('path.current', { path: t(`path.${view.path ?? 'NONE'}`) })}
                </span>
            }
        >
            <div className="space-y-section">
                <p className="text-sm text-content-muted">{t('intro')}</p>
                {view.stages.map((s) => (
                    <Checklist key={s.stage} id={`readiness-stage-${s.stage}`} title={t(`stage.${s.stage}`)} counts={s.counts} items={s.items} workspaceSlug={workspaceSlug} bookId={book.id} />
                ))}
                <section className="space-y-default" aria-labelledby="readiness-submission-title" id="readiness-submission">
                    <h2 id="readiness-submission-title" className="text-base font-semibold text-content-emphasis">
                        {t('stage.SUBMISSION')}
                    </h2>
                    <Card className="space-y-tight p-default" aria-labelledby="readiness-path-title">
                        <h3 id="readiness-path-title" className="text-sm font-semibold text-content-emphasis">
                            {t('path.title')}
                        </h3>
                        <p className="text-sm text-content-muted">{t('path.help')}</p>
                        {canEdit ? <ToggleGroup ariaLabel={t('path.label')} options={pathOptions} selected={view.path ?? 'NONE'} selectAction={(v: string) => void choosePath(v)} /> : null}
                        <p className="text-xs text-content-muted">{t('path.laterNote')}</p>
                    </Card>
                    <div className={view.submission.length > 1 ? 'grid gap-default md:grid-cols-2' : 'grid gap-default'}>
                        {view.submission.map((c) => (
                            <Checklist key={c.path} id={`readiness-submission-${c.path}`} title={t(`path.${c.path}`)} counts={c.counts} items={c.items} workspaceSlug={workspaceSlug} bookId={book.id} />
                        ))}
                    </div>
                </section>
                <BookDetails key={view.details.version} workspaceSlug={workspaceSlug} bookId={book.id} details={view.details} canEdit={canEdit} onSaved={reload} />
            </div>
        </EntityDetailLayout>
    );
}

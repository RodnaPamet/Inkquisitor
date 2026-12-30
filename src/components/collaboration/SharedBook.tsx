'use client';

/**
 * The share link's page (Phase 7.3, D46): reads the token from the URL's fragment (left there, so the link can be bookmarked),
 * POSTs it to `/api/share`, and draws the answer as text — the bible's entries by kind with their fields, or one map
 * as the element pages' light SVG (`StoryMapPreview`, `shared`: no node is a link), with its relation notes and sticky
 * notes as lists beneath it when the link carries them (D46 answer 3). Author text renders as React text, never as
 * markup. A refusal is worded from its `details.reason`.
 */
import { useEffect, useMemo, useState } from 'react';
import { useTranslations } from 'next-intl';
import { formatDate } from '@inkquisitor/ui/lib/format-date';
import { StoryMapPreview } from '@/components/canvas/StoryMapPreview';
import { useMapLabel } from '@/components/canvas/use-map-label';
import { bibleFetch, reasonOf } from '@/lib/bible/api-client';
import { COLLAB_API, tokenFromHash, type SharedElement, type SharedField, type SharedMapRelationNote, type SharedView } from '@/lib/collaboration/api-client';
import { SHARE_REFUSALS } from '@/lib/collaboration/vocabulary';
import { UnknownKindsNotice } from '@/components/bible/UnknownKindsNotice';

const NO_TOKEN = new Error('no token');

/** A refusal is kept as its reason and worded at render, so the read runs once. */
type State = { kind: 'loading' } | { kind: 'error'; reason: string } | { kind: 'ready'; view: SharedView };

export function SharedBook() {
    const t = useTranslations('collaboration.shared');
    const mapLabel = useMapLabel();
    const [state, setState] = useState<State>({ kind: 'loading' });

    useEffect(() => {
        const token = tokenFromHash(window.location.hash);
        // The token stays in the fragment so the link can be bookmarked; a fragment is never sent to a server or in a referrer.
        (token ? bibleFetch<SharedView>(COLLAB_API.openShare(), { method: 'POST', body: { token } }) : Promise.reject(NO_TOKEN))
            .then((view) => setState({ kind: 'ready', view }))
            .catch((err: unknown) => setState({ kind: 'error', reason: err === NO_TOKEN ? 'NO_TOKEN' : (reasonOf(err) ?? 'unknown') }));
    }, []);

    if (state.kind === 'loading') {
        return (
            <p className="text-sm text-content-muted" role="status" data-testid="shared-loading">
                {t('loading')}
            </p>
        );
    }
    if (state.kind === 'error') {
        const message = state.reason === 'NO_TOKEN' ? t('noToken') : (SHARE_REFUSALS as readonly string[]).includes(state.reason) ? t(`reasons.${state.reason}`) : t('reasons.unknown');
        return (
            <p className="text-sm text-content-default" role="alert" data-testid="shared-error">
                {message}
            </p>
        );
    }
    const { view } = state;
    const heading = view.subject === 'MAP' ? t('mapTitle', { title: view.title, map: mapLabel(view.mapKind) }) : t('bibleTitle', { title: view.title });
    return (
        <div className="space-y-section" data-testid="shared-view" data-shared-subject={view.subject}>
            <header className="space-y-tight">
                <h1 className="text-2xl font-semibold text-content-emphasis">{heading}</h1>
                <p className="text-sm text-content-muted">{t('readOnly', { date: formatDate(view.expiresAt) })}</p>
            </header>
            {view.subject === 'MAP' ? (
                <>
                    <h2 className="sr-only">{t('mapHeading')}</h2>
                    <StoryMapPreview workspaceSlug="" bookId="" mapKind={view.mapKind} map={view.map} currentElementId="" kindLabels={view.kindLabels} shared />
                    {view.relationNotes ? <SharedMapRelationNotes notes={view.relationNotes} truncated={view.relationNotesTruncated} /> : null}
                    {view.stickyNotes ? <SharedStickyNotes notes={view.stickyNotes} truncated={view.stickyNotesTruncated} /> : null}
                </>
            ) : (
                <SharedBible elements={view.elements} unknownKindEntries={view.unknownKindEntries} truncated={view.truncated} relationsTruncated={view.relationsTruncated} />
            )}
        </div>
    );
}

function FieldList({ fields }: { fields: SharedField[] }) {
    if (fields.length === 0) return null;
    return (
        <dl className="space-y-tight">
            {fields.map((f) => (
                <div key={f.label}>
                    <dt className="text-xs font-medium text-content-muted">{f.label}</dt>
                    <dd className="whitespace-pre-wrap text-sm text-content-default">{f.text}</dd>
                </div>
            ))}
        </dl>
    );
}

function SharedMapRelationNotes({ notes, truncated }: { notes: SharedMapRelationNote[]; truncated: boolean }) {
    const t = useTranslations('collaboration.shared');
    if (notes.length === 0) return null;
    return (
        <section className="space-y-default" aria-labelledby="shared-relation-notes" data-testid="shared-relation-notes">
            <h2 id="shared-relation-notes" className="text-lg font-semibold text-content-emphasis">
                {t('relationNotes')}
            </h2>
            <ul className="space-y-default">
                {notes.map((n, i) => (
                    <li key={i} className="space-y-tight rounded-md border border-border-subtle p-4">
                        <p className="text-sm font-medium text-content-emphasis">{`${n.from} — ${n.label} — ${n.to}`}</p>
                        {n.note ? <p className="whitespace-pre-wrap text-sm text-content-default">{n.note}</p> : null}
                        <FieldList fields={n.fields} />
                    </li>
                ))}
            </ul>
            {truncated ? <p className="text-xs text-content-muted">{t('relationNotesTruncated')}</p> : null}
        </section>
    );
}

function SharedStickyNotes({ notes, truncated }: { notes: string[]; truncated: boolean }) {
    const t = useTranslations('collaboration.shared');
    return (
        <section className="space-y-default" aria-labelledby="shared-sticky-notes" data-testid="shared-sticky-notes">
            <h2 id="shared-sticky-notes" className="text-lg font-semibold text-content-emphasis">
                {t('stickyNotes')}
            </h2>
            {notes.length === 0 ? (
                <p className="text-sm text-content-muted">{t('stickyNotesNone')}</p>
            ) : (
                <ul className="space-y-default">
                    {notes.map((n, i) => (
                        <li key={i} className="whitespace-pre-wrap rounded-md border border-border-subtle p-4 text-sm text-content-default">
                            {n}
                        </li>
                    ))}
                </ul>
            )}
            {truncated ? <p className="text-xs text-content-muted">{t('stickyNotesTruncated')}</p> : null}
        </section>
    );
}

function SharedBible({ elements, unknownKindEntries, truncated, relationsTruncated }: { elements: SharedElement[]; unknownKindEntries: number; truncated: boolean; relationsTruncated: boolean }) {
    const t = useTranslations('collaboration.shared');
    const groups = useMemo(() => {
        const out = new Map<string, SharedElement[]>();
        for (const e of elements) out.set(e.kindLabel, [...(out.get(e.kindLabel) ?? []), e]);
        return [...out.entries()];
    }, [elements]);
    if (elements.length === 0) {
        return unknownKindEntries > 0 ? <UnknownKindsNotice count={unknownKindEntries} /> : <p className="text-sm text-content-muted">{t('empty')}</p>;
    }
    return (
        <div className="space-y-section">
            {groups.map(([label, list], gi) => (
                <section key={label} className="space-y-default" aria-labelledby={`shared-kind-${gi}`}>
                    <h2 id={`shared-kind-${gi}`} className="text-lg font-semibold text-content-emphasis">
                        {label}
                    </h2>
                    {list.map((e, i) => (
                        <article key={`${e.name}-${i}`} className="space-y-tight rounded-md border border-border-subtle p-4" data-testid="shared-element">
                            <h3 className="font-medium text-content-emphasis">{e.name}</h3>
                            {e.summary ? <p className="whitespace-pre-wrap text-sm text-content-default">{e.summary}</p> : null}
                            <FieldList fields={e.fields} />
                            {e.relations.length > 0 ? (
                                <div className="space-y-tight" data-testid="shared-relations">
                                    <p className="text-xs font-medium text-content-muted">{t('relations')}</p>
                                    <ul className="space-y-tight">
                                        {e.relations.map((r, ri) => (
                                            <li key={ri} className="space-y-tight text-sm text-content-default">
                                                <p>{`${r.label}: ${r.other}`}</p>
                                                {r.note ? <p className="whitespace-pre-wrap text-content-muted">{r.note}</p> : null}
                                                <FieldList fields={r.fields} />
                                            </li>
                                        ))}
                                    </ul>
                                </div>
                            ) : null}
                        </article>
                    ))}
                </section>
            ))}
            <UnknownKindsNotice count={unknownKindEntries} />
            {truncated ? <p className="text-xs text-content-muted">{t('truncated')}</p> : null}
            {relationsTruncated ? <p className="text-xs text-content-muted">{t('relationsTruncated')}</p> : null}
        </div>
    );
}

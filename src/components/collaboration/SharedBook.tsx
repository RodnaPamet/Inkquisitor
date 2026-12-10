'use client';

/**
 * The share link's page (Phase 7.3, D46): reads the token from the URL's fragment (left there, so the link can be bookmarked),
 * POSTs it to `/api/share`, and draws the answer as text — the bible's entries by kind with their fields, or one map
 * as the element pages' light SVG (`StoryMapPreview`, `shared`: no node is a link). Author text renders as React text,
 * never as markup. A refusal is worded from its `details.reason`.
 */
import { useEffect, useMemo, useState } from 'react';
import { useTranslations } from 'next-intl';
import { formatDate } from '@inkquisitor/ui/lib/format-date';
import { StoryMapPreview } from '@/components/canvas/StoryMapPreview';
import { bibleFetch, reasonOf } from '@/lib/bible/api-client';
import { COLLAB_API, tokenFromHash, type SharedElement, type SharedView } from '@/lib/collaboration/api-client';
import { SHARE_REFUSALS } from '@/lib/collaboration/vocabulary';

const NO_TOKEN = new Error('no token');

/** A refusal is kept as its reason and worded at render, so the read runs once. */
type State = { kind: 'loading' } | { kind: 'error'; reason: string } | { kind: 'ready'; view: SharedView };

export function SharedBook() {
    const t = useTranslations('collaboration.shared');
    const tCanvas = useTranslations('canvas');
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
    const heading = view.subject === 'MAP' ? t('mapTitle', { title: view.title, map: tCanvas(`kinds.${view.mapKind}`) }) : t('bibleTitle', { title: view.title });
    return (
        <div className="space-y-section" data-testid="shared-view" data-shared-subject={view.subject}>
            <header className="space-y-tight">
                <h1 className="text-2xl font-semibold text-content-emphasis">{heading}</h1>
                <p className="text-sm text-content-muted">{t('readOnly', { date: formatDate(view.expiresAt) })}</p>
            </header>
            {view.subject === 'MAP' ? (
                <StoryMapPreview workspaceSlug="" bookId="" mapKind={view.mapKind} map={view.map} currentElementId="" kindLabels={view.kindLabels} shared />
            ) : (
                <SharedBible elements={view.elements} truncated={view.truncated} />
            )}
        </div>
    );
}

function SharedBible({ elements, truncated }: { elements: SharedElement[]; truncated: boolean }) {
    const t = useTranslations('collaboration.shared');
    const groups = useMemo(() => {
        const out = new Map<string, SharedElement[]>();
        for (const e of elements) out.set(e.kindLabel, [...(out.get(e.kindLabel) ?? []), e]);
        return [...out.entries()];
    }, [elements]);
    if (elements.length === 0) return <p className="text-sm text-content-muted">{t('empty')}</p>;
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
                            {e.fields.length > 0 ? (
                                <dl className="space-y-tight">
                                    {e.fields.map((f) => (
                                        <div key={f.label}>
                                            <dt className="text-xs font-medium text-content-muted">{f.label}</dt>
                                            <dd className="whitespace-pre-wrap text-sm text-content-default">{f.text}</dd>
                                        </div>
                                    ))}
                                </dl>
                            ) : null}
                        </article>
                    ))}
                </section>
            ))}
            {truncated ? <p className="text-xs text-content-muted">{t('truncated')}</p> : null}
        </div>
    );
}

'use client';

/**
 * Reasoning roadmap I4: "Why these facts were checked together" — on the Continuity page's nightly card, the latest
 * night's oversized subjects (more facts than one check holds), each with what its check held and why, and its witness
 * pairs (a fact new to the check beside an older fact it could contradict) as the facts stand NOW. The counts and the
 * reasons always show; the pairs, up to hundreds of an entry, are collapsed until the reader opens them. I4.H: an editor
 * (`canEdit`, `bible.edit`, passed down) may dismiss a subject's explanation — it stays hidden while later nights explain
 * the same pairs — and show the dismissed ones again; a reader sees the explanation and the count, and no control.
 * Every text renders as React text; reasons are worded from their codes; a fact no longer in the book says so. Each
 * fact says where it comes from (I4.H: the entry, relation, source file, scene or the author's resolution), linked; one
 * read from a deleted scene says so, its words withheld until the scene is restored. I4.1 (KC2): each fact says when in
 * the story it holds, and each pair why the check read the two side by side (what each says of the entry, and the words
 * both use), worked out from the two facts as they stand and kept nowhere.
 */
import Link from 'next/link';
import type { ReactNode } from 'react';
import { useFormatter, useTranslations } from 'next-intl';
import { formatDateTime } from '@inkquisitor/ui/lib/format-date';
import { APP_ROUTES } from '@/lib/app-routes';
import { Accordion, AccordionContent, AccordionItem, AccordionTrigger } from '@/components/ui/accordion';
import { Button } from '@/components/ui/button';
import { StatusBadge } from '@/components/ui/status-badge';
import type { ContinuityPage, PairWhy, SelectionFactView, SelectionSubjectView } from '@/lib/continuity/api-client';
import { useFactWhen } from './FactWhen';

/** Where a pair's book is: the links of a fact's source are built from it (APP_ROUTES, never a literal). */
interface BookRef {
    workspaceSlug: string;
    bookId: string;
}

/**
 * I4.H: where the fact comes from — the bible entry or the relation it was read from, the source file, the manuscript
 * scene, or the author's own resolution of a contradiction — linked where the page exists. Names render as React text.
 */
function FactSource({ source, book }: { source: SelectionFactView['source']; book: BookRef }) {
    const t = useTranslations('continuity.selection.source');
    const linked = (prefix: string, href: string, text: string) => (
        <>
            {prefix}{' '}
            <Link href={href} className="underline">
                {text}
            </Link>
        </>
    );
    let body: ReactNode;
    switch (source.kind) {
        case 'ELEMENT':
            body = linked(t('element'), APP_ROUTES.bibleElement(book.workspaceSlug, book.bookId, source.elementId), source.name);
            break;
        case 'RELATION':
            body = linked(t('element'), APP_ROUTES.bibleElement(book.workspaceSlug, book.bookId, source.elementId), t('relationLink', { from: source.fromName, to: source.toName }));
            break;
        case 'SOURCE':
            body = linked(source.series ? t('seriesFile') : t('file'), APP_ROUTES.bookSources(book.workspaceSlug, book.bookId), source.filename);
            break;
        case 'SCENE': {
            const title = source.title ?? t('untitledScene');
            body = source.sceneId ? linked(t('scene'), APP_ROUTES.scene(book.workspaceSlug, book.bookId, source.sceneId), title) : `${t('deletedScene')} ${title}`;
            break;
        }
        case 'RESOLUTION':
            body = t('resolution');
            break;
        default:
            body = t('unknown');
    }
    return (
        <p className="min-w-0 break-words text-sm text-content-muted" data-testid="selection-fact-source">
            {body}
        </p>
    );
}

function PairFact({ fact, label, book }: { fact: SelectionFactView | null; label: string; book: BookRef }) {
    const t = useTranslations('continuity.selection');
    const when = useFactWhen();
    const holds = fact ? when(fact.moment) : null;
    return (
        <div className="min-w-0 space-y-tight">
            <p className="min-w-0 break-words text-sm text-content-default">
                <span className="font-medium text-content-emphasis">{label}: </span>
                {fact?.statement ?? <span className="italic text-content-muted">{fact ? t('withheld') : t('unavailable')}</span>}
            </p>
            {holds ? (
                <p className="min-w-0 break-words text-sm text-content-muted" data-testid="selection-fact-when">
                    {holds}
                </p>
            ) : null}
            {fact ? <FactSource source={fact.source} book={book} /> : null}
        </div>
    );
}

/** Why the check read these two side by side: the relation between what they say, and the words both statements use. */
function PairReason({ why }: { why: PairWhy }) {
    const t = useTranslations('continuity.selection.why');
    const tp = useTranslations('sources.facts.predicate');
    const format = useFormatter();
    const [first, second] = why.predicates.map((p) => (tp.has(p) ? tp(p) : tp('OTHER')));
    const words = format.list(why.words);
    return (
        <p className="min-w-0 break-words text-sm text-content-muted" data-testid="selection-pair-why">
            {first === second ? t('same', { what: first }) : t('related', { first, second })}
            {why.words.length > 0 ? ` ${t('words', { words })}` : ''}
        </p>
    );
}

function SubjectExplanation({ subject, book, onDismiss }: { subject: SelectionSubjectView; book: BookRef; onDismiss: ((s: SelectionSubjectView) => void) | null }) {
    const t = useTranslations('continuity.selection');
    const name = subject.elementName ?? t('subjectGone');
    return (
        <li className="space-y-tight rounded-md border border-border-subtle p-compact" data-testid="selection-subject">
            <div className="flex flex-wrap items-start justify-between gap-tight">
                <p className="min-w-0 break-words text-sm font-medium text-content-emphasis">{name}</p>
                {onDismiss ? (
                    <Button type="button" size="sm" variant="secondary" onClick={() => onDismiss(subject)} aria-label={t('dismissLabel', { subject: name })} data-testid="selection-dismiss">
                        {t('dismiss')}
                    </Button>
                ) : null}
            </div>
            <p className="text-sm text-content-muted">{t('facts', { fresh: subject.newFacts, sent: subject.factsSent, omitted: subject.factsOmitted })}</p>
            <p className="text-sm text-content-muted">{t('pairsCount', { shown: subject.pairsShown, omitted: subject.pairsOmitted })}</p>
            {subject.reasons.map((r) => (
                <p key={r} className="text-sm text-content-muted" data-testid="selection-reason">
                    {t(`reasons.${r}`)}
                </p>
            ))}
            {subject.pairs.length > 0 ? (
                <Accordion type="single" collapsible>
                    <AccordionItem value="pairs" density="flush">
                        <AccordionTrigger size="sm" className="gap-tight py-tight text-content-default" aria-label={t('pairsToggleLabel', { count: subject.pairs.length, subject: name })} data-testid="selection-pairs-toggle">
                            {t('pairsToggle', { count: subject.pairs.length })}
                        </AccordionTrigger>
                        <AccordionContent size="sm">
                            <ul className="space-y-tight" aria-label={t('pairsLabel', { subject: name })}>
                                {subject.pairs.map((p, i) => (
                                    <li key={`${p.newFact?.id ?? 'gone'}-${p.oldFact?.id ?? 'gone'}-${i}`} className="space-y-tight border-l-2 border-border-subtle pl-compact" data-testid="selection-pair">
                                        <PairFact fact={p.newFact} label={t('newFact')} book={book} />
                                        <PairFact fact={p.oldFact} label={t('oldFact')} book={book} />
                                        {p.why ? <PairReason why={p.why} /> : null}
                                        <StatusBadge variant={p.shown ? 'success' : 'warning'} data-testid="selection-pair-status">
                                            {p.shown ? t('shown') : t('cut')}
                                        </StatusBadge>
                                    </li>
                                ))}
                            </ul>
                            {subject.pairsCut ? <p className="pt-tight text-sm text-content-muted">{t('pairsCut')}</p> : null}
                        </AccordionContent>
                    </AccordionItem>
                </Accordion>
            ) : null}
        </li>
    );
}

export function SelectionExplanation({
    selection,
    workspaceSlug,
    bookId,
    canEdit = false,
    onDismiss = () => undefined,
    onShowDismissed = () => undefined,
}: {
    selection: ContinuityPage['selection'];
    workspaceSlug: string;
    bookId: string;
    canEdit?: boolean;
    onDismiss?: (s: SelectionSubjectView) => void;
    onShowDismissed?: () => void;
}) {
    const t = useTranslations('continuity.selection');
    // With every subject dismissed the section still stands, so the count (and, for an editor, the way back) is shown.
    if (selection.subjects.length === 0 && selection.dismissed === 0) return null;
    return (
        <section className="space-y-tight" aria-labelledby="continuity-selection-title" data-testid="continuity-selection">
            <h3 id="continuity-selection-title" className="text-sm font-semibold text-content-emphasis">
                {t('title')}
            </h3>
            <p className="text-sm text-content-muted">{selection.checkedAt ? t('intro', { when: formatDateTime(selection.checkedAt) }) : t('introUndated')}</p>
            {selection.subjects.length > 0 ? (
            <ul className="space-y-tight">
                {selection.subjects.map((s) => (
                    <SubjectExplanation key={s.subjectKey} subject={s} book={{ workspaceSlug, bookId }} onDismiss={canEdit ? onDismiss : null} />
                ))}
            </ul>
            ) : null}
            {selection.dismissed > 0 ? (
                <div className="flex flex-wrap items-center gap-tight" data-testid="continuity-selection-dismissed">
                    <p className="text-sm text-content-muted">{t('dismissedCount', { count: selection.dismissed })}</p>
                    {canEdit ? (
                        <Button type="button" size="sm" variant="secondary" onClick={onShowDismissed} data-testid="selection-show-dismissed">
                            {t('showDismissed')}
                        </Button>
                    ) : null}
                </div>
            ) : null}
            {selection.truncated ? (
                <p className="text-sm text-content-muted" data-testid="continuity-selection-truncated">
                    {t('truncated')}
                </p>
            ) : null}
        </section>
    );
}

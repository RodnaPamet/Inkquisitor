'use client';

/**
 * A book's Research page (Phase 2.6, decision D9).
 *
 *   a brief      the author writes the question, what it is for, the bible
 *                elements it is about (a `<Combobox multiple>`), any URLs, and
 *                a depth; files are attached to it afterwards
 *   a run        dispatched from the brief; its progress (searching, reading
 *                N sources, drafting findings, fitting) streams in over the
 *                lifted SSE contract while the background job works
 *   findings     each claim with its quoted sources, linked; one can be kept as
 *                a research note
 *   proposals    reviewed with 2.5's review UI: a `<VersionDiff>` of the field
 *                now against the proposed value, Accept, Edit then accept (the
 *                bible's own `<FieldEditor>`), Reject; a new element shown apart
 *
 * Zero is never complete (rule 6): a run that kept no finding says why, in
 * words, from its outcome. What the viewer may do is `canEdit` (`bible.edit`),
 * decided on the server; a reader reads. A refusal is worded from its
 * `details.reason` (`research.errors`). Every text renders as text: quotes and
 * values are never HTML (a rich-text value goes through the diff's own strip).
 */
import { useCallback, useEffect, useMemo, useRef, useState, type FormEvent } from 'react';
import Link from 'next/link';
import { useTranslations } from 'next-intl';
import { isModelRefusal } from '@/lib/model-refusal';
import { toast } from 'sonner';
import { Check, FileUp, Pencil, Play, Search, X } from 'lucide-react';
import { EntityDetailLayout } from '@/components/layout/EntityDetailLayout';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { Combobox, type ComboboxOption } from '@/components/ui/combobox';
import { EmptyState } from '@/components/ui/empty-state';
import { FormField } from '@/components/ui/form-field';
import { Input } from '@/components/ui/input';
import { RadioGroup, RadioGroupItem } from '@/components/ui/radio-group';
import { StatusBadge } from '@/components/ui/status-badge';
import { Textarea } from '@/components/ui/textarea';
import { VersionDiff } from '@/components/ui/VersionDiff';
import { FieldEditor } from '@/components/bible/FieldEditor';
import { valueAsDiffHtml } from '@/components/enrichment/SessionReview';
import { APP_ROUTES } from '@/lib/app-routes';
import { BIBLE_API, BibleApiError, bibleFetch, type ElementPageView } from '@/lib/bible/api-client';
import { pickerQuery } from '@/lib/bible/picker-query';
import type { FieldValue } from '@/lib/bible/field-values';
import { BOOK_KINDS, type BibleKind } from '@/lib/bible/kinds';
import {
    RESEARCH_API,
    researchApi,
    type BriefView,
    type FindingView,
    type ResearchFieldProposalView,
    type ResearchIds,
    type ResearchNewElementView,
    type ResearchSceneNoteView,
    type RunReviewView,
    type RunView,
} from '@/lib/research/api-client';
import { RESEARCH_DEPTHS, runHasResults, SCOPE_CHAPTERS_MAX, SCOPE_ELEMENTS_MAX, type ResearchDepth } from '@/lib/research/vocabulary';
import { SOURCE_FILE_ACCEPT } from '@/lib/research/file-text';
import { useResearchStream } from './use-research-stream';

export interface ResearchPageProps {
    workspaceSlug: string;
    book: { id: string; title: string };
    briefs: BriefView[];
    truncated: boolean;
    /** The first page of the book's elements a brief may be scoped to (names and kinds); typing searches them all. */
    elements: Array<{ id: string; name: string; kind: BibleKind }>;
    /** The book holds more elements than `elements`: the picker says so while nothing is typed, never a silent cut. */
    elementsTruncated?: boolean;
    /** 12.4: a game's brief names entries of its story only, so the search offers no other. */
    storyKindsOnly?: boolean;
    /** Phase 5.1: the manuscript chapters a brief may be scoped to (titles; null is untitled). */
    chapters?: Array<{ id: string; title: string | null; partTitle: string | null }>;
    kindLabels: Record<BibleKind, string>;
    canEdit: boolean;
    /** A review shown open at first (the latest finished run of the newest brief). */
    initialReview?: RunReviewView | null;
}

const live = (r: RunView | null) => r !== null && (r.status === 'QUEUED' || r.status === 'RUNNING');

/**
 * The egress check that refused a brief (`details.check`), when it was the index's bound: a book past it refuses EVERY
 * brief (`INDEX_INCOMPLETE`), so it is worded on its own rather than as a quotation the author could rephrase.
 */
function briefRefusalKey(err: unknown): string | null {
    if (!(err instanceof BibleApiError)) return null;
    if (err.reason === 'BRIEF_QUOTES_BIBLE' && (err.details as { check?: unknown } | null)?.check === 'INDEX_INCOMPLETE') return 'BRIEF_INDEX_INCOMPLETE';
    return err.reason;
}

function useErrorText() {
    const t = useTranslations('research.errors');
    return useCallback(
        (err: unknown) => {
            const reason = briefRefusalKey(err);
            return reason && t.has(reason) ? t(reason) : t('generic');
        },
        [t],
    );
}

/** A finished run's outcome as the page words it (7.H-a's declined model; a brief refused by the index's bound). */
function runOutcomeKey(run: RunView): string | null {
    if (run.outcome === 'BRIEF_QUOTES_BIBLE' && run.metrics.errorCode === 'INDEX_INCOMPLETE') return 'outcome.BRIEF_INDEX_INCOMPLETE';
    return run.outcome ? `outcome.${run.outcome}` : null;
}

function statusVariant(status: string): 'info' | 'success' | 'neutral' | 'warning' {
    if (status === 'QUEUED' || status === 'RUNNING' || status === 'PENDING') return 'info';
    if (status === 'DONE' || status === 'ACCEPTED' || status === 'EDITED_ACCEPTED') return 'success';
    if (status === 'FAILED' || status === 'REFUSED') return 'warning';
    return 'neutral';
}

// ─── The brief form ────────────────────────────────────────────────

/** Elements one search of the scope picker shows; it asks for one more, so a cut list says it was cut. */
const SCOPE_SEARCH_PAGE = 50;
const SCOPE_SEARCH_DEBOUNCE_MS = 200;

/**
 * The scope picker's options: the page's first elements while nothing is typed, and the book's element list searched
 * on the server as the author types (the pickers' clamped name search), so every element of a book of any size can be
 * chosen, not only the first page by name. What the author types is author text, so it goes in the BODY of the list's
 * POST page request, never in a URL (audit A-117). The search reads one past the page: more than a page matching is
 * said (`more`), never a silent cut; and so is a first page the book holds more entries than (`firstPageCut`).
 */
function useScopeOptions(ids: ResearchIds, initial: ResearchPageProps['elements'], initialTruncated: boolean, storyKindsOnly: boolean, kindLabels: ResearchPageProps['kindLabels']) {
    const [query, setQuery] = useState('');
    // What the server answered, and for which search: a stale answer (or none, with nothing typed) is never shown.
    const [found, setFound] = useState<{ q: string; elements: ResearchPageProps['elements'] | null; more: boolean } | null>(null);
    const seq = useRef(0);
    const q = pickerQuery(query);
    useEffect(() => {
        const mine = ++seq.current;
        if (q === undefined) return;
        const timer = setTimeout(() => {
            bibleFetch<ElementPageView>(BIBLE_API.elementPage(ids.slug, ids.bookId), { method: 'POST', body: { q, take: SCOPE_SEARCH_PAGE + 1, ...(storyKindsOnly ? { kinds: [...BOOK_KINDS] } : {}) } })
                .then((page) => {
                    if (mine !== seq.current) return;
                    setFound({
                        q,
                        elements: page.elements.slice(0, SCOPE_SEARCH_PAGE).map((e) => ({ id: e.id, name: e.name, kind: e.kind as BibleKind })),
                        more: page.elements.length > SCOPE_SEARCH_PAGE,
                    });
                })
                .catch(() => {
                    if (mine === seq.current) setFound({ q, elements: null, more: false });
                });
        }, SCOPE_SEARCH_DEBOUNCE_MS);
        return () => clearTimeout(timer);
    }, [q, ids, storyKindsOnly]);
    const answered = q !== undefined && found?.q === q ? found : null;
    const options: ComboboxOption[] = useMemo(
        () => (q === undefined ? initial : (answered?.elements ?? [])).map((e) => ({ value: e.id, label: `${e.name} (${kindLabels[e.kind] ?? e.kind})` })),
        [q, initial, answered, kindLabels],
    );
    return {
        options,
        setQuery,
        loading: q !== undefined && answered === null,
        failed: answered !== null && answered.elements === null,
        more: answered?.more === true,
        // Nothing typed, and the page's first entries are not all of them.
        firstPageCut: q === undefined && initialTruncated,
    };
}

function NewBriefForm({
    ids,
    elements,
    elementsTruncated,
    storyKindsOnly,
    chapters,
    kindLabels,
    onCreated,
}: {
    ids: ResearchIds;
    elements: ResearchPageProps['elements'];
    elementsTruncated: boolean;
    storyKindsOnly: boolean;
    chapters: NonNullable<ResearchPageProps['chapters']>;
    kindLabels: ResearchPageProps['kindLabels'];
    onCreated: () => Promise<void>;
}) {
    const t = useTranslations('research.newBrief');
    const tGame = useTranslations('game.research');
    const errorText = useErrorText();
    const [question, setQuestion] = useState('');
    const [purpose, setPurpose] = useState('');
    const [scope, setScope] = useState<ComboboxOption[]>([]);
    const [chapterScope, setChapterScope] = useState<ComboboxOption[]>([]);
    const [urls, setUrls] = useState('');
    const [depth, setDepth] = useState<ResearchDepth>('QUICK');
    const [busy, setBusy] = useState(false);
    const [error, setError] = useState<string | null>(null);
    const scopeSearch = useScopeOptions(ids, elements, elementsTruncated, storyKindsOnly, kindLabels);
    const chapterOptions: ComboboxOption[] = useMemo(
        () => chapters.map((c, i) => ({ value: c.id, label: [c.partTitle, c.title ?? t('untitledChapter', { n: i + 1 })].filter(Boolean).join(' · ') })),
        [chapters, t],
    );
    const submit = async (e: FormEvent) => {
        e.preventDefault();
        if (!question.trim() || !purpose.trim()) {
            setError(t('required'));
            return;
        }
        setBusy(true);
        setError(null);
        try {
            await researchApi.createBrief(ids, {
                question,
                purpose,
                depth,
                scopeElementIds: scope.map((o) => o.value),
                scopeChapterIds: chapterScope.map((o) => o.value),
                urls: urls.split(/\s+/).map((u) => u.trim()).filter((u) => u !== ''),
            });
            setQuestion('');
            setPurpose('');
            setScope([]);
            setChapterScope([]);
            setUrls('');
            toast.success(t('created'));
            await onCreated();
        } catch (err) {
            setError(errorText(err));
        } finally {
            setBusy(false);
        }
    };
    return (
        <Card className="space-y-default p-5">
            <form onSubmit={submit} className="space-y-default" aria-labelledby="new-brief-title" id="new-brief-form">
                <h2 id="new-brief-title" className="text-base font-semibold text-content-emphasis">
                    {t('title')}
                </h2>
                <p className="text-sm text-content-muted">{t('privacy')}</p>
                <FormField label={t('question')} description={t('questionHelp')} required>
                    <Textarea id="brief-question" value={question} onChange={(e) => setQuestion(e.target.value)} rows={2} />
                </FormField>
                <FormField label={t('purpose')} description={t('purposeHelp')} required>
                    <Textarea id="brief-purpose" value={purpose} onChange={(e) => setPurpose(e.target.value)} rows={2} />
                </FormField>
                <FormField label={t('scope')} description={storyKindsOnly ? `${t('scopeHelp', { max: SCOPE_ELEMENTS_MAX })} ${tGame('storyOnly')}` : t('scopeHelp', { max: SCOPE_ELEMENTS_MAX })}>
                    <Combobox
                        multiple
                        options={scopeSearch.options}
                        selected={scope}
                        setSelected={setScope}
                        maxSelected={SCOPE_ELEMENTS_MAX}
                        onSearchChange={scopeSearch.setQuery}
                        shouldFilter={false}
                        loading={scopeSearch.loading}
                        emptyState={scopeSearch.failed ? t('scopeSearchFailed') : t('scopeNone')}
                        footer={scopeSearch.more ? t('scopeMore', { shown: SCOPE_SEARCH_PAGE }) : scopeSearch.firstPageCut ? t('scopeFirstPage', { shown: elements.length }) : undefined}
                        placeholder={t('scopePlaceholder')}
                        searchPlaceholder={t('scopeSearch')}
                        matchTriggerWidth
                        id="brief-scope"
                    />
                </FormField>
                {chapterOptions.length > 0 ? (
                    <FormField label={t('chapters')} description={t('chaptersHelp')}>
                        <Combobox
                            multiple
                            options={chapterOptions}
                            selected={chapterScope}
                            setSelected={setChapterScope}
                            maxSelected={SCOPE_CHAPTERS_MAX}
                            placeholder={t('chaptersPlaceholder')}
                            searchPlaceholder={t('scopeSearch')}
                            matchTriggerWidth
                            id="brief-chapters"
                        />
                    </FormField>
                ) : null}
                <FormField label={t('urls')} description={t('urlsHelp')}>
                    <Textarea id="brief-urls" value={urls} onChange={(e) => setUrls(e.target.value)} rows={2} />
                </FormField>
                <fieldset className="space-y-tight">
                    <legend className="text-sm font-medium text-content-emphasis">{t('depth')}</legend>
                    <RadioGroup value={depth} onValueChange={(v) => setDepth(v as ResearchDepth)} aria-label={t('depth')} className="space-y-tight">
                        {RESEARCH_DEPTHS.map((d) => (
                            <div key={d} className="flex items-start gap-tight">
                                <RadioGroupItem value={d} id={`brief-depth-${d}`} />
                                <label htmlFor={`brief-depth-${d}`} className="text-sm text-content-default">
                                    <span className="font-medium">{t(`depths.${d}`)}</span> — {t(`depthHelp.${d}`)}
                                </label>
                            </div>
                        ))}
                    </RadioGroup>
                </fieldset>
                {error ? (
                    <p className="text-sm text-content-error" role="alert">
                        {error}
                    </p>
                ) : null}
                <Button type="submit" variant="primary" icon={<Search className="size-4" aria-hidden="true" />} loading={busy} id="brief-submit">
                    {t('submit')}
                </Button>
            </form>
        </Card>
    );
}

// ─── A run: progress, outcome, review ──────────────────────────────

function RunSummary({ run, progress }: { run: RunView; progress: RunView['progress'] }) {
    const t = useTranslations('research');
    const tAi = useTranslations('ai');
    return (
        <div className="space-y-tight" data-testid="run-summary" data-status={run.status} data-outcome={run.outcome ?? ''}>
            {live(run) ? (
                <p className="text-sm text-content-default" role="status" aria-live="polite" data-testid="run-progress">
                    {t(`phase.${progress.phase}`)} · {t('counts', { searches: progress.searches, fetches: progress.fetches, sources: progress.sources, findings: progress.findings, proposals: progress.proposals })}
                </p>
            ) : (
                <>
                    <p className="text-sm text-content-default" data-testid="run-outcome">
                        {/* Phase 7.H-a: a run the model DECLINED says so plainly (its outcome alone reads as an outage). */}
                        {run.outcome === 'PROVIDER_FAILURE' && isModelRefusal(run.metrics.errorCode) ? tAi('modelRefused') : t(runOutcomeKey(run) ?? `status.${run.status}`)}
                    </p>
                    <p className="text-xs text-content-muted">
                        {t('counts', { searches: run.metrics.searches, fetches: run.metrics.fetches, sources: run.metrics.sourcesRead, findings: run.metrics.findingsKept, proposals: run.metrics.proposalsKept })}
                    </p>
                    {run.metrics.reviewRequired ? <p className="text-sm text-content-warning">{t('guardFlag')}</p> : null}
                </>
            )}
        </div>
    );
}

function FindingCard({ f, canEdit, busy, onKeep, workspaceSlug, bookId }: { f: FindingView; canEdit: boolean; busy: boolean; onKeep: (f: FindingView) => Promise<void>; workspaceSlug: string; bookId: string }) {
    const t = useTranslations('research.findings');
    const headingId = `finding-${f.id}-title`;
    return (
        <Card className="space-y-default p-5" data-testid="research-finding" aria-labelledby={headingId}>
            <div className="flex flex-wrap items-start justify-between gap-tight">
                <h4 id={headingId} className="min-w-0 text-base font-semibold text-content-emphasis">
                    <span className="mr-2 text-content-muted">{f.ref}</span>
                    {f.claim}
                </h4>
                <StatusBadge variant="neutral">{t(`confidence.${f.confidence}`)}</StatusBadge>
            </div>
            <p className="whitespace-pre-wrap text-sm text-content-default">{f.summary}</p>
            <ul className="space-y-tight" aria-label={t('sources')}>
                {f.citations.map((c) => (
                    <li key={c.id} className="rounded-md border border-border-subtle bg-bg-muted p-2 text-sm" data-testid="finding-citation">
                        <blockquote className="whitespace-pre-wrap text-content-default">“{c.quotedSpan}”</blockquote>
                        <p className="mt-1 text-xs text-content-muted">
                            {c.kind === 'URL' && c.url ? (
                                <a href={c.url} target="_blank" rel="noopener noreferrer nofollow" className="text-content-emphasis underline">
                                    {c.title || c.url}
                                </a>
                            ) : (
                                <span>{t('attachedFile', { name: c.title ?? '' })}</span>
                            )}
                        </p>
                    </li>
                ))}
            </ul>
            {f.noFitReason ? <p className="text-sm text-content-muted">{t('noFit', { reason: f.noFitReason })}</p> : null}
            {f.keptElementId ? (
                <Link href={APP_ROUTES.bibleElement(workspaceSlug, bookId, f.keptElementId)} className="text-sm text-content-emphasis hover:underline">
                    {t('openNote')}
                </Link>
            ) : canEdit ? (
                <Button variant="secondary" size="sm" disabled={busy} onClick={() => void onKeep(f)} id={`keep-${f.id}`}>
                    {t('keep')}
                </Button>
            ) : null}
        </Card>
    );
}

function Sources({ ids, findings }: { ids: readonly string[]; findings: readonly FindingView[] }) {
    const t = useTranslations('research.proposals');
    const byId = new Map(findings.map((f) => [f.id, f] as const));
    return (
        <div className="space-y-tight">
            <p className="text-xs font-medium uppercase tracking-wide text-content-muted">{t('cites')}</p>
            <ul className="space-y-tight" data-testid="proposal-sources">
                {ids.map((id) => {
                    const f = byId.get(id);
                    return (
                        <li key={id} className="rounded-md border border-border-subtle bg-bg-muted p-2 text-sm text-content-default">
                            {f ? `${f.ref} — ${f.claim}` : t('findingMissing')}
                        </li>
                    );
                })}
            </ul>
        </div>
    );
}

function Flags({ flags }: { flags: readonly string[] }) {
    const t = useTranslations('research.proposals');
    if (!flags.includes('POSSIBLE_INSTRUCTION')) return null;
    return (
        <p className="rounded-md border border-border-default bg-bg-subtle p-3 text-sm text-content-default" data-testid="proposal-flag">
            {t('possibleInstruction')}
        </p>
    );
}

function FieldProposalCard({
    p,
    findings,
    canEdit,
    busy,
    onAccept,
    onReject,
    scaleOf,
    workspaceSlug,
    bookId,
}: {
    p: ResearchFieldProposalView;
    findings: readonly FindingView[];
    canEdit: boolean;
    busy: boolean;
    onAccept: (p: ResearchFieldProposalView, value?: FieldValue | null) => Promise<boolean>;
    onReject: (id: string) => Promise<void>;
    scaleOf: (n: number) => string;
    workspaceSlug: string;
    bookId: string;
}) {
    const t = useTranslations('enrichment');
    const tr = useTranslations('research.proposals');
    const [editing, setEditing] = useState(false);
    const [draft, setDraft] = useState<FieldValue | null>(p.proposedValue);
    const pending = p.status === 'PENDING';
    const changed = p.baseVersion !== p.currentVersion;
    const headingId = `research-proposal-${p.id}-title`;
    const versions = [
        { id: 'current', versionNumber: Math.max(p.currentVersion, 1), contentType: 'HTML', text: valueAsDiffHtml(p.field, p.currentValue, scaleOf) },
        { id: 'proposed', versionNumber: Math.max(p.currentVersion, 1) + 1, contentType: 'HTML', text: valueAsDiffHtml(p.field, p.proposedValue, scaleOf) },
    ];
    return (
        <Card className="space-y-default p-5" data-testid="research-field-proposal" data-status={p.status} data-op={p.operation} aria-labelledby={headingId}>
            <div className="flex flex-wrap items-start justify-between gap-tight">
                <div className="min-w-0 space-y-1">
                    <h4 id={headingId} className="text-base font-semibold text-content-emphasis">
                        {p.field.label}
                    </h4>
                    <p className="text-sm text-content-muted">
                        <Link href={APP_ROUTES.bibleElement(workspaceSlug, bookId, p.elementId)} className="hover:underline">
                            {p.elementName}
                        </Link>
                    </p>
                </div>
                <div className="flex flex-wrap items-center gap-tight">
                    <StatusBadge variant="info">{t(`op.${p.operation}`)}</StatusBadge>
                    <StatusBadge variant={statusVariant(p.status)} data-testid="proposal-status">
                        {t(`status.${p.status}`)}
                    </StatusBadge>
                </div>
            </div>
            <Flags flags={p.flags} />
            {pending && changed ? <p className="rounded-md border border-border-default bg-bg-subtle p-3 text-sm text-content-default">{t('changedSince', { base: p.baseVersion, current: p.currentVersion })}</p> : null}
            {pending ? <VersionDiff versions={versions} fromVersionId="current" toVersionId="proposed" data-testid={`research-diff-${p.id}`} /> : null}
            <p className="text-sm text-content-default">
                <span className="font-medium">{tr('rationale')}</span> {p.rationale}
            </p>
            {editing ? (
                <div className="space-y-default rounded-md border border-border-subtle p-3">
                    <p className="text-sm font-medium text-content-emphasis">{t('editing')}</p>
                    <FieldEditor def={p.field} value={draft} onChange={setDraft} readOnly={false} />
                </div>
            ) : null}
            <Sources ids={p.findingIds} findings={findings} />
            {canEdit && pending ? (
                <div className="flex flex-wrap items-center gap-tight">
                    {editing ? (
                        <>
                            <Button variant="primary" icon={<Check className="size-4" aria-hidden="true" />} loading={busy} onClick={async () => { if (await onAccept(p, draft)) setEditing(false); }} id={`research-accept-edit-${p.id}`}>
                                {t('saveAccept')}
                            </Button>
                            <Button variant="secondary" onClick={() => setEditing(false)} id={`research-cancel-edit-${p.id}`}>
                                {t('cancelEdit')}
                            </Button>
                        </>
                    ) : (
                        <>
                            <Button variant="primary" icon={<Check className="size-4" aria-hidden="true" />} loading={busy} onClick={() => void onAccept(p)} aria-label={t('acceptAria', { field: p.field.label, element: p.elementName })} id={`research-accept-${p.id}`}>
                                {t('accept')}
                            </Button>
                            <Button variant="secondary" icon={<Pencil className="size-4" aria-hidden="true" />} onClick={() => { setDraft(p.proposedValue); setEditing(true); }} id={`research-edit-${p.id}`}>
                                {t('edit')}
                            </Button>
                            <Button variant="secondary" icon={<X className="size-4" aria-hidden="true" />} disabled={busy} onClick={() => void onReject(p.id)} aria-label={t('rejectAria', { field: p.field.label, element: p.elementName })} id={`research-reject-${p.id}`}>
                                {t('reject')}
                            </Button>
                        </>
                    )}
                </div>
            ) : null}
        </Card>
    );
}

function NewElementCard({ p, findings, canEdit, busy, kindLabel, onAccept, onReject }: { p: ResearchNewElementView; findings: readonly FindingView[]; canEdit: boolean; busy: boolean; kindLabel: string; onAccept: (p: ResearchNewElementView, edit?: { name: string; summary: string | null }) => Promise<boolean>; onReject: (id: string) => Promise<void> }) {
    const t = useTranslations('enrichment');
    const tr = useTranslations('research.proposals');
    const [editing, setEditing] = useState(false);
    const [name, setName] = useState(p.name);
    const [summary, setSummary] = useState(p.summary ?? '');
    const pending = p.status === 'PENDING';
    const headingId = `research-proposal-${p.id}-title`;
    return (
        <Card className="space-y-default p-5" data-testid="research-new-element" data-status={p.status} aria-labelledby={headingId}>
            <div className="flex flex-wrap items-start justify-between gap-tight">
                <div className="min-w-0 space-y-1">
                    <h4 id={headingId} className="text-base font-semibold text-content-emphasis">
                        {p.name}
                    </h4>
                    <p className="text-sm text-content-muted">{t('kindLabel', { kind: kindLabel })}</p>
                </div>
                <StatusBadge variant={statusVariant(p.status)} data-testid="proposal-status">
                    {t(`status.${p.status}`)}
                </StatusBadge>
            </div>
            <Flags flags={p.flags} />
            {p.summary && !editing ? <p className="whitespace-pre-wrap text-sm text-content-default">{p.summary}</p> : null}
            <p className="text-sm text-content-default">
                <span className="font-medium">{tr('rationale')}</span> {p.rationale}
            </p>
            {editing ? (
                <div className="space-y-default rounded-md border border-border-subtle p-3">
                    <FormField label={t('nameLabel')} required>
                        <Input value={name} onChange={(e) => setName(e.target.value)} id={`research-new-name-${p.id}`} />
                    </FormField>
                    <FormField label={t('summaryLabel')}>
                        <Textarea value={summary} onChange={(e) => setSummary(e.target.value)} id={`research-new-summary-${p.id}`} />
                    </FormField>
                </div>
            ) : null}
            <Sources ids={p.findingIds} findings={findings} />
            {canEdit && pending ? (
                <div className="flex flex-wrap items-center gap-tight">
                    {editing ? (
                        <>
                            <Button variant="primary" icon={<Check className="size-4" aria-hidden="true" />} loading={busy} disabled={name.trim() === ''} onClick={async () => { if (await onAccept(p, { name, summary: summary.trim() === '' ? null : summary })) setEditing(false); }} id={`research-accept-edit-${p.id}`}>
                                {t('saveAccept')}
                            </Button>
                            <Button variant="secondary" onClick={() => setEditing(false)} id={`research-cancel-edit-${p.id}`}>
                                {t('cancelEdit')}
                            </Button>
                        </>
                    ) : (
                        <>
                            <Button variant="primary" icon={<Check className="size-4" aria-hidden="true" />} loading={busy} onClick={() => void onAccept(p)} id={`research-accept-${p.id}`}>
                                {t('accept')}
                            </Button>
                            <Button variant="secondary" icon={<Pencil className="size-4" aria-hidden="true" />} onClick={() => setEditing(true)} id={`research-edit-${p.id}`}>
                                {t('edit')}
                            </Button>
                            <Button variant="secondary" icon={<X className="size-4" aria-hidden="true" />} disabled={busy} onClick={() => void onReject(p.id)} id={`research-reject-${p.id}`}>
                                {t('reject')}
                            </Button>
                        </>
                    )}
                </div>
            ) : null}
        </Card>
    );
}

/**
 * A proposed note on a manuscript scene (Phase 5.1): a note for the author,
 * never prose for the scene (D3). Accepting appends it to the scene's NOTE; the
 * scene's text is never touched. Shown as text.
 */
function SceneNoteCard({
    p,
    findings,
    canEdit,
    busy,
    onAccept,
    onReject,
    workspaceSlug,
    bookId,
}: {
    p: ResearchSceneNoteView;
    findings: readonly FindingView[];
    canEdit: boolean;
    busy: boolean;
    onAccept: (p: ResearchSceneNoteView, note?: string) => Promise<boolean>;
    onReject: (id: string) => Promise<void>;
    workspaceSlug: string;
    bookId: string;
}) {
    const t = useTranslations('enrichment');
    const tr = useTranslations('research.proposals');
    const [editing, setEditing] = useState(false);
    const [note, setNote] = useState(p.note);
    const pending = p.status === 'PENDING';
    const headingId = `research-proposal-${p.id}-title`;
    return (
        <Card className="space-y-default p-5" data-testid="research-scene-note" data-status={p.status} aria-labelledby={headingId}>
            <div className="flex flex-wrap items-start justify-between gap-tight">
                <div className="min-w-0 space-y-1">
                    <h4 id={headingId} className="text-base font-semibold text-content-emphasis">
                        <Link className="text-content-brand hover:underline" href={APP_ROUTES.scene(workspaceSlug, bookId, p.sceneId)}>
                            {p.sceneTitle ?? tr('untitledScene')}
                        </Link>
                    </h4>
                    <p className="text-sm text-content-muted">{tr('sceneNoteFor', { chapter: p.chapterTitle ?? tr('untitledChapter') })}</p>
                </div>
                <StatusBadge variant={statusVariant(p.status)} data-testid="proposal-status">
                    {t(`status.${p.status}`)}
                </StatusBadge>
            </div>
            <Flags flags={p.flags} />
            {editing ? (
                <FormField label={tr('sceneNote')}>
                    <Textarea value={note} onChange={(e) => setNote(e.target.value)} id={`research-note-${p.id}`} rows={4} />
                </FormField>
            ) : (
                <p className="whitespace-pre-wrap text-sm text-content-default">{p.note}</p>
            )}
            <p className="text-sm text-content-default">
                <span className="font-medium">{tr('rationale')}</span> {p.rationale}
            </p>
            <p className="text-xs text-content-muted">{tr('sceneNoteHelp')}</p>
            <Sources ids={p.findingIds} findings={findings} />
            {canEdit && pending ? (
                <div className="flex flex-wrap items-center gap-tight">
                    {editing ? (
                        <>
                            <Button variant="primary" icon={<Check className="size-4" aria-hidden="true" />} loading={busy} disabled={note.trim() === ''} onClick={async () => { if (await onAccept(p, note)) setEditing(false); }} id={`research-accept-edit-${p.id}`}>
                                {t('saveAccept')}
                            </Button>
                            <Button variant="secondary" onClick={() => setEditing(false)} id={`research-cancel-edit-${p.id}`}>
                                {t('cancelEdit')}
                            </Button>
                        </>
                    ) : (
                        <>
                            <Button variant="primary" icon={<Check className="size-4" aria-hidden="true" />} loading={busy} onClick={() => void onAccept(p)} id={`research-accept-${p.id}`}>
                                {t('accept')}
                            </Button>
                            <Button variant="secondary" icon={<Pencil className="size-4" aria-hidden="true" />} onClick={() => setEditing(true)} id={`research-edit-${p.id}`}>
                                {t('edit')}
                            </Button>
                            <Button variant="secondary" icon={<X className="size-4" aria-hidden="true" />} disabled={busy} onClick={() => void onReject(p.id)} id={`research-reject-${p.id}`}>
                                {t('reject')}
                            </Button>
                        </>
                    )}
                </div>
            ) : null}
        </Card>
    );
}

/** Code-named refusals the egress list words; any other reads as the generic one. */
const EGRESS_REFUSALS = ['QUOTES_BOOK_TEXT', 'CARRIES_SECRET', 'INDEX_INCOMPLETE', 'UNREADABLE_TOOL_INPUT', 'TOOL_NOT_PERMITTED'] as const;

/**
 * Everything a run sent out (decision D15): each search query and fetched
 * address, in order, as plain text — never a link, so reading the list fetches
 * nothing — a refused one marked with why the run stopped.
 */
function EgressList({ runId, egress }: { runId: string; egress: RunReviewView['egress'] }) {
    const t = useTranslations('research.egress');
    const headingId = `egress-${runId}`;
    return (
        <section aria-labelledby={headingId} className="space-y-default" data-testid="run-egress">
            <div className="space-y-1">
                <h3 id={headingId} className="text-base font-semibold text-content-emphasis">
                    {t('title')}
                </h3>
                <p className="text-sm text-content-muted">{t('description')}</p>
            </div>
            {egress.items.length === 0 ? <p className="text-sm text-content-muted">{t('none')}</p> : null}
            {egress.items.length > 0 ? (
                <ol className="space-y-tight text-sm text-content-default">
                    {egress.items.map((e) => (
                        <li key={e.position} className="break-all" data-testid="run-egress-item" data-refused={e.refusal ? 'true' : 'false'}>
                            <span className="font-medium">{t(`tool.${e.tool}`)}</span> <span>{e.text}</span>
                            {e.refusal ? ' ' : null}
                            {e.refusal ? (
                                <span className="ml-2 inline-block">
                                    <StatusBadge variant="warning">{(EGRESS_REFUSALS as readonly string[]).includes(e.refusal) ? t(`refusal.${e.refusal}`) : t('refusal.generic')}</StatusBadge>
                                </span>
                            ) : null}
                        </li>
                    ))}
                </ol>
            ) : null}
            {egress.unlisted > 0 ? <p className="text-sm text-content-warning">{t('unlisted', { count: egress.unlisted })}</p> : null}
        </section>
    );
}

function RunReview({ review, ids, canEdit, kindLabels, onChanged, workspaceSlug, bookId }: { review: RunReviewView; ids: ResearchIds; canEdit: boolean; kindLabels: ResearchPageProps['kindLabels']; onChanged: () => Promise<void>; workspaceSlug: string; bookId: string }) {
    const t = useTranslations('research');
    const te = useTranslations('enrichment');
    const tFields = useTranslations('bible.fields');
    const errorText = useErrorText();
    const [busy, setBusy] = useState(false);
    const scaleOf = useCallback((n: number) => tFields('scaleOf', { value: String(n), max: 5 }), [tFields]);
    const act = async (action: () => Promise<string>): Promise<boolean> => {
        setBusy(true);
        try {
            toast.success(await action());
            await onChanged();
            return true;
        } catch (err) {
            toast.error(errorText(err));
            await onChanged();
            return false;
        } finally {
            setBusy(false);
        }
    };
    const acceptField = (p: ResearchFieldProposalView, value?: FieldValue | null) =>
        act(async () => {
            await researchApi.accept(ids, p.id, { baseVersion: p.currentVersion, reviewedCurrent: p.baseVersion !== p.currentVersion ? true : undefined, ...(value !== undefined ? { value } : {}) });
            return te('accepted');
        });
    const acceptNew = (p: ResearchNewElementView, edit?: { name: string; summary: string | null }) =>
        act(async () => {
            await researchApi.accept(ids, p.id, edit ? { name: edit.name, summary: edit.summary } : {});
            return te('acceptedNew', { name: edit?.name ?? p.name });
        });
    const acceptNote = (p: ResearchSceneNoteView, note?: string) =>
        act(async () => {
            await researchApi.accept(ids, p.id, note !== undefined && note !== p.note ? { value: note } : {});
            return t('proposals.noteAccepted');
        });
    const reject = async (id: string) => {
        await act(async () => {
            await researchApi.reject(ids, id);
            return te('rejected');
        });
    };
    const keep = async (f: FindingView) => {
        await act(async () => {
            await researchApi.keep(ids, review.run.id, f.id);
            return t('findings.kept');
        });
    };
    return (
        <div className="space-y-section" data-testid="run-review">
            <EgressList runId={review.run.id} egress={review.egress} />
            {review.findings.length > 0 ? (
                <section aria-labelledby={`findings-${review.run.id}`} className="space-y-default">
                    <h3 id={`findings-${review.run.id}`} className="text-base font-semibold text-content-emphasis">
                        {t('findings.title')}
                    </h3>
                    {review.findings.map((f) => (
                        <FindingCard key={f.id} f={f} canEdit={canEdit} busy={busy} onKeep={keep} workspaceSlug={workspaceSlug} bookId={bookId} />
                    ))}
                </section>
            ) : null}
            {review.fields.length > 0 ? (
                <section aria-labelledby={`proposals-${review.run.id}`} className="space-y-default">
                    <h3 id={`proposals-${review.run.id}`} className="text-base font-semibold text-content-emphasis">
                        {t('proposals.title')}
                    </h3>
                    {review.fields.map((p) => (
                        <FieldProposalCard key={p.id} p={p} findings={review.findings} canEdit={canEdit} busy={busy} onAccept={acceptField} onReject={reject} scaleOf={scaleOf} workspaceSlug={workspaceSlug} bookId={bookId} />
                    ))}
                </section>
            ) : null}
            {review.newElements.length > 0 ? (
                <section aria-labelledby={`new-${review.run.id}`} className="space-y-default">
                    <h3 id={`new-${review.run.id}`} className="text-base font-semibold text-content-emphasis">
                        {t('proposals.newTitle')}
                    </h3>
                    {review.newElements.map((p) => (
                        <NewElementCard key={p.id} p={p} findings={review.findings} canEdit={canEdit} busy={busy} kindLabel={kindLabels[p.newKind] ?? p.newKind} onAccept={acceptNew} onReject={reject} />
                    ))}
                </section>
            ) : null}
            {review.sceneNotes.length > 0 ? (
                <section aria-labelledby={`notes-${review.run.id}`} className="space-y-default">
                    <h3 id={`notes-${review.run.id}`} className="text-base font-semibold text-content-emphasis">
                        {t('proposals.sceneNotesTitle')}
                    </h3>
                    {review.sceneNotes.map((p) => (
                        <SceneNoteCard key={p.id} p={p} findings={review.findings} canEdit={canEdit} busy={busy} onAccept={acceptNote} onReject={reject} workspaceSlug={workspaceSlug} bookId={bookId} />
                    ))}
                </section>
            ) : null}
        </div>
    );
}

// ─── A brief ───────────────────────────────────────────────────────

function BriefCard({ brief, ids, canEdit, kindLabels, onChanged, initialReview, workspaceSlug, bookId }: { brief: BriefView; ids: ResearchIds; canEdit: boolean; kindLabels: ResearchPageProps['kindLabels']; onChanged: () => Promise<void>; initialReview: RunReviewView | null; workspaceSlug: string; bookId: string }) {
    const t = useTranslations('research.briefs');
    const tr = useTranslations('research');
    const errorText = useErrorText();
    const [busy, setBusy] = useState(false);
    const [review, setReview] = useState<RunReviewView | null>(initialReview);
    const fileRef = useRef<HTMLInputElement>(null);
    const run = brief.latestRun;
    const loadReview = useCallback(async (runId: string) => {
        try {
            setReview((await researchApi.review(ids, runId)).review);
        } catch (err) {
            toast.error(errorText(err));
        }
    }, [ids, errorText]);
    const stream = useResearchStream(live(run) ? RESEARCH_API.stream(ids, run!.id) : null, (finished) => {
        void onChanged();
        void loadReview(finished.id);
    });
    const dispatch = async () => {
        setBusy(true);
        try {
            await researchApi.dispatch(ids, brief.id);
            toast.success(t('dispatched'));
            setReview(null);
            await onChanged();
        } catch (err) {
            toast.error(errorText(err));
        } finally {
            setBusy(false);
        }
    };
    const attach = async (file: File | undefined) => {
        if (!file) return;
        setBusy(true);
        try {
            const { source } = await researchApi.attach(ids, brief.id, file);
            toast.success(t(source.truncated ? 'attachedCut' : 'attached', { name: file.name }));
            await onChanged();
        } catch (err) {
            // Only here is a too-large body a FILE: every other research request is JSON, refused at its own bound.
            toast.error(err instanceof BibleApiError && err.reason === 'BODY_TOO_LARGE' ? t('fileTooLarge') : errorText(err));
        } finally {
            setBusy(false);
            if (fileRef.current) fileRef.current.value = '';
        }
    };
    const headingId = `brief-${brief.id}-title`;
    const reviewOpen = review !== null && run !== null && review.run.id === run.id;
    return (
        <Card className="space-y-default p-5" data-testid="research-brief" data-status={brief.status} aria-labelledby={headingId}>
            <div className="flex flex-wrap items-start justify-between gap-tight">
                <div className="min-w-0 space-y-1">
                    <h3 id={headingId} className="text-base font-semibold text-content-emphasis">
                        {brief.question}
                    </h3>
                    <p className="text-sm text-content-muted">{brief.purpose}</p>
                </div>
                <div className="flex flex-wrap items-center gap-tight">
                    <StatusBadge variant="neutral">{tr(`newBrief.depths.${brief.depth}`)}</StatusBadge>
                    <StatusBadge variant={statusVariant(brief.status)} data-testid="brief-status">
                        {tr(`status.${brief.status}`)}
                    </StatusBadge>
                </div>
            </div>
            {brief.scope.length > 0 ? <p className="text-sm text-content-default">{t('scopeLabel', { names: brief.scope.map((s) => s.name).join(', ') })}</p> : null}
            {brief.chapters.length > 0 ? <p className="text-sm text-content-default">{t('chaptersLabel', { names: brief.chapters.map((c) => c.title ?? t('untitledChapter')).join(', ') })}</p> : null}
            {brief.urls.length > 0 ? (
                <ul className="text-sm text-content-default" aria-label={t('urlsLabel')}>
                    {brief.urls.map((u) => (
                        <li key={u} className="break-all">
                            {u}
                        </li>
                    ))}
                </ul>
            ) : null}
            {brief.sources.length > 0 ? <p className="text-sm text-content-default">{t('files', { names: brief.sources.map((s) => s.filename).join(', ') })}</p> : null}
            {run ? <RunSummary run={run} progress={live(run) ? stream.progress : run.progress} /> : <p className="text-sm text-content-muted">{t('neverRun')}</p>}
            {canEdit ? (
                <div className="flex flex-wrap items-center gap-tight">
                    <Button variant="primary" icon={<Play className="size-4" aria-hidden="true" />} loading={busy} disabled={live(run)} onClick={() => void dispatch()} id={`run-brief-${brief.id}`}>
                        {run ? t('rerun') : t('run')}
                    </Button>
                    <Button variant="secondary" icon={<FileUp className="size-4" aria-hidden="true" />} disabled={busy || live(run)} onClick={() => fileRef.current?.click()} id={`attach-brief-${brief.id}`}>
                        {t('attach')}
                    </Button>
                    <input ref={fileRef} type="file" accept={SOURCE_FILE_ACCEPT} className="sr-only" tabIndex={-1} aria-label={t('attach')} onChange={(e) => void attach(e.target.files?.[0])} data-testid={`attach-input-${brief.id}`} />
                </div>
            ) : null}
            {run && !live(run) && runHasResults(run.metrics) ? (
                <Button variant="secondary" size="sm" onClick={() => (reviewOpen ? setReview(null) : void loadReview(run.id))} aria-expanded={reviewOpen} id={`results-brief-${brief.id}`}>
                    {reviewOpen ? t('hideResults') : t('viewResults')}
                </Button>
            ) : null}
            {reviewOpen ? <RunReview review={review!} ids={ids} canEdit={canEdit} kindLabels={kindLabels} onChanged={() => loadReview(run!.id)} workspaceSlug={workspaceSlug} bookId={bookId} /> : null}
        </Card>
    );
}

export function ResearchPage({ workspaceSlug, book, briefs: initial, truncated, elements, elementsTruncated = false, storyKindsOnly = false, chapters = [], kindLabels, canEdit, initialReview = null }: ResearchPageProps) {
    const t = useTranslations('research');
    const [briefs, setBriefs] = useState(initial);
    const ids: ResearchIds = useMemo(() => ({ slug: workspaceSlug, bookId: book.id }), [workspaceSlug, book.id]);
    const reload = useCallback(async () => {
        try {
            setBriefs((await researchApi.briefs(ids)).briefs);
        } catch {
            // The page keeps what it has; the next action reads again.
        }
    }, [ids]);
    return (
        <EntityDetailLayout
            id="research-page"
            breadcrumbs={[{ label: book.title, href: APP_ROUTES.book(workspaceSlug, book.id) }, { label: t('title') }]}
            title={t('title')}
            meta={<span className="text-sm text-content-muted">{t('description')}</span>}
        >
            <div className="space-y-section">
                {!canEdit ? <p className="text-sm text-content-muted">{t('readOnly')}</p> : null}
                {canEdit ? <NewBriefForm ids={ids} elements={elements} elementsTruncated={elementsTruncated} storyKindsOnly={storyKindsOnly} chapters={chapters} kindLabels={kindLabels} onCreated={reload} /> : null}
                <section aria-labelledby="briefs-title" className="space-y-default">
                    <h2 id="briefs-title" className="text-base font-semibold text-content-emphasis">
                        {t('briefs.title')}
                    </h2>
                    {truncated ? <p className="text-sm text-content-warning">{t('briefs.truncated', { count: briefs.length })}</p> : null}
                    {briefs.length === 0 ? <EmptyState title={t('briefs.emptyTitle')} description={t('briefs.empty')} /> : null}
                    {briefs.map((b) => (
                        <BriefCard
                            key={b.id}
                            brief={b}
                            ids={ids}
                            canEdit={canEdit}
                            kindLabels={kindLabels}
                            onChanged={reload}
                            initialReview={initialReview && b.latestRun && initialReview.run.id === b.latestRun.id ? initialReview : null}
                            workspaceSlug={workspaceSlug}
                            bookId={book.id}
                        />
                    ))}
                </section>
            </div>
        </EntityDetailLayout>
    );
}

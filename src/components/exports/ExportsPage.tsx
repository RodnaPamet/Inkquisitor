'use client';

/**
 * A book's Exports page (Phase 6.2, D39). The author chooses what to build — the manuscript in standard manuscript
 * format (DOCX), as an EPUB 3 or as a print-ready PDF interior at a trim size; the bible as PDF or as its Markdown
 * bundle — and the separate exporter builds it from the book as it stands, recording that version. The list shows each
 * export's state (polled while one is queued or running), EPUBCheck's verdict with its messages, whether an EPUB is
 * store-ready and why not, and offers Download (a short-lived signed link) and Rebuild (the same recorded version,
 * built again). The EPUB's cover is uploaded here. And (Phase 7.4) the book's AI-use record downloads here.
 *
 * `initial` is null for a viewer without `books.export` (a READER): the page says so and offers nothing. Every
 * refusal and failure is worded from its code (`exports.reasons`), never the server's sentence; validation messages are
 * EPUBCheck's own words about the file and render as text.
 */
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useTranslations } from 'next-intl';
import { toast } from 'sonner';
import { Download, Plus, RotateCcw, ShieldCheck, Trash2, Upload } from 'lucide-react';
import { EntityDetailLayout } from '@/components/layout/EntityDetailLayout';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { Modal } from '@/components/ui/modal';
import { RadioGroup, RadioGroupItem } from '@/components/ui/radio-group';
import { StatusBadge } from '@/components/ui/status-badge';
import { DataTable, createColumns } from '@/components/ui/table';
import { useToastWithUndo } from '@/components/ui/hooks';
import { formatDate, formatDateTime } from '@inkquisitor/ui/lib/format-date';
import { APP_ROUTES } from '@/lib/app-routes';
import { reasonOf } from '@/lib/bible/api-client';
import { exportsApi, type ExportsPageView, type ExportView } from '@/lib/export/api-client';
import type { ProjectMedium } from '@/lib/bible/kinds';
import { BOOK_FONTS, COVERS_KEPT_PER_BOOK_MAX, DOCX_FONTS, exportKindsForMedium, EXPORT_FAILURE_REASONS, EXPORT_WARNINGS, STORE_READY_REASONS, type BookFont, type DocxFont, type ExportKindCode, type ExportRequest } from '@/lib/export/options';
import { DEFAULT_TRIM_SIZE, TRIM_SIZE_IDS, type TrimSizeId } from '@/lib/export/trim-sizes';
import { usePlanRefusalText } from '@/components/billing/plan-refusal-message';
import { AiUseRecordCard } from './AiUseRecordCard';
import { PlanGate } from '@/components/billing/PlanGate';
import { exportKindFeature, planAllows, planUnlocking } from '@/lib/billing/plans';
import type { PlanAccess } from '@/lib/billing/view';

/** How often the page reads again while an export is queued or running. */
export const EXPORTS_POLL_MS = 3000;

/** Refusal codes the page words (anything else reads as the generic sentence). */
const WORDED_REFUSALS = [...EXPORT_FAILURE_REASONS, 'EXPORT_REQUEST_INVALID', 'EXPORT_KIND_NOT_FOR_GAME', 'EXPORTS_IN_FLIGHT', 'EXPORTS_IN_FLIGHT_WORKSPACE', 'NOT_REBUILDABLE', 'EXPORT_NOT_READY', 'EXPORT_NOT_CLEARED', 'EXPORT_INTEGRITY', 'LINK_EXPIRED', 'LINK_INVALID', 'COVER_NOT_AN_IMAGE', 'COVER_UNREADABLE', 'COVER_TOO_LARGE_DIMENSIONS', 'UPLOAD_INFECTED', 'SCAN_UNAVAILABLE', 'PAYLOAD_TOO_LARGE', 'STREAM_CAPACITY'] as const;

export interface ExportsPageProps {
    workspaceSlug: string;
    book: { id: string; title: string };
    initial: ExportsPageView | null;
    /** Phase 7.1 (D43): the workspace's plan, so a kind the plan does not include says which plan does. */
    planAccess?: PlanAccess | null;
}

const inFlight = (e: ExportView) => e.status === 'QUEUED' || e.status === 'RUNNING';

export function ExportsPage({ workspaceSlug, book, initial, planAccess = null }: ExportsPageProps) {
    const t = useTranslations('exports');
    const breadcrumbs = [{ label: book.title, href: APP_ROUTES.book(workspaceSlug, book.id) }, { label: t('title') }];
    if (!initial) {
        return (
            <EntityDetailLayout id="exports-page" breadcrumbs={breadcrumbs} title={t('title')}>
                <p className="text-sm text-content-muted" id="exports-not-permitted">
                    {t('notPermitted')}
                </p>
            </EntityDetailLayout>
        );
    }
    return <ExportsWorkbench workspaceSlug={workspaceSlug} book={book} initial={initial} breadcrumbs={breadcrumbs} planAccess={planAccess} />;
}

function ExportsWorkbench({
    workspaceSlug,
    book,
    initial,
    breadcrumbs,
    planAccess,
}: {
    workspaceSlug: string;
    book: { id: string; title: string };
    initial: ExportsPageView;
    breadcrumbs: Array<{ label: string; href?: string }>;
    planAccess: PlanAccess | null;
}) {
    const t = useTranslations('exports');
    const [view, setView] = useState(initial);
    const [requesting, setRequesting] = useState(false);
    const [details, setDetails] = useState<ExportView | null>(null);
    const [busy, setBusy] = useState<string | null>(null);
    const fileInput = useRef<HTMLInputElement>(null);
    const triggerUndo = useToastWithUndo();

    // Phase 7.1 (D43): an export the plan does not include is worded with the plan that unlocks it.
    const plan = usePlanRefusalText();
    const say = useCallback((reason: string | null) => ((WORDED_REFUSALS as readonly string[]).includes(reason ?? '') ? t(`reasons.${reason}`, { max: COVERS_KEPT_PER_BOOK_MAX }) : t('reasons.generic')), [t]);

    const reload = useCallback(async () => {
        try {
            setView(await exportsApi.page(workspaceSlug, book.id));
        } catch {
            // A failed poll keeps what is shown; the next one tries again.
        }
    }, [workspaceSlug, book.id]);

    const polling = view.exports.some(inFlight);
    useEffect(() => {
        if (!polling) return;
        const timer = setTimeout(() => void reload(), EXPORTS_POLL_MS);
        return () => clearTimeout(timer);
    }, [polling, view, reload]);

    const download = useCallback(
        async (e: ExportView) => {
            setBusy(e.id);
            try {
                await exportsApi.download(workspaceSlug, book.id, e.id, e.fileName ?? 'export');
            } catch (err) {
                toast.error(plan(err) ?? say(reasonOf(err)));
                void reload();
            } finally {
                setBusy(null);
            }
        },
        [workspaceSlug, book.id, say, plan, reload],
    );

    const rebuild = useCallback(
        async (e: ExportView) => {
            setBusy(e.id);
            try {
                await exportsApi.rebuild(workspaceSlug, book.id, e.id);
                toast.success(t('rebuildQueued'));
            } catch (err) {
                toast.error(plan(err) ?? say(reasonOf(err)));
            } finally {
                setBusy(null);
                void reload();
            }
        },
        [workspaceSlug, book.id, say, plan, reload, t],
    );

    const columns = useMemo(
        () =>
            createColumns<ExportView>([
                { id: 'kind', header: t('columns.kind'), cell: ({ row }) => <span className="font-medium">{t(`kinds.${row.original.kind}`)}</span> },
                { id: 'status', header: t('columns.status'), cell: ({ row }) => <ExportStatus e={row.original} say={say} /> },
                { id: 'storeReady', header: t('columns.storeReady'), cell: ({ row }) => <StoreReady e={row.original} /> },
                { id: 'file', header: t('columns.file'), cell: ({ row }) => <FileFacts e={row.original} /> },
                { id: 'created', header: t('columns.created'), cell: ({ row }) => <time dateTime={row.original.createdAt}>{formatDateTime(row.original.createdAt)}</time> },
                {
                    id: 'actions',
                    header: t('columns.actions'),
                    cell: ({ row }) => {
                        const e = row.original;
                        return (
                            <div className="flex flex-wrap gap-tight">
                                {e.downloadable ? (
                                    <Button variant="secondary" icon={<Download className="size-4" aria-hidden="true" />} loading={busy === e.id} onClick={() => void download(e)} id={`export-download-${e.id}`}>
                                        {t('download')}
                                    </Button>
                                ) : null}
                                {e.validation ? (
                                    <Button variant="secondary" icon={<ShieldCheck className="size-4" aria-hidden="true" />} onClick={() => setDetails(e)} id={`export-validation-${e.id}`}>
                                        {t('validation.open')}
                                    </Button>
                                ) : null}
                                {e.rebuildable && !inFlight(e) ? (
                                    <Button variant="secondary" icon={<RotateCcw className="size-4" aria-hidden="true" />} disabled={busy === e.id} onClick={() => void rebuild(e)} id={`export-rebuild-${e.id}`}>
                                        {t('rebuild')}
                                    </Button>
                                ) : null}
                            </div>
                        );
                    },
                },
            ]),
        [t, say, busy, download, rebuild],
    );

    const uploadCover = async (file: File | undefined) => {
        if (!file) return;
        setBusy('cover');
        try {
            await exportsApi.uploadCover(workspaceSlug, book.id, file);
            toast.success(t('cover.uploaded'));
        } catch (err) {
            toast.error(plan(err) ?? say(reasonOf(err)));
        } finally {
            setBusy(null);
            if (fileInput.current) fileInput.current.value = '';
            void reload();
        }
    };

    const removeCover = () => {
        const before = view.cover;
        setView((v) => ({ ...v, cover: null }));
        triggerUndo({
            message: t('cover.removed'),
            undoMessage: t('cover.undo'),
            action: () => exportsApi.removeCover(workspaceSlug, book.id),
            undoAction: () => setView((v) => ({ ...v, cover: before })),
            onCommit: () => void reload(),
            onError: () => {
                setView((v) => ({ ...v, cover: before }));
                toast.error(t('reasons.generic'));
            },
        });
    };

    return (
        <EntityDetailLayout
            id="exports-page"
            breadcrumbs={breadcrumbs}
            title={t('title')}
            actions={
                <Button variant="primary" icon={<Plus className="size-4" aria-hidden="true" />} onClick={() => setRequesting(true)} id="exports-new">
                    {t('new')}
                </Button>
            }
        >
            <div className="space-y-section">
                <p className="text-sm text-content-muted">{t('intro')}</p>
                <p className="text-sm text-content-muted" id="exports-holds">
                    {t('holds', { words: view.holds.words, scenes: view.holds.scenes, elements: view.holds.elements })}
                </p>
                {/* A cover is an EPUB's, which a game does not have (12.1). */}
                {view.book.medium === 'GAME' ? null : (
                    <Card className="space-y-tight p-default" aria-labelledby="exports-cover-title" id="exports-cover">
                        <h2 id="exports-cover-title" className="text-base font-semibold text-content-emphasis">
                            {t('cover.title')}
                        </h2>
                        <p className="text-sm text-content-muted">{t('cover.help', { width: view.coverMinimums.recommended.width, height: view.coverMinimums.recommended.height, asOf: view.coverMinimums.asOf })}</p>
                        {view.cover ? (
                            <p className="text-sm text-content-default" id="exports-cover-current">
                                {t('cover.current', { width: view.cover.width, height: view.cover.height, type: view.cover.mediaType === 'image/png' ? 'PNG' : 'JPEG' })}
                                {view.cover.belowStores.length > 0 ? ` ${t('cover.below', { stores: view.cover.belowStores.map((s) => t(`stores.${s}`)).join(', ') })}` : ` ${t('cover.meetsAll')}`}
                            </p>
                        ) : (
                            <p className="text-sm text-content-muted" id="exports-cover-none">
                                {t('cover.none')}
                            </p>
                        )}
                        <div className="flex flex-wrap gap-tight">
                            <input ref={fileInput} type="file" accept="image/jpeg,image/png" className="sr-only" id="exports-cover-file" aria-label={t('cover.choose')} onChange={(e) => void uploadCover(e.target.files?.[0])} />
                            <Button variant="secondary" icon={<Upload className="size-4" aria-hidden="true" />} loading={busy === 'cover'} onClick={() => fileInput.current?.click()} id="exports-cover-upload">
                                {view.cover ? t('cover.replace') : t('cover.upload')}
                            </Button>
                            {view.cover ? (
                                <Button variant="secondary" icon={<Trash2 className="size-4" aria-hidden="true" />} onClick={removeCover} id="exports-cover-remove">
                                    {t('cover.remove')}
                                </Button>
                            ) : null}
                        </div>
                    </Card>
                )}
                <section aria-labelledby="exports-list-title" className="space-y-default">
                    <h2 id="exports-list-title" className="text-base font-semibold text-content-emphasis">
                        {t('list')}
                    </h2>
                    {view.exports.length === 0 ? (
                        <p className="text-sm text-content-muted" id="exports-empty">
                            {t('empty')}
                        </p>
                    ) : (
                        <DataTable data={view.exports} columns={columns} getRowId={(r) => r.id} data-testid="exports-table" />
                    )}
                    {view.unknownKindExports > 0 ? (
                        <p className="text-sm text-content-muted" data-testid="unknown-export-kinds">
                            {t('unknownKinds', { count: view.unknownKindExports })}
                        </p>
                    ) : null}
                    {view.truncated ? <p className="text-xs text-content-muted">{t('truncated')}</p> : null}
                </section>
                <AiUseRecordCard workspaceSlug={workspaceSlug} bookId={book.id} />
            </div>
            <RequestModal
                workspaceSlug={workspaceSlug}
                planAccess={planAccess}
                open={requesting}
                setOpen={setRequesting}
                hasCover={view.cover !== null}
                medium={view.book.medium}
                onRequest={async (req) => {
                    try {
                        await exportsApi.request(workspaceSlug, book.id, req);
                        toast.success(t('queued'));
                        setRequesting(false);
                    } catch (err) {
                        toast.error(plan(err) ?? say(reasonOf(err)));
                    } finally {
                        void reload();
                    }
                }}
            />
            <ValidationModal e={details} close={() => setDetails(null)} />
        </EntityDetailLayout>
    );
}

type RebuildNote = 'expiredRebuild' | 'expiredGone' | 'expiredCoverGone' | 'readyVersionGone' | 'readyCoverGone' | 'coverGone';

/**
 * The ONE sentence on whether an export can be built again, from the server's answer (`rebuildable`, `versionGone`,
 * `coverGone`), so a row never says both that it can be rebuilt and that it cannot. A gone version is named before a
 * gone cover (the daily retention deletes a cover only once its exports' versions are gone or past their year); a
 * failed rebuild that ran into a gone cover says it once, by its reason.
 */
function rebuildNoteOf(e: ExportView): RebuildNote | null {
    if (e.status === 'EXPIRED') {
        if (e.rebuildable) return 'expiredRebuild';
        return e.coverGone && !e.versionGone ? 'expiredCoverGone' : 'expiredGone';
    }
    if (e.status === 'READY') {
        if (e.versionGone) return 'readyVersionGone';
        return e.coverGone ? 'readyCoverGone' : null;
    }
    return e.coverGone && e.failureReason !== 'COVER_GONE' ? 'coverGone' : null;
}

const COVER_NOTES: ReadonlySet<RebuildNote> = new Set(['expiredCoverGone', 'readyCoverGone', 'coverGone']);

function ExportStatus({ e, say }: { e: ExportView; say: (reason: string | null) => string }) {
    const t = useTranslations('exports');
    const variant = e.status === 'READY' ? 'success' : e.status === 'FAILED' ? 'error' : e.status === 'EXPIRED' ? 'neutral' : 'info';
    const note = rebuildNoteOf(e);
    return (
        <div className="space-y-tight" data-testid={`export-status-${e.id}`}>
            <StatusBadge variant={variant}>{t(`status.${e.status}`)}</StatusBadge>
            {e.status === 'FAILED' && e.failureReason ? <p className="text-xs text-content-error">{say(e.failureReason)}</p> : null}
            {e.status === 'READY'
                ? e.warnings
                      .filter((w) => (EXPORT_WARNINGS as readonly string[]).includes(w))
                      .map((w) => (
                          <p key={w} className="text-xs text-content-warning" data-testid={`export-warning-${e.id}`}>
                              {t(`warnings.${w}`, { count: e.uncoveredGlyphs ?? 0 })}
                          </p>
                      ))
                : null}
            {note ? (
                <p className="text-xs text-content-muted" data-testid={COVER_NOTES.has(note) ? `export-cover-gone-${e.id}` : undefined}>
                    {t(note)}
                </p>
            ) : null}
            {/* How long the version is kept matters only while it can be rebuilt from: never once its cover is gone. */}
            {(e.status === 'READY' || e.status === 'EXPIRED') && e.versionKeptUntil && !e.coverGone ? (
                <p className="text-xs text-content-muted" data-testid={`export-version-kept-${e.id}`}>
                    {t('versionKeptUntil', { date: formatDate(e.versionKeptUntil) })}
                </p>
            ) : null}
        </div>
    );
}

function StoreReady({ e }: { e: ExportView }) {
    const t = useTranslations('exports');
    if (e.kind !== 'EPUB' || e.status !== 'READY') return <span className="text-xs text-content-muted">—</span>;
    if (e.storeReady) return <StatusBadge variant="success">{t('storeReady.yes')}</StatusBadge>;
    return (
        <div className="space-y-tight">
            <StatusBadge variant="warning">{t('storeReady.no')}</StatusBadge>
            <ul className="list-disc pl-5 text-xs text-content-muted">
                {e.storeReadyReasons.map((r) => (
                    <li key={r}>{(STORE_READY_REASONS as readonly string[]).includes(r) ? t(`storeReady.reasons.${r}`) : r}</li>
                ))}
            </ul>
        </div>
    );
}

function FileFacts({ e }: { e: ExportView }) {
    const t = useTranslations('exports');
    if (e.sizeBytes === null) return <span className="text-xs text-content-muted">—</span>;
    const kb = Math.max(1, Math.round(e.sizeBytes / 1024));
    return (
        <span className="text-xs text-content-muted">
            {e.pages !== null ? t('sizePages', { kb, pages: e.pages }) : t('size', { kb })}
        </span>
    );
}

function ValidationModal({ e, close }: { e: ExportView | null; close: () => void }) {
    const t = useTranslations('exports.validation');
    const v = e?.validation ?? null;
    return (
        <Modal showModal={e !== null} setShowModal={(open) => (typeof open === 'boolean' && !open ? close() : undefined)} title={t('title')}>
            <Modal.Header title={t('title')} />
            <Modal.Body>
                {v ? (
                    <div className="space-y-default" id="export-validation">
                        <p className="text-sm text-content-default">
                            {v.passed ? t('passed', { version: v.version ?? '' }) : t('failed', { version: v.version ?? '' })} {t('counts', v.counts)}
                        </p>
                        {v.messages.length === 0 ? (
                            <p className="text-sm text-content-muted">{t('none')}</p>
                        ) : (
                            <ul className="space-y-tight text-sm">
                                {v.messages.map((m, i) => (
                                    <li key={`${m.id}-${i}`} className="rounded-md border border-border-subtle p-tight">
                                        <span className="font-mono text-xs">{m.severity} {m.id}</span>
                                        {m.path ? <span className="ml-2 font-mono text-xs text-content-muted">{`${m.path}${m.line !== null ? `:${m.line}` : ''}${m.column !== null ? `:${m.column}` : ''}`}</span> : null}
                                        {m.text ? <p className="text-content-default">{m.text}</p> : null}
                                    </li>
                                ))}
                            </ul>
                        )}
                        {v.cut ? <p className="text-xs text-content-muted">{t('cut')}</p> : null}
                    </div>
                ) : null}
            </Modal.Body>
        </Modal>
    );
}

function RequestModal({
    workspaceSlug,
    planAccess,
    open,
    setOpen,
    hasCover,
    medium,
    onRequest,
}: {
    workspaceSlug: string;
    planAccess: PlanAccess | null;
    open: boolean;
    setOpen: (open: boolean) => void;
    hasCover: boolean;
    /** 12.1: which kinds the project may export. */
    medium: ProjectMedium;
    onRequest: (req: ExportRequest) => Promise<void>;
}) {
    const t = useTranslations('exports');
    const [kind, setKind] = useState<ExportKindCode>('MANUSCRIPT_DOCX');
    const [docxFont, setDocxFont] = useState<DocxFont>('TIMES_NEW_ROMAN');
    const [bookFont, setBookFont] = useState<BookFont>('EB_GARAMOND');
    const [trim, setTrim] = useState<TrimSizeId>(DEFAULT_TRIM_SIZE);
    const [sending, setSending] = useState(false);

    const request = (): ExportRequest => {
        switch (kind) {
            case 'MANUSCRIPT_DOCX':
                return { kind, docxFont };
            case 'EPUB':
                return { kind, bookFont, cover: true };
            case 'PRINT_PDF':
                return { kind, bookFont, trim };
            case 'MANUSCRIPT_MARKDOWN':
            case 'BIBLE_PDF':
            case 'BIBLE_MARKDOWN':
                return { kind };
        }
    };

    return (
        <Modal showModal={open} setShowModal={(v) => setOpen(typeof v === 'function' ? v(open) : v)} title={t('form.title')}>
            <Modal.Header title={t('form.title')} />
            <form
                onSubmit={(e) => {
                    e.preventDefault();
                    setSending(true);
                    void onRequest(request()).finally(() => setSending(false));
                }}
            >
                <Modal.Body>
                    <div className="space-y-default">
                        <Choice legend={t('form.kind')} name="export-kind" value={kind} onChange={(v) => setKind(v as ExportKindCode)} options={exportKindsForMedium(medium).map((k) => ({ value: k, label: t(`kinds.${k}`), help: t(`kindHelp.${k}`) }))} />
                        {(() => {
                            // Phase 7.1 (D43 item 3): every kind stays offered; one the plan does not include names the plan that does.
                            const feature = exportKindFeature(kind);
                            return planAccess && feature && !planAllows(planAccess.plan, feature) ? (
                                <PlanGate plan={planUnlocking(feature)} workspaceSlug={workspaceSlug} canManageBilling={planAccess.canManageBilling} id="exports-plan-gate" />
                            ) : null;
                        })()}
                        {kind === 'MANUSCRIPT_DOCX' ? (
                            <Choice legend={t('form.docxFont')} name="export-docx-font" value={docxFont} onChange={(v) => setDocxFont(v as DocxFont)} options={DOCX_FONTS.map((f) => ({ value: f, label: t(`docxFonts.${f}`) }))} />
                        ) : null}
                        {kind === 'EPUB' || kind === 'PRINT_PDF' ? (
                            <Choice legend={t('form.bookFont')} name="export-book-font" value={bookFont} onChange={(v) => setBookFont(v as BookFont)} options={BOOK_FONTS.map((f) => ({ value: f, label: t(`bookFonts.${f}`) }))} />
                        ) : null}
                        {kind === 'PRINT_PDF' ? <Choice legend={t('form.trim')} name="export-trim" value={trim} onChange={(v) => setTrim(v as TrimSizeId)} options={TRIM_SIZE_IDS.map((s) => ({ value: s, label: t(`trims.${s}`) }))} /> : null}
                        {kind === 'EPUB' ? <p className="text-xs text-content-muted">{hasCover ? t('form.withCover') : t('form.noCover')}</p> : null}
                    </div>
                </Modal.Body>
                <Modal.Footer>
                    <Button type="submit" variant="primary" loading={sending} id="exports-request-submit">
                        {t('form.submit')}
                    </Button>
                </Modal.Footer>
            </form>
        </Modal>
    );
}

function Choice({ legend, name, value, onChange, options }: { legend: string; name: string; value: string; onChange: (v: string) => void; options: Array<{ value: string; label: string; help?: string }> }) {
    return (
        <fieldset className="space-y-tight">
            <legend className="text-sm font-medium text-content-emphasis">{legend}</legend>
            <RadioGroup value={value} onValueChange={onChange} aria-label={legend} className="space-y-tight">
                {options.map((o) => (
                    <div key={o.value} className="flex items-start gap-tight">
                        <RadioGroupItem value={o.value} id={`${name}-${o.value.replace(/[^A-Za-z0-9_-]/g, '_')}`} />
                        <label htmlFor={`${name}-${o.value.replace(/[^A-Za-z0-9_-]/g, '_')}`} className="text-sm text-content-default">
                            <span className="font-medium">{o.label}</span>
                            {o.help ? <> — {o.help}</> : null}
                        </label>
                    </div>
                ))}
            </RadioGroup>
        </fieldset>
    );
}

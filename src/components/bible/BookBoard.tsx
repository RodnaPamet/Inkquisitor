'use client';

/**
 * A book's home (Phase 1.2): a board with one card per element kind, in the
 * fixed kind order, each listing the book's entries of that kind and how
 * complete they are — fields filled out of the fields the kind's template
 * has (`completeness`, which holds rule 6: a kind with no entries reads "Not
 * started", a template with no fields "Not assessed", never a percentage of
 * nothing).
 *
 * Creating an element opens `<CreateElementModal>`, from the header (no kind
 * chosen) or from a kind's card (that kind). Shown only when the server says
 * the viewer may edit (`canEdit`).
 *
 * Export (Phase 1.3) is two buttons, the Markdown bundle and the PDF, for
 * every viewer (`bible.view`); each downloads through `bibleDownload`, so a
 * refusal is a toast rather than a saved error (Phase 1.H, #27). Import opens
 * `<ImportModal>` and, like create, is offered only when the viewer may edit.
 *
 * A book of any size (Phase 1.H, #18): each card's count and completeness are
 * the server's aggregates over EVERY entry of the kind, and the card lists
 * the first page of entries by name with "Show more" fetching the next
 * (`listElements` with `kind` and `after`). Deleting the book opens
 * `<DeleteBookModal>` (export first, then a typed confirmation), for the
 * workspace's OWNER only (`canDeleteBook`, `books.delete`).
 *
 * Readiness (Phase 6.1, D38): a link to the book's Readiness page, for every viewer.
 *
 * A GAME (12.4, D74) shows two groups, "The game" (its own kinds) and "The
 * story" (a book's), each kind in its fixed order; a game kind with no entry
 * says what it is for. A book's board is one list, as it always was.
 *
 * Word search (Phase 3.4): `<BookSearch>` above the kinds, for every viewer.
 *
 * Interviews (Phase 2.4): "Grill me" on the whole book (the header) and on a
 * kind's card (every entry of that kind; a kind with no entry has nothing to
 * ask about and offers none, and neither does one with no craft pack, 12.4) open the interview setup sheet, for editors
 * only; "Interviews" lists the book's interviews for every viewer.
 */
import { useEffect, useState } from 'react';
import Link from 'next/link';
import { useTranslations } from 'next-intl';
import { toast } from 'sonner';
import { Box, BookOpenCheck, BookText, ClipboardCheck, FileDown, FileText, Flame, Library, MessagesSquare, Plus, Search, Trash2, Upload, Waypoints, GitCompareArrows, Crosshair, Megaphone, MessageSquareText, Share2, Gamepad2, Shapes } from 'lucide-react';
import { InterviewLauncher } from '@/components/interview/InterviewLauncher';
import { BookSearch } from '@/components/search/BookSearch';
import { buttonVariants } from '@/components/ui/button-variants';
import { DashboardLayout } from '@/components/layout/DashboardLayout';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { StatusBadge } from '@/components/ui/status-badge';
import { APP_ROUTES, newAssetNameIn } from '@/lib/app-routes';
import { BIBLE_API, bibleFetch, type BoardKindView, type BookView, type ElementListItemView, type ElementPageView } from '@/lib/bible/api-client';
import { completeness, type Completeness } from '@/lib/bible/completeness';
import { mapKindSlug, mapsForMedium } from '@/lib/canvas/map-kinds';
import { isGameKind, isInterviewableKind, type BibleKind } from '@/lib/bible/kinds';
import type { KindSummary } from '@/lib/bible/ui-model';
import { useMapLabel } from '@/components/canvas/use-map-label';
import { GameBadge } from '@/components/game/GameBadge';
import { CompletenessMeter } from './CompletenessMeter';
import { CreateElementModal } from './CreateElementModal';
import { DeleteBookModal } from './DeleteBookModal';
import { ImportModal } from './ImportModal';
import { useExportDownload } from './use-export-download';
import { PlanGate } from '@/components/billing/PlanGate';
import { planAllows, planUnlocking } from '@/lib/billing/plans';
import { OnboardingTour } from '@/components/onboarding/OnboardingTour';
import { UnknownKindsNotice } from './UnknownKindsNotice';
import type { BookTourView } from '@/app-layer/usecases/onboarding';
import type { PlanAccess } from '@/lib/billing/view';
import type { BookAreaLabels } from '@/lib/bible/book-areas';

export interface BookBoardProps {
    /** The links' labels: each page's own title, read on the server (issue #120). */
    areaLabels: BookAreaLabels;
    workspaceSlug: string;
    book: BookView;
    kinds: KindSummary[];
    /** Per kind: the aggregate counts and the first page of entries (`getBookBoard`). */
    board: BoardKindView[];
    /** 12.2: entries of a kind this version does not know, on no card (`getBookBoard`). */
    unknownKindEntries?: number;
    canEdit: boolean;
    /** The viewer may delete the book (`books.delete`: the workspace's OWNER). */
    canDeleteBook?: boolean;
    /** The viewer may build and download exports (`books.export`: OWNER and EDITOR, Phase 6.2). */
    canExport?: boolean;
    /** Phase 7.3 (D46 answer 11): the bible's bundle and PDF downloads (`bible.export`: a full member or a co-author). */
    canExportBible?: boolean;
    /** Phase 7.1 (D43): the workspace's plan; the bible as PDF is a paid plan's export (the bundle is every plan's). */
    planAccess?: PlanAccess | null;
    /** Phase 7.2 (D44): the guided tour, or null when the member has none left to see. */
    tour?: BookTourView | null;
    /** Phase 7.3 (D46): the viewer reads comments (`comments.view`) and may share the book read-only (`books.share`). */
    canSeeComments?: boolean;
    canShare?: boolean;
    /** A game's structure checks' title (12.7); null for a book, which has none. */
    structureLabel?: string | null;
    /** The book's story plans' title (8.3c); null while PATTERNS is off, and for a game. */
    patternsLabel?: string | null;
    /** Phase 13.2 (D77): the Engine page's title, where the viewer may work there; null anywhere else. */
    engineLabel?: string | null;
    /** The Assets page's (14.1), on the same terms, for whoever reads the game. */
    assetsLabel?: string | null;
}

export function BookBoard({ areaLabels, workspaceSlug, book, kinds, board, unknownKindEntries = 0, canEdit, canDeleteBook = false, canExport = false, canExportBible = false, planAccess = null, tour = null, canSeeComments = false, canShare = false, structureLabel = null, patternsLabel = null, engineLabel = null, assetsLabel = null }: BookBoardProps) {
    const t = useTranslations('bible.board');
    const tStage = useTranslations('bible.stage');
    const tTransfer = useTranslations('bible.transfer');
    const tDelete = useTranslations('bible.deleteBook');
    const tInterview = useTranslations('interview.launch');
    const tSetup = useTranslations('interview.setup');
    const tManuscript = useTranslations('manuscript.outline');
    const mapLabel = useMapLabel();
    const tSample = useTranslations('onboarding.sample');
    const tCollab = useTranslations('collaboration.nav');
    const tGame = useTranslations('game.project');
    const tGroups = useTranslations('game.board');
    /** 12.1 (D74): a game has no materials, and its manuscript is its script. Its Readiness page is its own checklist (12.9). */
    const game = book.medium === 'GAME';
    /** 12.9: what the import says of a novel copied into this game; a book's import is handed none of it. */
    const novelCopy = game
        ? {
              help: tGame('copyHelp'),
              note: tGame('copyNote'),
              leftOut: (what: Array<'targetLength' | 'penName'>) => tGame('copyLeftOut', { what: what.map((w) => tGame(`copyLeftOutWhat.${w}`)).join(', ') }),
          }
        : undefined;
    const [creating, setCreating] = useState<{ kind: BibleKind | null; name?: string } | null>(null);
    // "Make an ASSET entry" from the Assets page (14.6): the name comes in the address's fragment, which no server is sent,
    // and only opens the ordinary form with it filled in.
    useEffect(() => {
        const name = newAssetNameIn(window.location.hash);
        if (name === null || !canEdit || !kinds.some((k) => k.kind === 'ASSET')) return;
        window.history.replaceState(null, '', window.location.pathname + window.location.search);
        // eslint-disable-next-line react-hooks/set-state-in-effect
        setCreating({ kind: 'ASSET', name });
        // Once, as the page opens.
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, []);
    const [importing, setImporting] = useState(false);
    const [deleting, setDeleting] = useState(false);
    const download = useExportDownload(workspaceSlug, book.id);

    const byKind = new Map<BibleKind, BoardKindView>(board.map((k) => [k.kind, k]));

    const cards = (shown: readonly KindSummary[], headingLevel: 'h2' | 'h3' = 'h2') =>
        shown.map((k) => (
            <KindCard
                key={k.kind}
                summary={k}
                board={byKind.get(k.kind) ?? { kind: k.kind, entryCount: 0, filledFieldCount: 0, entries: [], nextCursor: null }}
                workspaceSlug={workspaceSlug}
                bookId={book.id}
                onAdd={canEdit ? () => setCreating({ kind: k.kind }) : undefined}
                canInterview={canEdit && isInterviewableKind(k.kind)}
                headingLevel={headingLevel}
            />
        ));
    const groups = game
        ? [
              { id: 'game', title: tGroups('game'), help: tGroups('gameHelp'), kinds: kinds.filter((k) => isGameKind(k.kind)) },
              { id: 'story', title: tGroups('story'), help: tGroups('storyHelp'), kinds: kinds.filter((k) => !isGameKind(k.kind)) },
          ]
        : null;

    return (
        <DashboardLayout
            data-testid="book-board"
            header={{
                breadcrumbs: [{ label: t('breadcrumbBooks'), href: APP_ROUTES.books(workspaceSlug) }, { label: book.title }],
                title: book.title,
                description: book.logline ?? undefined,
                meta: (
                    <span className="inline-flex flex-wrap items-center gap-tight">
                        <StatusBadge variant="neutral">{tStage(book.stage)}</StatusBadge>
                        <GameBadge medium={book.medium} />
                        {book.sample ? (
                            <StatusBadge variant="info" data-testid="sample-book-badge">
                                {tSample('badge')}
                            </StatusBadge>
                        ) : null}
                    </span>
                ),
                actions: (
                    <div className="flex flex-wrap items-center gap-tight">
                        <Link href={APP_ROUTES.readiness(workspaceSlug, book.id)} className={buttonVariants({ variant: 'secondary' })} id="book-readiness">
                            <ClipboardCheck className="size-4" aria-hidden="true" />
                            {areaLabels.readiness}
                        </Link>
                        {game ? null : (
                            <Link href={APP_ROUTES.materials(workspaceSlug, book.id)} className={buttonVariants({ variant: 'secondary' })} id="book-materials">
                                <Megaphone className="size-4" aria-hidden="true" />
                                {areaLabels.materials}
                            </Link>
                        )}
                        {structureLabel ? (
                            <Link href={APP_ROUTES.structure(workspaceSlug, book.id)} className={buttonVariants({ variant: 'secondary' })} id="book-structure">
                                <Waypoints className="size-4" aria-hidden="true" />
                                {structureLabel}
                            </Link>
                        ) : null}
                        {engineLabel ? (
                            <Link href={APP_ROUTES.engine(workspaceSlug, book.id)} className={buttonVariants({ variant: 'secondary' })} id="book-engine">
                                <Gamepad2 className="size-4" aria-hidden="true" />
                                {engineLabel}
                            </Link>
                        ) : null}
                        {assetsLabel ? (
                            <Link href={APP_ROUTES.assets(workspaceSlug, book.id)} className={buttonVariants({ variant: 'secondary' })} id="book-assets">
                                <Box className="size-4" aria-hidden="true" />
                                {assetsLabel}
                            </Link>
                        ) : null}
                        {canExport ? (
                            <Link href={APP_ROUTES.exports(workspaceSlug, book.id)} className={buttonVariants({ variant: 'secondary' })} id="book-exports">
                                <FileDown className="size-4" aria-hidden="true" />
                                {areaLabels.exports}
                            </Link>
                        ) : null}
                        {canSeeComments ? (
                            <Link href={APP_ROUTES.bookComments(workspaceSlug, book.id)} className={buttonVariants({ variant: 'secondary' })} id="book-comments">
                                <MessageSquareText className="size-4" aria-hidden="true" />
                                {tCollab('comments')}
                            </Link>
                        ) : null}
                        {canShare ? (
                            <Link href={APP_ROUTES.bookSharing(workspaceSlug, book.id)} className={buttonVariants({ variant: 'secondary' })} id="book-sharing">
                                <Share2 className="size-4" aria-hidden="true" />
                                {tCollab('sharing')}
                            </Link>
                        ) : null}
                        <Link href={APP_ROUTES.manuscript(workspaceSlug, book.id)} className={buttonVariants({ variant: 'secondary' })} id="book-manuscript">
                            <BookText className="size-4" aria-hidden="true" />
                            {game ? tGame('script') : tManuscript('title')}
                        </Link>
                        <Link href={APP_ROUTES.interviews(workspaceSlug, book.id)} className={buttonVariants({ variant: 'secondary' })} id="book-interviews">
                            <MessagesSquare className="size-4" aria-hidden="true" />
                            {tInterview('interviews')}
                        </Link>
                        <Link href={APP_ROUTES.research(workspaceSlug, book.id)} className={buttonVariants({ variant: 'secondary' })} id="book-research">
                            <Search className="size-4" aria-hidden="true" />
                            {areaLabels.research}
                        </Link>
                        <Link href={APP_ROUTES.bookSources(workspaceSlug, book.id)} className={buttonVariants({ variant: 'secondary' })} id="book-sources">
                            <Library className="size-4" aria-hidden="true" />
                            {areaLabels.sources}
                        </Link>
                        <Link href={APP_ROUTES.bookFacts(workspaceSlug, book.id)} className={buttonVariants({ variant: 'secondary' })} id="book-facts">
                            <BookOpenCheck className="size-4" aria-hidden="true" />
                            {areaLabels.facts}
                        </Link>
                        <Link href={APP_ROUTES.continuity(workspaceSlug, book.id)} className={buttonVariants({ variant: 'secondary' })} id="book-continuity">
                            <GitCompareArrows className="size-4" aria-hidden="true" />
                            {areaLabels.continuity}
                        </Link>
                        <Link href={APP_ROUTES.interrogate(workspaceSlug, book.id)} className={buttonVariants({ variant: 'secondary' })} id="book-interrogate">
                            <Crosshair className="size-4" aria-hidden="true" />
                            {areaLabels.interrogate}
                        </Link>
                        {patternsLabel ? (
                            <Link href={APP_ROUTES.bookPatterns(workspaceSlug, book.id)} className={buttonVariants({ variant: 'secondary' })} id="book-patterns">
                                <Shapes className="size-4" aria-hidden="true" />
                                {patternsLabel}
                            </Link>
                        ) : null}
                        {mapsForMedium(book.medium).map((kind) => (
                            <Link
                                key={kind}
                                href={APP_ROUTES.storyMap(workspaceSlug, book.id, mapKindSlug(kind))}
                                className={buttonVariants({ variant: 'secondary' })}
                                id={`book-map-${mapKindSlug(kind)}`}
                            >
                                <Waypoints className="size-4" aria-hidden="true" />
                                {mapLabel(kind)}
                            </Link>
                        ))}
                        {canEdit ? (
                            <InterviewLauncher
                                workspaceSlug={workspaceSlug}
                                bookId={book.id}
                                target={{ scope: 'BOOK' }}
                                title={tSetup('titleBook')}
                                label={tInterview('grillBook')}
                                icon={<Flame className="size-4" aria-hidden="true" />}
                                id="grill-book"
                            />
                        ) : null}
                        {canExportBible ? (
                            <>
                                <Button
                                    variant="secondary"
                                    icon={<FileDown className="size-4" aria-hidden="true" />}
                                    loading={download.busy === 'bundle'}
                                    onClick={() => void download.start('bundle')}
                                    id="export-bundle"
                                >
                                    {tTransfer('exportBundle')}
                                </Button>
                                <Button
                                    variant="secondary"
                                    icon={<FileText className="size-4" aria-hidden="true" />}
                                    loading={download.busy === 'pdf'}
                                    onClick={() => void download.start('pdf')}
                                    id="export-pdf"
                                >
                                    {tTransfer('exportPdf')}
                                </Button>
                                {planAccess && !planAllows(planAccess.plan, 'EXPORTS_ALL') ? (
                                    <PlanGate plan={planUnlocking('EXPORTS_ALL')} workspaceSlug={workspaceSlug} canManageBilling={planAccess.canManageBilling} id="export-pdf-plan" />
                                ) : null}
                            </>
                        ) : null}
                        {canEdit ? (
                            <>
                                <Button variant="secondary" icon={<Upload className="size-4" aria-hidden="true" />} onClick={() => setImporting(true)} id="import-open">
                                    {tTransfer('import')}
                                </Button>
                                <Button variant="primary" icon={<Plus className="size-4" aria-hidden="true" />} onClick={() => setCreating({ kind: null })} id="create-element">
                                    {t('createElement')}
                                </Button>
                            </>
                        ) : null}
                        {canDeleteBook ? (
                            <Button variant="secondary" icon={<Trash2 className="size-4" aria-hidden="true" />} onClick={() => setDeleting(true)} id="delete-book-open">
                                {tDelete('open')}
                            </Button>
                        ) : null}
                    </div>
                ),
            }}
        >
            {tour ? <OnboardingTour workspaceSlug={workspaceSlug} bookId={book.id} initial={tour} sample={book.sample} /> : null}
            <Card className="p-5">
                <BookSearch workspaceSlug={workspaceSlug} bookId={book.id} kindLabels={Object.fromEntries(kinds.map((k) => [k.kind, k.label]))} />
            </Card>
            <UnknownKindsNotice count={unknownKindEntries} />
            {groups ? (
                groups.map((g) => (
                    <section key={g.id} className="space-y-default" aria-labelledby={`board-group-${g.id}`} data-testid={`board-group-${g.id}`}>
                        <div className="space-y-tight">
                            <h2 id={`board-group-${g.id}`} className="text-lg font-semibold text-content-emphasis">
                                {g.title}
                            </h2>
                            <p className="text-sm text-content-muted">{g.help}</p>
                        </div>
                        <div className="grid grid-cols-1 gap-default md:grid-cols-2 xl:grid-cols-3" role="list" aria-labelledby={`board-group-${g.id}`}>
                            {cards(g.kinds, 'h3')}
                        </div>
                    </section>
                ))
            ) : (
                <div className="grid grid-cols-1 gap-default md:grid-cols-2 xl:grid-cols-3" role="list" aria-label={t('kindsAria')}>
                    {cards(kinds)}
                </div>
            )}
            {canEdit ? (
                <CreateElementModal
                    open={creating !== null}
                    setOpen={(v) => {
                        const next = typeof v === 'function' ? v(creating !== null) : v;
                        if (!next) setCreating(null);
                    }}
                    workspaceSlug={workspaceSlug}
                    bookId={book.id}
                    kinds={kinds}
                    initialKind={creating?.kind ?? null}
                    initialName={creating?.name ?? ''}
                />
            ) : null}
            {canEdit ? <ImportModal open={importing} setOpen={setImporting} workspaceSlug={workspaceSlug} bookId={book.id} novelCopy={novelCopy} /> : null}
            {canDeleteBook ? <DeleteBookModal open={deleting} setOpen={setDeleting} workspaceSlug={workspaceSlug} book={{ id: book.id, title: book.title }} /> : null}
        </DashboardLayout>
    );
}

function KindCard({
    summary,
    board,
    workspaceSlug,
    bookId,
    onAdd,
    canInterview = false,
    headingLevel: Heading = 'h2',
}: {
    summary: KindSummary;
    board: BoardKindView;
    workspaceSlug: string;
    bookId: string;
    onAdd?: () => void;
    /** The viewer may run an interview (`bible.edit`): "Grill me" on this kind. */
    canInterview?: boolean;
    /** Under a group's own heading the card's is one level down. */
    headingLevel?: 'h2' | 'h3';
}) {
    const t = useTranslations('bible.board');
    const tInterview = useTranslations('interview.launch');
    const tSetup = useTranslations('interview.setup');
    // The first page came with the board; "Show more" appends the next. A new
    // board (after a create or an import re-renders the page) starts again.
    const signature = `${board.entryCount}:${board.filledFieldCount}:${board.nextCursor ?? ''}:${board.entries.map((e) => e.id).join(',')}`;
    const [more, setMore] = useState<{ from: string; entries: ElementListItemView[]; nextCursor: string | null }>({
        from: signature,
        entries: [],
        nextCursor: board.nextCursor,
    });
    const [loadingMore, setLoadingMore] = useState(false);
    if (more.from !== signature) setMore({ from: signature, entries: [], nextCursor: board.nextCursor });
    const entries = [...board.entries, ...more.entries];
    const entryCount = board.entryCount;

    async function showMore() {
        if (!more.nextCursor) return;
        setLoadingMore(true);
        try {
            const page = await bibleFetch<ElementPageView>(BIBLE_API.elements(workspaceSlug, bookId, { kind: summary.kind, after: more.nextCursor }));
            setMore((m) => ({ from: m.from, entries: [...m.entries, ...page.elements], nextCursor: page.nextCursor }));
        } catch {
            toast.error(t('moreFailed'));
        } finally {
            setLoadingMore(false);
        }
    }

    const kindCompleteness: Completeness = completeness({
        entries: entryCount,
        filled: board.filledFieldCount,
        fieldsPerEntry: summary.fieldCount,
    });
    const headingId = `kind-${summary.kind}-heading`;
    return (
        <Card role="listitem" aria-labelledby={headingId} className="flex flex-col gap-default p-5" data-kind={summary.kind}>
            <div className="flex items-start justify-between gap-tight">
                <div className="min-w-0 space-y-tight">
                    <Heading id={headingId} className="text-base font-semibold text-content-emphasis">
                        {summary.label}
                    </Heading>
                    <p className="text-xs text-content-muted">
                        {entryCount === 0 ? t('noEntries') : entryCount === 1 ? t('entriesOne') : t('entries', { count: entryCount })}
                    </p>
                </div>
                <div className="flex shrink-0 items-center gap-tight">
                    {canInterview && board.entryCount > 0 ? (
                        <InterviewLauncher
                            workspaceSlug={workspaceSlug}
                            bookId={bookId}
                            target={{ scope: 'KIND', kind: summary.kind }}
                            title={tSetup('titleKind', { kind: summary.label })}
                            label={null}
                            icon={<Flame className="size-3.5" aria-hidden="true" />}
                            size="sm"
                            aria-label={tInterview('grillKind', { kind: summary.label })}
                            data-testid={`grill-${summary.kind}`}
                        />
                    ) : null}
                    {onAdd ? (
                        <Button
                            variant="secondary"
                            size="sm"
                            icon={<Plus className="size-3.5" aria-hidden="true" />}
                            aria-label={t('addOfKind', { kind: summary.label })}
                            onClick={onAdd}
                            data-testid={`add-${summary.kind}`}
                        />
                    ) : null}
                </div>
            </div>
            {entryCount === 0 && isGameKind(summary.kind) ? (
                <p className="text-sm text-content-muted" data-testid={`purpose-${summary.kind}`}>
                    {summary.description}
                </p>
            ) : null}
            <CompletenessMeter value={kindCompleteness} label={t('completenessOf', { kind: summary.label })} />
            {entries.length > 0 ? (
                <ul className="divide-y divide-[var(--border-subtle)]" aria-label={t('entriesOf', { kind: summary.label })}>
                    {entries.map((e) => {
                        const own = completeness({ entries: 1, filled: e.filledFieldCount, fieldsPerEntry: summary.fieldCount });
                        return (
                            <li key={e.id} className="flex items-center justify-between gap-tight py-2">
                                <Link href={APP_ROUTES.bibleElement(workspaceSlug, bookId, e.id)} className="min-w-0 truncate text-sm text-content-default hover:underline">
                                    {e.name}
                                    {e.customLabel ? <span className="ml-1 text-xs text-content-muted">({e.customLabel})</span> : null}
                                </Link>
                                <span className="shrink-0 text-xs text-content-muted">
                                    {own.state === 'measured' ? t('fieldsFraction', { filled: own.filled, total: own.total }) : t('notAssessed')}
                                </span>
                            </li>
                        );
                    })}
                </ul>
            ) : null}
            {more.nextCursor ? (
                <div className="flex items-center justify-between gap-tight">
                    <span className="text-xs text-content-muted">{t('showing', { shown: entries.length, count: entryCount })}</span>
                    <Button variant="secondary" size="sm" loading={loadingMore} onClick={() => void showMore()} data-testid={`more-${summary.kind}`}>
                        {t('showMore')}
                    </Button>
                </div>
            ) : null}
        </Card>
    );
}

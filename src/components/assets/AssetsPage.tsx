'use client';

/**
 * A game's Assets page (Phase 14.1, D77): each asset entry of the bible, the files made for it, what the checks found in
 * them, and the author's decision. The tool host copies and checks; this page asks the server how it stands while something
 * is under way.
 *
 * WHAT IT NEVER SAYS: that a file is good because nothing was found, where nothing was looked at. A viewer without `game.run`
 * reads all of it but where files were on the author's computer, and changes nothing.
 */
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import Link from 'next/link';
import { useTranslations } from 'next-intl';
import { toast } from 'sonner';
import { formatDateTime } from '@inkquisitor/ui/lib/format-date';
import { EntityDetailLayout } from '@/components/layout/EntityDetailLayout';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { StatusBadge } from '@/components/ui/status-badge';
import { Heading } from '@/components/ui/typography';
import { APP_ROUTES } from '@/lib/app-routes';
import { assetsApi, type AskView, type AssetDetail, type AssetListItem, type AssetsPageData, type VersionView } from '@/lib/game/asset/api-client';
import type { AssetAsk } from '@/lib/game/asset/ask';
import { PREPARED_FROM, type AssetDecision } from '@/lib/game/asset/states';
import { ASSETS_PER_GAME_LISTED_MAX, ENGINE_ROLES, TARGET_PROFILES, VERSIONS_PER_ASSET_LISTED_MAX } from '@/lib/game/asset/vocabulary';
import { shownText } from '@/lib/tools/shown-text';
import { AddFiles } from './AddFiles';
import { BringIn } from './BringIn';
import { AssetPlan } from './AssetPlan';
import { PreparePanel } from './PreparePanel';
import { useAssetWords } from './use-asset-words';
import { VERSION_VARIANT, VersionCard } from './VersionCard';

/** While files are read or checked; and, once that went on for long, while nobody seems to be there to do it. */
export const ASSETS_POLL_MS = 2_000;
export const ASSETS_SLOW_POLL_MS = 15_000;
export const ASSETS_QUICK_LOOKS = 60;

export interface AssetsPageProps {
    workspaceSlug: string;
    page: AssetsPageData;
}

export function AssetsPage({ workspaceSlug, page }: AssetsPageProps) {
    const t = useTranslations('game.assets');
    const words = useAssetWords();
    const { book, canRun, licences, budgetClasses, today } = page;
    const firstRoleOf = (profiles: readonly (keyof typeof TARGET_PROFILES)[]) => (profiles[0] ? (ENGINE_ROLES[TARGET_PROFILES[profiles[0]]] as 'engine-unity' | 'engine-unreal') : 'engine-unreal');
    const api = useMemo(() => assetsApi(workspaceSlug, book.id), [workspaceSlug, book.id]);
    const [list, setList] = useState(page.list);
    const [open, setOpen] = useState(page.open);
    /** A version the reader picked; the newest otherwise. */
    const [picked, setPicked] = useState<VersionView | null>(null);
    const [busy, setBusy] = useState(false);
    const [looks, setLooks] = useState(0);
    /** Which asset is on show, so that an answer about another one is not put in its place. */
    const shown = useRef(page.open?.asset.id ?? null);
    const heading = useRef<HTMLHeadingElement>(null);

    const reload = useCallback(async () => {
        const at = shown.current;
        try {
            const [l, one] = await Promise.all([api.list(), at ? api.open(at) : null]);
            setList(l);
            if (one && shown.current === at) setOpen(one);
        } catch {
            // What is shown stays; the next look tries again.
        } finally {
            setLooks((n) => n + 1);
        }
    }, [api]);

    /** One request at a time. A refusal is worded, and what is shown is read again, since it was out of date. */
    const act = useCallback(
        async (work: () => Promise<void>): Promise<boolean> => {
            setBusy(true);
            try {
                await work();
                return true;
            } catch (err) {
                toast.error(words.refusal(err));
                return false;
            } finally {
                await reload();
                setLooks(0);
                setBusy(false);
            }
        },
        [reload, words],
    );
    const underWay = open !== null && (open.ask?.state === 'WAITING' || open.ask?.state === 'READING' || open.versions[0]?.state === 'REGISTERED' || open.versions[0]?.state === 'CHECKING');
    useEffect(() => {
        if (!underWay || busy) return;
        const timer = setTimeout(() => void reload(), looks < ASSETS_QUICK_LOOKS ? ASSETS_POLL_MS : ASSETS_SLOW_POLL_MS);
        return () => clearTimeout(timer);
    }, [underWay, busy, looks, reload]);

    const show = (id: string) => {
        shown.current = id;
        setPicked(null);
        return api.open(id).then(setOpen);
    };
    const toAsset = () => setTimeout(() => heading.current?.focus(), 0);
    const toVersion = () => setTimeout(() => document.querySelector<HTMLElement>('[data-asset-version-heading]')?.focus(), 0);
    const openAsset = (id: string) => void act(() => show(id)).then((ok) => ok && toAsset());
    const plan = (elementId: string) => void act(async () => show((await api.create(elementId)).id)).then((ok) => ok && toAsset());

    const id = open?.asset.id;
    const version = picked && picked.id !== open?.newest?.id ? picked : (open?.newest ?? null);
    const pick = (versionId: string) => id && void act(async () => setPicked(versionId === open?.newest?.id ? null : await api.version(id, versionId))).then((ok) => ok && toVersion());
    const decide = (v: VersionView, decision: AssetDecision, shareAlikeSeen: boolean) => {
        if (!id || !v.sha256) return;
        const body = { decision, sha256: v.sha256, ...(shareAlikeSeen ? { shareAlikeSeen } : {}) };
        void act(async () => {
            await api.decide(id, v.id, body);
            if (picked) setPicked(await api.version(id, v.id));
        }).then((ok) => ok && toVersion());
    };
    const orphans = list.assets.filter((a) => !list.entries.some((e) => e.id === a.elementId));

    const assetButton = (a: AssetListItem) => (
        <span key={a.id} className="flex flex-wrap items-center gap-tight">
            <Button variant="ghost" size="sm" disabled={busy} aria-current={a.id === id ? 'true' : undefined} onClick={() => openAsset(a.id)}>
                {t('list.open', { key: a.key })}
            </Button>
            {a.state === 'RETIRED' ? <StatusBadge variant="neutral">{t('plan.states.RETIRED')}</StatusBadge> : <StatusBadge variant={standing(a).variant}>{t(`list.${standing(a).key}`)}</StatusBadge>}
        </span>
    );

    return (
        <EntityDetailLayout id="assets-page" breadcrumbs={[{ label: book.title, href: APP_ROUTES.book(workspaceSlug, book.id) }, { label: t('title') }]} title={t('title')}>
            <div className="space-y-section">
                <div className="max-w-prose space-y-tight text-sm text-content-muted">
                    <p>{t('intro')}</p>
                    <p id="assets-not-encrypted">{t('notEncrypted')}</p>
                    {canRun ? null : <p id="assets-read-only">{t('readOnly')}</p>}
                </div>

                <section aria-labelledby="assets-list-title" className="space-y-default">
                    <Heading level={2} id="assets-list-title">
                        {t('list.title')}
                    </Heading>
                    {list.entries.length === 0 ? (
                        <p className="text-sm text-content-muted">
                            {t('list.none')} <Link href={APP_ROUTES.book(workspaceSlug, book.id)} className="underline">{t('list.toBible')}</Link>
                        </p>
                    ) : (
                        <ul className="space-y-compact" id="assets-list">
                            {list.entries.map((e) => {
                                const own = list.assets.filter((a) => a.elementId === e.id);
                                return (
                                    <li key={e.id} className="flex flex-wrap items-center gap-tight text-sm" data-testid="asset-entry">
                                        <Link href={APP_ROUTES.bibleElement(workspaceSlug, book.id, e.id)} className="font-medium text-content-emphasis underline">
                                            {e.name}
                                        </Link>
                                        {own.map(assetButton)}
                                        {own.length === 0 ? (
                                            canRun ? (
                                                <Button variant="secondary" size="sm" disabled={busy} onClick={() => plan(e.id)} aria-label={t('list.planLabel', { name: e.name })}>
                                                    {t('list.plan')}
                                                </Button>
                                            ) : (
                                                <span className="text-content-muted">{t('list.nothing')}</span>
                                            )
                                        ) : null}
                                    </li>
                                );
                            })}
                        </ul>
                    )}
                    {orphans.length > 0 ? (
                        <div className="space-y-tight" id="assets-orphans">
                            <p className="text-sm text-content-muted">{t('list.entryGone')}</p>
                            {orphans.map(assetButton)}
                        </div>
                    ) : null}
                    {list.entriesTruncated || list.truncated ? <p className="text-sm text-content-muted">{t('list.truncated', { max: ASSETS_PER_GAME_LISTED_MAX })}</p> : null}
                </section>

                {open ? (
                    <section aria-labelledby="asset-title" className="space-y-default" data-testid="asset-open">
                        <Heading level={2} id="asset-title" ref={heading} tabIndex={-1}>
                            {open.asset.key}
                        </Heading>
                        <AssetPlan key={`${open.asset.id}-${open.asset.version}`} asset={open.asset} budgetClasses={budgetClasses} canRun={canRun} busy={busy} onChange={(body) => void act(async () => void (await api.change(open.asset.id, { baseVersion: open.asset.version, ...body })))} />
                        {/* Said aloud when it changes, wherever the focus is. */}
                        <p role="status" className="sr-only">
                            {open.ask ? t(`ask.${open.ask.state}`) : open.versions[0] ? t(`version.states.${open.versions[0].state}`) : ''}
                        </p>
                        {open.ask ? <Asked ask={open.ask} /> : null}
                        {version ? (
                            <VersionCard key={version.id} api={api} versions={open.versions} version={version} licences={licences} replaces={open.approved && open.approved.id !== version.id ? open.approved.number : null} canRun={canRun && open.asset.state !== 'RETIRED'} busy={busy} onCheck={() => void act(async () => void (await send(api.check(open.asset.id, version.id), t('reasons.NOT_SENT'))))} onDecide={(d, seen) => decide(version, d, seen)} />
                        ) : (
                            <p className="text-sm text-content-muted">{t('version.none')}</p>
                        )}
                        {version?.sha256 && canRun && open.asset.state !== 'RETIRED' && PREPARED_FROM.includes(version.state) ? <PreparePanel key={`prepare-${version.id}-${open.asset.version}`} workspaceSlug={workspaceSlug} bookId={book.id} api={api} asset={open.asset} version={version} words={words} onMade={() => void reload().then(() => setPicked(null))} /> : null}
                        <Versions detail={open} current={version?.id ?? null} busy={busy} onPick={pick} />
                        {canRun && open.asset.state !== 'RETIRED' ? (
                            <Card className="space-y-default p-default">
                                <Heading level={3}>{t('add.title')}</Heading>
                                <AddFiles
                                    key={`${open.asset.id}-${open.ask?.state === 'REFUSED' ? 'again' : 'new'}`}
                                    start={open.ask?.state === 'REFUSED' ? open.ask.asked : null}
                                    firstRole={firstRoleOf(open.asset.targetProfiles)}
                                    shell={page.shell}
                                    versions={open.versions.map((v) => v.number)}
                                    licences={licences}
                                    today={today}
                                    busy={busy || open.ask?.state === 'READING'}
                                    onAdd={(ask: AssetAsk) => act(() => api.addFiles(open.asset.id, ask).then(() => setPicked(null)))}
                                />
                            </Card>
                        ) : null}
                    </section>
                ) : null}

                <BringIn
                    workspaceSlug={workspaceSlug}
                    bookId={book.id}
                    api={api}
                    assets={list.assets.filter((a) => a.state !== 'RETIRED').map((a) => ({ id: a.id, key: a.key }))}
                    open={open && open.asset.state !== 'RETIRED' ? { id: open.asset.id, key: open.asset.key } : null}
                    licences={licences}
                    today={today}
                    canRun={canRun}
                    canEdit={page.canEdit}
                    shell={page.shell}
                    libraryOn={page.libraryOn}
                    firstRole={open ? firstRoleOf(open.asset.targetProfiles) : 'engine-unreal'}
                    onBrought={() => void reload()}
                />
            </div>
        </EntityDetailLayout>
    );
}

/** What matters most of an asset in the list: what waits for the author, then what stands. */
function standing(a: AssetListItem): { key: 'decide' | 'approved' | 'waiting' | 'nothingApproved' | 'nothing'; variant: 'warning' | 'success' | 'info' | 'neutral' } {
    if (a.versions.CHECKED) return { key: 'decide', variant: 'warning' };
    if (a.versions.REGISTERED || a.versions.CHECKING) return { key: 'waiting', variant: 'info' };
    if (a.versions.APPROVED) return { key: 'approved', variant: 'success' };
    return { key: Object.keys(a.versions).length > 0 ? 'nothingApproved' : 'nothing', variant: 'neutral' };
}

/** The version still waits when the queue could not be reached: the author is told, and the button stands. */
async function send(sent: Promise<{ sent: boolean }>, notSent: string): Promise<void> {
    if (!(await sent).sent) toast.error(notSent);
}

function Asked({ ask }: { ask: AskView }) {
    const t = useTranslations('game.assets.ask');
    const words = useAssetWords();
    const refused = ask.state === 'REFUSED';
    const pathOf = (f: AssetAsk['files'][number] | undefined): string | undefined => (f && 'path' in f ? f.path : undefined);
    const which = ask.file !== null && ask.asked?.origin !== 'LIBRARY' ? pathOf(ask.asked?.files[ask.file]) : undefined;
    return (
        <Card className="space-y-tight p-default text-sm" data-testid="asset-ask">
            <p className="font-medium text-content-emphasis">{t(ask.state)}</p>
            {refused && ask.reason ? <p className="text-content-default">{words.reason(ask.reason)}</p> : null}
            {refused && which ? <p className="break-all text-content-default">{t('which', { path: shownText(which) })}</p> : null}
            {refused || ask.asked?.origin === 'LIBRARY' ? null : ask.asked ? (
                <ul className="list-disc break-all pl-5 text-content-default">
                    {ask.asked.files.map((f, i) => (
                        <li key={i}>{shownText(pathOf(f) ?? t('chosenInDialog'))}</li>
                    ))}
                </ul>
            ) : null}
            {ask.state === 'WAITING' ? <p className="text-content-muted">{t('waitingHelp')}</p> : null}
        </Card>
    );
}

function Versions({ detail, current, busy, onPick }: { detail: AssetDetail; current: string | null; busy: boolean; onPick: (id: string) => void }) {
    const t = useTranslations('game.assets.version');
    if (detail.versions.length < 2) return null;
    return (
        <section aria-labelledby="asset-versions-title" className="space-y-tight">
            <Heading level={3} id="asset-versions-title">
                {t('all')}
            </Heading>
            <ul className="space-y-tight" id="asset-versions">
                {detail.versions.map((v) => (
                    <li key={v.id} className="flex flex-wrap items-center gap-tight">
                        <Button variant="ghost" size="sm" disabled={busy} aria-current={v.id === current ? 'true' : undefined} onClick={() => onPick(v.id)}>
                            {t('open', { number: v.number, date: formatDateTime(v.createdAt) })}
                        </Button>
                        <StatusBadge variant={VERSION_VARIANT[v.state]}>{t(`states.${v.state}`)}</StatusBadge>
                    </li>
                ))}
            </ul>
            {detail.truncated ? <p className="text-sm text-content-muted">{t('truncated', { max: VERSIONS_PER_ASSET_LISTED_MAX })}</p> : null}
        </section>
    );
}

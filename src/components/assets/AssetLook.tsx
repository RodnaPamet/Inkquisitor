'use client';

/**
 * LOOK AT IT (Phase 14.5, D77): the picture of one file of a version, its figures in words beside it, and the same of
 * another version next to it under one eye. The decision stands below, in the same card, and is about the version of the card.
 *
 * THE FIGURES ARE OF THE AUTHOR'S FILE and need no picture: where the browser draws none, they are what there is. Where the
 * picture is made of less than the file holds, that is said.
 *
 * A preview is made the first time somebody asks for it (`game.run`), by the tool host. Until it is there the page asks how
 * it stands, as it does for a check.
 */
import { useCallback, useEffect, useId, useMemo, useRef, useState } from 'react';
import dynamic from 'next/dynamic';
import { useFormatter, useTranslations } from 'next-intl';
import { useCount } from '@/components/engine/use-figures';
import type { AssetViewerProps } from '@/components/game/AssetViewer';
import { Button } from '@/components/ui/button';
import { Heading } from '@/components/ui/typography';
import type { AssetsApi, VersionMetaView, VersionView } from '@/lib/game/asset/api-client';
import type { PreviewView } from '@/lib/game/asset/preview-list';
import { shownText } from '@/lib/tools/shown-text';
import { Pick } from './AddFiles';
import { PictureBoundary } from './PictureBoundary';
import { useAssetWords } from './use-asset-words';

/**
 * Asked for anew by each mount: a lazy component whose file did not come once never comes again, and then the boundary's
 * "Try again" would do nothing (as `StoryMapWorkspace.tsx` has it).
 */
function Viewer(props: AssetViewerProps) {
    const [AssetViewer] = useState(() => dynamic(() => import('@/components/game/AssetViewer'), { ssr: false }));
    return <AssetViewer {...props} />;
}

/** How often it is asked after, and how often once it went on for long. */
export const PREVIEW_POLL_MS = 1_000;
export const PREVIEW_SLOW_POLL_MS = 15_000;
const QUICK_LOOKS = 120;

type Ready = Extract<PreviewView, { preview: 'READY' }>;
type Bringing = { state: 'none' } | { state: 'making'; long: boolean } | { state: 'ready'; view: Ready; round: number } | { state: 'refused'; why: string } | { state: 'notMade' };

/** One version's file, brought to be shown: read, or made and then read. The newest request alone is answered. */
function usePreview(api: AssetsApi, canRun: boolean) {
    const t = useTranslations('game.assets.look');
    const words = useAssetWords();
    const [now, setNow] = useState<Bringing>({ state: 'none' });
    const asked = useRef(0);
    const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
    const drop = useCallback(() => {
        asked.current++;
        clearTimeout(timer.current);
        setNow({ state: 'none' });
    }, []);
    useEffect(
        () => () => {
            asked.current++;
            clearTimeout(timer.current);
        },
        [],
    );
    const bring = useCallback(
        async (versionId: string, pick: (files: PreviewView[]) => PreviewView | undefined) => {
            const mine = ++asked.current;
            clearTimeout(timer.current);
            const say = (next: Bringing) => mine === asked.current && setNow(next);
            const read = async () => pick(await api.previews(versionId));
            const waitFor = (last: string | null, looks: number): void => {
                timer.current = setTimeout(
                    () =>
                        void read().then(
                            (file) => {
                                if (mine !== asked.current) return;
                                if (file?.preview === 'READY') return say({ state: 'ready', view: file, round: mine });
                                // One that is as old as the request is about an earlier try.
                                if (file?.preview === 'FAILED' && file.at !== last) return say({ state: 'refused', why: words.reason(file.reason) });
                                say({ state: 'making', long: looks >= QUICK_LOOKS });
                                waitFor(last, looks + 1);
                            },
                            () => mine === asked.current && waitFor(last, looks + 1),
                        ),
                    looks < QUICK_LOOKS ? PREVIEW_POLL_MS : PREVIEW_SLOW_POLL_MS,
                );
            };
            say({ state: 'making', long: false });
            try {
                const file = await read();
                if (mine !== asked.current) return;
                if (!file) return say({ state: 'refused', why: t('noFile') });
                if (file.preview === 'READY') return say({ state: 'ready', view: file, round: mine });
                if (!canRun) return say(file.preview === 'FAILED' ? { state: 'refused', why: words.reason(file.reason) } : { state: 'notMade' });
                if (!(await api.makePreview(versionId, file.sha256)).sent) return say({ state: 'refused', why: words.reason('NOT_SENT') });
                if (mine === asked.current) waitFor(file.preview === 'FAILED' ? file.at : null, 0);
            } catch (err) {
                say({ state: 'refused', why: words.refusal(err) });
            }
        },
        [api, canRun, t, words],
    );
    return { now, bring, drop };
}

export interface AssetLookProps {
    api: AssetsApi;
    version: VersionView;
    /** The asset's versions, newest first. */
    versions: readonly VersionMetaView[];
    canRun: boolean;
}

export function AssetLook({ api, version, versions, canRun }: AssetLookProps) {
    const t = useTranslations('game.assets');
    const id = useId();
    const files = useMemo(() => (version.manifest?.representations ?? []).filter((r) => r.format === 'glb'), [version]);
    const [path, setPath] = useState(files[0]?.path ?? null);
    const [other, setOther] = useState<string | null>(null);
    const own = usePreview(api, canRun);
    const beside = usePreview(api, canRun);
    /** How often in a row a preview that is said to be there did not open. */
    const [broken, setBroken] = useState(0);
    const title = useRef<HTMLHeadingElement>(null);
    if (files.length === 0) return null;

    const file = files.find((f) => f.path === path) ?? files[0]!;
    const others = versions.filter((v) => v.id !== version.id);
    const compared = others.find((v) => v.id === other) ?? null;
    const mine = (all: PreviewView[]) => all.find((f) => f.path === file.path);
    // The file for the same engine, or the first there is.
    const same = (all: PreviewView[]) => all.find((f) => f.role === file.role) ?? all[0];
    const bringOwn = () => void own.bring(version.id, mine);
    const compare = (versionId: string) => {
        setOther(versionId);
        void beside.bring(versionId, same);
    };
    const alone = () => {
        setOther(null);
        beside.drop();
    };
    const close = () => {
        own.drop();
        alone();
        setBroken(0);
        setTimeout(() => title.current?.focus(), 0);
    };
    const onBroken = () => {
        // Asked again, the server says that a damaged one is not there, and it is made again. Twice in a row is something else.
        setBroken((n) => n + 1);
        if (broken > 0) return own.drop();
        bringOwn();
        if (compared) void beside.bring(compared.id, same);
    };

    const ready = own.now.state === 'ready' ? own.now : null;
    const second = compared && beside.now.state === 'ready' ? beside.now : null;
    const waitingFor = compared && beside.now.state === 'making' ? beside.now : own.now.state === 'making' ? own.now : null;
    const shown = ready ? [{ number: version.number, versionId: version.id, view: ready.view, round: ready.round }, ...(second && compared ? [{ number: compared.number, versionId: compared.id, view: second.view, round: second.round }] : [])] : [];
    return (
        <section aria-labelledby={`${id}-title`} className="space-y-compact" data-testid="asset-look">
            <Heading level={3} as="h4" id={`${id}-title`} ref={title} tabIndex={-1}>
                {t('look.title')}
            </Heading>
            {files.length > 1 ? (
                <Pick
                    label={t('look.file')}
                    value={file.path}
                    options={files.map((f) => ({ value: f.path, label: t('look.fileOf', { role: t(`roles.${f.role}`), path: shownText(f.path) }) }))}
                    onPick={(next) => {
                        setPath(next);
                        own.drop();
                        alone();
                    }}
                />
            ) : null}
            {ready ? null : (
                <>
                    <p className="max-w-prose text-sm text-content-muted">{t('look.help')}</p>
                    {own.now.state === 'making' ? null : (
                        <Button variant="secondary" onClick={() => bringOwn()} id="asset-look">
                            {t(own.now.state === 'refused' || broken > 0 ? 'look.tryAgain' : 'look.open')}
                        </Button>
                    )}
                </>
            )}
            <div role="status" className="space-y-tight text-sm" data-testid="asset-look-state">
                {waitingFor ? <p className="text-content-muted">{t(waitingFor.long ? 'look.makingLong' : 'look.making')}</p> : null}
                {[own.now, ...(compared ? [beside.now] : [])].map((b, i) => (b.state === 'refused' ? <p key={i} className="text-content-default">{t('look.refused', { number: i === 0 ? version.number : compared!.number, why: b.why })}</p> : b.state === 'notMade' ? <p key={i} className="text-content-default">{t('look.notMade', { number: i === 0 ? version.number : compared!.number })}</p> : null))}
                {!ready && own.now.state === 'none' && broken > 0 ? <p className="text-content-default">{t('look.broken')}</p> : null}
            </div>
            {ready ? (
                <>
                    {shown.filter((s) => s.view.simplified).map((s) => (
                        <Simplified key={s.number} number={s.number} view={s.view} />
                    ))}
                    <PictureBoundary key={shown.map((s) => `${s.versionId}-${s.view.sha256}-${s.round}`).join()}>
                        <Viewer
                            models={shown.map((s) => ({ url: api.previewFile(s.versionId, s.view.list.open), levels: s.view.list.levels, hasCollision: s.view.list.collision !== null, label: t('version.one', { number: s.number }) }))}
                            onBroken={onBroken}
                        />
                    </PictureBoundary>
                    <Figures shown={shown} />
                    {others.length > 0 ? <Pick label={t('look.compare')} help={t('look.compareHelp')} value={other} options={others.map((v) => ({ value: v.id, label: t('version.one', { number: v.number }) }))} onPick={compare} /> : null}
                    <div className="flex flex-wrap gap-tight">
                        {compared ? (
                            <Button variant="secondary" size="sm" onClick={alone}>
                                {t('look.alone')}
                            </Button>
                        ) : null}
                        <Button variant="secondary" size="sm" onClick={close} id="asset-look-close">
                            {t('look.close')}
                        </Button>
                    </div>
                </>
            ) : null}
        </section>
    );
}

/** What of the picture is less than the file: one sentence each. */
function Simplified({ number, view }: { number: number; view: Ready }) {
    const t = useTranslations('game.assets.look');
    const { shown, levels, collision } = view.list;
    const whole = levels.reduce((n, l) => n + l.triangles, collision?.triangles ?? 0);
    return (
        <div className="max-w-prose text-sm text-content-default" data-testid="asset-look-simplified">
            <p>{t('simplified', { number })}</p>
            <ul className="list-disc pl-5 text-content-muted">
                {shown.triangles < whole ? <li>{t('less.triangles', { shown: shown.triangles, whole })}</li> : null}
                {shown.picturesSmaller > 0 ? <li>{t('less.smaller', { count: shown.picturesSmaller })}</li> : null}
                {shown.picturesLeftOut > 0 ? <li>{t('less.leftOut', { count: shown.picturesLeftOut })}</li> : null}
                {shown.materialsPlainer > 0 ? <li>{t('less.plainer', { count: shown.materialsPlainer })}</li> : null}
                {shown.materialsGathered > 0 ? <li>{t('less.gathered', { count: shown.materialsGathered })}</li> : null}
                {shown.partsNotDrawn > 0 ? <li>{t('less.notDrawn', { count: shown.partsNotDrawn })}</li> : null}
                {shown.animations > 0 ? <li>{t('less.animations', { count: shown.animations })}</li> : null}
                {shown.shapes > 0 ? <li>{t('less.shapes', { count: shown.shapes })}</li> : null}
            </ul>
        </div>
    );
}

/** The figures of one, or of two with what is between them. */
function Figures({ shown }: { shown: ReadonlyArray<{ number: number; view: Ready }> }) {
    const t = useTranslations('game.assets');
    const format = useFormatter();
    const count = useCount();
    const metres = (n: number) => t('look.metres', { size: format.number(n, { maximumSignificantDigits: 4 }) });
    const lists = shown.map((s) => s.view.list);
    const side = (k: 0 | 1 | 2) => lists.map(({ levels }) => levels[0]!.bounds.high[k] - levels[0]!.bounds.low[k]);
    const levels = [...new Set(lists.flatMap((l) => l.levels.map((x) => x.level)))].sort((a, b) => a - b);
    const rows: Array<{ name: string; of: Array<number | null>; words: (n: number) => string }> = [
        { name: t('look.wide'), of: side(0), words: metres },
        { name: t('look.high'), of: side(1), words: metres },
        { name: t('look.deep'), of: side(2), words: metres },
        ...levels.map((level) => ({ name: levels.length > 1 ? t('look.trianglesOf', { level }) : t('look.triangles'), of: lists.map((l) => l.levels.find((x) => x.level === level)?.triangles ?? null), words: count })),
        ...(lists.some((l) => l.collision) ? [{ name: t('look.trianglesOfCollision'), of: lists.map((l) => l.collision?.triangles ?? null), words: count }] : []),
        { name: t('look.materials'), of: lists.map((l) => l.materials.length + l.materialsUnnamed), words: count },
    ];
    const between = ([a, b]: Array<number | null>, words: (n: number) => string): string => (a == null || b == null ? '' : a === b ? t('look.same') : t(b > a ? 'look.more' : 'look.fewer', { by: words(Math.abs(b - a)) }));
    return (
        <div className="space-y-compact text-sm">
            <table className="text-left" data-testid="asset-look-figures">
                <caption className="sr-only">{t('look.figures')}</caption>
                <thead>
                    <tr className="text-content-muted">
                        <th scope="col" className="py-1 pr-6 font-normal">
                            {t('look.figure')}
                        </th>
                        {shown.map((s) => (
                            <th key={s.number} scope="col" className="py-1 pr-6 font-normal">
                                {t('version.one', { number: s.number })}
                            </th>
                        ))}
                        {shown.length > 1 ? (
                            <th scope="col" className="py-1 font-normal">
                                {t('look.difference', { number: shown[1]!.number })}
                            </th>
                        ) : null}
                    </tr>
                </thead>
                <tbody>
                    {rows.map((r) => (
                        <tr key={r.name}>
                            <th scope="row" className="py-1 pr-6 font-normal text-content-muted">
                                {r.name}
                            </th>
                            {r.of.map((n, i) => (
                                <td key={i} className="py-1 pr-6 text-content-default">
                                    {n === null ? t('look.noneOfIt') : r.words(n)}
                                </td>
                            ))}
                            {shown.length > 1 ? <td className="py-1 text-content-default">{between(r.of, r.words)}</td> : null}
                        </tr>
                    ))}
                </tbody>
            </table>
            {shown.map(({ number, view: { list } }) => (
                <p key={number} className="break-words text-content-default" data-testid="asset-look-materials">
                    {list.materials.length === 0 ? t('look.noMaterials', { number }) : t('look.materialNames', { number, names: list.materials.map(shownText).join(', ') })}
                    {list.materialsUnnamed > 0 ? ` ${t('look.moreMaterials', { count: list.materialsUnnamed })}` : ''}
                </p>
            ))}
        </div>
    );
}

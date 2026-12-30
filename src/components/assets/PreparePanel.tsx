'use client';

/**
 * A MODEL MADE READY FOR ITS ENGINES (Phase 14.4, D77), on the Assets page: what is to be done to it, and in which linked
 * Blender folder. Blender opens a copy and changes nothing of the author's, so there is no plan to say yes to: what comes of
 * it is another version, checked like any other, and the author decides on that one.
 *
 * Whether a version can be made ready is the server's to say, and why not is said here in words. It is asked once the author
 * opens the panel, and not for every version somebody looks at.
 */
import { useCallback, useEffect, useId, useRef, useState } from 'react';
import Link from 'next/link';
import { useTranslations } from 'next-intl';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { Checkbox } from '@/components/ui/checkbox';
import { RadioGroup, RadioGroupItem } from '@/components/ui/radio-group';
import { Heading } from '@/components/ui/typography';
import { APP_ROUTES } from '@/lib/app-routes';
import { reasonOf } from '@/lib/bible/api-client';
import type { AssetPreparingView, AssetsApi, AssetView, PreparePlace, PrepareStep, VersionView } from '@/lib/game/asset/api-client';
import { isLiveRun } from '@/lib/tools/run-vocabulary';
import { shownText } from '@/lib/tools/shown-text';
import type { AssetWords } from './use-asset-words';

/** While the tool host works; and once that went on for long, while nobody seems to be there to do it. */
export const PREPARE_POLL_MS = 2_000;
export const PREPARE_SLOW_POLL_MS = 15_000;
const QUICK_LOOKS = 60;
/** Half of the triangles, and a quarter: what each check of a smaller version is meant for. */
const RATIOS = [0.5, 0.25];

export interface PreparePanelProps {
    workspaceSlug: string;
    bookId: string;
    api: AssetsApi;
    asset: AssetView;
    version: VersionView;
    words: AssetWords;
    /** A run is over: there may be a new version. */
    onMade: () => void;
}

type Unwrap = 'MISSING' | 'ALL' | 'NONE';
type Collision = 'CONVEX' | 'BOX' | 'NONE';

export function PreparePanel({ workspaceSlug, bookId, api, asset, version, words, onMade }: PreparePanelProps) {
    const t = useTranslations('game.assets.prepare');
    const errors = useTranslations('game.engine.errors');
    const reasons = useTranslations('game.assets.reasons');
    const id = useId();
    const [open, setOpen] = useState(false);
    const [view, setView] = useState<AssetPreparingView | null>(null);
    const [failed, setFailed] = useState(false);
    const [looks, setLooks] = useState(0);
    const [busy, setBusy] = useState(false);
    const [error, setError] = useState<string | null>(null);
    const [pivot, setPivot] = useState<'BASE_CENTRE' | 'KEEP'>('BASE_CENTRE');
    const [outward, setOutward] = useState(asset.solid);
    const [unwrap, setUnwrap] = useState<Unwrap>('MISSING');
    const [levels, setLevels] = useState(true);
    // Shapes somebody made by hand are not taken away without being asked.
    const [collision, setCollision] = useState<Collision>(version.manifest?.collision.length ? 'NONE' : 'CONVEX');
    const [fbx, setFbx] = useState(true);
    const live = useRef(new Set<string>());
    const made = useRef(onMade);
    useEffect(() => {
        made.current = onMade;
    });

    const load = useCallback(
        (): Promise<void> =>
            api
                .preparing(asset.id, version.id)
                .then(
                    (now) => {
                        const running = new Set(now.places.filter((p) => p.run && isLiveRun(p.run.status)).map((p) => p.projectLinkId));
                        const over = [...live.current].some((place) => !running.has(place));
                        live.current = running;
                        setView(now);
                        setFailed(false);
                        if (over) made.current();
                    },
                    () => setFailed(true),
                )
                .finally(() => setLooks((n) => n + 1)),
        [api, asset.id, version.id],
    );
    useEffect(() => {
        if (open) void load();
    }, [open, load]);
    const working = view?.places.some((p) => p.run && isLiveRun(p.run.status)) ?? false;
    useEffect(() => {
        if (!working || !open) return;
        const timer = setTimeout(() => void load(), looks < QUICK_LOOKS ? PREPARE_POLL_MS : PREPARE_SLOW_POLL_MS);
        return () => clearTimeout(timer);
    }, [working, open, looks, load]);

    async function start(place: PreparePlace): Promise<void> {
        const steps: PrepareStep[] = [
            { id: 'transform.normalise', version: 1, pivot },
            { id: 'mesh.clean', version: 1, mergeMetres: 0.0001, normals: outward ? 'OUTWARD' : 'KEEP' },
            ...(unwrap === 'NONE' ? [] : [{ id: 'uv.auto' as const, version: 1 as const, angleDegrees: 66, margin: 0.01, where: unwrap }]),
            ...(view?.levels && levels ? [{ id: 'mesh.lods' as const, version: 1 as const, ratios: RATIOS }] : []),
            ...(collision === 'NONE' ? [] : [{ id: 'mesh.collision' as const, version: 1 as const, shape: collision }]),
        ];
        setBusy(true);
        setError(null);
        try {
            await api.prepare(asset.id, version.id, { projectLinkId: place.projectLinkId, sha256: version.sha256!, steps, fbx });
            setLooks(0);
        } catch (err) {
            const code = String(reasonOf(err));
            setError(t.has(`why.${code}`) ? t(`why.${code}`) : errors.has(code) ? errors(code) : words.refusal(err));
        } finally {
            await load();
            setBusy(false);
        }
    }
    const whyOf = (run: NonNullable<PreparePlace['run']>): string | null => {
        if (!run.errorCode) return null;
        if (run.detail && t.has(`why.${run.detail}`)) return t(`why.${run.detail}`);
        if (run.detail && reasons.has(run.detail)) return reasons(run.detail);
        return errors.has(run.errorCode) ? errors(run.errorCode) : errors('generic', { code: run.errorCode });
    };
    const engine = APP_ROUTES.engine(workspaceSlug, bookId);
    const can = view !== null && view.no === null;

    return (
        <Card className="space-y-default p-default" data-testid="asset-prepare">
            <Heading level={3}>{t('title')}</Heading>
            <Button variant="secondary" size="sm" aria-expanded={open} aria-controls={`${id}-body`} onClick={() => setOpen(!open)}>
                {t(open ? 'close' : 'open')}
            </Button>
            <div id={`${id}-body`} hidden={!open} className="space-y-default">
                <p className="max-w-prose text-sm text-content-muted">{t('help')}</p>
                {failed ? (
                    <div role="alert" className="space-y-tight">
                        <p className="text-sm text-content-default">{t('loadFailed')}</p>
                        <Button variant="secondary" size="sm" onClick={() => void load()}>
                            {t('tryAgain')}
                        </Button>
                    </div>
                ) : null}
                {view?.no ? <p className="text-sm text-content-default">{t(`why.${view.no}`)}</p> : null}
                {can && view.places.length === 0 ? (
                    <p className="text-sm text-content-default">
                        {t('noFolder')}{' '}
                        <Link href={engine} className="underline">
                            {t('toEngine')}
                        </Link>
                    </p>
                ) : null}
                {can && view.places.length > 0 ? (
                    <fieldset className="space-y-default" disabled={busy || working}>
                        <legend className="sr-only">{t('title')}</legend>
                        <Choice id={`${id}-pivot`} label={t('pivot.title')} value={pivot} options={[['BASE_CENTRE', t('pivot.BASE_CENTRE')], ['KEEP', t('pivot.KEEP')]]} disabled={busy || working} onChange={setPivot} />
                        <Choice id={`${id}-uvs`} label={t('unwrap.title')} value={unwrap} options={[['MISSING', t('unwrap.MISSING')], ['ALL', t('unwrap.ALL')], ['NONE', t('unwrap.NONE')]]} disabled={busy || working} onChange={setUnwrap} help={t('unwrapHelp')} />
                        <Tick id={`${id}-outward`} label={t('outward')} help={t('outwardHelp')} checked={outward} disabled={busy || working} onChange={setOutward} />
                        {view.levels ? <Tick id={`${id}-levels`} label={t('levels')} help={t('levelsHelp')} checked={levels} disabled={busy || working} onChange={setLevels} /> : <p className="text-sm text-content-muted">{t('noLevels')}</p>}
                        <Choice id={`${id}-collision`} label={t('collision.title')} help={t('collision.help')} value={collision} options={[['CONVEX', t('collision.CONVEX')], ['BOX', t('collision.BOX')], ['NONE', t('collision.NONE')]]} disabled={busy || working} onChange={setCollision} />
                        <Tick id={`${id}-fbx`} label={t('fbx')} help={t('fbxHelp')} checked={fbx} disabled={busy || working} onChange={setFbx} />
                    </fieldset>
                ) : null}
                {error ? (
                    <p role="alert" className="text-sm text-content-error">
                        {error}
                    </p>
                ) : null}
                {view?.places.map((p, i) => {
                    const running = p.run !== null && isLiveRun(p.run.status);
                    const why = p.run && !running ? whyOf(p.run) : null;
                    return (
                        <section key={p.projectLinkId} aria-labelledby={`${id}-folder-${i}`} className="space-y-tight border-t border-border-subtle pt-default" data-testid="asset-prepare-place">
                            <p className="break-all text-sm font-medium text-content-emphasis" id={`${id}-folder-${i}`}>
                                {shownText(p.rootPath)}
                            </p>
                            {p.state === 'MISSING' ? <p className="text-sm text-content-default">{t('folderMissing')}</p> : null}
                            <div role="status" className="text-sm text-content-default">
                                {running ? (
                                    <p>
                                        {t('working')}{' '}
                                        <Link href={engine} className="underline">
                                            {t('toEngine')}
                                        </Link>
                                    </p>
                                ) : why ? (
                                    <p>{t('stopped', { why })}</p>
                                ) : p.run?.status === 'DONE' ? (
                                    <p>{t('done')}</p>
                                ) : null}
                            </div>
                            {can && !running ? (
                                <Button variant="secondary" disabled={busy || working || p.state !== 'LINKED'} onClick={() => void start(p)} aria-describedby={`${id}-folder-${i}`}>
                                    {t('start')}
                                </Button>
                            ) : null}
                        </section>
                    );
                })}
            </div>
        </Card>
    );
}

function Tick({ id, label, help, checked, disabled, onChange }: { id: string; label: string; help: string; checked: boolean; disabled: boolean; onChange: (checked: boolean) => void }) {
    return (
        <div className="space-y-tight">
            <div className="flex items-center gap-tight">
                <Checkbox id={id} checked={checked} disabled={disabled} onCheckedChange={(v) => onChange(v === true)} aria-describedby={`${id}-help`} />
                <label htmlFor={id} className="text-sm text-content-default">
                    {label}
                </label>
            </div>
            <p id={`${id}-help`} className="max-w-prose text-xs text-content-muted">
                {help}
            </p>
        </div>
    );
}

function Choice<T extends string>({ id, label, help, value, options, disabled, onChange }: { id: string; label: string; help?: string; value: T; options: readonly (readonly [T, string])[]; disabled: boolean; onChange: (value: T) => void }) {
    return (
        <div className="space-y-tight">
            <p id={`${id}-of`} className="text-sm text-content-default">
                {label}
            </p>
            <RadioGroup value={value} onValueChange={(v) => onChange(v as T)} disabled={disabled} aria-labelledby={`${id}-of`} aria-describedby={help ? `${id}-help` : undefined} className="flex flex-wrap gap-default">
                {options.map(([v, text]) => (
                    <label key={v} htmlFor={`${id}-${v}`} className="flex items-center gap-tight text-sm text-content-default">
                        <RadioGroupItem value={v} id={`${id}-${v}`} />
                        {text}
                    </label>
                ))}
            </RadioGroup>
            {help ? (
                <p id={`${id}-help`} className="max-w-prose text-xs text-content-muted">
                    {help}
                </p>
            ) : null}
        </div>
    );
}

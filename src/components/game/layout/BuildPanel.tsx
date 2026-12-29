'use client';

/**
 * THE LEVEL IN BLENDER (Phase 14.3, D77), on the Layout tab: where its grey shape was last built, and the button that asks
 * for it to be built from the layout on show. Nothing is built from here: a plan is made, and the author says yes to it on
 * the Engine page.
 *
 * A layout with a rule that does not hold is built only when the author ticks that they want it anyway, and what will be
 * missing is named. What somebody changed by hand in Blender stops a build until the author has said, for all of it or for
 * each thing, whose place counts. "Keep mine" never moves the bible: the place comes back to this tab as a proposed one.
 */
import { useCallback, useEffect, useId, useRef, useState } from 'react';
import Link from 'next/link';
import { useTranslations } from 'next-intl';
import { formatDateTime } from '@inkquisitor/ui/lib/format-date';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { Checkbox } from '@/components/ui/checkbox';
import { RadioGroup, RadioGroupItem } from '@/components/ui/radio-group';
import { Heading } from '@/components/ui/typography';
import { APP_ROUTES } from '@/lib/app-routes';
import { reasonOf } from '@/lib/bible/api-client';
import type { HandEdit, HandEditChoice, layoutApi, LevelBuildPlace, LevelLayoutView } from '@/lib/game/layout/api-client';
import { unmetMusts, unplacedIn } from '@/lib/game/layout/check';
import { isLiveRun } from '@/lib/tools/run-vocabulary';
import { shownText } from '@/lib/tools/shown-text';
import type { LayoutWords } from './use-layout-words';

/** While the tool host works, and while the plan waits for the author. */
export const BUILD_POLL_MS = 2_000;
export const BUILD_WAIT_POLL_MS = 15_000;
/** Rows of what was changed by hand drawn at first, and by each "Show more". */
export const HAND_ROWS_SHOWN = 50;

type Api = ReturnType<typeof layoutApi>;
type ForAll = HandEditChoice | 'EACH';
/** A change of a whole file, not of a thing in it: there is no place to keep, so it is written over or nothing is built. */
const isFile = (h: HandEdit): boolean => h.fields.includes('file');

export interface BuildPanelProps {
    workspaceSlug: string;
    bookId: string;
    api: Api;
    view: LevelLayoutView;
    /** The author has changes that are not saved: what would be built is not what they see. */
    dirty: boolean;
    words: LayoutWords;
    /** A build is over: the layout may hold places that wait for the author. */
    onLanded: () => void;
}

export function BuildPanel({ workspaceSlug, bookId, api, view, dirty, words, onLanded }: BuildPanelProps) {
    const t = useTranslations('game.layout.build');
    const [places, setPlaces] = useState<readonly LevelBuildPlace[] | null>(null);
    const [failed, setFailed] = useState(false);
    const landed = useRef(onLanded);
    const live = useRef(new Set<string>());
    useEffect(() => {
        landed.current = onLanded;
    });

    const load = useCallback(
        (): Promise<void> =>
            api.builds().then(
                ({ places: now }) => {
                    const running = new Set(now.filter((p) => p.run && isLiveRun(p.run.status)).map((p) => p.projectLinkId));
                    const over = [...live.current].some((id) => !running.has(id));
                    live.current = running;
                    setPlaces(now);
                    setFailed(false);
                    if (over) landed.current();
                },
                () => setFailed(true),
            ),
        [api],
    );
    useEffect(() => {
        void load();
    }, [load]);

    const moving = places?.some((p) => p.run && isLiveRun(p.run.status)) ?? false;
    const waiting = moving && places!.every((p) => !p.run || !isLiveRun(p.run.status) || p.run.status === 'WAITING_APPROVAL');
    useEffect(() => {
        if (!moving) return;
        const timer = setTimeout(() => void load(), waiting ? BUILD_WAIT_POLL_MS : BUILD_POLL_MS);
        return () => clearTimeout(timer);
    }, [moving, waiting, places, failed, load]);

    const engine = APP_ROUTES.engine(workspaceSlug, bookId);
    return (
        <Card className="space-y-default p-5" data-testid="layout-build">
            <Heading level={3}>{t('title')}</Heading>
            <p className="text-sm text-content-muted">{t('help')}</p>
            {failed ? (
                <div role="alert" className="space-y-tight">
                    <p className="text-sm text-content-default">{t('loadFailed')}</p>
                    <Button variant="secondary" size="sm" onClick={() => void load()}>
                        {t('tryAgain')}
                    </Button>
                </div>
            ) : null}
            {places?.length === 0 ? (
                <p className="text-sm text-content-default">
                    {t('noFolder')}{' '}
                    <Link href={engine} className="underline">
                        {t('toEngine')}
                    </Link>
                </p>
            ) : null}
            {places?.map((p) => (
                <Place key={p.projectLinkId} place={p} view={view} dirty={dirty} words={words} engine={engine} onStart={async (body) => { await api.build({ projectLinkId: p.projectLinkId, ...body }); await load(); }} />
            ))}
        </Card>
    );
}

type Asked = Omit<Parameters<Api['build']>[0], 'projectLinkId'>;

function Place({ place, view, dirty, words, engine, onStart }: { place: LevelBuildPlace; view: LevelLayoutView; dirty: boolean; words: LayoutWords; engine: string; onStart: (body: Asked) => Promise<void> }) {
    const t = useTranslations('game.layout.build');
    const errors = useTranslations('game.engine.errors');
    const id = useId();
    const { last, run, handEdits, answered: before } = place;
    const [busy, setBusy] = useState(false);
    const [error, setError] = useState<string | null>(null);
    /** The layout it was ticked for: the next one is another question. */
    const [anyway, setAnyway] = useState<string | null>(null);
    const [forAll, setForAll] = useState<ForAll | null>(null);
    const [each, setEach] = useState<Readonly<Record<string, HandEditChoice>>>({});
    const [overFiles, setOverFiles] = useState(false);
    // The answers were for what one run found.
    const asked = run?.id ?? null;
    const [answered, setAnswered] = useState(asked);
    if (answered !== asked) {
        setAnswered(asked);
        setForAll(null);
        setEach({});
        setOverFiles(false);
    }

    const layout = view.layout!;
    const partly = layout.solver.state === 'PARTLY_SOLVED';
    const live = run !== null && isLiveRun(run.status);
    const things = handEdits.filter((h) => !isFile(h));
    const files = handEdits.filter(isFile);
    const choiceOf = (h: HandEdit): HandEditChoice | undefined => (isFile(h) ? (overFiles ? 'PUT_BACK' : undefined) : forAll === 'EACH' ? each[h.inkId] : (forAll ?? undefined));
    const undecided = handEdits.some((h) => !choiceOf(h));
    const notReady = layout.solver.state === 'NOT_SOLVED' || dirty || live || (partly && anyway !== view.documentId) || undecided;

    async function start(): Promise<void> {
        setBusy(true);
        setError(null);
        try {
            await onStart({ documentId: view.documentId!, buildPartly: partly, handEdits: [...before.filter((b) => !handEdits.some((h) => h.inkId === b.inkId)), ...handEdits.map((h) => ({ inkId: h.inkId, choice: choiceOf(h)! }))] });
        } catch (err) {
            const key = `refusals.${reasonOf(err)}`;
            setError(t.has(key) ? t(key) : words.refusal(err));
        } finally {
            setBusy(false);
        }
    }
    const why = run?.errorCode ? (t.has(`why.${run.detail}`) ? t(`why.${run.detail}`) : errors.has(run.errorCode) ? errors(run.errorCode) : errors('generic', { code: run.errorCode })) : null;

    return (
        <section aria-labelledby={`${id}-folder`} className="space-y-default border-t border-border-subtle pt-default" data-testid="layout-build-place">
            <p className="break-all text-sm font-medium text-content-emphasis" id={`${id}-folder`}>
                {shownText(place.rootPath)}
            </p>
            {place.state === 'MISSING' ? <p className="text-sm text-content-default">{t('folderMissing')}</p> : null}
            {last ? (
                <div className="space-y-tight text-sm text-content-default">
                    <p>{last.number === null ? t('builtBefore', { at: formatDateTime(last.at) }) : t(last.number === view.number ? 'builtThis' : 'builtOther', { number: String(last.number), at: formatDateTime(last.at) })}</p>
                    {last.verdict === 'MATCHED' ? null : <p>{t('notAsPlanned')}</p>}
                    <p className="break-all text-content-muted">{shownText(last.file)}</p>
                </div>
            ) : (
                <p className="text-sm text-content-muted">{t('neverBuilt')}</p>
            )}
            <div role="status" className="text-sm text-content-default">
                {live ? (
                    <p>
                        {t(run.status === 'WAITING_APPROVAL' ? 'waits' : 'working')}{' '}
                        <Link href={engine} className="underline">
                            {t('toEngine')}
                        </Link>
                    </p>
                ) : why ? (
                    <p>{t('stopped', { why })}</p>
                ) : null}
            </div>
            {live ? null : (
                <>
                    {things.length > 0 ? <HandEdits id={id} things={things} words={words} forAll={forAll} each={each} busy={busy} onAll={setForAll} onEach={(inkId, c) => setEach((now) => ({ ...now, [inkId]: c }))} /> : null}
                    {files.length > 0 ? (
                        <div className="space-y-tight">
                            <ul className="list-disc space-y-tight break-all pl-5 text-sm text-content-default">
                                {files.map((f) => (
                                    <li key={f.inkId}>{shownText(f.where)}</li>
                                ))}
                            </ul>
                            <label htmlFor={`${id}-files`} className="flex items-center gap-tight text-sm text-content-default">
                                <Checkbox id={`${id}-files`} checked={overFiles} disabled={busy} onCheckedChange={(v) => setOverFiles(v === true)} />
                                {t('hand.overFiles')}
                            </label>
                        </div>
                    ) : null}
                    {partly && !dirty ? <Anyway id={id} view={view} words={words} ticked={anyway === view.documentId} busy={busy} onTick={(v) => setAnyway(v ? view.documentId : null)} /> : null}
                    <Button variant="primary" disabled={busy || notReady} onClick={() => void start()} aria-describedby={`${id}-folder`}>
                        {t(last ? 'again' : 'build')}
                    </Button>
                    {dirty ? <p className="text-xs text-content-muted">{t('saveFirst')}</p> : layout.solver.state === 'NOT_SOLVED' ? <p className="text-xs text-content-muted">{t('refusals.LAYOUT_NOT_ASSESSED')}</p> : <p className="text-xs text-content-muted">{t('closeFirst')}</p>}
                    {error ? (
                        <p role="alert" className="text-sm text-content-error">
                            {error}
                        </p>
                    ) : null}
                </>
            )}
        </section>
    );
}

/** What of a partly solved layout will not be there, or not as asked, and the author's word that it is built all the same. */
function Anyway({ id, view, words, ticked, busy, onTick }: { id: string; view: LevelLayoutView; words: LayoutWords; ticked: boolean; busy: boolean; onTick: (ticked: boolean) => void }) {
    const t = useTranslations('game.layout.build');
    const missing = unplacedIn(view.layout!);
    const unmet = unmetMusts(view.layout!);
    return (
        <div className="space-y-tight text-sm text-content-default" data-testid="layout-build-anyway">
            <p>{t('partly')}</p>
            <ul className="list-disc space-y-tight pl-5">
                {missing.map((thing) => (
                    <li key={thing}>{t('leftOut', { name: words.nameOf(thing) })}</li>
                ))}
                {unmet.map((r) => (
                    <li key={r.id}>{t('unmet', { rule: words.rule(r) })}</li>
                ))}
            </ul>
            <label htmlFor={`${id}-anyway`} className="flex items-center gap-tight">
                <Checkbox id={`${id}-anyway`} checked={ticked} disabled={busy} onCheckedChange={(v) => onTick(v === true)} />
                {t('anyway')}
            </label>
        </div>
    );
}

function Choice<T extends string>({ id, label, value, options, disabled, onChange }: { id: string; label: string; value: T | null; options: readonly (readonly [T, string])[]; disabled: boolean; onChange: (value: T) => void }) {
    return (
        <div className="space-y-tight">
            <p id={`${id}-of`} className="text-sm text-content-default">
                {label}
            </p>
            <RadioGroup value={value ?? ''} onValueChange={(v) => onChange(v as T)} disabled={disabled} aria-labelledby={`${id}-of`} className="flex flex-wrap gap-default">
                {options.map(([v, text]) => (
                    <label key={v} htmlFor={`${id}-${v}`} className="flex items-center gap-tight text-sm text-content-default">
                        <RadioGroupItem value={v} id={`${id}-${v}`} />
                        {text}
                    </label>
                ))}
            </RadioGroup>
        </div>
    );
}

function HandEdits({ id, things, words, forAll, each, busy, onAll, onEach }: { id: string; things: readonly HandEdit[]; words: LayoutWords; forAll: ForAll | null; each: Readonly<Record<string, HandEditChoice>>; busy: boolean; onAll: (choice: ForAll) => void; onEach: (inkId: string, choice: HandEditChoice) => void }) {
    const t = useTranslations('game.layout.build.hand');
    const [shown, setShown] = useState(HAND_ROWS_SHOWN);
    const lineOf = (h: HandEdit): string => {
        // Something this layout does not hold any more has no name but the one the file gave it.
        const name = words.knows(h.inkId) ? words.nameOf(h.inkId) : shownText(h.where);
        if (h.op === 'CREATE') return t('takenOut', { name });
        if (h.op === 'REMOVE') return t('notInLayout', { name });
        const how = (['position', 'rotation', 'size', 'kind'] as const).filter((f) => h.fields.includes(f)).map((f) => t(`did.${f}`));
        return t('line', { name, how: how.join(', ') });
    };
    const both = [
        ['LEAVE', t('keepMine')],
        ['PUT_BACK', t('takeLayout')],
    ] as const;
    return (
        <div className="space-y-default" data-testid="layout-build-hand">
            <p className="text-sm text-content-default">{t('help')}</p>
            <Choice<ForAll> id={`${id}-all`} label={t('forAll')} value={forAll} options={[...both, ['EACH', t('each')]]} disabled={busy} onChange={onAll} />
            <ul className="space-y-default">
                {things.slice(0, shown).map((h) => (
                    <li key={h.inkId} className="text-sm text-content-default">
                        {forAll === 'EACH' ? <Choice<HandEditChoice> id={`${id}-${h.inkId}`} label={lineOf(h)} value={each[h.inkId] ?? null} options={both} disabled={busy} onChange={(c) => onEach(h.inkId, c)} /> : lineOf(h)}
                    </li>
                ))}
            </ul>
            {things.length > shown ? (
                <Button variant="secondary" size="sm" onClick={() => setShown((n) => n + HAND_ROWS_SHOWN)}>
                    {t('showMore', { shown: String(shown), of: String(things.length) })}
                </Button>
            ) : null}
        </div>
    );
}

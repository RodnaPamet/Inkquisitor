'use client';

/**
 * THE LAYOUT TAB of a LEVEL (Phase 14.3, D77): what stands in it and how those things stand to each other, as lists with
 * buttons, and beside them the level from above. Everything is done in the lists, by keyboard too; the picture shows.
 *
 * What the author changes is held here until they save it, and the save works out the places: a tab switch keeps it, a link
 * away asks first, and a save over somebody else's is refused and says so. WHAT IT NEVER SAYS: that a level with nothing in
 * it is fine, or that a rule holds before the places were worked out again.
 */
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useTranslations } from 'next-intl';
import { inAppLinkOf } from '@/components/bible/use-element-autosave';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { StatusBadge } from '@/components/ui/status-badge';
import { Heading } from '@/components/ui/typography';
import { reasonOf } from '@/lib/bible/api-client';
import { layoutApi, type LayoutAsset, type LevelLayoutView, type TypedSize } from '@/lib/game/layout/api-client';
import { unmetMusts, unplacedIn } from '@/lib/game/layout/check';
import { withModelBeside, withoutThing } from '@/lib/game/layout/edit';
import { partOf, placeOf, ROOM_PARTS, roomPartOf, type LayoutMarker, type LayoutPart, type LayoutPiece, type LayoutRule } from '@/lib/game/layout/schema';
import { BuildPanel } from './BuildPanel';
import { AddRule, AddThing, SizeForm, ThingForm } from './LayoutForms';
import { LayoutPlan } from './LayoutPlan';
import { useLayoutWords, type LayoutWords } from './use-layout-words';

/** Rows of one list drawn at first, and by each "Show more". */
export const LAYOUT_ROWS_SHOWN = 100;
type Thing = LayoutPiece | LayoutMarker;

export interface LayoutTabProps {
    workspaceSlug: string;
    bookId: string;
    levelId: string;
    canEdit: boolean;
    /** The viewer may have it built (`game.run`). */
    canBuild: boolean;
    /** The tab is the one on show. It is read again each time it is opened, unless something in it is not saved. */
    open: boolean;
    /** What has to be done before the level is read: the page's own edits of its fields, saved. */
    beforeRead: () => Promise<unknown>;
}

export function LayoutTab({ workspaceSlug, bookId, levelId, canEdit, canBuild, open, beforeRead }: LayoutTabProps) {
    const t = useTranslations('game.layout');
    const api = useMemo(() => layoutApi(workspaceSlug, bookId, levelId), [workspaceSlug, bookId, levelId]);
    const [view, setView] = useState<LevelLayoutView | null>(null);
    const [failed, setFailed] = useState(false);
    const unsaved = useRef(false);
    const before = useRef(beforeRead);
    useEffect(() => {
        before.current = beforeRead;
    });
    const load = useCallback(() => {
        setFailed(false);
        before.current().then(api.read).then(
            // A read that was overtaken by a save shows nothing older than it, and none takes away what was changed meanwhile.
            (now) => { if (!unsaved.current) setView((shown) => (shown && shown.number > now.number ? shown : now)); },
            () => { if (!unsaved.current) setFailed(true); },
        );
    }, [api]);
    useEffect(() => {
        if (open && !unsaved.current) load();
    }, [open, load]);
    // A build is over. What could not be read shows what it showed.
    const landed = useCallback(() => void api.read().then((now) => { if (!unsaved.current) setView((shown) => (shown && shown.number > now.number ? shown : now)); }, () => undefined), [api]);
    if (failed) {
        return (
            <Card className="space-y-default p-5" role="alert">
                <p className="text-sm text-content-default">{t('loadFailed')}</p>
                <Button variant="secondary" onClick={load}>
                    {t('tryAgain')}
                </Button>
            </Card>
        );
    }
    if (!view) return <p role="status" className="text-sm text-content-muted">{t('loading')}</p>;
    return <LayoutEditor api={api} view={view} setView={setView} canEdit={canEdit} build={canBuild ? { workspaceSlug, bookId } : null} onUnsaved={(is) => { unsaved.current = is; }} onLanded={landed} />;
}

interface LayoutEditorProps {
    api: ReturnType<typeof layoutApi>;
    view: LevelLayoutView;
    setView: (view: LevelLayoutView) => void;
    canEdit: boolean;
    /** Where it is built; null for a viewer who may not. */
    build: { workspaceSlug: string; bookId: string } | null;
    onUnsaved: (unsaved: boolean) => void;
    /** Read it again, unless something is not saved. */
    onLanded: () => void;
}
function LayoutEditor({ api, view, setView, canEdit, build, onUnsaved, onLanded }: LayoutEditorProps) {
    const t = useTranslations('game.layout');
    const { layout } = view;
    /** What the author changed and did not save. Null: nothing. */
    const [draft, setDraft] = useState<LayoutPart | null>(null);
    const [busy, setBusy] = useState(false);
    const [error, setError] = useState<string | null>(null);
    const [conflict, setConflict] = useState(false);
    const [said, setSaid] = useState('');
    const part = useMemo(() => draft ?? (layout ? partOf(layout) : null), [draft, layout]);
    const words = useLayoutWords(view, part);
    const dirty = draft !== null;
    const heading = useRef<HTMLHeadingElement>(null);

    const leave = t('leave');
    useEffect(() => {
        onUnsaved(dirty);
    });
    useEffect(() => {
        if (!dirty) return;
        const onBeforeUnload = (e: BeforeUnloadEvent) => e.preventDefault();
        const onLinkClick = (e: MouseEvent) => {
            if (!inAppLinkOf(e) || window.confirm(leave)) return;
            e.preventDefault();
            e.stopPropagation();
        };
        window.addEventListener('beforeunload', onBeforeUnload);
        document.addEventListener('click', onLinkClick, true);
        return () => {
            window.removeEventListener('beforeunload', onBeforeUnload);
            document.removeEventListener('click', onLinkClick, true);
        };
    }, [dirty, leave]);

    /** One request at a time. A refusal is worded, and what was changed stays. */
    async function act(work: () => Promise<LevelLayoutView>, done: string): Promise<void> {
        setBusy(true);
        setError(null);
        setSaid('');
        try {
            setView(await work());
            setDraft(null);
            setConflict(false);
            setSaid(done);
            // The button that was pressed may be gone with what it was about.
            setTimeout(() => heading.current?.focus(), 0);
        } catch (err) {
            if (reasonOf(err) === 'VERSION_CONFLICT') setConflict(true);
            else setError(words.refusal(err));
        } finally {
            setBusy(false);
        }
    }
    const start = (size?: TypedSize) => act(() => api.start(view.number, size), t('said.started'));
    const save = (next: LayoutPart) => act(() => api.save(view.number, next), t('said.saved'));
    async function keepMine(): Promise<void> {
        await act(async () => api.save((await api.read()).number, part!), t('said.saved'));
    }

    const problem = error ? (
        <p role="alert" className="text-sm text-content-error" data-testid="layout-error">
            {error}
        </p>
    ) : null;

    if (!part || !layout) {
        return (
            <Card className="space-y-default p-5" data-testid="layout-empty">
                <Heading level={2}>{t('title')}</Heading>
                <p className="text-sm text-content-default">{view.number > 0 ? t('unreadable') : t('none')}</p>
                {canEdit ? <p className="text-sm text-content-muted">{t('startHelp')}</p> : null}
                {canEdit && conflict ? <p role="alert" className="text-sm text-content-default">{t('startedElsewhere')}</p> : null}
                {canEdit && !view.sizeUsable ? <SizeForm known={view.size} busy={busy} onStart={(size) => void start(size)} /> : null}
                {canEdit && view.sizeUsable ? (
                    <Button variant="primary" disabled={busy} onClick={() => void start()} id="layout-start">
                        {t('start')}
                    </Button>
                ) : null}
                {problem}
            </Card>
        );
    }

    const change = (next: LayoutPart): void => {
        setSaid('');
        setDraft(next);
    };
    const workedOut = !dirty && layout.solver.state !== 'NOT_SOLVED';
    const things: Thing[] = [...part.markers, ...part.pieces.filter((p) => !roomPartOf(p.id)), ...part.pieces.filter((p) => roomPartOf(p.id))];
    const numbers = new Map(things.filter((s) => !roomPartOf(s.id)).map((s, i) => [s.id, i + 1]));
    const unmet = dirty ? [] : unmetMusts(layout);
    const wishes = dirty ? [] : layout.rules.filter((r) => !r.must && layout.solver.unmet.includes(r.id));
    const unplaced = dirty ? [] : unplacedIn(layout);
    // What the level's entry has and this layout does not, because somebody took it out of here.
    const takenOut = !view.outOfDate && (layout.pieces.filter((p) => roomPartOf(p.id)).length < ROOM_PARTS.length || view.subjects.some((s) => !layout.markers.some((m) => m.elementId === s.elementId && m.relationId === s.relationId)));
    const proposed = things.filter((s) => s.proposedPin !== null);
    const putThing = (next: Thing): void => change({ ...part, pieces: part.pieces.map((p) => (p.id === next.id ? (next as LayoutPiece) : p)), markers: part.markers.map((m) => (m.id === next.id ? (next as LayoutMarker) : m)) });

    return (
        <div className="space-y-section" data-testid="layout-tab">
            <p role="status" className="sr-only">
                {said}
            </p>
            <Card className="space-y-default p-5" data-testid="layout-state">
                <div className="flex flex-wrap items-center justify-between gap-tight">
                    <Heading level={2} ref={heading} tabIndex={-1}>
                        {t('title')}
                    </Heading>
                    <StatusBadge variant={dirty ? 'info' : layout.solver.state === 'SOLVED' ? 'success' : layout.solver.state === 'PARTLY_SOLVED' ? 'warning' : 'neutral'} data-testid="layout-badge">
                        {dirty ? t('states.CHANGED') : t(`states.${layout.solver.state}`)}
                    </StatusBadge>
                </div>
                {dirty ? <p className="text-sm text-content-default">{t('changedHelp')}</p> : null}
                {unmet.length > 0 || unplaced.length > 0 ? (
                    <div className="space-y-tight" data-testid="layout-unmet">
                        <p className="text-sm font-medium text-content-emphasis">{t('unmet')}</p>
                        <ul className="list-disc space-y-tight pl-5 text-sm text-content-default">
                            {unplaced.map((id) => (
                                <li key={id}>{t('unplaced', { name: words.nameOf(id) })}</li>
                            ))}
                            {unmet.map((r) => (
                                <li key={r.id}>{words.rule(r)}</li>
                            ))}
                        </ul>
                    </div>
                ) : null}
                {wishes.length > 0 ? (
                    <div className="space-y-tight" data-testid="layout-wishes">
                        <p className="text-sm font-medium text-content-emphasis">{t('wishesMissed')}</p>
                        <ul className="list-disc space-y-tight pl-5 text-sm text-content-default">
                            {wishes.map((r) => (
                                <li key={r.id}>{words.rule(r)}</li>
                            ))}
                        </ul>
                    </div>
                ) : null}
                {canEdit && conflict ? (
                    <div role="alert" className="space-y-default rounded-lg border border-border-default bg-bg-warning p-4" data-testid="layout-conflict">
                        <p className="text-sm text-content-default">{t('conflict')}</p>
                        <div className="flex flex-wrap gap-tight">
                            <Button variant="secondary" size="sm" disabled={busy} onClick={() => void act(api.read, t('said.reloaded'))}>
                                {t('reloadTheirs')}
                            </Button>
                            {dirty ? (
                                <Button variant="primary" size="sm" disabled={busy} onClick={() => void keepMine()}>
                                    {t('keepMine')}
                                </Button>
                            ) : null}
                        </div>
                    </div>
                ) : null}
                {problem}
                {canEdit ? (
                    <div className="flex flex-wrap gap-tight">
                        <Button variant="primary" disabled={!dirty || busy || conflict} onClick={() => void save(part)} id="layout-save">
                            {t('save')}
                        </Button>
                        <Button variant="secondary" disabled={!dirty || busy} onClick={() => { setDraft(null); setError(null); }}>
                            {t('discard')}
                        </Button>
                        <Button variant="secondary" disabled={busy || conflict} onClick={() => void save({ ...part, seed: (part.seed + 1) % 2_147_483_648 })}>
                            {t('another')}
                        </Button>
                        {takenOut ? (
                            <Button variant="secondary" disabled={busy || dirty || conflict} onClick={() => void start()} id="layout-put-back">
                                {t('putBack')}
                            </Button>
                        ) : null}
                    </div>
                ) : null}
            </Card>
            {view.outOfDate ? (
                <Card className="space-y-default p-5" data-testid="layout-out-of-date">
                    <Heading level={3}>{t('outOfDate.title')}</Heading>
                    <p className="text-sm text-content-default">{t('outOfDate.help')}</p>
                    {view.update ? (
                        <ul className="list-disc space-y-tight pl-5 text-sm text-content-default">
                            {view.update.added.map((s) => (
                                <li key={`${s.elementId}${s.relationId}`}>{t('outOfDate.added', { name: s.name })}</li>
                            ))}
                            {view.update.removed.map((id) => (
                                <li key={id}>{t('outOfDate.removed', { name: words.nameOf(id) })}</li>
                            ))}
                            {view.update.resized ? <li>{t('outOfDate.resized')}</li> : null}
                        </ul>
                    ) : null}
                    {canEdit && view.update ? (
                        <Button variant="secondary" disabled={busy || dirty} onClick={() => void start()} id="layout-update">
                            {t('outOfDate.update')}
                        </Button>
                    ) : null}
                    {canEdit && !view.update ? <SizeForm known={view.size} busy={busy || dirty} onStart={(size) => void start(size)} /> : null}
                    {canEdit && dirty ? <p className="text-xs text-content-muted">{t('saveFirst')}</p> : null}
                </Card>
            ) : null}
            {proposed.length > 0 ? (
                <Card className="space-y-default p-5" data-testid="layout-proposed">
                    <Heading level={3}>{t('proposed.title')}</Heading>
                    <p className="text-sm text-content-default">{t('proposed.help')}</p>
                    <ul className="space-y-default">
                        {proposed.map((s) => (
                            <li key={s.id} className="flex flex-wrap items-center justify-between gap-tight text-sm">
                                <span>{t('proposed.line', { name: words.nameOf(s.id), at: words.at(s.proposedPin!) })}</span>
                                {canEdit ? (
                                    <span className="flex gap-tight">
                                        <Button variant="secondary" size="sm" disabled={busy || dirty} aria-label={t('proposed.rejectNamed', { name: words.nameOf(s.id) })} onClick={() => void act(() => api.decide(view.number, s.id, 'REJECT'), t('said.saved'))}>
                                            {t('proposed.reject')}
                                        </Button>
                                        <Button variant="secondary" size="sm" disabled={busy || dirty} aria-label={t('proposed.acceptNamed', { name: words.nameOf(s.id) })} onClick={() => void act(() => api.decide(view.number, s.id, 'ACCEPT'), t('said.saved'))}>
                                            {t('proposed.accept')}
                                        </Button>
                                    </span>
                                ) : null}
                            </li>
                        ))}
                    </ul>
                    {canEdit && dirty ? <p className="text-xs text-content-muted">{t('saveFirst')}</p> : null}
                </Card>
            ) : null}
            {build ? <BuildPanel {...build} api={api} view={view} dirty={dirty} words={words} onLanded={onLanded} /> : null}
            <div className="grid gap-section 2xl:grid-cols-2">
                {/* While a save is under way nothing here can be changed, and what is half typed stays. */}
                <fieldset disabled={busy} className="min-w-0 space-y-section">
                    <ThingList things={things} numbers={numbers} view={view} part={part} words={words} workedOut={workedOut} canEdit={canEdit} onPut={putThing} onChange={change} />
                    <RuleList part={part} words={words} unmet={workedOut ? new Set(layout.solver.unmet) : null} canEdit={canEdit} onChange={change} />
                </fieldset>
                <div className="min-w-0">
                    <LayoutPlan part={part} numbers={numbers} unmet={new Set(unmet.flatMap((r) => [r.a, r.b]))} />
                </div>
            </div>
        </div>
    );
}

// ─── The lists ─────────────────────────────────────────────────────

/** A long list is drawn a part at a time, and what was just added to it always. */
function useShown(length: number): { drawn: (row: { id: string }, at: number) => boolean; added: (id: string) => void; more: React.ReactNode } {
    const t = useTranslations('game.layout');
    const [shown, setShown] = useState(LAYOUT_ROWS_SHOWN);
    const [last, added] = useState<string | null>(null);
    const more =
        length > shown ? (
            <Button variant="secondary" size="sm" onClick={() => setShown((n) => n + LAYOUT_ROWS_SHOWN)}>
                {t('showMore', { shown: String(shown), of: String(length) })}
            </Button>
        ) : null;
    return { drawn: (row, at) => at < shown || row.id === last, added, more };
}

function ThingList({ things, numbers, view, part, words, workedOut, canEdit, onPut, onChange }: {
    things: readonly Thing[];
    numbers: ReadonlyMap<string, number>;
    view: LevelLayoutView;
    part: LayoutPart;
    words: LayoutWords;
    workedOut: boolean;
    canEdit: boolean;
    onPut: (thing: Thing) => void;
    onChange: (part: LayoutPart) => void;
}) {
    const t = useTranslations('game.layout');
    const [editing, setEditing] = useState<string | null>(null);
    const { drawn, added, more } = useShown(things.length);
    const heading = useRef<HTMLHeadingElement>(null);
    const toHeading = () => setTimeout(() => heading.current?.focus(), 0);
    const backTo = (id: string) => setTimeout(() => document.getElementById(`layout-edit-${id}`)?.focus(), 0);
    const doors = new Map<string, number>();
    for (const m of part.markers) if (m.type === 'EXIT' && m.relationId) doors.set(m.relationId, (doors.get(m.relationId) ?? 0) + 1);
    const subject = (m: LayoutMarker) => view.subjects.find((s) => s.elementId === m.elementId && s.relationId === m.relationId);
    const modelsFor = (s: Thing): LayoutAsset[] => ('type' in s && s.elementId ? view.assets.filter((a) => a.modelOf.includes(s.elementId!) && !part.pieces.some((p) => 'assetId' in p.what && p.what.assetId === a.assetId && part.rules.some((r) => r.a === p.id && r.b === s.id))) : []);

    return (
        <Card className="space-y-default p-5" data-testid="layout-things">
            <Heading level={3} ref={heading} tabIndex={-1}>
                {t('things')}
            </Heading>
            <ul className="divide-y divide-border-subtle">
                {things.filter(drawn).map((s) => {
                    const name = words.nameOf(s.id);
                    const room = roomPartOf(s.id);
                    const about = 'type' in s ? subject(s) : undefined;
                    return (
                        <li key={s.id} className="space-y-tight py-default" data-testid="layout-thing">
                            <p className="text-sm font-medium text-content-emphasis">{numbers.has(s.id) ? t('numberedRow', { n: String(numbers.get(s.id)), name }) : name}</p>
                            <p className="text-sm text-content-muted">
                                {'size' in s ? `${t('sizeLine', { width: String(s.size[0]), height: String(s.size[1]), length: String(s.size[2]) })} ` : s.radius > 0 ? `${t('radiusLine', { radius: String(s.radius) })} ` : ''}
                                {room ? null : words.place(s, workedOut)}
                            </p>
                            {about?.amount != null ? <p className="text-sm text-content-muted">{t('amount', { amount: String(about.amount) })}</p> : null}
                            {about?.needs ? <p className="text-sm text-content-muted">{t('needs', { needs: about.needs })}</p> : null}
                            {'type' in s && s.type === 'EXIT' && s.relationId && doors.get(s.relationId)! > 1 ? <p className="text-sm text-content-muted">{t('sharedDoor')}</p> : null}
                            {canEdit && editing === s.id ? (
                                <ThingForm
                                    thing={s}
                                    name={name}
                                    sized={'size' in s && 'shape' in s.what}
                                    onDone={(next) => { onPut(next); setEditing(null); backTo(s.id); }}
                                    onCancel={() => { setEditing(null); backTo(s.id); }}
                                />
                            ) : canEdit ? (
                                <div className="flex flex-wrap gap-tight">
                                    {room ? null : <Button variant="secondary" size="sm" id={`layout-edit-${s.id}`} aria-label={t('editNamed', { name })} onClick={() => setEditing(s.id)}>
                                        {t('edit')}
                                    </Button>}
                                    {room ? null : s.pin ? (
                                        <Button variant="secondary" size="sm" aria-label={t('unpinNamed', { name })} onClick={() => { onPut({ ...s, pin: null, solved: s.pin }); backTo(s.id); }}>
                                            {t('unpin')}
                                        </Button>
                                    ) : placeOf(s) ? (
                                        <Button variant="secondary" size="sm" aria-label={t('pinNamed', { name })} onClick={() => { onPut({ ...s, pin: s.solved, solved: null }); backTo(s.id); }}>
                                            {t('pin')}
                                        </Button>
                                    ) : null}
                                    {modelsFor(s).map((a) => (
                                        <Button
                                            key={a.assetId}
                                            variant="secondary"
                                            size="sm"
                                            disabled={a.heightMetres === null}
                                            aria-label={t('modelNamed', { asset: a.name, name })}
                                            onClick={() => { onChange(withModelBeside(part, s.id, { assetId: a.assetId, heightMetres: a.heightMetres! }, (b) => crypto.getRandomValues(b as Uint8Array<ArrayBuffer>))); toHeading(); }}
                                        >
                                            {t('model')}
                                        </Button>
                                    ))}
                                    {room === 'floor' ? null : (
                                        <Button variant="secondary" size="sm" aria-label={t('removeNamed', { name })} onClick={() => { onChange(withoutThing(part, s.id)); toHeading(); }}>
                                            {t('remove')}
                                        </Button>
                                    )}
                                </div>
                            ) : null}
                            {canEdit && modelsFor(s).some((a) => a.heightMetres === null) ? <p className="text-xs text-content-muted">{t('modelNoHeight')}</p> : null}
                        </li>
                    );
                })}
            </ul>
            {more}
            {canEdit ? (
                <AddThing
                    subjects={view.subjects}
                    onAdd={(s) => {
                        onChange('type' in s ? { ...part, markers: [...part.markers, s] } : { ...part, pieces: [...part.pieces, s] });
                        added(s.id);
                        setEditing(s.id);
                        setTimeout(() => document.querySelector<HTMLInputElement>('[data-testid="layout-thing-form"] input')?.focus(), 0);
                    }}
                />
            ) : null}
        </Card>
    );
}

function RuleList({ part, words, unmet, canEdit, onChange }: { part: LayoutPart; words: LayoutWords; /** Null while nobody has worked it out. */ unmet: ReadonlySet<string> | null; canEdit: boolean; onChange: (part: LayoutPart) => void }) {
    const t = useTranslations('game.layout');
    const { drawn, added, more } = useShown(part.rules.length);
    const heading = useRef<HTMLHeadingElement>(null);
    const put = (rules: LayoutRule[]) => onChange({ ...part, rules });
    return (
        <Card className="space-y-default p-5" data-testid="layout-rules">
            <Heading level={3} ref={heading} tabIndex={-1}>
                {t('rulesTitle')}
            </Heading>
            {part.rules.length === 0 ? <p className="text-sm text-content-muted">{t('noRules')}</p> : null}
            <ul className="divide-y divide-border-subtle">
                {part.rules.filter(drawn).map((r) => {
                    const sentence = words.rule(r);
                    return (
                        <li key={r.id} className="space-y-tight py-default" data-testid="layout-rule">
                            <p className="text-sm text-content-emphasis">{t(r.must ? 'mustRow' : 'wishRow', { rule: sentence })}</p>
                            {unmet?.has(r.id) ? <p className="text-sm text-content-error">{t('doesNotHold')}</p> : unmet ? <p className="text-sm text-content-muted">{t('holds')}</p> : null}
                            {canEdit ? (
                                <div className="flex flex-wrap gap-tight">
                                    <Button variant="secondary" size="sm" aria-label={t(r.must ? 'makeWishNamed' : 'makeMustNamed', { rule: sentence })} onClick={() => put(part.rules.map((x) => (x.id === r.id ? { ...r, must: !r.must } : x)))}>
                                        {t(r.must ? 'makeWish' : 'makeMust')}
                                    </Button>
                                    <Button variant="secondary" size="sm" aria-label={t('removeNamed', { name: sentence })} onClick={() => { put(part.rules.filter((x) => x.id !== r.id)); setTimeout(() => heading.current?.focus(), 0); }}>
                                        {t('remove')}
                                    </Button>
                                </div>
                            ) : null}
                        </li>
                    );
                })}
            </ul>
            {more}
            {canEdit ? <AddRule part={part} words={words} onAdd={(r) => { added(r.id); put([...part.rules, r]); }} /> : null}
        </Card>
    );
}

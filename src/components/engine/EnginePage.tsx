'use client';

/**
 * A game's Engine page (Phase 13.2, D77): link the folder of an engine project, start a run on it, read each plan and say
 * yes or no, see what became of it, and go back to the copy from before a step (13.3). The tool host does the work, in a process of its own; this page asks the server
 * how it stands while something is under way.
 *
 * WHAT IT NEVER SAYS: that something is done before it was read back, or that nothing happened when nobody knows. Every
 * code is put into words here (`use-engine-words.ts`), and every text a tool gave is drawn by `shownText`.
 *
 * `initial` is null for a viewer without `game.run`: the page says so and shows nothing of the author's computer.
 */
import { useCallback, useEffect, useId, useMemo, useRef, useState } from 'react';
import { useTranslations } from 'next-intl';
import { toast } from 'sonner';
import { formatDateTime } from '@inkquisitor/ui/lib/format-date';
import { EntityDetailLayout } from '@/components/layout/EntityDetailLayout';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { FormField } from '@/components/ui/form-field';
import { Input } from '@/components/ui/input';
import { Modal } from '@/components/ui/modal';
import { RadioGroup, RadioGroupItem } from '@/components/ui/radio-group';
import { StatusBadge, type StatusBadgeVariant } from '@/components/ui/status-badge';
import { Heading } from '@/components/ui/typography';
import { APP_ROUTES } from '@/lib/app-routes';
import { engineApi, type GameProjectView, type GoBack, type ProjectList, type RunList, type RunView, type ToolCallView } from '@/lib/tools/api-client';
import type { Tool } from '@/lib/tools/contract';
import { CHECKPOINTS_LISTED_MAX, isLiveRun, isMovingRollback, PROJECT_LINKS_LISTED_MAX, ROOT_PATH_MAX_CHARS, RUN_CALLS_MAX, RUNS_LISTED_MAX, type RunStatus } from '@/lib/tools/run-vocabulary';
import { shownText } from '@/lib/tools/shown-text';
import { CallCard } from './CallCard';
import { CopyCard } from './CopyCard';
import { ProjectCard } from './ProjectCard';
import { useEngineWords } from './use-engine-words';

/** While something is under way, and while a plan waits for the author (whose approval may lapse, or who may have another window). */
export const ENGINE_POLL_MS = 2_000;
export const ENGINE_WAIT_POLL_MS = 15_000;
/** How many times the page asks again after something was sent to the host that leaves no run: a look, the bible, a check. A look may read every file of a large project (two minutes at most, 13.6). */
export const ENGINE_ERRAND_LOOKS = 65;

const TOOL_CHOICES: readonly Tool[] = ['BLENDER', 'MAYA', 'UNITY', 'UNREAL'];
const RUN_VARIANT: Readonly<Record<RunStatus, StatusBadgeVariant>> = { QUEUED: 'info', RUNNING: 'info', WAITING_APPROVAL: 'warning', WAITING_TOOL: 'info', STOPPED: 'neutral', DONE: 'success', FAILED: 'error' };

export interface EngineInitial {
    projects: ProjectList;
    runs: RunList;
    /** The run to open the page on: the one that is not over, else the newest. */
    run: RunView | null;
}
export interface EnginePageProps {
    workspaceSlug: string;
    book: { id: string; title: string };
    initial: EngineInitial | null;
    /** Not a read-only game. */
    canRun: boolean;
    /** Off Linux: a program has no hard limit on its memory. */
    limitedProtection: boolean;
}

export function EnginePage(props: EnginePageProps) {
    const t = useTranslations('game.engine');
    const breadcrumbs = [{ label: props.book.title, href: APP_ROUTES.book(props.workspaceSlug, props.book.id) }, { label: t('title') }];
    return (
        <EntityDetailLayout id="engine-page" breadcrumbs={breadcrumbs} title={t('title')}>
            {props.initial ? (
                <EngineWorkbench {...props} initial={props.initial} />
            ) : (
                <p className="text-sm text-content-muted" id="engine-not-permitted">
                    {t('notPermitted')}
                </p>
            )}
        </EntityDetailLayout>
    );
}

function EngineWorkbench({ workspaceSlug, book, initial, canRun, limitedProtection }: EnginePageProps & { initial: EngineInitial }) {
    const t = useTranslations('game.engine');
    const words = useEngineWords();
    const api = useMemo(() => engineApi(workspaceSlug, book.id), [workspaceSlug, book.id]);
    const [projects, setProjects] = useState(initial.projects);
    const [runs, setRuns] = useState(initial.runs);
    const [run, setRun] = useState(initial.run);
    const [busy, setBusy] = useState(false);
    /** Counted up after each look, whatever it brought, so that the next one is set. */
    const [looks, setLooks] = useState(0);
    const [errandLooks, setErrandLooks] = useState(0);
    /** The step being read back, and what was known of it when it was asked for. */
    const [checked, setChecked] = useState<{ id: string; knew: string } | null>(null);
    const [unlinking, setUnlinking] = useState<GameProjectView | null>(null);
    const [closing, setClosing] = useState<ToolCallView | null>(null);
    const runHeading = useRef<HTMLHeadingElement>(null);
    /** The run on show, so that an answer about another one is not put in its place. */
    const shown = useRef(run?.id ?? null);

    const show = useCallback((next: RunView | null) => {
        shown.current = next?.id ?? null;
        setRun(next);
    }, []);
    const toRun = () => setTimeout(() => runHeading.current?.focus(), 0);

    const reload = useCallback(async () => {
        const at = shown.current;
        try {
            const [p, r, one] = await Promise.all([api.projects(), api.runs(), at ? api.run(at) : null]);
            setProjects(p);
            setRuns(r);
            if (one && shown.current === at) setRun(one);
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
                setBusy(false);
            }
        },
        [reload, words],
    );
    const sent = () => setErrandLooks(ENGINE_ERRAND_LOOKS);

    const live = [...projects.projects.flatMap((p) => (p.liveRun ? [p.liveRun.status] : [])), ...(run && isLiveRun(run.status) ? [run.status] : [])];
    const movingBack = (run?.checkpoints ?? []).some((c) => isMovingRollback(c.rollback?.state)) || projects.projects.some((p) => isMovingRollback(p.rollback?.state));
    const every = live.some((s) => s !== 'WAITING_APPROVAL') || movingBack || errandLooks > 0 ? ENGINE_POLL_MS : live.length > 0 ? ENGINE_WAIT_POLL_MS : null;
    useEffect(() => {
        if (every === null || busy) return;
        const timer = setTimeout(() => {
            setErrandLooks((n) => Math.max(0, n - 1));
            void reload();
        }, every);
        return () => clearTimeout(timer);
    }, [every, busy, looks, reload]);

    const open = (id: string) => act(async () => show(await api.run(id))).then((ok) => ok && toRun());
    const start = (p: GameProjectView) => act(async () => show(await api.run((await api.start(p.id)).id))).then((ok) => ok && toRun());
    const decide = (call: ToolCallView, decision: 'APPROVED' | 'REFUSED', forRun: boolean) => {
        if (!run || !call.commandSha256 || !call.stateSha256) return;
        const body = { decision, commandSha256: call.commandSha256, stateSha256: call.stateSha256, ...(call.checkpoint ? { checkpointBytes: call.checkpoint.bytes } : {}), ...(forRun ? { forRun } : {}) };
        void act(async () => show(await api.decide(run.id, call.id, body))).then(toRun);
    };
    const check = (call: ToolCallView) =>
        act(async () => {
            if (!run) return;
            await api.check(run.id, call.id);
            setChecked({ id: call.id, knew: JSON.stringify(call.result) });
            sent();
        });

    // The button that was used goes with what it asked, so the copy's own heading takes the focus.
    const toCopy = (id: string) => setTimeout(() => document.getElementById(`engine-copy-${id}`)?.focus(), 0);
    const lookBack = (id: string) => void act(async () => void (run && show(await api.lookBack(run.id, id)))).then(() => toCopy(id));
    const goBack = (said: GoBack) => void act(async () => void (run && show(await api.goBack(run.id, said)))).then(() => toCopy(said.checkpointId));
    const moving = run?.checkpoints.find((c) => c.rollback)?.rollback?.state ?? null;

    // Until something new is known of it, or nobody answered for long enough.
    const checking = checked && errandLooks > 0 && run?.calls.some((c) => c.id === checked.id && JSON.stringify(c.result) === checked.knew) ? checked.id : null;

    return (
        <div className="space-y-section">
            <div className="max-w-prose space-y-tight text-sm text-content-muted">
                <p>{t('intro')}</p>
                <p>{t('trialOnly')}</p>
                {limitedProtection ? <p id="engine-limited-protection">{t('limitedProtection')}</p> : null}
                {canRun ? null : <p id="engine-read-only">{t('readOnly')}</p>}
            </div>

            <section aria-labelledby="engine-projects-title" className="space-y-default">
                <Heading level={2} id="engine-projects-title">
                    {t('projects.title')}
                </Heading>
                {projects.projects.length === 0 ? <p className="text-sm text-content-muted">{t('projects.none')}</p> : null}
                {projects.projects.map((p) => (
                    <ProjectCard
                        key={p.id}
                        project={p}
                        canRun={canRun}
                        busy={busy}
                        onStart={() => void start(p)}
                        onLook={() => void act(async () => void (await api.lookAgain(p.id), sent()))}
                        onUnlink={() => setUnlinking(p)}
                        onAllow={(answers) => void act(async () => void (await api.allow(p.id, answers), sent()))}
                        onWriteBible={() => void act(async () => void (await api.writeBible(p.id), sent()))}
                        onCopies={(folder) => act(async () => void (await api.keepCopiesIn(p.id, folder)))}
                        onShowRun={(id) => void open(id)}
                    />
                ))}
                {projects.truncated ? <p className="text-sm text-content-muted">{t('projects.truncated', { max: PROJECT_LINKS_LISTED_MAX })}</p> : null}
                {canRun ? <LinkForm busy={busy} onLink={(tool, rootPath) => act(async () => void (await api.link(tool, rootPath), sent()))} /> : null}
            </section>

            <section aria-labelledby="engine-runs-title" className="space-y-default">
                <Heading level={2} id="engine-runs-title">
                    {t('runs.title')}
                </Heading>
                {/* Said aloud when it changes, wherever the focus is. */}
                <p role="status" className="sr-only">
                    {run ? t(`runs.statuses.${run.status}`) : ''} {moving ? t(`copies.said.${moving}`) : ''}
                </p>
                {run ? <RunPanel run={run} heading={runHeading} busy={busy} checking={checking} onStop={() => void act(async () => show(await api.stop(run.id)))} onDecide={decide} onCheck={(c) => void check(c)} onClose={setClosing} quietProject={!projects.projects.some((p) => p.id === run.projectLinkId && (p.liveRun || p.rollback))} onLookBack={lookBack} onGoBack={goBack} /> : null}
                {runs.runs.length === 0 ? <p className="text-sm text-content-muted">{t('runs.none')}</p> : null}
                {runs.runs.length > 0 ? (
                    <ul className="space-y-tight" id="engine-runs">
                        {runs.runs.map((r) => (
                            <li key={r.id} className="flex flex-wrap items-center gap-tight">
                                <Button variant="ghost" aria-current={r.id === run?.id ? 'true' : undefined} disabled={busy} onClick={() => void open(r.id)}>
                                    {t('runs.open', { date: formatDateTime(r.createdAt) })}
                                </Button>
                                <StatusBadge variant={RUN_VARIANT[r.status]}>{t(`runs.statuses.${r.status}`)}</StatusBadge>
                            </li>
                        ))}
                    </ul>
                ) : null}
                {runs.truncated ? <p className="text-sm text-content-muted">{t('runs.truncated', { max: RUNS_LISTED_MAX })}</p> : null}
            </section>

            <Modal.Confirm
                showModal={unlinking !== null}
                setShowModal={(v) => (typeof v === 'boolean' && !v ? setUnlinking(null) : undefined)}
                title={t('projects.unlinkTitle')}
                description={t('projects.unlinkHelp')}
                confirmLabel={t('projects.unlink')}
                onConfirm={async () => {
                    if (unlinking) await act(async () => void (await api.unlink(unlinking.id)));
                }}
            />
            <Modal.Confirm
                showModal={closing !== null}
                setShowModal={(v) => (typeof v === 'boolean' && !v ? setClosing(null) : undefined)}
                title={t('call.closeTitle')}
                description={t('call.closeHelp')}
                confirmLabel={t('call.closeUnknown')}
                onConfirm={async () => {
                    if (closing && run) await act(async () => show(await api.close(run.id, closing.id)));
                }}
            />
        </div>
    );
}

function LinkForm({ busy, onLink }: { busy: boolean; onLink: (tool: Tool, rootPath: string) => Promise<boolean> }) {
    const t = useTranslations('game.engine.projects');
    const [tool, setTool] = useState<Tool>('BLENDER');
    const [rootPath, setRootPath] = useState('');
    const id = useId();
    return (
        <Card className="p-default">
            <form
                className="space-y-default"
                onSubmit={(e) => {
                    e.preventDefault();
                    void onLink(tool, rootPath).then((ok) => ok && setRootPath(''));
                }}
            >
                <fieldset className="space-y-tight">
                    <legend className="text-sm font-medium text-content-emphasis">{t('tool')}</legend>
                    <RadioGroup value={tool} onValueChange={(v) => setTool(v as Tool)} aria-label={t('tool')} className="flex flex-wrap gap-default">
                        {TOOL_CHOICES.map((c) => (
                            <label key={c} htmlFor={`${id}-${c}`} className="flex items-center gap-tight text-sm text-content-default">
                                <RadioGroupItem value={c} id={`${id}-${c}`} />
                                {t(`tools.${c}`)}
                            </label>
                        ))}
                    </RadioGroup>
                </fieldset>
                <FormField label={t('path')} description={t('pathHelp')}>
                    <Input id="engine-path" value={rootPath} onChange={(e) => setRootPath(e.target.value)} maxLength={ROOT_PATH_MAX_CHARS} autoComplete="off" spellCheck={false} />
                </FormField>
                <p className="max-w-prose text-xs text-content-muted">{t('writes')}</p>
                <Button type="submit" variant="primary" disabled={busy || rootPath.trim() === ''} id="engine-link">
                    {t('link')}
                </Button>
            </form>
        </Card>
    );
}

interface RunPanelProps {
    run: RunView;
    heading: React.RefObject<HTMLHeadingElement | null>;
    busy: boolean;
    checking: string | null;
    onStop: () => void;
    onDecide: (call: ToolCallView, decision: 'APPROVED' | 'REFUSED', forRun: boolean) => void;
    onCheck: (call: ToolCallView) => void;
    onClose: (call: ToolCallView) => void;
    /** Nothing is under way on its project. */
    quietProject: boolean;
    onLookBack: (checkpointId: string) => void;
    onGoBack: (said: GoBack) => void;
}

function RunPanel({ run, heading, busy, checking, onStop, onDecide, onCheck, onClose, quietProject, onLookBack, onGoBack }: RunPanelProps) {
    const t = useTranslations('game.engine.runs');
    const copies = useTranslations('game.engine.copies');
    return (
        <div className="space-y-default" data-testid="engine-run">
            <div className="flex flex-wrap items-center justify-between gap-tight">
                <Heading level={3} ref={heading} tabIndex={-1}>
                    {t('one', { date: formatDateTime(run.createdAt) })}
                </Heading>
                <div className="flex flex-wrap items-center gap-tight">
                    <StatusBadge variant={RUN_VARIANT[run.status]} data-testid="engine-run-status">
                        {t(`statuses.${run.status}`)}
                    </StatusBadge>
                    {isLiveRun(run.status) ? (
                        <Button variant="secondary" disabled={busy} onClick={onStop} id="engine-stop">
                            {t('stop')}
                        </Button>
                    ) : null}
                </div>
            </div>
            {run.stopReason ? <p className="text-sm text-content-default">{t(`stopReasons.${run.stopReason}`)}</p> : null}
            {run.goal ? (
                <p className="whitespace-pre-wrap text-sm text-content-default">
                    {t('goal')}: {shownText(run.goal)}
                </p>
            ) : null}
            {run.buildAllowed ? <p className="text-sm text-content-muted">{t('buildAllowed')}</p> : null}
            {run.status === 'QUEUED' ? <p className="text-sm text-content-muted">{t('waitingForHost')}</p> : null}
            {run.calls.length === 0 && run.status !== 'QUEUED' ? <p className="text-sm text-content-muted">{t('noSteps')}</p> : null}
            {run.calls.map((call) => (
                <CallCard key={call.id} call={call} deciding={run.status === 'WAITING_APPROVAL'} busy={busy} checking={checking === call.id} onDecide={onDecide} onCheck={onCheck} onClose={onClose} />
            ))}
            {run.callsTruncated ? <p className="text-sm text-content-muted">{t('callsTruncated', { max: RUN_CALLS_MAX })}</p> : null}
            {run.checkpoints.length > 0 ? (
                <section aria-labelledby="engine-copies-title" className="space-y-default">
                    <Heading level={3} as="h4" id="engine-copies-title">
                        {copies('title')}
                    </Heading>
                    {run.checkpoints.map((c) => (
                        <CopyCard key={c.id} copy={c} position={run.calls.find((call) => call.checkpointId === c.id)?.position ?? null} busy={busy} quiet={quietProject && !isLiveRun(run.status)} onLook={onLookBack} onGo={onGoBack} />
                    ))}
                    {run.checkpointsTruncated ? <p className="text-sm text-content-muted">{copies('truncated', { max: CHECKPOINTS_LISTED_MAX })}</p> : null}
                </section>
            ) : null}
        </div>
    );
}

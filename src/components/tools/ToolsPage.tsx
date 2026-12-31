'use client';

/**
 * The Tools page (Phase 13.4, D77, D79): one card a tool, one row a version, in words. The page asks for one look when it
 * is opened; after that only the author does. While a look is under way it reads how it stands.
 *
 * WHAT IT NEVER SAYS: that a program is missing from the computer. "Not found" is where we looked, no more. What nobody
 * asked is "not checked", and no colour says anything a word beside it does not.
 */
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useTranslations } from 'next-intl';
import { toast } from 'sonner';
import { formatDateTime } from '@inkquisitor/ui/lib/format-date';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { FormField } from '@/components/ui/form-field';
import { Input } from '@/components/ui/input';
import { Modal } from '@/components/ui/modal';
import { StatusBadge, type StatusBadgeVariant } from '@/components/ui/status-badge';
import { Heading } from '@/components/ui/typography';
import { BibleApiError, reasonOf } from '@/lib/bible/api-client';
import { blenderSupport } from '@/lib/tools/adapters/blender/version';
import type { Tool } from '@/lib/tools/contract';
import { MAKERS_PAGE } from '@/lib/tools/found-vocabulary';
import { ROOT_PATH_MAX_CHARS, type ConnectionState } from '@/lib/tools/run-vocabulary';
import { shownText } from '@/lib/tools/shown-text';
import { toolsApi, type FoundProgramView, type ToolsView } from '@/lib/tools/tools-api';

export const TOOLS_POLL_MS = 2_000;
/** After this many, it asks less often: the part that looks is not there, or works on something else. */
export const TOOLS_QUICK_POLLS = 30;
export const TOOLS_SLOW_POLL_MS = 15_000;

const VARIANT: Readonly<Record<ConnectionState, StatusBadgeVariant>> = { FOUND: 'success', READY: 'success', NEEDS_REVIEW: 'success', UNSUPPORTED: 'warning', NOT_FOUND: 'warning', OFF: 'neutral' };

function useRefusal(): (err: unknown) => string {
    const t = useTranslations('game.tools.refusals');
    return useCallback(
        (err) => {
            const reason = reasonOf(err);
            const problem = err instanceof BibleApiError && reason === 'PATH_INVALID' ? String((err.details as { problem?: unknown } | undefined)?.problem) : null;
            const key = problem ? `path.${problem}` : String(reason);
            return t.has(key) ? t(key) : t('generic');
        },
        [t],
    );
}

export function ToolsPage({ workspaceSlug, initial, libraryOn = false }: { workspaceSlug: string; initial: ToolsView; libraryOn?: boolean }) {
    const t = useTranslations('game.tools');
    const refusal = useRefusal();
    const api = useMemo(() => toolsApi(workspaceSlug), [workspaceSlug]);
    const [view, setView] = useState(initial);
    const [busy, setBusy] = useState(false);
    const [reads, setReads] = useState(0);
    const [choosing, setChoosing] = useState<Tool | null>(null);
    const [library, setLibrary] = useState(libraryOn);

    const reload = useCallback(async () => {
        try {
            setView(await api.read());
        } catch {
            // What is shown stays; the next reading tries again.
        } finally {
            setReads((n) => n + 1);
        }
    }, [api]);

    const act = useCallback(
        async (work: () => Promise<unknown>): Promise<boolean> => {
            setBusy(true);
            setReads(0);
            try {
                await work();
                return true;
            } catch (err) {
                toast.error(refusal(err));
                return false;
            } finally {
                await reload();
                setBusy(false);
            }
        },
        [reload, refusal],
    );

    // Opening the page is one look, and drawing it again is none.
    const opened = useRef(false);
    useEffect(() => {
        if (opened.current) return;
        opened.current = true;
        void api
            .look()
            .catch(() => undefined)
            .then(reload);
    }, [api, reload]);

    const { open } = view.look;
    useEffect(() => {
        if (!open || busy) return;
        const timer = setTimeout(() => void reload(), reads < TOOLS_QUICK_POLLS ? TOOLS_POLL_MS : TOOLS_SLOW_POLL_MS);
        return () => clearTimeout(timer);
    }, [open, busy, reads, reload]);

    const { status, finishedAt } = view.look;
    const said = open ? t('looking') : status === 'FAILED' ? t('lookFailed') : finishedAt ? t('lookedAt', { date: formatDateTime(finishedAt) }) : t('neverLooked');
    return (
        <div className="space-y-section">
            <div className="space-y-default">
                <p className="max-w-prose text-sm text-content-muted">{t('intro')}</p>
                <div className="flex flex-wrap items-center gap-tight">
                    <Button variant="primary" disabled={busy || open} onClick={() => void act(api.look)} id="tools-look">
                        {t('look')}
                    </Button>
                    <p role="status" className="text-sm text-content-default" id="tools-look-state">
                        {said}
                    </p>
                </div>
                {open && status === 'QUEUED' && reads > 3 ? <p className="max-w-prose text-sm text-content-muted">{t('waiting')}</p> : null}
            </div>
            {view.tools.map(({ tool, programs, truncated }) => (
                <Card key={tool} className="space-y-default p-default" data-testid={`tool-${tool}`}>
                    <div className="flex flex-wrap items-center justify-between gap-tight">
                        <Heading level={2} id={`tool-title-${tool}`}>
                            {t(`names.${tool}`)}
                        </Heading>
                        <a href={MAKERS_PAGE[tool].url} target="_blank" rel="noopener noreferrer" className="text-sm font-medium text-content-brand hover:underline">
                            {t('makersPage', { maker: MAKERS_PAGE[tool].maker })}
                        </a>
                    </div>
                    {programs.length === 0 ? (
                        <div className="max-w-prose space-y-tight text-sm">
                            <p className="text-content-default">{finishedAt ? t('none') : t('noneYet')}</p>
                            {finishedAt ? <p className="text-content-muted">{t('noneHelp')}</p> : null}
                        </div>
                    ) : (
                        <ul className="space-y-default" aria-labelledby={`tool-title-${tool}`}>
                            {programs.map((p) => (
                                <ProgramRow key={p.id} tool={tool} program={p} signatures={view.signatures} busy={busy} onUse={(use) => void act(() => api.use(p.id, use))} />
                            ))}
                        </ul>
                    )}
                    {truncated ? <p className="text-sm text-content-muted">{t('truncated', { max: programs.length })}</p> : null}
                    {view.look.notes
                        .filter((n) => n.startsWith(`${tool}_`))
                        .map((n) => (
                            <p key={n} className="max-w-prose text-sm text-content-muted" data-testid="tool-note">
                                {t(`notes.${n.endsWith('_PLACE_FAILED') ? 'PLACE_FAILED' : n.endsWith('_CUT') ? 'CUT' : n}`)}
                            </p>
                        ))}
                    {tool === 'BLENDER' && view.signatures ? <p className="max-w-prose text-sm text-content-muted">{t('limitedProtection')}</p> : null}
                    {tool === 'MAYA' ? <p className="max-w-prose text-sm text-content-muted">{t('mayaLicence')}</p> : null}
                    <Button variant="secondary" disabled={busy} onClick={() => setChoosing(tool)} aria-label={t('chooseNamed', { tool: t(`names.${tool}`) })}>
                        {t('choose')}
                    </Button>
                </Card>
            ))}
            <Card className="space-y-default p-default" data-testid="tools-library">
                <Heading level={2}>{t('library.title')}</Heading>
                <p className="max-w-prose text-sm text-content-muted">{t('library.help')}</p>
                <p aria-live="polite" className="text-sm text-content-default" id="tools-library-state">
                    {t(library ? 'library.on' : 'library.off')}
                </p>
                <Button variant="secondary" disabled={busy} onClick={() => void act(async () => setLibrary((await api.library(!library)).on))} id="tools-library-switch">
                    {t(library ? 'library.turnOff' : 'library.turnOn')}
                </Button>
            </Card>
            {choosing ? <ChooseDialog key={choosing} tool={choosing} busy={busy} onClose={() => setChoosing(null)} onChoose={(path) => act(() => api.choose(choosing, path))} /> : null}
        </div>
    );
}

function ProgramRow({ tool, program: p, signatures, busy, onUse }: { tool: Tool; program: FoundProgramView; signatures: boolean; busy: boolean; onUse: (use: boolean) => void }) {
    const t = useTranslations('game.tools');
    const version = p.toolVersion ? shownText(p.toolVersion) : t('notChecked');
    const waiting = p.state === 'NOT_FOUND' && p.lastSeenAt === null && p.problem === null;
    const name = p.toolVersion ? t('versionNamed', { tool: t(`names.${tool}`), version }) : shownText(p.executable);
    const off = p.state === 'OFF';
    const support = tool === 'BLENDER' && p.toolVersion ? blenderSupport(p.toolVersion) : 'YES';
    const facts: Array<[string, string]> = [
        ['found', t(`foundBy.${p.foundBy ?? 'NONE'}`)],
        ['version', version],
        ['publisher', p.publisherChecked ? t('publisher.yes') : signatures ? t('publisher.no') : t('publisher.noneHere')],
        ['bridge', p.bridge ? shownText(p.bridge) : t('notChecked')],
        ['connected', p.state === 'NEEDS_REVIEW' ? t('connected.NEEDS_REVIEW') : p.lastAnswerAt ? t('connected.yes') : t('notChecked')],
        ['lastAnswer', p.lastAnswerAt ? formatDateTime(p.lastAnswerAt) : t('notChecked')],
        ['checked', p.checked.commands > 0 ? t('checkedCount', p.checked) : t('notChecked')],
    ];
    return (
        <li className="space-y-tight border-t border-border-subtle pt-default" data-testid="tool-program">
            <div className="flex flex-wrap items-center justify-between gap-tight">
                <StatusBadge variant={waiting ? 'info' : VARIANT[p.state]}>{waiting ? t('notLookedYet') : t(`states.${p.state}`)}</StatusBadge>
                <Button variant="secondary" disabled={busy} onClick={() => onUse(off)} aria-label={off ? t('turnOnNamed', { program: name }) : t('turnOffNamed', { program: name })}>
                    {off ? t('turnOn') : t('turnOff')}
                </Button>
            </div>
            <dl className="grid gap-tight text-sm sm:grid-cols-2">
                <div className="sm:col-span-2">
                    <dt className="text-content-muted">{t('facts.path')}</dt>
                    <dd className="break-all text-content-default">{shownText(p.executable)}</dd>
                </div>
                {facts.map(([key, value]) => (
                    <div key={key}>
                        <dt className="text-content-muted">{t(`facts.${key}`)}</dt>
                        <dd className="text-content-default">{value}</dd>
                    </div>
                ))}
            </dl>
            {p.problem && t.has(`problems.${p.problem}`) ? <p className="max-w-prose text-sm text-content-default">{t(`problems.${p.problem}`)}</p> : null}
            {support !== 'YES' ? <p className="max-w-prose text-sm text-content-default">{t(`blenderVersion.${support}`)}</p> : null}
            {signatures && !p.publisherChecked && !p.chosenByAuthor && p.foundBy && p.state !== 'NOT_FOUND' ? <p className="max-w-prose text-sm text-content-default">{t('publisher.chooseFirst')}</p> : null}
            {p.state === 'NOT_FOUND' && p.lastSeenAt ? <p className="text-sm text-content-muted">{t('goneSince', { date: formatDateTime(p.lastSeenAt) })}</p> : null}
        </li>
    );
}

function ChooseDialog({ tool, busy, onClose, onChoose }: { tool: Tool; busy: boolean; onClose: () => void; onChoose: (path: string) => Promise<boolean> }) {
    const t = useTranslations('game.tools');
    const [path, setPath] = useState('');
    const title = t('chooseTitle', { tool: t(`names.${tool}`) });
    return (
        <Modal showModal setShowModal={(v) => (typeof v === 'boolean' && !v ? onClose() : undefined)} title={title} description={t('chooseHelp')}>
            <Modal.Header title={title} description={t('chooseHelp')} />
            <Modal.Form
                id="tool-choose-form"
                onSubmit={(e) => {
                    e.preventDefault();
                    void onChoose(path).then((ok) => ok && onClose());
                }}
            >
                <Modal.Body>
                    <FormField label={t('choosePath')} description={t(`examples.${tool}`)}>
                        <Input id="tool-choose-path" value={path} onChange={(e) => setPath(e.target.value)} maxLength={ROOT_PATH_MAX_CHARS} autoComplete="off" spellCheck={false} />
                    </FormField>
                </Modal.Body>
                <Modal.Actions>
                    <Button type="button" variant="secondary" onClick={onClose}>
                        {t('cancel')}
                    </Button>
                    <Button type="submit" variant="primary" disabled={busy || path.trim() === ''}>
                        {t('chooseSave')}
                    </Button>
                </Modal.Actions>
            </Modal.Form>
        </Modal>
    );
}

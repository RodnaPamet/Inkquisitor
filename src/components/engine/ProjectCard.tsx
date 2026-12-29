'use client';

/**
 * One linked folder (Phase 13.2, D77): where it is, the program it is worked on with, both in full; what may start on it;
 * and the two questions about what Inkquisitor may keep in it. Both are no until the author says yes, and each says what a
 * yes makes public.
 */
import { useId } from 'react';
import { useTranslations } from 'next-intl';
import { formatDateTime } from '@inkquisitor/ui/lib/format-date';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { Checkbox } from '@/components/ui/checkbox';
import { StatusBadge } from '@/components/ui/status-badge';
import { Heading } from '@/components/ui/typography';
import type { GameProjectView } from '@/lib/tools/api-client';
import { shownText } from '@/lib/tools/shown-text';

export interface ProjectCardProps {
    project: GameProjectView;
    canRun: boolean;
    busy: boolean;
    onStart: () => void;
    onLook: () => void;
    onUnlink: () => void;
    onAllow: (answers: { filesAllowed: boolean; bibleAllowed: boolean }) => void;
    onWriteBible: () => void;
    onShowRun: (runId: string) => void;
}

function Question({ label, help, checked, disabled, onChange }: { label: string; help: string; checked: boolean; disabled: boolean; onChange: (yes: boolean) => void }) {
    const id = useId();
    return (
        <div className="flex items-start gap-tight">
            <Checkbox id={id} aria-describedby={`${id}-help`} checked={checked} disabled={disabled} onCheckedChange={(v) => onChange(v === true)} />
            <div className="min-w-0">
                <label htmlFor={id} className="text-sm text-content-emphasis">
                    {label}
                </label>
                <p id={`${id}-help`} className="text-xs text-content-muted">
                    {help}
                </p>
            </div>
        </div>
    );
}

export function ProjectCard({ project: p, canRun, busy, onStart, onLook, onUnlink, onAllow, onWriteBible, onShowRun }: ProjectCardProps) {
    const t = useTranslations('game.engine.projects');
    // Our own files and another run wait until the one that is not over has ended.
    const quiet = canRun && !busy && !p.liveRun;
    const shown = p.liveRun?.id ?? p.unsettled?.runId;
    return (
        <Card className="space-y-default p-default" data-testid="engine-project">
            <div className="flex flex-wrap items-center justify-between gap-tight">
                <Heading level={3}>{t(`tools.${p.tool}`)}</Heading>
                <StatusBadge variant={p.state === 'LINKED' ? (p.looked ? 'success' : 'info') : 'warning'}>{p.state === 'LINKED' && !p.looked ? t('notLooked') : t(`states.${p.state}`)}</StatusBadge>
            </div>
            <dl className="space-y-tight text-sm">
                <div>
                    <dt className="text-content-muted">{t('path')}</dt>
                    <dd className="break-all text-content-default">{shownText(p.rootPath)}</dd>
                </div>
                <div>
                    <dt className="text-content-muted">{t('program')}</dt>
                    <dd className="break-all text-content-default">{p.program ? `${shownText(p.program.executable)}, ${t('programVersion', { version: shownText(p.program.toolVersion) })}` : t('noProgram')}</dd>
                </div>
            </dl>
            {p.state === 'MISSING' || p.state === 'MOVED' ? <p className="text-sm text-content-default">{t(`stateHelp.${p.state}`)}</p> : null}
            {p.liveRun ? <p className="text-sm text-content-default">{t('running')}</p> : p.unsettled ? <p className="text-sm text-content-default">{t('unsettled')}</p> : null}
            <div className="flex flex-wrap gap-tight">
                {shown ? (
                    <Button variant="secondary" onClick={() => onShowRun(shown)}>
                        {t('showRun')}
                    </Button>
                ) : null}
                <Button variant="primary" disabled={!quiet || p.state !== 'LINKED'} onClick={onStart}>
                    {t('start')}
                </Button>
                <Button variant="secondary" disabled={!quiet} onClick={onLook}>
                    {t('look')}
                </Button>
                {/* Letting go is allowed on a read-only game: it writes nothing of the game's. */}
                <Button variant="secondary" disabled={busy || p.liveRun !== null || p.unsettled !== null} onClick={onUnlink}>
                    {t('unlink')}
                </Button>
            </div>
            <fieldset className="space-y-tight" disabled={!quiet}>
                <legend className="text-sm font-medium text-content-emphasis">{t('folder.title')}</legend>
                <Question label={t('folder.files')} help={t('folder.filesHelp')} checked={p.filesAllowed} disabled={!quiet} onChange={(yes) => onAllow({ filesAllowed: yes, bibleAllowed: yes && p.bibleAllowed })} />
                <Question label={t('folder.bible')} help={t('folder.bibleHelp')} checked={p.bibleAllowed} disabled={!quiet || !p.filesAllowed} onChange={(yes) => onAllow({ filesAllowed: true, bibleAllowed: yes })} />
                <p className="text-xs text-content-muted">{t('folder.off')}</p>
                {p.bibleAllowed ? (
                    <div className="flex flex-wrap items-center gap-tight">
                        <Button variant="secondary" disabled={!quiet || p.state !== 'LINKED'} onClick={onWriteBible}>
                            {t('folder.write')}
                        </Button>
                        <span className="text-xs text-content-muted">{p.bibleWrittenAt ? t('folder.written', { date: formatDateTime(p.bibleWrittenAt) }) : t('folder.notWritten')}</span>
                    </div>
                ) : null}
            </fieldset>
        </Card>
    );
}

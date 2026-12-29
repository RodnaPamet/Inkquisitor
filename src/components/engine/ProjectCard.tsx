'use client';

/**
 * One linked folder (Phase 13.2, D77): where it is, the program it is worked on with, both in full; what may start on it;
 * and the two questions about what Inkquisitor may keep in it. Both are no until the author says yes, and each says what a
 * yes makes public. Since 13.3, where the copies to go back to are kept, and that they are not encrypted.
 */
import { useId, useState } from 'react';
import { useTranslations } from 'next-intl';
import { formatDateTime } from '@inkquisitor/ui/lib/format-date';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { Checkbox } from '@/components/ui/checkbox';
import { FormField } from '@/components/ui/form-field';
import { Input } from '@/components/ui/input';
import { StatusBadge } from '@/components/ui/status-badge';
import { Heading } from '@/components/ui/typography';
import type { GameProjectView } from '@/lib/tools/api-client';
import { ROOT_PATH_MAX_CHARS } from '@/lib/tools/run-vocabulary';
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
    /** Null: the app's own data. True once it was taken. */
    onCopies: (folder: string | null) => Promise<boolean>;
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

export function ProjectCard({ project: p, canRun, busy, onStart, onLook, onUnlink, onAllow, onWriteBible, onCopies, onShowRun }: ProjectCardProps) {
    const t = useTranslations('game.engine.projects');
    // Our own files and another run wait until the one that is not over has ended.
    const idle = canRun && !busy && !p.liveRun;
    const quiet = idle && !p.rollback;
    const shown = p.liveRun?.id ?? p.rollback?.runId ?? p.unsettled?.runId;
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
            {p.liveRun ? <p className="text-sm text-content-default">{t('running')}</p> : p.rollback ? <p className="text-sm text-content-default">{t('rollback')}</p> : p.unsettled ? <p className="text-sm text-content-default">{t('unsettled')}</p> : null}
            <div className="flex flex-wrap gap-tight">
                {shown ? (
                    <Button variant="secondary" onClick={() => onShowRun(shown)}>
                        {t('showRun')}
                    </Button>
                ) : null}
                <Button variant="primary" disabled={!quiet || p.state !== 'LINKED'} onClick={onStart}>
                    {t('start')}
                </Button>
                {/* Allowed while it is being put back: that is what ends a going back that was cut off. */}
                <Button variant="secondary" disabled={!idle} onClick={onLook}>
                    {t('look')}
                </Button>
                {/* Letting go is allowed on a read-only game: it writes nothing of the game's. */}
                <Button variant="secondary" disabled={busy || p.liveRun !== null || p.unsettled !== null || (p.rollback !== null && p.state === 'LINKED')} onClick={onUnlink}>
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
            <Copies folder={p.checkpointRoot} quiet={quiet} onCopies={onCopies} />
        </Card>
    );
}

function Copies({ folder, quiet, onCopies }: { folder: string | null; quiet: boolean; onCopies: (folder: string | null) => Promise<boolean> }) {
    const t = useTranslations('game.engine.projects.copies');
    const [typed, setTyped] = useState('');
    const id = useId();
    return (
        <form
            aria-labelledby={id}
            className="space-y-tight"
            onSubmit={(e) => {
                e.preventDefault();
                void onCopies(typed).then((ok) => ok && setTyped(''));
            }}
        >
            <p id={id} className="text-sm font-medium text-content-emphasis">
                {t('title')}
            </p>
            <div className="max-w-prose space-y-tight text-xs text-content-muted">
                <p>{t('help')}</p>
                <p>{t('notEncrypted')}</p>
                <p>{t('deleted')}</p>
            </div>
            <dl className="text-sm">
                <dt className="text-content-muted">{t('where')}</dt>
                <dd className="break-all text-content-default">{folder === null ? t('appData') : shownText(folder)}</dd>
            </dl>
            <FormField label={t('folder')} description={t('folderHelp')}>
                <Input id={`${id}-path`} value={typed} onChange={(e) => setTyped(e.target.value)} maxLength={ROOT_PATH_MAX_CHARS} autoComplete="off" spellCheck={false} disabled={!quiet} />
            </FormField>
            <div className="flex flex-wrap gap-tight">
                <Button type="submit" variant="secondary" disabled={!quiet || typed.trim() === ''}>
                    {t('use')}
                </Button>
                {folder === null ? null : (
                    <Button variant="secondary" disabled={!quiet} onClick={() => void onCopies(null)}>
                        {t('useAppData')}
                    </Button>
                )}
            </div>
        </form>
    );
}

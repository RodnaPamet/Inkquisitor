'use client';

/**
 * One copy of the project, and the way back to it (Phase 13.3, D78): what changed in the project after it was made, what
 * going back would do, the author's choice for each file that is not as the step left it, and what became of it.
 *
 * NOTHING IS PUT BACK FROM A LIST THAT WAS NOT READ: the host looks first, and the yes names exactly what is shown here.
 * A file changed since has no answer until the author gives one, and the button waits for all of them. Paths are drawn by
 * `shownText`. It says "changed during this step", never who changed it: nobody can tell.
 */
import { useId, useState } from 'react';
import { useTranslations } from 'next-intl';
import { formatDateTime } from '@inkquisitor/ui/lib/format-date';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { RadioGroup, RadioGroupItem } from '@/components/ui/radio-group';
import { StatusBadge, type StatusBadgeVariant } from '@/components/ui/status-badge';
import { Heading } from '@/components/ui/typography';
import type { CheckpointView, GoBack } from '@/lib/tools/api-client';
import { countOf, type FilesNamed, type RollbackChoice, type RollbackDid, type RollbackShown } from '@/lib/tools/checkpoint-view';
import { checkpointAtMost } from '@/lib/tools/run-vocabulary';
import { shownText } from '@/lib/tools/shown-text';
import { Rows, ROWS_SHOWN } from './CallCard';
import { useCount, useFileSize } from './use-figures';
import { WhyRefused } from './WhyRefused';

const VARIANT: Readonly<Record<string, StatusBadgeVariant>> = { WRITING: 'info', READY: 'success', INCOMPLETE: 'warning', ROLLED_BACK: 'neutral', PRUNED: 'neutral' };

/** A list that may have been cut, with how many it holds in all. */
function Named({ title, files, id }: { title: string; files: FilesNamed; id: string }) {
    const t = useTranslations('game.engine.copies');
    const n = useCount();
    return (
        <>
            <Rows id={id} title={title} rows={files.names} />
            {files.more > 0 ? <p className="text-sm text-content-muted">{t('more', { count: n(files.more) })}</p> : null}
        </>
    );
}

const NONE: FilesNamed = { names: [], more: 0 };
/** Files whose old content was left in Git and is not there any more. */
function Lost({ title, files, id }: { title: string; files: FilesNamed | undefined; id: string }) {
    const t = useTranslations('game.engine.copies');
    if (!files || countOf(files) === 0) return null;
    return (
        <>
            <Named id={id} title={title} files={files} />
            <p className="text-sm text-content-warning">{t('lostHelp')}</p>
        </>
    );
}

function Seen({ copy }: { copy: CheckpointView }) {
    const t = useTranslations('game.engine.copies');
    const n = useCount();
    const id = useId();
    const { seen } = copy;
    if (copy.kind !== 'BATCH' || (copy.state !== 'READY' && copy.state !== 'ROLLED_BACK')) return null;
    if (!seen) return <p className="text-sm text-content-default">{t('seenUnknown')}</p>;
    if (seen.sent === false) return <p className="text-sm text-content-default">{t('seenNotSent')}</p>;
    if (seen.changed === 0) return <p className="text-sm text-content-muted">{t('seenNone')}</p>;
    const rows = (declared: boolean) => seen.changes.filter((c) => c.declared === declared).map((c) => `${c.path} (${t(`did.${c.did}`)})`);
    return (
        <div className="space-y-tight">
            {seen.undeclared > 0 ? (
                <>
                    <Rows id={`${id}-undeclared`} title={t('undeclared', { count: seen.undeclared })} rows={rows(false)} />
                    <p className="text-sm text-content-muted">{t('undeclaredHelp')}</p>
                </>
            ) : null}
            <Rows id={`${id}-declared`} title={t('declared', { count: seen.changed - seen.undeclared })} rows={rows(true)} />
            {seen.more > 0 ? <p className="text-sm text-content-muted">{t('more', { count: n(seen.more) })}</p> : null}
            <Lost id={`${id}-lost`} title={t('lostSeen', { count: countOf(seen.lost ?? NONE) })} files={seen.lost} />
        </div>
    );
}

function Answer({ label, value, back, keep, disabled, onChange }: { label: string; value: RollbackChoice | null; back: string; keep: string; disabled: boolean; onChange: (c: RollbackChoice) => void }) {
    const id = useId();
    return (
        <div className="space-y-tight">
            <p id={`${id}-file`} className="break-all text-sm text-content-emphasis">
                {label}
            </p>
            <RadioGroup value={value ?? ''} onValueChange={(v) => onChange(v as RollbackChoice)} disabled={disabled} aria-labelledby={`${id}-file`} className="flex flex-wrap gap-default">
                {(['KEEP_MINE', 'PUT_BACK'] as const).map((c) => (
                    <label key={c} htmlFor={`${id}-${c}`} className="flex items-center gap-tight text-sm text-content-default">
                        <RadioGroupItem value={c} id={`${id}-${c}`} />
                        {c === 'KEEP_MINE' ? keep : back}
                    </label>
                ))}
            </RadioGroup>
        </div>
    );
}

function Shown({ shown, busy, onLook, onGo }: { shown: RollbackShown; busy: boolean; onLook: () => void; onGo: (said: Omit<GoBack, 'checkpointId'>) => void }) {
    const t = useTranslations('game.engine.copies');
    const n = useCount();
    const size = useFileSize();
    const id = useId();
    const [files, setFiles] = useState<Record<string, RollbackChoice>>({});
    const [others, setOthers] = useState<RollbackChoice | null>(null);
    const [all, setAll] = useState(false);
    const conflicts = shown.items.filter((i) => i.conflict);
    const plain = (does: 'PUT_BACK' | 'TAKE_AWAY') => shown.items.filter((i) => !i.conflict && i.does === does).map((i) => i.path);
    const [back, away] = [plain('PUT_BACK'), plain('TAKE_AWAY')];
    const answered = others !== null || (shown.conflicts === conflicts.length && conflicts.every((c) => Object.hasOwn(files, c.path)));
    const isBlocked = countOf(shown.blocked) > 0;
    return (
        <div className="space-y-default">
            {shown.again ? <p className="text-sm text-content-warning">{t('again')}</p> : null}
            <Rows id={`${id}-back`} title={t('back', { count: back.length })} rows={back} />
            <Rows id={`${id}-away`} title={t('away', { count: away.length })} rows={away} />
            {conflicts.length > 0 ? (
                <div role="group" aria-labelledby={`${id}-conflicts`} className="space-y-default">
                    <p id={`${id}-conflicts`} className="text-sm font-medium text-content-emphasis">
                        {t('conflictTitle', { count: shown.conflicts })}
                    </p>
                    <p className="max-w-prose text-sm text-content-muted">{shown.leftKnown ? t('conflictHelp') : t('leftUnknown')} {t('notLost')}</p>
                    {conflicts.slice(0, all ? conflicts.length : ROWS_SHOWN).map((c) => (
                        <Answer key={c.path} label={shownText(c.path)} value={files[c.path] ?? null} keep={t('keepMine')} back={c.does === 'TAKE_AWAY' ? t('takeAway') : t('putBack')} disabled={busy} onChange={(v) => setFiles((f) => ({ ...f, [c.path]: v }))} />
                    ))}
                    {conflicts.length > ROWS_SHOWN && !all ? (
                        <Button variant="ghost" onClick={() => setAll(true)}>
                            {t('showAll', { count: conflicts.length })}
                        </Button>
                    ) : null}
                    {shown.conflicts > 1 ? <Answer label={t('others')} value={others} keep={t('othersKeep')} back={t('othersBack')} disabled={busy} onChange={setOthers} /> : null}
                </div>
            ) : null}
            {shown.more > 0 ? <p className="text-sm text-content-muted">{t('more', { count: n(shown.more) })}</p> : null}
            <Lost id={`${id}-lost`} title={t('lost', { count: countOf(shown.lost ?? NONE) })} files={shown.lost} />
            {isBlocked ? (
                <>
                    <Named id={`${id}-blocked`} title={t('blocked', { count: countOf(shown.blocked) })} files={shown.blocked} />
                    <p className="text-sm text-content-default">{t('blockedHelp')}</p>
                </>
            ) : null}
            <div className="max-w-prose space-y-tight text-sm text-content-default">
                <p>{shown.fits ? t('first', { files: n(shown.files), size: size(shown.bytes), most: size(checkpointAtMost(shown.bytes)) }) : t('noRoom')}</p>
                <p>{t('notCovered')}</p>
                {shown.otherUndo.map((o) => (
                    <p key={o}>{t(`otherUndo.${o}`)}</p>
                ))}
            </div>
            <div className="flex flex-wrap gap-tight">
                <Button variant="secondary" disabled={busy} onClick={onLook}>
                    {t('lookAgain')}
                </Button>
                {isBlocked || !shown.fits ? null : (
                    <Button variant="secondary" disabled={busy || !answered} onClick={() => onGo({ previewSha256: shown.sha256, bytes: shown.bytes, files, others })}>
                        {t('go')}
                    </Button>
                )}
            </div>
        </div>
    );
}

function Did({ did }: { did: RollbackDid }) {
    const t = useTranslations('game.engine.copies');
    const id = useId();
    return (
        <div className="space-y-tight text-sm text-content-default">
            {did.cutOff ? (
                <p>{t('doneCutOff')}</p>
            ) : (
                <>
                    {countOf(did.keptMine) + countOf(did.differs) + countOf(did.lost ?? NONE) === 0 ? <p>{t('done')}</p> : null}
                    <p>{t('restored', { count: did.restored })}</p>
                </>
            )}
            <Named id={`${id}-away`} title={t('takenAway', { count: countOf(did.takenAway) })} files={did.takenAway} />
            {did.quarantine ? <p className="break-words">{t('quarantine', { folder: shownText(did.quarantine) })}</p> : null}
            <Named id={`${id}-kept`} title={t('kept', { count: countOf(did.keptMine) })} files={did.keptMine} />
            <Named id={`${id}-lost`} title={t('lostDid', { count: countOf(did.lost ?? NONE) })} files={did.lost ?? NONE} />
            <Named id={`${id}-shared`} title={t('shared', { count: countOf(did.shared) })} files={did.shared} />
            <Named id={`${id}-differs`} title={t('differs', { count: countOf(did.differs) })} files={did.differs} />
            {did.cutOff || did.editorAsked ? null : <p>{t('noEditor')}</p>}
            {did.reloadFailed ? <p className="text-content-warning">{t('reloadFailed')}</p> : null}
        </div>
    );
}

export interface CopyCardProps {
    copy: CheckpointView;
    /** The step it was made for; null when no step names it. */
    position: number | null;
    busy: boolean;
    /** No run on the project, and nothing else being put back. */
    quiet: boolean;
    onLook: (id: string) => void;
    onGo: (said: GoBack) => void;
}

export function CopyCard({ copy, position, busy, quiet, onLook, onGo }: CopyCardProps) {
    const t = useTranslations('game.engine.copies');
    const n = useCount();
    const size = useFileSize();
    const { rollback } = copy;
    const state = rollback?.state ?? null;
    const title = copy.kind === 'UNDO' ? t('beforeRollback', { date: formatDateTime(copy.createdAt) }) : position === null ? t('beforeStep') : t('before', { position });
    const open = copy.offered && quiet;
    return (
        <Card className="space-y-default p-default" data-testid="engine-copy">
            <div className="flex flex-wrap items-center justify-between gap-tight">
                <Heading level={3} as="h5" id={`engine-copy-${copy.id}`} tabIndex={-1}>
                    {title}
                </Heading>
                <StatusBadge variant={VARIANT[copy.state] ?? 'neutral'}>{t(`states.${copy.state}`)}</StatusBadge>
            </div>
            {copy.state === 'PRUNED' ? <p className="text-sm text-content-default">{t('pruned')}</p> : null}
            {copy.state === 'READY' || copy.state === 'ROLLED_BACK' ? <p className="text-sm text-content-muted">{t('holds', { files: n(copy.files), size: size(copy.bytes), date: formatDateTime(copy.createdAt) })}{copy.inGit ? ` ${t('inGit')}` : ''}</p> : null}
            {copy.why ? <p className="text-sm text-content-default">{t.has(`why.${copy.why}`) ? t(`why.${copy.why}`) : t('why.DISK_ERROR')}</p> : null}
            <Seen copy={copy} />
            {rollback?.did && state !== 'RUNNING' && state !== 'UNFINISHED' ? <Did did={rollback.did} /> : null}
            {state === 'ASKED' ? (
                <p className="text-sm text-content-default">
                    {t('looking')} {t('waitingForHost')}
                </p>
            ) : null}
            {state === 'APPROVED' || state === 'RUNNING' ? (
                <p className="text-sm text-content-default">
                    {t('going')} {t('waitingForHost')}
                </p>
            ) : null}
            {state === 'UNFINISHED' ? <p className="text-sm text-content-warning">{t(rollback?.refused?.why === 'STORE_MISSING' ? 'unfinishedStore' : 'unfinished')}</p> : null}
            {state === 'UNFINISHED' && rollback?.refused?.why === 'STORE_MISSING' ? <p className="max-w-prose text-sm text-content-default">{t('storeGone')}</p> : null}
            {state === 'REFUSED' ? <p className="text-sm font-medium text-content-emphasis">{t('refused')}</p> : null}
            {(state === 'REFUSED' || state === 'UNFINISHED') && rollback?.refused ? <WhyRefused refused={rollback.refused} /> : null}
            {state === 'SHOWN' && rollback?.shown && open ? <Shown key={rollback.shown.sha256} shown={rollback.shown} busy={busy} onLook={() => onLook(copy.id)} onGo={(said) => onGo({ checkpointId: copy.id, ...said })} /> : null}
            {open && (state === null || state === 'REFUSED' || state === 'DONE') ? (
                <Button variant="secondary" disabled={busy} onClick={() => onLook(copy.id)}>
                    {t('look')}
                </Button>
            ) : null}
        </Card>
    );
}

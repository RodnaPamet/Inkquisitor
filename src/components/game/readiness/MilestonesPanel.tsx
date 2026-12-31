'use client';

/**
 * A game's milestones (12.9, D74): mark one, see what changed since, and (its owner) delete one. A milestone records the
 * whole design as it stands; it locks nothing. Every refusal is worded from its code, never the server's sentence, and a
 * deletion goes through the undo toast.
 */
import { useState, type FormEvent } from 'react';
import { useTranslations } from 'next-intl';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { FormField } from '@/components/ui/form-field';
import { useToastWithUndo } from '@/components/ui/hooks';
import { Input } from '@/components/ui/input';
import { RadioGroup, RadioGroupItem } from '@/components/ui/radio-group';
import { Heading } from '@/components/ui/typography';
import { formatDate } from '@inkquisitor/ui/lib/format-date';
import { reasonOf } from '@/lib/bible/api-client';
import { milestonesApi } from '@/lib/game/readiness/api-client';
import { GAME_STAGES, MILESTONE_TITLE_MAX, type GameMilestoneView, type GameStage, type MilestoneChangeRow, type MilestoneChangesView } from '@/lib/game/readiness/vocabulary';

export interface MilestonesPanelProps {
    workspaceSlug: string;
    bookId: string;
    initial: GameMilestoneView[];
    max: number;
    kindLabels: Record<string, string>;
    canEdit: boolean;
    canDelete: boolean;
}

const WORDED = ['EMPTY_GAME', 'TITLE_INVALID', 'MILESTONE_INVALID', 'MILESTONES_FULL', 'GAME_TOO_LARGE', 'STREAM_CAPACITY'] as const;
const READ_ONLY = ['BOOK_READ_ONLY_ON_PLAN', 'SAMPLE_BOOK_READ_ONLY'];

function without<T>(record: Record<string, T>, id: string): Record<string, T> {
    return Object.fromEntries(Object.entries(record).filter(([key]) => key !== id));
}

export function MilestonesPanel({ workspaceSlug, bookId, initial, max, kindLabels, canEdit, canDelete }: MilestonesPanelProps) {
    const t = useTranslations('game.milestones');
    const [milestones, setMilestones] = useState(initial);
    const [stage, setStage] = useState<GameStage>('CONCEPT');
    const [title, setTitle] = useState('');
    const [sending, setSending] = useState(false);
    const [changes, setChanges] = useState<Record<string, MilestoneChangesView | 'loading'>>({});
    const triggerUndo = useToastWithUndo();

    const say = (err: unknown): string => {
        const reason = reasonOf(err);
        if (reason !== null && READ_ONLY.includes(reason)) return t('errors.readOnly');
        return (WORDED as readonly string[]).includes(reason ?? '') ? t(`errors.${reason as (typeof WORDED)[number]}`) : t('errors.generic');
    };

    const mark = async (e: FormEvent) => {
        e.preventDefault();
        if (title.trim() === '') return;
        setSending(true);
        try {
            const made = await milestonesApi.mark(workspaceSlug, bookId, { stage, title });
            setMilestones((list) => [made, ...list]);
            setTitle('');
            toast.success(t('marked'));
        } catch (err) {
            toast.error(say(err));
        } finally {
            setSending(false);
        }
    };

    const showChanges = async (id: string) => {
        if (changes[id] !== undefined) {
            setChanges((c) => without(c, id));
            return;
        }
        setChanges((c) => ({ ...c, [id]: 'loading' }));
        try {
            const read = await milestonesApi.changes(workspaceSlug, bookId, id);
            setChanges((c) => ({ ...c, [id]: read }));
        } catch (err) {
            setChanges((c) => without(c, id));
            toast.error(say(err));
        }
    };

    const remove = (m: GameMilestoneView) => {
        const before = milestones;
        setMilestones((list) => list.filter((x) => x.id !== m.id));
        triggerUndo({
            message: t('deleted'),
            undoMessage: t('undo'),
            action: () => milestonesApi.remove(workspaceSlug, bookId, m.id),
            undoAction: () => setMilestones(before),
            onError: (err: unknown) => {
                setMilestones(before);
                toast.error(say(err));
            },
        });
    };

    const row = (r: MilestoneChangeRow) => {
        const kind = r.what === 'entry' ? (kindLabels[r.kind] ?? r.kind) : r.kind.replace(/_/g, ' ');
        return <li key={`${r.what}:${r.id}`}>{r.what === 'entry' ? t('entry', { name: r.name, kind }) : t('link', { name: r.name, kind, to: r.to ?? '' })}</li>;
    };
    const list = (label: 'added' | 'removed' | 'changed', part: MilestoneChangesView['added']) =>
        part.total === 0 ? null : (
            <div className="space-y-tight" data-testid={`milestone-${label}`}>
                <p className="text-sm font-medium text-content-emphasis">{t(label, { count: part.total })}</p>
                <ul className="list-disc space-y-tight pl-5 text-sm text-content-default">
                    {part.shown.map(row)}
                    {part.total > part.shown.length ? <li className="list-none text-content-muted">{t('more', { count: part.total - part.shown.length })}</li> : null}
                </ul>
            </div>
        );

    return (
        <section className="space-y-default" aria-labelledby="game-milestones" id="game-milestones-section">
            <div className="space-y-tight">
                <Heading level={2} id="game-milestones">
                    {t('title')}
                </Heading>
                <p className="text-sm text-content-muted">{t('intro')}</p>
            </div>

            {canEdit ? (
                milestones.length >= max ? (
                    <p className="text-sm text-content-default" data-testid="milestones-full">
                        {t('full', { max })}
                    </p>
                ) : (
                    <Card className="p-default">
                        <form onSubmit={(e) => void mark(e)} className="space-y-default" id="milestone-form">
                            <fieldset className="space-y-tight">
                                <legend className="text-sm font-medium text-content-emphasis">{t('stage')}</legend>
                                <RadioGroup value={stage} onValueChange={(v) => setStage(v as GameStage)} aria-label={t('stage')} className="flex flex-wrap gap-default">
                                    {GAME_STAGES.map((s) => (
                                        <div key={s} className="flex items-center gap-tight">
                                            <RadioGroupItem value={s} id={`milestone-stage-${s}`} />
                                            <label htmlFor={`milestone-stage-${s}`} className="text-sm text-content-default">
                                                {t(`stages.${s}`)}
                                            </label>
                                        </div>
                                    ))}
                                </RadioGroup>
                            </fieldset>
                            <FormField label={t('titleLabel')} description={t('titleHelp')}>
                                <Input id="milestone-title" value={title} maxLength={MILESTONE_TITLE_MAX} onChange={(e) => setTitle(e.target.value)} autoComplete="off" />
                            </FormField>
                            <Button type="submit" variant="primary" loading={sending} id="milestone-mark">
                                {t('mark')}
                            </Button>
                        </form>
                    </Card>
                )
            ) : null}

            {milestones.length === 0 ? (
                <p className="text-sm text-content-muted" data-testid="milestones-none">
                    {t('none')}
                </p>
            ) : (
                <ul className="space-y-default">
                    {milestones.map((m) => {
                        const read = changes[m.id];
                        const date = formatDate(m.createdAt);
                        return (
                            <li key={m.id}>
                                <Card className="space-y-tight p-default" data-testid="milestone">
                                    <p className="font-medium text-content-emphasis">{m.title}</p>
                                    <p className="text-sm text-content-muted">
                                        {m.createdBy !== null ? t('markedBy', { stage: t(`stages.${m.stage}`), date, name: m.createdBy }) : t('markedOn', { stage: t(`stages.${m.stage}`), date })}
                                        {m.specName !== null ? <> · {t('spec', { name: m.specName })}</> : null}
                                    </p>
                                    <div className="flex flex-wrap gap-tight">
                                        <Button type="button" variant="secondary" onClick={() => void showChanges(m.id)} loading={read === 'loading'} aria-expanded={read !== undefined && read !== 'loading'}>
                                            {read !== undefined && read !== 'loading' ? t('hide') : t('changes')}
                                        </Button>
                                        {canDelete ? (
                                            <Button type="button" variant="secondary" onClick={() => remove(m)} aria-label={t('deleteLabel', { title: m.title })}>
                                                {t('delete')}
                                            </Button>
                                        ) : null}
                                    </div>
                                    {read !== undefined && read !== 'loading' ? (
                                        <div className="space-y-default pt-tight" data-testid="milestone-changes" role="status">
                                            {read.added.total + read.removed.total + read.changed.total === 0 ? <p className="text-sm text-content-default">{t('unchanged')}</p> : null}
                                            {list('added', read.added)}
                                            {list('changed', read.changed)}
                                            {list('removed', read.removed)}
                                        </div>
                                    ) : null}
                                </Card>
                            </li>
                        );
                    })}
                </ul>
            )}
        </section>
    );
}

/**
 * A game's Readiness page (12.9, D74): its checklist, stage by stage, and its milestones. The checklist is drawn on the
 * server: there is nothing in it to press but links, so the browser is sent no code for it. The milestones, which have a
 * form, are a part of their own (`MilestonesPanel`).
 *
 * WHAT IT NEVER SAYS: a percentage, of the game or of a stage; that an item over nothing is done (it reads "not assessed",
 * with why); or that the game is ready. A state is a word beside the item, never a colour alone.
 */
import Link from 'next/link';
import { useTranslations } from 'next-intl';
import { UnknownKindsNotice } from '@/components/bible/UnknownKindsNotice';
import { EntityDetailLayout } from '@/components/layout/EntityDetailLayout';
import { Card } from '@/components/ui/card';
import { StatusBadge } from '@/components/ui/status-badge';
import { Heading } from '@/components/ui/typography';
import { gameReadinessHref } from '@/lib/game/readiness/links';
import type { GameItemResult, GameMilestoneView, GameMissingEntry, GameReadinessView } from '@/lib/game/readiness/vocabulary';
import { MilestonesPanel } from './MilestonesPanel';

export interface GameReadinessPageProps {
    workspaceSlug: string;
    book: { id: string; title: string };
    view: GameReadinessView;
    milestones: GameMilestoneView[];
    milestonesMax: number;
    /** A kind's label, by its code (the templates'). */
    kindLabels: Record<string, string>;
    canEdit: boolean;
    canDelete: boolean;
}

const BADGE = { DONE: 'success', MISSING: 'warning', NOT_ASSESSED: 'neutral' } as const;

export function GameReadinessPage({ workspaceSlug, book, view, milestones, milestonesMax, kindLabels, canEdit, canDelete }: GameReadinessPageProps) {
    const t = useTranslations('game.readiness');
    const tStructure = useTranslations('game.structure');
    const href = (link: GameItemResult['link']) => gameReadinessHref(workspaceSlug, book.id, link);

    const missingLine = (m: GameMissingEntry) => {
        switch (m.kind) {
            case 'ENTRY':
                return (
                    <Link href={href(m.link)} className="underline">
                        {t('missing.entry', { name: m.name, kind: kindLabels[m.entryKind] ?? m.entryKind, lacks: m.lacks.map((l) => t(`lacks.${l}`, { count: m.missingFields })).join(', ') })}
                    </Link>
                );
            case 'FLOW_ROLE':
                return t(`missing.flowRole.${m.role}`);
            case 'STALE':
                return (
                    <Link href={href(m.link)} className="underline">
                        {m.elementName !== null && m.upstreamName !== null ? t('missing.stale', { name: m.elementName, upstream: m.upstreamName }) : t('missing.staleUnnamed')}
                    </Link>
                );
            case 'FINDING':
                return (
                    <Link href={href(m.link)} className="underline">
                        {t('missing.finding', { title: tStructure(`finding.${m.finding}.title`), count: m.count })}
                    </Link>
                );
        }
    };

    const item = (i: GameItemResult) => (
        <li key={i.id} className="space-y-tight py-default" data-testid="game-readiness-item" data-item={i.id} data-status={i.status}>
            <div className="flex flex-wrap items-baseline gap-tight">
                <p className="text-sm font-medium text-content-emphasis">{t(`item.${i.id}`)}</p>
                <StatusBadge variant={BADGE[i.status]}>{t(`status.${i.status}`)}</StatusBadge>
                {i.measure ? <span className="text-sm text-content-muted">{i.measure.kind === 'ratio' ? t('measure.ratio', { done: i.measure.done, total: i.measure.total }) : t('measure.open', { open: i.measure.open })}</span> : null}
            </div>
            {i.reason ? <p className="text-sm text-content-muted">{t(`notAssessed.${i.reason}`)}</p> : null}
            {i.subject ? <p className="text-sm text-content-muted">{t('subject', { name: i.subject.name })}</p> : null}
            {i.missing.entries.length > 0 ? (
                <ul className="list-disc space-y-tight pl-5 text-sm text-content-default">
                    {i.missing.entries.map((m, n) => (
                        <li key={n}>{missingLine(m)}</li>
                    ))}
                    {i.missing.cut ? <li className="list-none text-content-muted">{t('missing.more', { count: i.missing.total - i.missing.entries.length })}</li> : null}
                </ul>
            ) : null}
            {i.status !== 'DONE' ? (
                <p className="text-sm">
                    <Link href={href(i.link)} className="text-content-default underline">
                        {t(`link.${i.link.to}`)}
                    </Link>
                </p>
            ) : null}
        </li>
    );

    return (
        <EntityDetailLayout back={{ href: gameReadinessHref(workspaceSlug, book.id, { to: 'bible' }), label: book.title }} title={t('title')}>
            <div className="space-y-section">
                <div className="space-y-tight text-sm text-content-muted">
                    <p>{t('intro')}</p>
                    <p>{t('later')}</p>
                    <UnknownKindsNotice count={view.unknownKindEntries} />
                </div>
                {view.stages.map((s) => (
                    <section key={s.stage} className="space-y-default" aria-labelledby={`game-stage-${s.stage}`} data-testid="game-readiness-stage" data-stage={s.stage}>
                        <div className="space-y-tight">
                            <Heading level={2} id={`game-stage-${s.stage}`}>
                                {t(`stage.${s.stage}`)}
                            </Heading>
                            <p className="text-sm text-content-muted">{t(`stageHelp.${s.stage}`)}</p>
                            <p className="text-sm text-content-muted" data-testid="game-readiness-counts">
                                {t('counts', { ...s.counts })}
                            </p>
                        </div>
                        <Card className="px-default">
                            <ul className="divide-y divide-border-subtle">{s.items.map(item)}</ul>
                        </Card>
                    </section>
                ))}
                <MilestonesPanel workspaceSlug={workspaceSlug} bookId={book.id} initial={milestones} max={milestonesMax} kindLabels={kindLabels} canEdit={canEdit} canDelete={canDelete} />
            </div>
        </EntityDetailLayout>
    );
}

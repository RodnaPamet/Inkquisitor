/**
 * "Does it hang together" (12.7, D74): what the structure checks found in a game, and what each was made over. Drawn on the
 * server: there is nothing here to press but links, so the browser is sent no code for it. The economy, which has a box to
 * change, is a part of its own (`EconomySection`).
 *
 * WHAT IT NEVER SAYS: that the game is well, or that a check nobody could make found nothing. With nothing found it says
 * those very words, and the list below names each check that was made, over how many, and each that was not, and why. How
 * sure a finding is, is a word beside its name, never a colour.
 */
import { Fragment, type ReactNode } from 'react';
import Link from 'next/link';
import { useTranslations } from 'next-intl';
import { UnknownKindsNotice } from '@/components/bible/UnknownKindsNotice';
import { EconomySection } from '@/components/game/economy/EconomySection';
import { EntityDetailLayout } from '@/components/layout/EntityDetailLayout';
import { Card } from '@/components/ui/card';
import { StatusBadge } from '@/components/ui/status-badge';
import { Heading } from '@/components/ui/typography';
import { APP_ROUTES } from '@/lib/app-routes';
import type { EconomyFlowType, EconomyView } from '@/lib/game/economy/vocabulary';
import { CERTAIN_FINDINGS, type EntryRef, type RingNode, type StructureCheckView, type StructureFindingId, type StructureFindingView, type StructureKind, type StructureView, type Trail, type WayRef } from '@/lib/game/structure/vocabulary';

export interface StructurePageProps {
    workspaceSlug: string;
    book: { id: string; title: string };
    view: StructureView & { economy: EconomyView };
    kindLabels: Record<StructureKind, string>;
    flowLabels: Record<EconomyFlowType, string>;
}

/** What each check counts (`game.structure.over`). */
const OVER: Record<StructureFindingId, 'levels' | 'ways' | 'quests' | 'conditions' | 'capped' | 'waysAndQuests' | 'things' | 'resources'> = {
    UNREACHABLE: 'levels',
    DEAD_END: 'levels',
    TRAP: 'levels',
    LOCKED_BEHIND_ITSELF: 'ways',
    QUEST_RING: 'quests',
    BROKEN_CONDITION: 'conditions',
    NOT_DECIDED: 'waysAndQuests',
    SOURCE_NOT_SAID: 'things',
    CONDITION_WITHOUT_LINK: 'conditions',
    ABOVE_CAP: 'capped',
    USED_NOWHERE: 'things',
    SPENT_NEVER_MADE: 'resources',
    MADE_NEVER_SPENT: 'resources',
};

type Certainty = 'CERTAIN' | 'POSSIBLE' | 'WRITTEN';
const certaintyOf = (id: StructureFindingId): Certainty => (CERTAIN_FINDINGS.includes(id) ? 'CERTAIN' : id === 'LOCKED_BEHIND_ITSELF' || id === 'QUEST_RING' ? 'POSSIBLE' : 'WRITTEN');

export function StructurePage({ workspaceSlug, book, view, kindLabels, flowLabels }: StructurePageProps) {
    const t = useTranslations('game.structure');
    const entryLink = (e: EntryRef) => (
        <Link href={APP_ROUTES.bibleElement(workspaceSlug, book.id, e.id)} className="text-content-default underline">
            {t('entry', { name: e.name, kind: kindLabels[e.kind] })}
        </Link>
    );
    const wayLinks = (w: WayRef) => (
        <>
            {t('wayFrom')} {entryLink(w.from)} {t('wayTo')} {entryLink(w.to)}
        </>
    );
    const nodeLink = (n: RingNode) => (n.entry ? entryLink(n.entry) : wayLinks(n.way));
    const nodeName = (n: RingNode) => (n.entry ? n.entry.name : t('wayName', { from: n.way.from.name, to: n.way.to.name }));
    const entryList = (list: { shown: EntryRef[]; leftOut: number }) => (
        <ul className="list-disc space-y-tight pl-default">
            {list.shown.map((e) => (
                <li key={e.id}>{entryLink(e)}</li>
            ))}
            {list.leftOut > 0 ? <li>{t('skipped', { count: list.leftOut })}</li> : null}
        </ul>
    );

    const checks = new Map(view.checks.map((c) => [c.id, c] as const));
    const groups = view.checks.filter((c) => c.found > 0).map((c) => ({ check: c, findings: view.findings.filter((f) => f.finding === c.id) }));
    const cut = view.checks.some((c) => c.reason === 'CUT');
    const made = view.checks.some((c) => c.state !== 'NOT_ASSESSED');
    // "Found nothing" is said of the checks that were made in full, and never alone where one was not (rule 6).
    const partly = view.checks.some((c) => c.state === 'PARTLY');
    const notMade = view.checks.filter((c) => c.state === 'NOT_ASSESSED').length;

    const findingBody = (f: StructureFindingView) => (
        <>
            {f.way || !f.ring ? <p className="font-medium text-content-emphasis">{f.way ? wayLinks(f.way) : entryLink(f.entry)}</p> : null}
            {f.detail ? <p>{t(`detail.${f.detail}`)}</p> : f.figures ? <p>{t('aboveCap', f.figures)}</p> : f.others.shown.length > 0 ? <p>{t('asksFor')}</p> : null}
            {f.others.shown.length > 0 ? entryList(f.others) : null}
            {f.path && f.path.first.length > 1 ? (
                <Steps label={t('path')} trail={f.path} skipped={(count) => t('skipped', { count })}>
                    {(e) => entryLink(e)}
                </Steps>
            ) : null}
            {f.ring ? (
                <Steps label={t('ring')} trail={f.ring} skipped={(count) => t('skipped', { count })}>
                    {(step, next) => {
                        // The last one waits for the first, which is what makes it a ring; before a gap, the next is not shown.
                        const after = next === undefined ? f.ring!.first[0]! : next;
                        return (
                            <>
                                {nodeLink(step.node)} {after === null ? t('waitsOn') : t(`waits.${step.waits}`, { next: nodeName(after.node) })}
                            </>
                        );
                    }}
                </Steps>
            ) : null}
        </>
    );

    const checkLine = (c: StructureCheckView) => (
        <li key={c.id} className="space-y-tight py-default" data-testid="structure-check" data-check={c.id} data-state={c.state}>
            <p className="text-sm font-medium text-content-emphasis">{t(`finding.${c.id}.title`)}</p>
            <p className="text-sm text-content-muted">
                {t(`checks.${c.state}`, { over: t(`over.${OVER[c.id]}`, { count: c.over }), found: c.found })} {c.reason ? t(`reason.${c.reason}`) : null}
            </p>
        </li>
    );

    return (
        <EntityDetailLayout back={{ href: APP_ROUTES.book(workspaceSlug, book.id), label: book.title }} title={t('title')}>
            <div className="space-y-section">
                <div className="space-y-tight text-sm text-content-muted">
                    <p>{t('intro')}</p>
                    <p>{t('limits')}</p>
                    <UnknownKindsNotice count={view.unknownKindEntries} />
                </div>

                <section className="space-y-default" aria-labelledby="structure-found">
                    <Heading level={2} id="structure-found">
                        {t('found.title')}
                    </Heading>
                    {cut ? (
                        <p className="text-sm text-content-default" data-testid="structure-cut">
                            {t('found.partly')}
                        </p>
                    ) : null}
                    {groups.length === 0 ? (
                        <Card className="space-y-tight p-default" data-testid="structure-nothing">
                            <p className="font-medium text-content-emphasis">{t(!made ? 'found.notAssessed' : partly ? 'found.nothingPartly' : 'found.nothing')}</p>
                            <p className="text-sm text-content-muted">{t(made ? 'found.nothingHelp' : 'found.notAssessedHelp')}</p>
                            {made && notMade > 0 ? (
                                <p className="text-sm text-content-muted" data-testid="structure-not-made">
                                    {t('found.notMade', { count: notMade })}
                                </p>
                            ) : null}
                        </Card>
                    ) : null}
                    {groups.map(({ check, findings }) => {
                        const certainty = certaintyOf(check.id);
                        return (
                            <Card key={check.id} className="space-y-default p-default" role="group" aria-labelledby={`structure-${check.id}`} data-testid="structure-group" data-finding={check.id}>
                                <div className="space-y-tight">
                                    <div className="flex flex-wrap items-baseline gap-tight">
                                        <Heading level={3} id={`structure-${check.id}`}>
                                            {t(`finding.${check.id}.title`)}
                                        </Heading>
                                        <StatusBadge variant="neutral">{t(`certainty.${certainty}`)}</StatusBadge>
                                    </div>
                                    <p className="text-sm text-content-muted">
                                        {t(`finding.${check.id}.help`)} {t(`certaintyHelp.${certainty}`)}
                                    </p>
                                </div>
                                <ul className="space-y-default">
                                    {findings.map((f, i) => (
                                        <li key={i} className="space-y-tight text-sm text-content-default" data-testid="structure-finding">
                                            {findingBody(f)}
                                        </li>
                                    ))}
                                </ul>
                                {check.found > findings.length ? <p className="text-sm text-content-muted">{t('found.more', { count: check.found - findings.length })}</p> : null}
                            </Card>
                        );
                    })}
                </section>

                <section className="space-y-default" aria-labelledby="structure-checks">
                    <Heading level={2} id="structure-checks">
                        {t('checks.title')}
                    </Heading>
                    <ul className="divide-y divide-border-subtle">{[...checks.values()].map(checkLine)}</ul>
                </section>

                <EconomySection workspaceSlug={workspaceSlug} bookId={book.id} economy={view.economy} kindLabels={kindLabels} flowLabels={flowLabels} />
            </div>
        </EntityDetailLayout>
    );
}

/** A path or a ring, in order, with what lies between its two ends counted. `next` is null before the gap, undefined at the end. */
function Steps<T>({ label, trail, skipped, children }: { label: string; trail: Trail<T>; skipped: (count: number) => string; children: (step: T, next: T | null | undefined) => ReactNode }) {
    const gap = trail.leftOut > 0;
    return (
        <div className="space-y-tight">
            <p className="text-content-muted">{label}</p>
            <ol className="list-decimal space-y-tight pl-section" aria-label={label}>
                {trail.first.map((s, i) => (
                    <li key={i}>{children(s, gap && i === trail.first.length - 1 ? null : trail.first[i + 1])}</li>
                ))}
                {gap ? (
                    <Fragment>
                        <li className="list-none text-content-muted">{skipped(trail.leftOut)}</li>
                        {trail.last.map((s, i) => (
                            <li key={i} value={trail.first.length + trail.leftOut + i + 1}>
                                {children(s, trail.last[i + 1])}
                            </li>
                        ))}
                    </Fragment>
                ) : null}
            </ol>
        </div>
    );
}

'use client';

/**
 * "Does the money add up" (12.7, D74): what two hundred plays of the core loop showed. The page hands it the plays with each
 * reward paid once a round; the box asks for them again with another number, and nothing of it is kept.
 *
 * WHAT IT NEVER SAYS: that a game's money is right, or that a figure is what will happen. What the plays take for granted is
 * said before what they showed, what they leave out is listed with the entry to fill it in on, and a resource with no amount
 * is "not assessed", never nought. How sure a finding is, is a word beside its name, never a colour.
 */
import { useState, type FormEvent, type ReactNode } from 'react';
import dynamic from 'next/dynamic';
import Link from 'next/link';
import { useFormatter, useTranslations } from 'next-intl';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { Combobox } from '@/components/ui/combobox';
import { FormField } from '@/components/ui/form-field';
import { Input } from '@/components/ui/input';
import { StatusBadge } from '@/components/ui/status-badge';
import { Heading } from '@/components/ui/typography';
import { APP_ROUTES } from '@/lib/app-routes';
import { playEconomy } from '@/lib/game/economy/api-client';
import {
    ECONOMY_TIMES_MAX,
    ECONOMY_WRITTEN_FINDINGS,
    type CutList,
    type EconomyFindingId,
    type EconomyFindingView,
    type EconomyFlowType,
    type EconomyResourceView,
    type EconomyView,
} from '@/lib/game/economy/vocabulary';
import type { EntryRef, StructureKind } from '@/lib/game/structure/vocabulary';

const EconomyChart = dynamic(() => import('./EconomyChart').then((m) => m.EconomyChart), { ssr: false, loading: () => <div className="h-56 w-full" /> });

const OVER: Record<EconomyFindingId, 'resources' | 'mechanics' | 'prices'> = { NO_SOURCE: 'resources', NO_DRAIN: 'resources', NEVER_RUNS: 'mechanics', PRICE_NEVER_PAID: 'prices', HITS_CAP: 'resources' };
const WHY_NOT = ['CUT', 'NO_FLOWS', 'NO_NUMBERS', 'NO_LOOP'] as const;

export interface EconomySectionProps {
    workspaceSlug: string;
    bookId: string;
    economy: EconomyView;
    kindLabels: Record<StructureKind, string>;
    /** How the link reads from its first entry to its second ("pays for"). */
    flowLabels: Record<EconomyFlowType, string>;
}

export function EconomySection({ workspaceSlug, bookId, economy: first, kindLabels, flowLabels }: EconomySectionProps) {
    const t = useTranslations('game.economy');
    const format = useFormatter();
    const n = (value: number) => format.number(value);
    const [economy, setEconomy] = useState(first);
    const played = economy.state !== 'NOT_ASSESSED';
    const made = economy.checks.some((c) => c.state !== 'NOT_ASSESSED');
    // "Found nothing" is said alone only of a whole look: rounds that stopped early or were not played, or an amount nobody
    // wrote, say less.
    const partly = economy.state !== 'RAN' || economy.checks.some((c) => c.state === 'PARTLY');
    const notMade = economy.checks.filter((c) => c.state === 'NOT_ASSESSED').length;
    const why = WHY_NOT.find((code) => code === economy.reason);

    const entryLink = (e: EntryRef) => (
        <Link href={APP_ROUTES.bibleElement(workspaceSlug, bookId, e.id)} className="text-content-default underline">
            {t('entry', { name: e.name, kind: kindLabels[e.kind] })}
        </Link>
    );
    const list = <T,>(items: CutList<T>, key: (item: T) => string, draw: (item: T) => ReactNode) => (
        <ul className="list-disc space-y-tight pl-default">
            {items.shown.map((item) => (
                <li key={key(item)}>{draw(item)}</li>
            ))}
            {items.leftOut > 0 ? <li>{t('skipped', { count: items.leftOut })}</li> : null}
        </ul>
    );

    const says = ({ finding, figures: f }: EconomyFindingView) => {
        if (finding === 'PRICE_NEVER_PAID') return f?.cap !== undefined ? t('says.PRICE_ABOVE_CAP', { price: n(f.price!), cap: n(f.cap) }) : t('says.PRICE_NEVER_PAID', { price: n(f!.price!), most: n(f!.most!) });
        if (finding === 'HITS_CAP') return t('says.HITS_CAP', { cap: n(f!.cap!), runs: n(f!.runs!), all: n(economy.runs) });
        if (finding === 'NO_SOURCE') return f?.start === null || f?.start === undefined ? t('says.NO_SOURCE_NO_START') : t('says.NO_SOURCE', { start: n(f.start) });
        return t(`says.${finding}`);
    };
    const groups = economy.checks.filter((c) => c.found > 0).map((check) => ({ check, findings: economy.findings.filter((f) => f.finding === check.id) }));

    return (
        <section className="space-y-section" aria-labelledby="economy-title" data-testid="economy" data-state={economy.state}>
            <div className="space-y-tight">
                <Heading level={2} id="economy-title">
                    {t('title')}
                </Heading>
                {why ? null : <p className="text-sm text-content-muted">{t('intro', { rounds: n(economy.roundsAsked), runs: n(economy.runs) })}</p>}
            </div>

            {why ? (
                <Card className="space-y-tight p-default" data-testid="economy-not-assessed">
                    <p className="font-medium text-content-emphasis">{t('notAssessed')}</p>
                    <p className="text-sm text-content-muted">{t(`why.${why}`)}</p>
                </Card>
            ) : (
                <>
                    {economy.reason === 'STOPPED' ? (
                        <p className="text-sm text-content-default" data-testid="economy-stopped">
                            {played ? t('stopped', { rounds: n(economy.rounds), asked: n(economy.roundsAsked) }) : t('notPlayed')}
                        </p>
                    ) : null}
                    <div className="space-y-default">
                        <Heading level={3}>{t('taken.title')}</Heading>
                        <ul className="list-disc space-y-tight pl-default text-sm text-content-default" data-testid="economy-taken">
                            <li>{t('taken.round')}</li>
                            <li>{t('taken.times', { times: economy.times })}</li>
                            {economy.chanceNotSaid > 0 ? <li>{t('taken.chance', { count: economy.chanceNotSaid })}</li> : null}
                            {economy.startNotSaid > 0 ? <li>{t('taken.start', { count: economy.startNotSaid })}</li> : null}
                            <li>{t('taken.buys')}</li>
                            <li>{t('taken.fails')}</li>
                        </ul>
                        <TimesBox times={economy.times} play={async (times) => setEconomy(await playEconomy(workspaceSlug, bookId, times))} />
                    </div>
                    <div className="space-y-default">
                        <Heading level={3}>{t('found.title')}</Heading>
                        {groups.length === 0 ? (
                            <Card className="space-y-tight p-default" data-testid="economy-nothing">
                                <p className="font-medium text-content-emphasis">{t(!made ? 'found.notAssessed' : partly ? 'found.nothingPartly' : 'found.nothing')}</p>
                                <p className="text-sm text-content-muted">{t(made ? 'found.nothingHelp' : 'found.notAssessedHelp')}</p>
                                {made && notMade > 0 ? (
                                    <p className="text-sm text-content-muted" data-testid="economy-not-made">
                                        {t('found.notMade', { count: notMade })}
                                    </p>
                                ) : null}
                            </Card>
                        ) : null}
                        {groups.map(({ check, findings }) => {
                            const certainty = ECONOMY_WRITTEN_FINDINGS.includes(check.id) ? 'WRITTEN' : 'RUNS';
                            return (
                                <Card key={check.id} className="space-y-default p-default" role="group" aria-labelledby={`economy-${check.id}`} data-testid="economy-group" data-finding={check.id}>
                                    <div className="space-y-tight">
                                        <div className="flex flex-wrap items-baseline gap-tight">
                                            <h4 id={`economy-${check.id}`} className="text-sm font-semibold text-content-emphasis">
                                                {t(`finding.${check.id}.title`)}
                                            </h4>
                                            <StatusBadge variant="neutral">{t(`certainty.${certainty}`)}</StatusBadge>
                                        </div>
                                        <p className="text-sm text-content-muted">
                                            {t(`finding.${check.id}.help`)} {t(`certaintyHelp.${certainty}`)}
                                        </p>
                                    </div>
                                    <ul className="space-y-default">
                                        {findings.map((f, i) => (
                                            <li key={i} className="space-y-tight text-sm text-content-default" data-testid="economy-finding">
                                                <p className="font-medium text-content-emphasis">{entryLink(f.entry)}</p>
                                                <p>{says(f)}</p>
                                                {f.others.shown.length > 0 ? list(f.others, (e) => e.id, entryLink) : null}
                                            </li>
                                        ))}
                                    </ul>
                                    {check.found > findings.length ? <p className="text-sm text-content-muted">{t('found.more', { count: check.found - findings.length })}</p> : null}
                                </Card>
                            );
                        })}
                    </div>
                </>
            )}

            {played ? <Figures economy={economy} entryLink={entryLink} n={n} /> : null}
            {economy.drops.shown.length > 0 ? (
                <div className="space-y-default">
                    <Heading level={3}>{t('drops.title')}</Heading>
                    <p className="text-sm text-content-muted">{t('drops.help')}</p>
                    <Table caption={t('drops.caption')} testId="economy-drops" columns={[t('drops.thing'), t('drops.from'), ...economy.drops.shown[0]!.within.map((w) => t('drops.tries', { count: w.tries }))]}>
                        {economy.drops.shown.map((d) => (
                            <tr key={`${d.thing.id} ${d.from.id}`} className="border-b border-border-subtle align-top">
                                <th scope="row" className="p-2 text-left font-medium">
                                    {entryLink(d.thing)}
                                </th>
                                <td className="p-2">{entryLink(d.from)}</td>
                                {d.within.map((w) => (
                                    <td key={w.tries} className="p-2 tabular-nums">
                                        {t('drops.percent', { value: format.number(w.chance / 10, { minimumFractionDigits: 1 }) })}
                                    </td>
                                ))}
                            </tr>
                        ))}
                    </Table>
                    {economy.drops.leftOut > 0 ? <p className="text-sm text-content-muted">{t('skipped', { count: economy.drops.leftOut })}</p> : null}
                </div>
            ) : null}

            {economy.noAmount.shown.length + economy.notInARound.shown.length > 0 ? (
                <div className="space-y-default text-sm text-content-default" data-testid="economy-left-out">
                    <Heading level={3}>{t('left.title')}</Heading>
                    {economy.noAmount.shown.length > 0 ? (
                        <div className="space-y-tight">
                            <p>{t('left.noAmount')}</p>
                            {list(
                                economy.noAmount,
                                (l) => `${l.from.id} ${l.type} ${l.to.id}`,
                                (l) => (
                                    // The amount is written on the entry the link is declared by.
                                    <Link href={APP_ROUTES.bibleElement(workspaceSlug, bookId, l.from.id)} className="text-content-default underline">
                                        {t('left.link', { from: l.from.name, label: flowLabels[l.type], to: l.to.name })}
                                    </Link>
                                ),
                            )}
                        </div>
                    ) : null}
                    {economy.notInARound.shown.length > 0 ? (
                        <div className="space-y-tight">
                            <p>{t('left.notInARound')}</p>
                            {list(economy.notInARound, (e) => e.id, entryLink)}
                        </div>
                    ) : null}
                </div>
            ) : null}

            <div className="space-y-default">
                <Heading level={3}>{t('checks.title')}</Heading>
                <ul className="divide-y divide-border-subtle">
                    {economy.checks.map((c) => (
                        <li key={c.id} className="space-y-tight py-default" data-testid="economy-check" data-check={c.id} data-state={c.state}>
                            <p className="text-sm font-medium text-content-emphasis">{t(`finding.${c.id}.title`)}</p>
                            <p className="text-sm text-content-muted">
                                {t(`checks.${c.state}`, { over: t(`over.${OVER[c.id]}`, { count: c.over }), found: c.found })} {c.reason ? t(`reason.${c.reason}`) : null}
                            </p>
                        </li>
                    ))}
                </ul>
            </div>
        </section>
    );
}

/** The one thing to change here: how many times a round a reward is paid. */
function TimesBox({ times, play }: { times: number; play: (times: number) => Promise<void> }) {
    const t = useTranslations('game.economy.times');
    const [text, setText] = useState(String(times));
    const [refused, setRefused] = useState(false);
    const [state, setState] = useState<'idle' | 'playing' | 'played' | 'failed'>('idle');
    const submit = async (e: FormEvent) => {
        e.preventDefault();
        if (state === 'playing') return;
        const asked = /^\d{1,2}$/.test(text.trim()) ? Number(text) : 0;
        const wrong = asked < 1 || asked > ECONOMY_TIMES_MAX;
        setRefused(wrong);
        if (wrong) return;
        setState('playing');
        await play(asked).then(
            () => setState('played'),
            () => setState('failed'),
        );
    };
    return (
        <form onSubmit={submit} className="space-y-tight" noValidate>
            <div className="flex flex-wrap items-end gap-default">
                <div className="w-64">
                    <FormField label={t('label')} description={t('help', { max: ECONOMY_TIMES_MAX })} error={refused ? t('refused', { max: ECONOMY_TIMES_MAX }) : undefined}>
                        <Input value={text} inputMode="numeric" autoComplete="off" onChange={(e) => setText(e.target.value)} data-testid="economy-times" />
                    </FormField>
                </div>
                {/* Never disabled: that would take the keyboard's place away. A press while they are played does nothing. */}
                <Button type="submit" variant="secondary">
                    {t('play')}
                </Button>
            </div>
            <p role="status" className="text-sm text-content-muted">
                {state === 'playing' ? t('playing') : state === 'played' ? t('played', { times }) : state === 'failed' ? t('failed') : ''}
            </p>
        </form>
    );
}

/** What is held after the last round, for every resource; and one of them round by round, drawn and as a table. */
function Figures({ economy, entryLink, n }: { economy: EconomyView; entryLink: (e: EntryRef) => ReactNode; n: (value: number) => string }) {
    const t = useTranslations('game.economy.figures');
    const { shown, leftOut } = economy.resources;
    const drawn = shown.filter((r) => r.points.length > 0);
    const [chosen, setChosen] = useState<string | null>(null);
    const one = drawn.find((r) => r.entry.id === chosen) ?? drawn[0];
    const note = (r: EconomyResourceView) => (r.state === 'PARTLY' ? t('partly') : r.state === 'NOT_ASSESSED' ? `${t('none')} ${r.reason ? t(`noneWhy.${r.reason}`) : ''}`.trim() : null);
    const options = drawn.map((r) => ({ value: r.entry.id, label: r.entry.name }));
    const words = { round: t('round'), low: t('low'), middle: t('middle'), high: t('high') };
    return (
        <div className="space-y-default">
            <Heading level={3}>{t('title')}</Heading>
            <p className="text-sm text-content-muted">{t('help', { runs: n(economy.runs) })}</p>
            <Table caption={t('caption', { rounds: n(economy.rounds) })} testId="economy-resources" columns={[t('resource'), t('start'), t('low'), t('middle'), t('high'), t('cap')]}>
                {shown.map((r) => {
                    const last = r.points.at(-1);
                    const said = note(r);
                    return (
                        <tr key={r.entry.id} className="border-b border-border-subtle align-top" data-state={r.state}>
                            <th scope="row" className="space-y-tight p-2 text-left font-medium">
                                {entryLink(r.entry)}
                                {said ? <p className="font-normal text-content-muted">{said}</p> : null}
                            </th>
                            {last ? (
                                // A start amount nobody wrote is said as that: the rounds began with none, which the page says above.
                                [r.start === null ? null : r.points[0]!.middle, last.low, last.middle, last.high].map((v, i) => (
                                    <td key={i} className="p-2 tabular-nums">
                                        {v === null ? t('noStart') : n(v)}
                                    </td>
                                ))
                            ) : (
                                <td colSpan={4} className="p-2 text-content-muted">
                                    {t('none')}
                                </td>
                            )}
                            <td className="p-2 tabular-nums">{r.cap === null ? t('noCap') : n(r.cap)}</td>
                        </tr>
                    );
                })}
            </Table>
            {leftOut > 0 ? <p className="text-sm text-content-muted">{t('more', { count: leftOut })}</p> : null}
            {one ? (
                <div className="space-y-default">
                    {drawn.length > 1 ? (
                        <div className="w-72">
                            <FormField label={t('choose')}>
                                <Combobox<undefined, undefined>
                                    options={options}
                                    selected={options.find((o) => o.value === one.entry.id) ?? null}
                                    onSelect={(o) => o && setChosen(o.value)}
                                    buttonProps={{ 'aria-label': t('chosen', { name: one.entry.name }) }}
                                />
                            </FormField>
                        </div>
                    ) : null}
                    <EconomyChart points={one.points} words={words} format={n} />
                    <p className="text-sm text-content-muted">{t('legend')}</p>
                    <details>
                        <summary className="cursor-pointer text-sm text-content-default">{t('table')}</summary>
                        <Table caption={t('tableCaption', { name: one.entry.name })} testId="economy-rounds" columns={[words.round, words.low, words.middle, words.high]}>
                            {one.points.map((p) => (
                                <tr key={p.round} className="border-b border-border-subtle">
                                    <th scope="row" className="p-2 text-left font-medium tabular-nums">
                                        {n(p.round)}
                                    </th>
                                    {[p.low, p.middle, p.high].map((v, i) => (
                                        <td key={i} className="p-2 tabular-nums">
                                            {n(v)}
                                        </td>
                                    ))}
                                </tr>
                            ))}
                        </Table>
                    </details>
                </div>
            ) : null}
        </div>
    );
}

function Table({ caption, columns, testId, children }: { caption: string; columns: readonly string[]; testId: string; children: ReactNode }) {
    return (
        // A wide table scrolls by keyboard too.
        <div className="overflow-x-auto" tabIndex={0} role="region" aria-label={caption}>
            <table className="w-full border-collapse text-left text-sm text-content-default" data-testid={testId}>
                <caption className="sr-only">{caption}</caption>
                <thead>
                    <tr className="border-b border-border-default">
                        {columns.map((c, i) => (
                            <th key={i} scope="col" className="p-2 font-semibold text-content-emphasis">
                                {c}
                            </th>
                        ))}
                    </tr>
                </thead>
                <tbody>{children}</tbody>
            </table>
        </div>
    );
}

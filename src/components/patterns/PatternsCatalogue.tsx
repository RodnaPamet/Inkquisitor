'use client';

/**
 * The built-in story-pattern catalogue (Phase 8.2, D65, hazard 12): each pattern's roles, steps and constraints in our
 * words, where it occurs in each work, which patterns both works share, and each work's coverage. Read only: nothing
 * here is an author's and nothing writes. The translator's words (each passage, bounded plain text, named with the
 * translator and the citation) are set in a blockquote, apart from ours (labels, definitions, a step's name, a gloss).
 */
import { useTranslations } from 'next-intl';
import { Card } from '@/components/ui/card';
import { StatusBadge } from '@/components/ui/status-badge';
import type { PlannableBooksView } from '@/app-layer/usecases/recombination-plan-page';
import type { PatternsConstraintView, PatternsPageView, PatternsPatternView, PatternsWorkView } from '@/lib/patterns/catalogue/patterns-view';
import { UseInBook } from './plans/UseInBook';

export interface PatternsCatalogueProps {
    view: PatternsPageView;
    /** 8.3c: "Use in a book" on each pattern, for a viewer who may plan; absent, the catalogue is read only. */
    use?: { workspaceSlug: string; plannable: PlannableBooksView };
}

function ConstraintLine({ c }: { c: PatternsConstraintView }) {
    const t = useTranslations('patterns.catalogue.constraints');
    if (c.kind === 'BEFORE' || c.kind === 'AFTER') return <li>{t(`${c.kind}_${c.order}`, { a: c.a, b: c.b })}</li>;
    if (c.kind === 'DISTINCT' || c.kind === 'SAME') return <li>{t(c.kind, { a: c.a, b: c.b })}</li>;
    if (c.kind === 'INSIDE') return <li>{t('INSIDE', { item: c.item, frame: c.frame })}</li>;
    return null;
}

function PatternCard({ p, works, use }: { p: PatternsPatternView; works: readonly PatternsWorkView[]; use?: PatternsCatalogueProps['use'] }) {
    const t = useTranslations('patterns.catalogue');
    const workOf = new Map(works.map((w) => [w.work, w] as const));
    return (
        <Card className="space-y-default p-4" data-testid="pattern-card" data-pattern={p.name}>
            <div className="space-y-tight">
                <div className="flex flex-wrap items-center gap-default">
                    <h2 className="text-base font-semibold text-content-emphasis">{p.label}</h2>
                    {p.shared ? <StatusBadge variant="success">{t('sharedBadge')}</StatusBadge> : null}
                </div>
                <p className="text-sm text-content-default">{p.definition}</p>
                {use ? <UseInBook workspaceSlug={use.workspaceSlug} pattern={{ name: p.name, label: p.label }} plannable={use.plannable} /> : null}
            </div>
            <div className="grid gap-default md:grid-cols-2">
                <div>
                    <h3 className="text-xs font-medium uppercase text-content-muted">{t('roles')}</h3>
                    <ul className="list-disc pl-5 text-sm text-content-default">
                        {p.roles.map((r) => (
                            <li key={r.key}>{r.label}</li>
                        ))}
                    </ul>
                </div>
                <div>
                    <h3 className="text-xs font-medium uppercase text-content-muted">{t('steps')}</h3>
                    <ol className="list-decimal pl-5 text-sm text-content-default">
                        {p.steps.map((s) => (
                            <li key={s.key}>{s.label}</li>
                        ))}
                    </ol>
                </div>
            </div>
            {p.constraints.length > 0 ? (
                <div>
                    <h3 className="text-xs font-medium uppercase text-content-muted">{t('constraintsTitle')}</h3>
                    <ul className="list-disc pl-5 text-sm text-content-default">
                        {p.constraints.map((c, i) => (
                            <ConstraintLine key={i} c={c} />
                        ))}
                    </ul>
                </div>
            ) : null}
            {p.works.map((pw) => {
                const w = workOf.get(pw.work);
                return (
                    <div key={pw.work} className="space-y-tight" data-testid="pattern-work" data-work={pw.work}>
                        <h3 className="text-sm font-medium text-content-emphasis">{t(`works.${pw.work}`)}</h3>
                        {pw.witnessCount === 0 ? (
                            <p className="text-sm text-content-muted" data-testid="pattern-absent" data-absent={pw.absent ?? ''}>
                                {pw.absent === 'NOT_FOUND'
                                    ? t('notFound')
                                    : pw.absent === 'NOT_FOUND_IN_REVIEWED' && w !== undefined
                                      ? t('notFoundInReviewed', { covered: w.covered, units: w.units, remaining: w.units - w.covered })
                                      : t('notChecked')}
                            </p>
                        ) : (
                            <>
                                <p className="text-xs text-content-muted">{pw.cut ? t('occursAtLeast', { count: pw.witnessCount }) : t('occurs', { count: pw.witnessCount })}</p>
                                <ol className="space-y-default">
                                    {pw.witnesses.map((wit, i) => (
                                        <li key={i} className="space-y-tight" data-testid="pattern-witness">
                                            {wit.passages.map((ps, j) => (
                                                <div key={j} className="space-y-tight">
                                                    <p className="text-xs font-medium text-content-emphasis">{ps.step}</p>
                                                    <figure className="space-y-tight">
                                                        <blockquote className="whitespace-pre-line border-l-2 border-border-subtle pl-3 font-serif text-sm text-content-default" data-testid="pattern-passage">
                                                            {ps.before}
                                                            <mark className="bg-transparent font-semibold text-content-emphasis">{ps.quote}</mark>
                                                            {ps.after}
                                                        </blockquote>
                                                        <figcaption className="text-xs text-content-muted">{t('translatorCitation', { translator: w?.translator ?? '', citation: ps.citation })}</figcaption>
                                                    </figure>
                                                    {ps.gloss !== null ? (
                                                        <p className="text-xs text-content-muted" data-testid="pattern-gloss">
                                                            {t('gloss')}: {ps.gloss}
                                                        </p>
                                                    ) : null}
                                                </div>
                                            ))}
                                        </li>
                                    ))}
                                </ol>
                            </>
                        )}
                    </div>
                );
            })}
        </Card>
    );
}

export function PatternsCatalogue({ view, use }: PatternsCatalogueProps) {
    const t = useTranslations('patterns.catalogue');
    if (view.state === 'NOT_PRESENT') {
        return (
            <Card className="p-4" data-testid="patterns-not-present">
                <p className="text-sm text-content-muted">{t('notPresent')}</p>
            </Card>
        );
    }
    const labelOf = new Map(view.patterns.map((p) => [p.name, p.label] as const));
    return (
        <div className="space-y-section" data-testid="patterns-catalogue">
            <Card className="space-y-tight p-4">
                <h2 className="text-sm font-medium text-content-emphasis">{t('coverage')}</h2>
                <ul className="text-sm text-content-default">
                    {view.works.map((w) => (
                        <li key={w.work} data-testid="patterns-coverage" data-work={w.work} data-partial={w.partial ? 'true' : 'false'}>
                            {t(`works.${w.work}`)}: {w.partial ? t('coveragePartial', { covered: w.covered, units: w.units }) : t('coverageFull', { units: w.units })}
                        </li>
                    ))}
                </ul>
                <p className="text-xs text-content-muted">{t('ourWords')}</p>
            </Card>
            {view.works.length > 1 ? (
                <Card className="space-y-tight p-4" data-testid="patterns-shared">
                    <h2 className="text-sm font-medium text-content-emphasis">{t('shared')}</h2>
                    {view.shared.length === 0 ? (
                        <p className="text-sm text-content-muted">{t('sharedNone')}</p>
                    ) : (
                        <ul className="list-disc pl-5 text-sm text-content-default">
                            {view.shared.map((n) => (
                                <li key={n}>{labelOf.get(n) ?? n}</li>
                            ))}
                        </ul>
                    )}
                </Card>
            ) : null}
            <ol className="space-y-default">
                {view.patterns.map((p) => (
                    <li key={p.name}>
                        <PatternCard p={p} works={view.works} use={use} />
                    </li>
                ))}
            </ol>
        </div>
    );
}

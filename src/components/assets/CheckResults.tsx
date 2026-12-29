'use client';

/**
 * What the checks made of a version (Phase 14.1, D77), each in words with what was found and what is allowed. WHAT WAS NOT
 * LOOKED AT IS SAID, never left to be taken for a pass (rule 6). What holds the version back comes first, then what only
 * warns, then what nobody could check here; what passed is a closed list with its count.
 */
import { useTranslations } from 'next-intl';
import { Accordion, AccordionContent, AccordionItem, AccordionTrigger } from '@/components/ui/accordion';
import { StatusBadge, type StatusBadgeVariant } from '@/components/ui/status-badge';
import type { CheckResult } from '@/lib/game/asset/schema';
import { shownText } from '@/lib/tools/shown-text';
import { useAssetWords } from './use-asset-words';

type Standing = 'HOLDS' | 'WARNS' | 'NOT_CHECKED' | 'PASSED';
export function standingOf(r: CheckResult): Standing {
    if (r.verdict === 'PASS') return 'PASSED';
    if (r.blocks) return 'HOLDS';
    return r.verdict === 'FAIL' ? 'WARNS' : 'NOT_CHECKED';
}
const VARIANT: Readonly<Record<Standing, StatusBadgeVariant>> = { HOLDS: 'error', WARNS: 'warning', NOT_CHECKED: 'neutral', PASSED: 'success' };

function Row({ result }: { result: CheckResult }) {
    const t = useTranslations('game.assets');
    const words = useAssetWords();
    const standing = standingOf(result);
    const said = [result.reason ? words.reason(result.reason) : null, words.figures(result), result.about ? t('checks.about', { name: shownText(result.about) }) : null].filter((s) => s !== null);
    return (
        <li className="space-y-tight border-l-2 border-border-subtle pl-compact text-sm" data-testid={`check-${result.check}`}>
            <span className="flex flex-wrap items-center gap-tight">
                <span className="font-medium text-content-emphasis">{words.check(result.check)}</span>
                <StatusBadge variant={VARIANT[standing]}>{t(`checks.standing.${standing === 'HOLDS' && result.verdict === 'NOT_ASSESSED' ? 'HOLDS_UNKNOWN' : standing}`)}</StatusBadge>
            </span>
            {said.length > 0 ? <p className="break-words text-content-default">{said.join(' ')}</p> : null}
            {result.profile || result.file ? (
                <p className="break-words text-xs text-content-muted">{[result.profile ? t(`profiles.${result.profile}`) : null, result.file ? shownText(result.file) : null].filter((s) => s !== null).join(' · ')}</p>
            ) : null}
        </li>
    );
}

export function CheckResults({ results }: { results: readonly CheckResult[] }) {
    const t = useTranslations('game.assets.checks');
    if (results.length === 0) return <p className="text-sm text-content-muted">{t('none')}</p>;
    const of = (s: Standing): CheckResult[] => results.filter((r) => standingOf(r) === s);
    const passed = of('PASSED');
    const open = (['HOLDS', 'WARNS', 'NOT_CHECKED'] as const).flatMap(of);
    return (
        <div className="space-y-default">
            {open.length > 0 ? (
                <ul className="space-y-compact" aria-label={t('toRead')}>
                    {open.map((r, i) => (
                        <Row key={i} result={r} />
                    ))}
                </ul>
            ) : null}
            {passed.length > 0 ? (
                <Accordion type="single" collapsible>
                    <AccordionItem value="passed" density="flush">
                        <AccordionTrigger size="sm" className="py-tight text-content-default" data-testid="checks-passed">
                            {t('passed', { count: passed.length })}
                        </AccordionTrigger>
                        <AccordionContent size="sm">
                            <ul className="space-y-compact">
                                {passed.map((r, i) => (
                                    <Row key={i} result={r} />
                                ))}
                            </ul>
                        </AccordionContent>
                    </AccordionItem>
                </Accordion>
            ) : null}
        </div>
    );
}

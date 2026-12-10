'use client';

/**
 * The interview setup sheet's meter (Phase 7.1, D43): before a session starts, the month's generated questions against
 * the plan's allowance, the AI spend against the workspace's ceiling, and what this session draws on at most. A month
 * that cannot take it says so (the start route refuses it PLAN_LIMIT_EXCEEDED all the same).
 */
import { useTranslations } from 'next-intl';
import { formatMicroUsd } from '@/lib/billing/api-client';
import type { UsageMeter } from '@/lib/billing/view';
import { sessionEstimate, type InterviewSetup } from '@/lib/interview/setup';

export function UsageMeterNote({ usage, setup }: { usage: UsageMeter | null; setup: InterviewSetup }) {
    const t = useTranslations('billing.meter');
    if (!usage) {
        return (
            <p className="px-6 pb-2 text-xs text-content-muted" data-testid="usage-meter">
                {t('unavailable')}
            </p>
        );
    }
    const estimate = sessionEstimate(setup, usage);
    const q = usage.questions;
    return (
        <div className="space-y-tight px-6 pb-2" data-testid="usage-meter" aria-live="polite">
            <p className="text-xs font-medium text-content-emphasis">{t('title')}</p>
            <p className="text-xs text-content-muted" data-testid="usage-meter-questions">
                {q.allowance === null ? t('questionsUnlimited', { used: q.used }) : t('questions', { used: q.used, allowance: q.allowance })}
            </p>
            <p className="text-xs text-content-muted">{t('ai', { spent: formatMicroUsd(usage.ai.spentMicroUsd), cap: formatMicroUsd(usage.ai.ceilingMicroUsd) })}</p>
            <p className="text-xs text-content-default" data-testid="usage-meter-estimate">
                {estimate.questionsAtMost === null
                    ? t('estimateOpen', { cost: formatMicroUsd(estimate.costAtMostMicroUsd) })
                    : t('estimate', { questions: estimate.questionsAtMost, cost: formatMicroUsd(estimate.costAtMostMicroUsd) })}
            </p>
            {estimate.overAllowance ? (
                <p className="text-xs text-content-warning" role="status" data-testid="usage-meter-over">
                    {estimate.overAllowance === 'SPENT' ? t('spent') : t('tooMany', { remaining: q.remaining ?? 0 })}
                </p>
            ) : null}
        </div>
    );
}

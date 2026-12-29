'use client';

/**
 * What a condition says beside itself (12.3, D74): its sentence, that it needs something that was deleted, the entries it
 * asks for with no link to say they open this one, and, where there is no condition and several things open the entry,
 * that how they combine is not decided. None of it ever says a condition is met: nothing here works that out.
 */
import { useTranslations } from 'next-intl';
import { TriangleAlert } from 'lucide-react';
import { brokenAtoms, conditionSentence, notDecided, unlinkedAtoms, type Condition } from '@/lib/bible/condition';
import type { FieldDef } from '@/lib/bible/template-schema';
import { fieldAnchor, type ConditionContext } from './condition-context';

export function ConditionText({ value, context }: { value: Condition | null; context: ConditionContext | undefined }) {
    const t = useTranslations('game.condition');
    if (value === null) {
        // Only links read in full, with none that opens it, say nothing is needed; one link says that one thing is.
        const openers = context?.openers ?? null;
        const words = openers === null ? 'notSet' : notDecided(null, openers) ? 'notDecided' : openers.size === 1 ? 'oneOpens' : 'none';
        return (
            <p className="text-sm text-content-muted" data-testid="condition-empty">
                {t(words)}
            </p>
        );
    }
    const names = context?.names ?? new Map<string, string>();
    const broken = brokenAtoms(value, names);
    const known = new Set(broken.map((a) => a.id));
    const unlinked = context?.openers ? unlinkedAtoms(value, context.openers).filter((a) => !known.has(a.id)) : [];
    return (
        <div className="space-y-tight">
            <p className="text-sm text-content-default" data-testid="condition-sentence">
                {conditionSentence(value, names)}
            </p>
            {broken.length > 0 ? (
                <p className="flex items-center gap-tight text-sm text-content-error" data-testid="condition-broken">
                    <TriangleAlert className="size-4" aria-hidden="true" />
                    {t('broken')}
                </p>
            ) : null}
            {unlinked.length > 0 ? (
                <p className="text-xs text-content-muted" data-testid="condition-unlinked">
                    {t('unlinked', { names: [...new Set(unlinked.map((a) => names.get(a.id) ?? ''))].join(', ') })}
                </p>
            ) : null}
        </div>
    );
}

/** The page's own notice: each field whose condition needs something that was deleted, linked to where it is. */
export function BrokenConditionsNotice({ fields }: { fields: readonly FieldDef[] }) {
    const t = useTranslations('game.condition');
    if (fields.length === 0) return null;
    return (
        <div className="space-y-tight rounded-lg border border-border-default bg-bg-warning p-3" role="status" data-testid="broken-conditions">
            {fields.map((def) => (
                <p key={def.key} className="text-sm text-content-warning">
                    <a className="font-medium underline underline-offset-2" href={`#${fieldAnchor(def.key)}`}>
                        {def.label}
                    </a>{' '}
                    {t('needsDeleted')}
                </p>
            ))}
        </div>
    );
}

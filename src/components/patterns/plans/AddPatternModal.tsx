'use client';

/**
 * Add a catalogue pattern at the end of a plan (Phase 8.3c; D63): the pattern, how it joins the one before (CHAIN or
 * OVERLAY; the first pattern takes neither), and under OVERLAY which of its roles an earlier plan role plays (at most
 * four). The composition is the server's: a way the patterns cannot be joined is refused with its code, worded here,
 * and the modal stays open with the author's choices.
 */
import { useEffect, useState, type Dispatch, type FormEvent, type SetStateAction } from 'react';
import { useTranslations } from 'next-intl';
import { Button } from '@/components/ui/button';
import { Combobox, type ComboboxOption } from '@/components/ui/combobox';
import { FormField } from '@/components/ui/form-field';
import { Modal } from '@/components/ui/modal';
import { RadioGroup, RadioGroupItem } from '@/components/ui/radio-group';
import type { PlanCataloguePattern, PlanPageView } from '@/app-layer/usecases/recombination-plan-page';
import type { PlanOperator } from '@/lib/patterns/plans/compose';

/** The most roles one added pattern may share (the request's bound). */
export const SHARES_MAX = 4;

export interface AddPatternModalProps {
    open: boolean;
    setOpen: Dispatch<SetStateAction<boolean>>;
    catalogue: readonly PlanCataloguePattern[];
    plan: Pick<PlanPageView, 'patterns' | 'roles'>;
    /** Sends the change; true when it was taken (the modal then closes). */
    onAdd: (body: { patternKey: string; operator?: PlanOperator | null; shares?: { role: string; planRole: string }[] }) => Promise<boolean>;
}

export function AddPatternModal({ open, setOpen, catalogue, plan, onAdd }: AddPatternModalProps) {
    const t = useTranslations('patterns.plans.add');
    const first = plan.patterns.length === 0;
    const [pattern, setPattern] = useState<string | null>(null);
    const [operator, setOperator] = useState<PlanOperator>('CHAIN');
    const [shares, setShares] = useState<Readonly<Record<string, string>>>({});
    const [sending, setSending] = useState(false);

    useEffect(() => {
        if (!open) return;
        // eslint-disable-next-line react-hooks/set-state-in-effect
        setPattern(null);
        setOperator('CHAIN');
        setShares({});
    }, [open]);

    const chosen = catalogue.find((p) => p.name === pattern) ?? null;
    const patternOptions: ComboboxOption<string>[] = catalogue.map((p) => ({ value: p.name, label: p.label }));
    const roleOptions: ComboboxOption<string>[] = plan.roles.map((r) => ({ value: r.key, label: r.label }));
    const shareList = Object.entries(shares).map(([role, planRole]) => ({ role, planRole }));
    const tooMany = shareList.length > SHARES_MAX;

    async function submit(e: FormEvent) {
        e.preventDefault();
        if (!chosen || tooMany) return;
        setSending(true);
        const ok = await onAdd({
            patternKey: chosen.name,
            ...(first ? {} : { operator }),
            ...(!first && operator === 'OVERLAY' && shareList.length > 0 ? { shares: shareList } : {}),
        });
        setSending(false);
        if (ok) setOpen(false);
    }

    return (
        <Modal showModal={open} setShowModal={setOpen} title={t('title')}>
            <Modal.Form onSubmit={submit}>
                <Modal.Header title={t('title')} description={t('description')} />
                <Modal.Body className="space-y-default">
                    <FormField label={t('pattern')} required>
                        <Combobox<false, string>
                            id="plan-add-pattern-choice"
                            options={patternOptions}
                            selected={patternOptions.find((o) => o.value === pattern) ?? null}
                            setSelected={(o) => {
                                setPattern(o?.value ?? null);
                                setShares({});
                            }}
                            placeholder={t('choose')}
                            searchPlaceholder={t('search')}
                            emptyState={t('none')}
                            matchTriggerWidth
                        />
                    </FormField>
                    {first ? null : (
                        <fieldset className="space-y-tight">
                            <legend className="text-sm font-medium text-content-emphasis">{t('operator')}</legend>
                            <RadioGroup value={operator} onValueChange={(v) => setOperator(v === 'OVERLAY' ? 'OVERLAY' : 'CHAIN')} aria-label={t('operator')} className="space-y-tight">
                                {(['CHAIN', 'OVERLAY'] as const).map((op) => (
                                    <div key={op} className="flex items-start gap-tight">
                                        <RadioGroupItem value={op} id={`plan-add-operator-${op.toLowerCase()}`} />
                                        <label htmlFor={`plan-add-operator-${op.toLowerCase()}`} className="text-sm text-content-default">
                                            {t(op)}
                                        </label>
                                    </div>
                                ))}
                            </RadioGroup>
                        </fieldset>
                    )}
                    {!first && operator === 'OVERLAY' && chosen ? (
                        <fieldset className="space-y-tight" data-testid="plan-add-shares">
                            <legend className="text-sm font-medium text-content-emphasis">{t('shares')}</legend>
                            <p className="text-xs text-content-muted">{t('sharesHelp')}</p>
                            {chosen.roles.map((r) => (
                                <FormField key={r.key} label={r.label}>
                                    <Combobox<false, string>
                                        id={`plan-add-share-${r.key}`}
                                        options={roleOptions}
                                        selected={roleOptions.find((o) => o.value === shares[r.key]) ?? null}
                                        setSelected={(o) =>
                                            setShares((s) => {
                                                const next = { ...s };
                                                if (o) next[r.key] = o.value;
                                                else delete next[r.key];
                                                return next;
                                            })
                                        }
                                        placeholder={t('ownRole')}
                                        emptyState={t('none')}
                                        matchTriggerWidth
                                    />
                                </FormField>
                            ))}
                            {tooMany ? (
                                <p className="text-sm text-content-error" role="alert">
                                    {t('tooManyShares', { max: SHARES_MAX })}
                                </p>
                            ) : null}
                        </fieldset>
                    ) : null}
                </Modal.Body>
                <Modal.Actions>
                    <Button type="button" variant="secondary" onClick={() => setOpen(false)}>
                        {t('cancel')}
                    </Button>
                    <Button type="submit" variant="primary" loading={sending} disabled={!chosen || tooMany} id="plan-add-pattern-submit">
                        {t('submit')}
                    </Button>
                </Modal.Actions>
            </Modal.Form>
        </Modal>
    );
}

'use client';

/**
 * What an asset is for (Phase 14.1): the engines, the budget it is held to, whether it is one solid thing (14.4: only then
 * does it have to be closed), and whether that is settled. The engines are one
 * profile each, because a file cannot be held to two sets of limits.
 */
import { useId, useState } from 'react';
import { useTranslations } from 'next-intl';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import { RadioGroup, RadioGroupItem } from '@/components/ui/radio-group';
import { StatusBadge } from '@/components/ui/status-badge';
import type { AssetView } from '@/lib/game/asset/api-client';
import type { AssetState } from '@/lib/game/asset/states';
import { TARGET_PROFILE_IDS, TARGET_PROFILES, type TargetProfile } from '@/lib/game/asset/vocabulary';
import { Pick } from './AddFiles';

const NONE = 'none';
const UNREAL = TARGET_PROFILE_IDS.filter((p) => TARGET_PROFILES[p] === 'unreal');
const UNITY: TargetProfile = 'unity-desktop-urp';

export interface AssetPlanProps {
    asset: AssetView;
    budgetClasses: readonly string[];
    canRun: boolean;
    busy: boolean;
    onChange: (body: { state?: AssetState; budgetClass?: string | null; targetProfiles?: TargetProfile[]; solid?: boolean }) => void;
}

export function AssetPlan({ asset, budgetClasses, canRun, busy, onChange }: AssetPlanProps) {
    const t = useTranslations('game.assets');
    const id = useId();
    const [unreal, setUnreal] = useState<string>(UNREAL.find((p) => asset.targetProfiles.includes(p)) ?? NONE);
    const [unity, setUnity] = useState(asset.targetProfiles.includes(UNITY));
    const [budget, setBudget] = useState(asset.budgetClass ?? NONE);
    const [solid, setSolid] = useState(asset.solid);
    const budgetName = (b: string): string => (t.has(`plan.budgets.${b.split('.').join('_')}`) ? t(`plan.budgets.${b.split('.').join('_')}`) : b);
    const targetProfiles = [...(unreal === NONE ? [] : [unreal as TargetProfile]), ...(unity ? [UNITY] : [])];
    const budgetClass = budget === NONE ? null : budget;
    const changed = solid !== asset.solid || budgetClass !== asset.budgetClass || targetProfiles.length !== asset.targetProfiles.length || targetProfiles.some((p) => !asset.targetProfiles.includes(p));
    const editing = canRun && asset.state === 'DRAFT';
    return (
        <div className="space-y-default" data-testid="asset-plan">
            <p className="flex flex-wrap items-center gap-tight text-sm text-content-default">
                {t(`types.${asset.assetType}`)}
                <StatusBadge variant={asset.state === 'LOCKED' ? 'success' : 'neutral'}>{t(`plan.states.${asset.state}`)}</StatusBadge>
            </p>
            {asset.state === 'DRAFT' ? null : <p className="max-w-prose text-sm text-content-muted">{t(asset.state === 'RETIRED' && asset.elementId === null ? 'plan.entryGone' : `plan.stateHelp.${asset.state}`)}</p>}
            {editing ? (
                <>
                    <fieldset className="space-y-tight">
                        <legend className="text-sm font-medium text-content-emphasis">{t('plan.engines')}</legend>
                        <RadioGroup value={unreal} onValueChange={setUnreal} aria-label={t('plan.unreal')} className="flex flex-wrap gap-default">
                            {[...UNREAL, NONE].map((p) => (
                                <label key={p} htmlFor={`${id}-${p}`} className="flex items-center gap-tight text-sm text-content-default">
                                    <RadioGroupItem value={p} id={`${id}-${p}`} />
                                    {p === NONE ? t('plan.notUnreal') : t(`profiles.${p}`)}
                                </label>
                            ))}
                        </RadioGroup>
                        <div className="flex items-center gap-tight">
                            <Checkbox id={`${id}-unity`} checked={unity} onCheckedChange={(v) => setUnity(v === true)} />
                            <label htmlFor={`${id}-unity`} className="text-sm text-content-default">
                                {t(`profiles.${UNITY}`)}
                            </label>
                        </div>
                    </fieldset>
                    <Pick label={t('plan.budget')} help={t('plan.budgetHelp')} value={budget} options={[{ value: NONE, label: t('plan.noBudget') }, ...budgetClasses.map((b) => ({ value: b, label: budgetName(b) }))]} onPick={setBudget} />
                    <div className="space-y-tight">
                        <div className="flex items-center gap-tight">
                            <Checkbox id={`${id}-solid`} checked={solid} onCheckedChange={(v) => setSolid(v === true)} aria-describedby={`${id}-solid-help`} />
                            <label htmlFor={`${id}-solid`} className="text-sm text-content-default">
                                {t('plan.solid')}
                            </label>
                        </div>
                        <p id={`${id}-solid-help`} className="max-w-prose text-xs text-content-muted">
                            {t('plan.solidHelp')}
                        </p>
                    </div>
                    {changed ? <p className="max-w-prose text-sm text-content-muted">{t('plan.changeHelp')}</p> : null}
                    <div className="flex flex-wrap gap-tight">
                        <Button variant="primary" disabled={busy || !changed} onClick={() => onChange({ targetProfiles, budgetClass, solid })} id="asset-plan-save">
                            {t('plan.save')}
                        </Button>
                        <Button variant="secondary" disabled={busy || changed} onClick={() => onChange({ state: 'LOCKED' })}>
                            {t('plan.lock')}
                        </Button>
                        <Button variant="secondary" disabled={busy || changed} onClick={() => onChange({ state: 'RETIRED' })}>
                            {t('plan.retire')}
                        </Button>
                    </div>
                </>
            ) : (
                <ul className="space-y-tight text-sm text-content-default">
                    {asset.targetProfiles.length === 0 ? <li>{t('engines.none')}</li> : asset.targetProfiles.map((p) => <li key={p}>{t(`profiles.${p}`)}</li>)}
                    <li>{t('plan.budgetIs', { name: asset.budgetClass === null ? t('plan.noBudget') : budgetName(asset.budgetClass) })}</li>
                    <li>{t(asset.solid ? 'plan.isSolid' : 'plan.isNotSolid')}</li>
                </ul>
            )}
            {canRun && asset.state !== 'DRAFT' && asset.elementId !== null ? (
                <Button variant="secondary" disabled={busy} onClick={() => onChange({ state: 'DRAFT' })} id="asset-reopen">
                    {t(asset.state === 'LOCKED' ? 'plan.unlock' : 'plan.takeOut')}
                </Button>
            ) : null}
        </div>
    );
}

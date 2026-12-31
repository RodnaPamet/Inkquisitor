'use client';

/**
 * The studies of games (Phase 17.2; D81): the workspace's studies, and a new one. A new study is made and declared in
 * one form: the game's name, its version (updates change games), platform, store, what the right to study it rests on,
 * the two questions in the settlement's exact words, and where the author lives (outside the EU, one more notice). An
 * answer of no is refused by the server with its code and nothing is recorded; the study then waits on its About tab.
 */
import { useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useTranslations } from 'next-intl';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { Checkbox } from '@/components/ui/checkbox';
import { FormField } from '@/components/ui/form-field';
import { Input } from '@/components/ui/input';
import { RadioGroup, RadioGroupItem } from '@/components/ui/radio-group';
import { StatusBadge } from '@/components/ui/status-badge';
import { Heading } from '@/components/ui/typography';
import { APP_ROUTES } from '@/lib/app-routes';
import { studiesApi, type GameStudyView } from '@/lib/game/evidence/api-client';
import { STUDY_BASES } from '@/lib/game/evidence/rights';
import { STUDY_COUNTRIES, type StudyCountry } from '@/lib/game/evidence/vocabulary';
import { useStudyRefusal } from './study-refusal';

export function StudiesList({ workspaceSlug, studies, truncated, max }: { workspaceSlug: string; studies: GameStudyView[]; truncated: boolean; max: number }) {
    const t = useTranslations('game.study.list');
    return (
        <div className="space-y-section">
            <section aria-labelledby="studies-heading" className="space-y-default">
                <Heading level={2} id="studies-heading">
                    {t('title')}
                </Heading>
                {studies.length === 0 ? (
                    <p className="text-sm text-content-muted" data-testid="studies-empty">
                        {t('empty')}
                    </p>
                ) : (
                    <ul className="space-y-tight" data-testid="studies-list">
                        {studies.map((s) => (
                            <li key={s.id}>
                                <Card className="flex flex-wrap items-center gap-tight p-4">
                                    <Link href={APP_ROUTES.gameStudy(workspaceSlug, s.id)} className="font-medium text-content-brand hover:underline" data-testid="study-link">
                                        {s.title}
                                    </Link>
                                    <span className="text-sm text-content-muted">{s.version}</span>
                                    <StatusBadge variant="neutral">{t(`basisShort.${s.basis}`)}</StatusBadge>
                                    {s.state === 'CLOSED' ? <StatusBadge variant="neutral">{t('closed')}</StatusBadge> : null}
                                </Card>
                            </li>
                        ))}
                    </ul>
                )}
                {truncated ? <p className="text-sm text-content-muted">{t('truncated', { max })}</p> : null}
            </section>
            <NewStudyForm workspaceSlug={workspaceSlug} />
        </div>
    );
}

function NewStudyForm({ workspaceSlug }: { workspaceSlug: string }) {
    const t = useTranslations('game.study.create');
    const tStudy = useTranslations('game.study');
    const tList = useTranslations('game.study.list');
    const refusal = useStudyRefusal();
    const router = useRouter();
    const [title, setTitle] = useState('');
    const [version, setVersion] = useState('');
    const [platform, setPlatform] = useState('');
    const [store, setStore] = useState('');
    const [basis, setBasis] = useState<(typeof STUDY_BASES)[number]>('OBSERVE_ONLY');
    const [lawfulCopy, setLawfulCopy] = useState(false);
    const [noDuty, setNoDuty] = useState(false);
    const [country, setCountry] = useState<StudyCountry>('BULGARIA');
    const [busy, setBusy] = useState(false);
    const [error, setError] = useState<string | null>(null);
    const [made, setMade] = useState<string | null>(null);
    const api = studiesApi(workspaceSlug);

    const submit = async (e: React.FormEvent) => {
        e.preventDefault();
        setBusy(true);
        setError(null);
        // A study made a moment ago whose declaration was refused is declared again, never made a second time.
        let studyId: string | null = made;
        try {
            studyId ??= (await api.create({ title, version, platform, store, basis, mode: 'PLAY' })).study.id;
            await api.declare(studyId, { lawfulCopy, noDuty, country });
            router.push(APP_ROUTES.gameStudy(workspaceSlug, studyId));
        } catch (err) {
            // A study made and not declared waits on its About tab; the refusal is said here first.
            setError(t('failed', { reason: refusal(err) }));
            setMade(studyId);
        } finally {
            setBusy(false);
        }
    };

    return (
        <Card className="space-y-default p-5">
            <form onSubmit={(e) => void submit(e)} className="space-y-default" aria-labelledby="new-study-heading" data-testid="new-study-form">
                <Heading level={2} id="new-study-heading">
                    {t('title')}
                </Heading>
                <FormField label={t('gameTitle')} required>
                    <Input value={title} onChange={(e) => setTitle(e.target.value)} disabled={made !== null} data-testid="study-title" />
                </FormField>
                <FormField label={t('version')} description={t('versionHelp')} required>
                    <Input value={version} onChange={(e) => setVersion(e.target.value)} disabled={made !== null} data-testid="study-version" />
                </FormField>
                <FormField label={t('platform')}>
                    <Input value={platform} onChange={(e) => setPlatform(e.target.value)} disabled={made !== null} data-testid="study-platform" />
                </FormField>
                <FormField label={t('store')}>
                    <Input value={store} onChange={(e) => setStore(e.target.value)} disabled={made !== null} data-testid="study-store" />
                </FormField>
                <fieldset className="space-y-tight">
                    <legend id="study-basis-legend" className="text-sm font-medium text-content-emphasis">
                        {t('basis')}
                    </legend>
                    <RadioGroup aria-labelledby="study-basis-legend" value={basis} onValueChange={(v) => setBasis(v as (typeof STUDY_BASES)[number])} disabled={made !== null} data-testid="study-basis">
                        {STUDY_BASES.map((b) => (
                            <div key={b} className="flex items-center gap-tight">
                                <RadioGroupItem id={`study-basis-${b}`} value={b} />
                                <label htmlFor={`study-basis-${b}`} className="text-sm text-content-default">
                                    {t(`basisOptions.${b}`)}
                                </label>
                            </div>
                        ))}
                    </RadioGroup>
                </fieldset>
                <fieldset className="space-y-tight rounded-md border border-border-subtle p-3" data-testid="study-declaration">
                    <legend className="px-1 text-sm font-medium text-content-emphasis">{t('declaration')}</legend>
                    <div className="flex items-start gap-tight">
                        <Checkbox id="study-lawful" checked={lawfulCopy} onCheckedChange={(v) => setLawfulCopy(v === true)} data-testid="study-lawful" />
                        <label htmlFor="study-lawful" className="text-sm text-content-default">
                            {t('lawful')}
                        </label>
                    </div>
                    <div className="flex items-start gap-tight">
                        <Checkbox id="study-no-duty" checked={noDuty} onCheckedChange={(v) => setNoDuty(v === true)} data-testid="study-no-duty" />
                        <label htmlFor="study-no-duty" className="text-sm text-content-default">
                            {t('noDuty')}
                        </label>
                    </div>
                    <p className="text-sm text-content-muted" data-testid="study-recorded">
                        {t('recorded')}
                    </p>
                </fieldset>
                <fieldset className="space-y-tight">
                    <legend id="study-country-legend" className="text-sm font-medium text-content-emphasis">
                        {t('country')}
                    </legend>
                    <RadioGroup aria-labelledby="study-country-legend" value={country} onValueChange={(v) => setCountry(v as StudyCountry)} data-testid="study-country">
                        {STUDY_COUNTRIES.map((c) => (
                            <div key={c} className="flex items-center gap-tight">
                                <RadioGroupItem id={`study-country-${c}`} value={c} />
                                <label htmlFor={`study-country-${c}`} className="text-sm text-content-default">
                                    {t(`countries.${c}`)}
                                </label>
                            </div>
                        ))}
                    </RadioGroup>
                    {country === 'US' || country === 'OTHER' ? (
                        <p className="text-sm text-content-muted" data-testid="outside-eu">
                            {tStudy('outsideEu')}
                        </p>
                    ) : null}
                </fieldset>
                {error ? (
                    <p className="text-sm text-content-error" role="alert" data-testid="new-study-error">
                        {error}
                    </p>
                ) : null}
                {made ? (
                    // The study is made: what it is of stays as it was made, and only the two questions are asked again.
                    <p className="text-sm text-content-muted" data-testid="new-study-made">
                        {t('made')}{' '}
                        <Link href={APP_ROUTES.gameStudy(workspaceSlug, made)} className="font-medium text-content-brand hover:underline" data-testid="new-study-open">
                            {tList('open')}
                        </Link>
                    </p>
                ) : null}
                <Button type="submit" variant="primary" loading={busy} disabled={title.trim() === '' || version.trim() === ''} data-testid="new-study-submit">
                    {busy ? t('submitting') : t('submit')}
                </Button>
            </form>
        </Card>
    );
}

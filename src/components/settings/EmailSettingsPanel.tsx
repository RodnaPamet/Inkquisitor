'use client';

/**
 * Settings → Email (Phase 7.2, D44): whether the address is confirmed (and "send the link again"), and the two
 * lifecycle emails, each OFF until the person turns it on. A change is saved at once; a failed save puts the box back.
 */
import { useState } from 'react';
import { useTranslations } from 'next-intl';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { Checkbox } from '@/components/ui/checkbox';
import { StatusBadge } from '@/components/ui/status-badge';
import type { AccountEmailStatus } from '@/app-layer/usecases/account-email';
import type { EmailPreferenceView } from '@/app-layer/usecases/email-preferences';
import { REMINDER_IDLE_DAYS, type LifecycleEmailCategory } from '@/lib/email/vocabulary';
import { accountEmailApi } from '@/lib/onboarding/api-client';

export interface EmailSettingsPanelProps {
    account: AccountEmailStatus;
    initialPreferences: EmailPreferenceView[];
}

export function EmailSettingsPanel({ account, initialPreferences }: EmailSettingsPanelProps) {
    const t = useTranslations('emailPrefs');
    const [preferences, setPreferences] = useState(initialPreferences);
    const [saving, setSaving] = useState<LifecycleEmailCategory | null>(null);
    const [notice, setNotice] = useState<'saved' | 'failed' | 'resent' | null>(null);
    const [resending, setResending] = useState(false);

    async function toggle(category: LifecycleEmailCategory, subscribed: boolean) {
        const before = preferences;
        setNotice(null);
        setSaving(category);
        setPreferences((rows) => rows.map((r) => (r.category === category ? { ...r, subscribed, isDefault: false } : r)));
        try {
            setPreferences((await accountEmailApi.setPreference(category, subscribed)).preferences);
            setNotice('saved');
        } catch {
            setPreferences(before);
            setNotice('failed');
        }
        setSaving(null);
    }

    async function resend() {
        setNotice(null);
        setResending(true);
        try {
            await accountEmailApi.resend();
            setNotice('resent');
        } catch {
            setNotice('failed');
        }
        setResending(false);
    }

    return (
        <Card className="space-y-default p-6" id="settings-email" data-testid="settings-email">
            <div className="space-y-tight">
                <h2 className="text-lg font-semibold text-content-emphasis">{t('title')}</h2>
                <p className="text-sm text-content-muted">{t('description')}</p>
            </div>
            <div className="flex flex-wrap items-center gap-default">
                <p className="text-sm text-content-default">{t('address', { email: account.email })}</p>
                <StatusBadge variant={account.verified ? 'success' : 'warning'} data-testid="email-verified-badge">
                    {account.verified ? t('verified') : t('unverified')}
                </StatusBadge>
                {!account.verified && account.emailsOn ? (
                    <Button variant="secondary" size="sm" loading={resending} onClick={() => void resend()} id="email-resend" text={t('resend')} />
                ) : null}
            </div>
            {!account.verified ? <p className="text-sm text-content-muted">{t('unverifiedHelp')}</p> : null}
            {!account.emailsOn ? (
                <p className="text-sm text-content-muted" data-testid="emails-off">
                    {t('emailsOff')}
                </p>
            ) : null}
            <ul className="space-y-default" id="email-preferences">
                {preferences.map((p) => (
                    <li key={p.category} className="flex items-start gap-tight">
                        <Checkbox
                            id={`email-pref-${p.category}`}
                            checked={p.subscribed}
                            disabled={saving !== null}
                            onCheckedChange={(v) => void toggle(p.category, v === true)}
                            aria-describedby={`email-pref-${p.category}-help`}
                        />
                        <div className="space-y-tight">
                            <label htmlFor={`email-pref-${p.category}`} className="text-sm font-medium text-content-emphasis">
                                {t(`categories.${p.category}.label`)}
                            </label>
                            <p className="text-sm text-content-muted" id={`email-pref-${p.category}-help`}>
                                {t(`categories.${p.category}.help`, { days: REMINDER_IDLE_DAYS })}
                            </p>
                        </div>
                    </li>
                ))}
            </ul>
            {notice ? (
                <p className={notice === 'failed' ? 'text-sm text-content-error' : 'text-sm text-content-muted'} role={notice === 'failed' ? 'alert' : 'status'} data-testid="email-notice">
                    {t(notice)}
                </p>
            ) : null}
        </Card>
    );
}

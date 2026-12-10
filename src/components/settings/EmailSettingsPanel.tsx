'use client';

/**
 * Settings → Email (Phase 7.2, D44): the account's address (proved by its sign-in provider) and the two lifecycle
 * emails, each OFF until the person turns it on. A change is saved at once; a failed save puts the box back.
 */
import { useState } from 'react';
import { useTranslations } from 'next-intl';
import { Card } from '@/components/ui/card';
import { Checkbox } from '@/components/ui/checkbox';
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
    const [notice, setNotice] = useState<'saved' | 'failed' | null>(null);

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

    return (
        <Card className="space-y-default p-6" id="settings-email" data-testid="settings-email">
            <div className="space-y-tight">
                <h2 className="text-lg font-semibold text-content-emphasis">{t('title')}</h2>
                <p className="text-sm text-content-muted">{t('description')}</p>
            </div>
            <p className="text-sm text-content-default" data-testid="email-address">
                {t('address', { email: account.email })}
            </p>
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

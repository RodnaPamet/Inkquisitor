'use client';

/**
 * Settings → Notifications (issue #110; owner decisions 2026-12-18): one switch a kind, for this workspace, every one
 * ON until the person turns it off. A change is saved at once; a failed save puts the box back.
 */
import { useState } from 'react';
import { useTranslations } from 'next-intl';
import { Card } from '@/components/ui/card';
import { Checkbox } from '@/components/ui/checkbox';
import { notificationsApi } from '@/lib/notifications/api-client';
import type { NotificationKind, NotificationPreferenceView } from '@/lib/notifications/vocabulary';

export interface NotificationSettingsPanelProps {
    workspaceSlug: string;
    initialPreferences: NotificationPreferenceView[];
}

export function NotificationSettingsPanel({ workspaceSlug, initialPreferences }: NotificationSettingsPanelProps) {
    const t = useTranslations('notifications.settings');
    const [preferences, setPreferences] = useState(initialPreferences);
    const [saving, setSaving] = useState<NotificationKind | null>(null);
    const [notice, setNotice] = useState<'saved' | 'failed' | null>(null);

    async function toggle(kind: NotificationKind, enabled: boolean) {
        const before = preferences;
        setNotice(null);
        setSaving(kind);
        setPreferences((rows) => rows.map((r) => (r.kind === kind ? { ...r, enabled } : r)));
        try {
            setPreferences((await notificationsApi.setPreference(workspaceSlug, kind, enabled)).preferences);
            setNotice('saved');
        } catch {
            setPreferences(before);
            setNotice('failed');
        }
        setSaving(null);
    }

    return (
        <Card className="space-y-default p-6" id="settings-notifications" data-testid="settings-notifications">
            <div className="space-y-tight">
                <h2 className="text-lg font-semibold text-content-emphasis">{t('title')}</h2>
                <p className="text-sm text-content-muted">{t('description')}</p>
            </div>
            <ul className="space-y-default">
                {preferences.map((p) => (
                    <li key={p.kind} className="flex items-start gap-tight">
                        <Checkbox
                            id={`notification-pref-${p.kind}`}
                            checked={p.enabled}
                            disabled={saving !== null}
                            onCheckedChange={(v) => void toggle(p.kind, v === true)}
                            aria-describedby={`notification-pref-${p.kind}-help`}
                        />
                        <div className="space-y-tight">
                            <label htmlFor={`notification-pref-${p.kind}`} className="text-sm font-medium text-content-emphasis">
                                {t(`kinds.${p.kind}.label`)}
                            </label>
                            <p className="text-sm text-content-muted" id={`notification-pref-${p.kind}-help`}>
                                {t(`kinds.${p.kind}.help`)}
                            </p>
                        </div>
                    </li>
                ))}
            </ul>
            {notice ? (
                <p
                    className={notice === 'failed' ? 'text-sm text-content-error' : 'text-sm text-content-muted'}
                    role={notice === 'failed' ? 'alert' : 'status'}
                    data-testid="notification-settings-notice"
                >
                    {t(notice)}
                </p>
            ) : null}
        </Card>
    );
}

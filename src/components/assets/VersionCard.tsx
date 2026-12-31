'use client';

/**
 * One version of an asset (Phase 14.1, D77): its files, where they came from, what the checks found, what each engine makes
 * of it, how it looks (14.5), and the author's decision.
 *
 * THE DECISION names the hash that is shown here. Approve is never the first button nor the primary one, and it stands only
 * where the server would take it: every engine ready, a licence that may be used. Where that licence is a share-alike one
 * the author is asked in one sentence, in a box that starts empty every time.
 */
import { useId, useState } from 'react';
import { useTranslations } from 'next-intl';
import { formatDate, formatDateTime } from '@inkquisitor/ui/lib/format-date';
import { useFileSize } from '@/components/engine/use-figures';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { Checkbox } from '@/components/ui/checkbox';
import { StatusBadge, type StatusBadgeVariant } from '@/components/ui/status-badge';
import { Heading } from '@/components/ui/typography';
import type { AssetsApi, VersionMetaView, VersionView } from '@/lib/game/asset/api-client';
import type { LicenceChoice } from '@/lib/game/asset/licences';
import type { AssetDecision, VersionState } from '@/lib/game/asset/states';
import { shownText } from '@/lib/tools/shown-text';
import { AssetLook } from './AssetLook';
import { CheckResults } from './CheckResults';

export const VERSION_VARIANT: Readonly<Record<VersionState, StatusBadgeVariant>> = { REGISTERED: 'info', CHECKING: 'info', CHECKED: 'warning', CHECK_FAILED: 'error', APPROVED: 'success', RETAKE: 'neutral', REJECTED: 'neutral', SUPERSEDED: 'neutral' };

export interface VersionCardProps {
    api: AssetsApi;
    /** All of the asset's, to compare it with. */
    versions: readonly VersionMetaView[];
    version: VersionView;
    licences: readonly LicenceChoice[];
    /** The version that is approved now, when it is another one. */
    replaces: number | null;
    canRun: boolean;
    busy: boolean;
    onCheck: () => void;
    onDecide: (decision: AssetDecision, shareAlikeSeen: boolean) => void;
}

export function VersionCard({ api, versions, version, licences, replaces, canRun, busy, onCheck, onDecide }: VersionCardProps) {
    const t = useTranslations('game.assets');
    const size = useFileSize();
    const id = useId();
    const [seen, setSeen] = useState(false);
    const { manifest, licence, state } = version;
    const shareAlike = licence.standing === 'ALLOWED' && licence.shareAlike;
    const ready = version.engines.length > 0 && version.engines.every((e) => e.ready);
    const approvable = ready && licence.standing === 'ALLOWED';
    const credit = licences.find((l) => l.code === licence.code)?.credit ?? null;
    const facts: Array<[string, string]> = manifest
        ? [
              [t('version.origin'), manifest.origin === 'EDITED' ? t('version.editedFrom', { number: manifest.parentVersion ?? 0 }) : t(`version.origins.${manifest.origin}`)],
              [t('version.licence'), licence.standing === 'UNKNOWN' ? t('version.licenceUnknown') : licence.name],
              [t('version.author'), manifest.author === null ? t('version.notSaid') : shownText(manifest.author)],
              [t('version.source'), manifest.sourceUrl === null ? t('version.notSaid') : shownText(manifest.sourceUrl)],
              [t('version.obtained'), formatDate(manifest.obtainedAt)],
          ]
        : [];
    /** A file nothing here opens: what it is, and what nobody knows of it. */
    const besideOf = (path: string) => {
        const b = manifest?.prepared?.beside.find((x) => x.file === path);
        if (!b) return null;
        const said = b.is === 'MODEL' ? [t('prepared.beside.figures'), t(`prepared.beside.axes.${b.axes}`)] : [t(`prepared.beside.maps.${b.map}`), b.green ? t(`prepared.beside.green.${b.green}`) : null, t(`prepared.beside.space.${b.colourSpace}`)];
        return (
            <p className="text-xs text-content-muted" data-testid={`beside-${b.is}`}>
                {said.filter((s) => s !== null).join(' ')}
            </p>
        );
    };
    return (
        <Card className="space-y-default p-default" data-testid="asset-version">
            <div className="flex flex-wrap items-center justify-between gap-tight">
                <Heading level={3} id={`${id}-title`} tabIndex={-1} data-asset-version-heading="">
                    {t('version.one', { number: version.number })}
                </Heading>
                <StatusBadge variant={VERSION_VARIANT[state]} data-testid="asset-version-state">
                    {t(`version.states.${state}`)}
                </StatusBadge>
            </div>
            <p className="text-sm text-content-muted">{t('version.added', { date: formatDateTime(version.createdAt) })}</p>
            {version.outOfDate ? <p className="text-sm text-content-warning">{t('version.outOfDate')}</p> : null}
            {manifest === null ? <p className="text-sm text-content-default">{t('version.unreadable')}</p> : null}

            {manifest ? (
                <>
                    <dl className="grid gap-tight text-sm sm:grid-cols-[max-content_1fr] sm:gap-x-default">
                        {facts.map(([name, value]) => (
                            <div key={name} className="contents">
                                <dt className="text-content-muted">{name}</dt>
                                <dd className="break-words text-content-default">{value}</dd>
                            </div>
                        ))}
                    </dl>
                    {licence.standing === 'REFUSED' ? <p className="text-sm text-content-warning">{t(`version.licenceRefused.${licence.because}`)}</p> : null}
                    {credit ? <p className="text-sm text-content-muted">{t('version.credit', { how: credit })}</p> : null}
                    <section aria-labelledby={`${id}-files`} className="space-y-tight">
                        <Heading level={3} as="h4" id={`${id}-files`}>
                            {t('version.files')}
                        </Heading>
                        <ul className="space-y-tight text-sm text-content-default">
                            {manifest.representations.map((r) => (
                                <li key={r.path} className="break-words">
                                    {t('version.file', { role: t(`roles.${r.role}`), path: shownText(r.path), size: size(r.bytes) })}
                                    {besideOf(r.path)}
                                </li>
                            ))}
                        </ul>
                    </section>
                </>
            ) : null}

            {manifest?.prepared ? (
                <ul className="space-y-tight text-sm text-content-default" data-testid="asset-prepared">
                    <li>{t(`prepared.uvs.${manifest.prepared.uvs}`)}</li>
                    {manifest.prepared.notMade.map((l) => (
                        <li key={l.level}>{t(`prepared.notMade.${l.reason}`, { level: l.level })}</li>
                    ))}
                </ul>
            ) : null}

            {state === 'REGISTERED' ? (
                <div className="space-y-tight">
                    <p className="text-sm text-content-muted">{t('version.waiting')}</p>
                    {canRun ? (
                        <Button variant="secondary" disabled={busy} onClick={onCheck} id="asset-check">
                            {t('version.checkNow')}
                        </Button>
                    ) : null}
                </div>
            ) : null}
            {state === 'CHECKING' ? <p className="text-sm text-content-muted">{t('version.checking')}</p> : null}

            {manifest && version.checkSetVersion !== null ? (
                <>
                    <section aria-labelledby={`${id}-engines`} className="space-y-tight">
                        <Heading level={3} as="h4" id={`${id}-engines`}>
                            {t('engines.title')}
                        </Heading>
                        {version.engines.length === 0 ? <p className="text-sm text-content-muted">{t('engines.none')}</p> : null}
                        <ul className="space-y-tight">
                            {version.engines.map((e) => (
                                <li key={e.profile} className="space-y-tight text-sm" data-testid={`engine-verdict-${e.engine}`}>
                                    <span className="flex flex-wrap items-center gap-tight">
                                        <span className="text-content-emphasis">{t(`profiles.${e.profile}`)}</span>
                                        <StatusBadge variant={e.ready ? 'success' : 'warning'}>{e.ready ? t('engines.ready') : t('engines.notReady')}</StatusBadge>
                                    </span>
                                    {e.reason ? <p className="text-content-default">{t(`engines.reasons.${e.reason}`)}</p> : null}
                                </li>
                            ))}
                        </ul>
                    </section>
                    <section aria-labelledby={`${id}-checks`} className="space-y-tight">
                        <Heading level={3} as="h4" id={`${id}-checks`}>
                            {t('checks.title')}
                        </Heading>
                        <CheckResults results={manifest.results} />
                    </section>
                </>
            ) : null}

            {manifest ? <AssetLook api={api} version={version} versions={versions} canRun={canRun} /> : null}

            {state === 'CHECK_FAILED' ? <p className="text-sm text-content-default">{t('decide.failed')}</p> : null}
            {state === 'CHECKED' && canRun && version.sha256 ? (
                <section aria-labelledby={`${id}-decide`} className="space-y-compact" data-testid="asset-decision">
                    <Heading level={3} as="h4" id={`${id}-decide`}>
                        {t('decide.title', { number: version.number })}
                    </Heading>
                    <p className="max-w-prose text-sm text-content-muted">{t('decide.help')}</p>
                    {approvable ? null : <p className="text-sm text-content-default">{licence.standing === 'ALLOWED' ? t('decide.notReady') : t('decide.noLicence')}</p>}
                    {approvable && replaces !== null ? <p className="text-sm text-content-default">{t('decide.replaces', { number: replaces })}</p> : null}
                    {approvable && shareAlike ? (
                        <div className="flex items-start gap-tight">
                            <Checkbox id={`${id}-share-alike`} checked={seen} onCheckedChange={(v) => setSeen(v === true)} disabled={busy} data-testid="asset-share-alike" />
                            <label htmlFor={`${id}-share-alike`} className="text-sm text-content-default">
                                {t('decide.shareAlike')}
                            </label>
                        </div>
                    ) : null}
                    <div className="flex flex-wrap gap-tight">
                        <Button variant="secondary" disabled={busy} onClick={() => onDecide('RETAKE', false)}>
                            {t('decide.RETAKE')}
                        </Button>
                        <Button variant="secondary" disabled={busy} onClick={() => onDecide('REJECTED', false)}>
                            {t('decide.REJECTED')}
                        </Button>
                        {approvable ? (
                            <Button variant="secondary" disabled={busy || (shareAlike && !seen)} onClick={() => onDecide('APPROVED', seen)}>
                                {t('decide.APPROVED')}
                            </Button>
                        ) : null}
                    </div>
                </section>
            ) : null}
        </Card>
    );
}

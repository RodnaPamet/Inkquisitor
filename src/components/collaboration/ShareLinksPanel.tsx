'use client';

/**
 * A book's read-only share links (Phase 7.3, D46), the OWNER's: make a link to the bible or one map — with relation
 * notes, and a map's sticky notes, only when ticked (D46 answer 3; both off by default) — copy it (shown ONCE: only
 * its hash is stored), see how many times each was opened (answer 13), and revoke one through the undo toast. A refusal is worded from its
 * `details.reason`, a plan refusal through the plan's words; the plan's verdict sits beside the form (`PlanGate`).
 */
import { useState, type FormEvent } from 'react';
import { useTranslations } from 'next-intl';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { Checkbox } from '@/components/ui/checkbox';
import { Combobox, type ComboboxOption } from '@/components/ui/combobox';
import { FormField } from '@/components/ui/form-field';
import { Input } from '@/components/ui/input';
import { StatusBadge } from '@/components/ui/status-badge';
import { useToastWithUndo } from '@/components/ui/hooks';
import { PlanGate } from '@/components/billing/PlanGate';
import { usePlanRefusalText } from '@/components/billing/plan-refusal-message';
import { bibleFetch, reasonOf } from '@/lib/bible/api-client';
import { formatDate } from '@inkquisitor/ui/lib/format-date';
import { COLLAB_API, type ShareLinkView } from '@/lib/collaboration/api-client';
import { SHARE_INCLUDE_RELATION_NOTES_DEFAULT, SHARE_INCLUDE_STICKY_NOTES_DEFAULT, SHARE_LINK_TTL_DAYS_DEFAULT, SHARE_LINK_TTL_DAYS_MAX } from '@/lib/collaboration/vocabulary';
import { mapsForMedium, type ShippedMapKind } from '@/lib/canvas/map-kinds';
import type { ProjectMedium } from '@/lib/bible/kinds';
import type { Plan } from '@/lib/billing/plans';
import { useMapLabel } from '@/components/canvas/use-map-label';

const KNOWN_REASONS = ['SAMPLE_BOOK_NOT_SHAREABLE', 'SHARE_LINKS_FULL', 'PLAN_FEATURE_REQUIRED', 'STICKY_NOTES_NOT_A_MAP'];

export interface ShareLinksPanelProps {
    workspaceSlug: string;
    bookId: string;
    sample: boolean;
    /** 12.6: the maps offered are the project's own. */
    medium: ProjectMedium;
    initial: ShareLinkView[];
    allowed: boolean;
    unlockedBy: Plan;
    canManageBilling: boolean;
}

export function ShareLinksPanel({ workspaceSlug, bookId, sample, medium, initial, allowed, unlockedBy, canManageBilling }: ShareLinksPanelProps) {
    const t = useTranslations('collaboration.sharing');
    const mapLabel = useMapLabel();
    const tCollab = useTranslations('collaboration');
    const planText = usePlanRefusalText();
    const triggerUndo = useToastWithUndo();
    const [links, setLinks] = useState(initial);
    const [subject, setSubject] = useState<'BIBLE' | ShippedMapKind>('BIBLE');
    const [days, setDays] = useState(String(SHARE_LINK_TTL_DAYS_DEFAULT));
    const [relationNotes, setRelationNotes] = useState(SHARE_INCLUDE_RELATION_NOTES_DEFAULT);
    const [stickyNotes, setStickyNotes] = useState(SHARE_INCLUDE_STICKY_NOTES_DEFAULT);
    const [busy, setBusy] = useState(false);
    const [created, setCreated] = useState<string | null>(null);
    const [error, setError] = useState<string | null>(null);
    const [hidden, setHidden] = useState<Set<string>>(new Set());

    const subjectOptions: ComboboxOption[] = [
        { value: 'BIBLE', label: t('subjects.BIBLE') },
        ...mapsForMedium(medium).map((k) => ({ value: k, label: `${t('subjects.MAP')}: ${mapLabel(k)}` })),
    ];
    const dayOptions: ComboboxOption[] = [1, SHARE_LINK_TTL_DAYS_DEFAULT, 14, SHARE_LINK_TTL_DAYS_MAX]
        .filter((d, i, all) => all.indexOf(d) === i && d <= SHARE_LINK_TTL_DAYS_MAX)
        .map((d) => ({ value: String(d), label: String(d) }));
    const wordError = (err: unknown) => {
        const reason = reasonOf(err);
        return planText(err) ?? (reason && KNOWN_REASONS.includes(reason) ? t(`reasons.${reason}`) : t('reasons.unknown'));
    };
    const labelOf = (l: ShareLinkView) => (l.subject === 'MAP' ? (l.mapKind ? `${t('subjects.MAP')}: ${mapLabel(l.mapKind)}` : t('subjects.MAP')) : t('subjects.BIBLE'));

    async function reload() {
        const r = await bibleFetch<{ links: ShareLinkView[] }>(COLLAB_API.shareLinks(workspaceSlug, bookId));
        setLinks(r.links);
    }

    async function submit(e: FormEvent) {
        e.preventDefault();
        setBusy(true);
        setError(null);
        setCreated(null);
        try {
            const body =
                subject === 'BIBLE'
                    ? { subject: 'BIBLE', days: Number(days), includeRelationNotes: relationNotes }
                    : { subject: 'MAP', mapKind: subject, days: Number(days), includeRelationNotes: relationNotes, includeStickyNotes: stickyNotes };
            const r = await bibleFetch<{ link: ShareLinkView; url: string }>(COLLAB_API.shareLinks(workspaceSlug, bookId), { method: 'POST', body });
            setCreated(r.url);
            await reload();
        } catch (err) {
            setError(wordError(err));
        }
        setBusy(false);
    }

    function revoke(link: ShareLinkView) {
        setHidden((h) => new Set(h).add(link.id));
        const unhide = () => setHidden((h) => new Set([...h].filter((x) => x !== link.id)));
        triggerUndo({
            message: t('revoked'),
            undoMessage: tCollab('undo'),
            action: () => bibleFetch(COLLAB_API.shareLink(workspaceSlug, bookId, link.id), { method: 'DELETE' }),
            undoAction: unhide,
            onCommit: () => void reload().then(unhide, unhide),
            onError: (err: unknown) => {
                unhide();
                toast.error(wordError(err));
            },
        });
    }

    const shown = links.filter((l) => !hidden.has(l.id));
    return (
        <div className="space-y-section" data-testid="share-links-panel">
            <Card className="space-y-default p-6">
                {!allowed ? <PlanGate plan={unlockedBy} workspaceSlug={workspaceSlug} canManageBilling={canManageBilling} id="sharing-plan-gate" /> : null}
                {sample ? <p className="text-sm text-content-muted">{t('reasons.SAMPLE_BOOK_NOT_SHAREABLE')}</p> : null}
                <form className="space-y-default" id="share-form" onSubmit={(e) => void submit(e)}>
                    <FormField label={t('subject')}>
                        <Combobox
                            id="share-subject"
                            options={subjectOptions}
                            selected={subjectOptions.find((o) => o.value === subject) ?? null}
                            setSelected={(o: ComboboxOption | null) => o && setSubject(o.value as 'BIBLE' | ShippedMapKind)}
                            matchTriggerWidth
                        />
                    </FormField>
                    <FormField label={t('days')}>
                        <Combobox id="share-days" options={dayOptions} selected={dayOptions.find((o) => o.value === days) ?? null} setSelected={(o: ComboboxOption | null) => o && setDays(o.value)} matchTriggerWidth />
                    </FormField>
                    <div className="flex items-start gap-tight">
                        <Checkbox id="share-relation-notes" checked={relationNotes} onCheckedChange={(v) => setRelationNotes(v === true)} aria-describedby="share-relation-notes-help" />
                        <div className="space-y-tight">
                            <label htmlFor="share-relation-notes" className="text-sm font-medium text-content-emphasis">
                                {t('includeRelationNotes')}
                            </label>
                            <p className="text-sm text-content-muted" id="share-relation-notes-help">
                                {t('includeRelationNotesHelp')}
                            </p>
                        </div>
                    </div>
                    {subject !== 'BIBLE' ? (
                        <div className="flex items-start gap-tight">
                            <Checkbox id="share-sticky-notes" checked={stickyNotes} onCheckedChange={(v) => setStickyNotes(v === true)} aria-describedby="share-sticky-notes-help" />
                            <div className="space-y-tight">
                                <label htmlFor="share-sticky-notes" className="text-sm font-medium text-content-emphasis">
                                    {t('includeStickyNotes')}
                                </label>
                                <p className="text-sm text-content-muted" id="share-sticky-notes-help">
                                    {t('includeStickyNotesHelp')}
                                </p>
                            </div>
                        </div>
                    ) : null}
                    <Button type="submit" variant="primary" id="share-create" disabled={busy}>
                        {t('create')}
                    </Button>
                    {error ? (
                        <p className="text-sm text-content-error" role="alert" data-testid="share-error">
                            {error}
                        </p>
                    ) : null}
                </form>
                {created ? (
                    <div className="space-y-tight rounded-md border border-border-subtle p-4" role="status" data-testid="share-created">
                        <FormField label={t('created')}>
                            <Input id="share-link" readOnly value={created} onFocus={(e) => e.currentTarget.select()} />
                        </FormField>
                    </div>
                ) : null}
            </Card>
            <Card className="space-y-default p-6" id="share-links-list">
                {shown.length === 0 ? (
                    <p className="text-sm text-content-muted">{t('none')}</p>
                ) : (
                    <ul className="space-y-default">
                        {shown.map((l) => (
                            <li key={l.id} className="flex flex-wrap items-center gap-tight" data-testid={`share-link-${l.id}`}>
                                <span className="text-sm font-medium text-content-emphasis">{labelOf(l)}</span>
                                <StatusBadge variant={l.status === 'LIVE' ? 'info' : 'neutral'}>{t(`status.${l.status}`)}</StatusBadge>
                                <span className="text-sm text-content-muted">{t('expires', { date: formatDate(l.expiresAt) })}</span>
                                <span className="text-sm text-content-muted" data-testid={`share-link-views-${l.id}`}>
                                    {t('views', { count: l.viewCount })}
                                </span>
                                {l.includeRelationNotes ? <StatusBadge variant="neutral">{t('withRelationNotes')}</StatusBadge> : null}
                                {l.includeStickyNotes ? <StatusBadge variant="neutral">{t('withStickyNotes')}</StatusBadge> : null}
                                {l.status === 'LIVE' ? (
                                    <Button size="sm" variant="secondary" onClick={() => revoke(l)} aria-label={`${t('revoke')}: ${labelOf(l)}`}>
                                        {t('revoke')}
                                    </Button>
                                ) : null}
                            </li>
                        ))}
                    </ul>
                )}
            </Card>
        </div>
    );
}

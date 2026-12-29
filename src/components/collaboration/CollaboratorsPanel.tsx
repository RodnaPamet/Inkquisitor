'use client';

/**
 * Settings → Collaborators (Phase 7.3, D46), the OWNER's: invite a co-author, an editor or a beta reader to some
 * books by email, see the invitations (revoke an open one), and the people collaborating (change their books, remove
 * one). The invitation link is shown ONCE, after it is made (it is never stored); the email, when one is sent, names
 * nobody and no book. A refusal is worded from its `details.reason`, a plan refusal through the plan's words.
 */
import { useState, type FormEvent } from 'react';
import { useRouter } from 'next/navigation';
import { useTranslations } from 'next-intl';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { Combobox, type ComboboxOption } from '@/components/ui/combobox';
import { FormField } from '@/components/ui/form-field';
import { Input } from '@/components/ui/input';
import { StatusBadge } from '@/components/ui/status-badge';
import { useToastWithUndo } from '@/components/ui/hooks';
import { PlanGate } from '@/components/billing/PlanGate';
import { usePlanRefusalText } from '@/components/billing/plan-refusal-message';
import { bibleFetch, reasonOf } from '@/lib/bible/api-client';
import type { ProjectMedium } from '@/lib/bible/kinds';
import { formatDate } from '@inkquisitor/ui/lib/format-date';
import { COLLAB_API, type CollaboratorView, type CreatedInvite, type InviteView } from '@/lib/collaboration/api-client';
import { COLLABORATOR_KINDS, INVITE_TTL_DAYS_DEFAULT, INVITE_TTL_DAYS_MAX, type CollaboratorKind } from '@/lib/collaboration/vocabulary';
import type { Plan } from '@/lib/billing/plans';

export interface CollaboratorsPanelProps {
    workspaceSlug: string;
    books: Array<{ id: string; title: string; medium: ProjectMedium }>;
    invites: InviteView[];
    collaborators: CollaboratorView[];
    /** The plan's verdict: collaborators included, else the plan that unlocks them. */
    allowed: boolean;
    unlockedBy: Plan;
    canManageBilling: boolean;
}

export function CollaboratorsPanel({ workspaceSlug, books, invites: initialInvites, collaborators: initialCollaborators, allowed, unlockedBy, canManageBilling }: CollaboratorsPanelProps) {
    const t = useTranslations('collaboration');
    const router = useRouter();
    const planText = usePlanRefusalText();
    const triggerUndo = useToastWithUndo();
    const [invites, setInvites] = useState(initialInvites);
    const [collaborators, setCollaborators] = useState(initialCollaborators);
    const [email, setEmail] = useState('');
    const [kind, setKind] = useState<CollaboratorKind>('EDITOR');
    const [chosen, setChosen] = useState<ComboboxOption[]>([]);
    const [days, setDays] = useState(String(INVITE_TTL_DAYS_DEFAULT));
    const [busy, setBusy] = useState(false);
    const [created, setCreated] = useState<CreatedInvite | null>(null);
    const [error, setError] = useState<string | null>(null);
    const [editing, setEditing] = useState<string | null>(null);
    const [editBooks, setEditBooks] = useState<ComboboxOption[]>([]);
    const [hidden, setHidden] = useState<Set<string>>(new Set());

    const tGame = useTranslations('game.project');
    const bookOptions: ComboboxOption[] = books.map((b) => ({ value: b.id, label: b.title, ...(b.medium === 'GAME' ? { description: tGame('badge') } : {}) }));
    const dayOptions: ComboboxOption[] = [1, 3, INVITE_TTL_DAYS_DEFAULT, INVITE_TTL_DAYS_MAX]
        .filter((d, i, all) => all.indexOf(d) === i && d <= INVITE_TTL_DAYS_MAX)
        .map((d) => ({ value: String(d), label: String(d) }));
    const kindOptions: ComboboxOption[] = COLLABORATOR_KINDS.map((k) => ({ value: k, label: t(`kinds.${k}`) }));
    const titleOf = (id: string) => books.find((b) => b.id === id)?.title ?? '—';

    const wordError = (err: unknown) => planText(err) ?? (reasonOf(err) && t.has(`invite.reasons.${reasonOf(err)}`) ? t(`invite.reasons.${reasonOf(err)}`) : t('invite.reasons.unknown'));

    async function reload() {
        const r = await bibleFetch<{ invites: InviteView[]; collaborators: CollaboratorView[] }>(COLLAB_API.invites(workspaceSlug));
        setInvites(r.invites);
        setCollaborators(r.collaborators);
    }

    async function submit(e: FormEvent) {
        e.preventDefault();
        setError(null);
        setCreated(null);
        setBusy(true);
        try {
            const r = await bibleFetch<CreatedInvite>(COLLAB_API.invites(workspaceSlug), {
                method: 'POST',
                body: { email, kind, bookIds: chosen.map((o) => o.value), days: Number(days) },
            });
            setCreated(r);
            setEmail('');
            setChosen([]);
            await reload();
        } catch (err) {
            setError(wordError(err));
        }
        setBusy(false);
    }

    function revoke(invite: InviteView) {
        setHidden((h) => new Set(h).add(invite.id));
        const unhide = () => setHidden((h) => new Set([...h].filter((x) => x !== invite.id)));
        triggerUndo({
            message: t('page.revoked'),
            undoMessage: t('undo'),
            action: () => bibleFetch(COLLAB_API.invite(workspaceSlug, invite.id), { method: 'DELETE' }),
            undoAction: unhide,
            onCommit: () => void reload().then(unhide, unhide),
            onError: (err: unknown) => {
                unhide();
                toast.error(wordError(err));
            },
        });
    }

    function remove(c: CollaboratorView) {
        setHidden((h) => new Set(h).add(c.membershipId));
        const unhide = () => setHidden((h) => new Set([...h].filter((x) => x !== c.membershipId)));
        triggerUndo({
            message: t('page.removed'),
            undoMessage: t('undo'),
            action: () => bibleFetch(COLLAB_API.member(workspaceSlug, c.membershipId), { method: 'DELETE' }),
            undoAction: unhide,
            onCommit: () => void reload().then(unhide, unhide),
            onError: (err: unknown) => {
                unhide();
                toast.error(wordError(err));
            },
        });
    }

    async function saveBooks(c: CollaboratorView) {
        setBusy(true);
        try {
            await bibleFetch(COLLAB_API.collaboratorBooks(workspaceSlug, c.membershipId), { method: 'PUT', body: { bookIds: editBooks.map((o) => o.value) } });
            setEditing(null);
            toast.success(t('page.booksSaved'));
            await reload();
            router.refresh();
        } catch (err) {
            toast.error(wordError(err));
        }
        setBusy(false);
    }

    return (
        <div className="space-y-section" data-testid="collaborators-panel">
            <Card className="space-y-default p-6">
                <h2 className="text-lg font-semibold text-content-emphasis">{t('page.inviteTitle')}</h2>
                {!allowed ? <PlanGate plan={unlockedBy} workspaceSlug={workspaceSlug} canManageBilling={canManageBilling} id="collaborators-plan-gate" /> : null}
                <form className="space-y-default" onSubmit={(e) => void submit(e)} id="invite-form">
                    <FormField label={t('page.email')} description={t('page.emailHelp')} required>
                        <Input id="invite-email" type="email" value={email} onChange={(e) => setEmail(e.target.value)} autoComplete="off" />
                    </FormField>
                    <FormField label={t('page.kind')} description={t(`kindHelp.${kind}`)}>
                        <Combobox
                            id="invite-kind"
                            options={kindOptions}
                            selected={kindOptions.find((o) => o.value === kind) ?? null}
                            setSelected={(o: ComboboxOption | null) => o && setKind(o.value as CollaboratorKind)}
                            matchTriggerWidth
                        />
                    </FormField>
                    <FormField label={t('page.books')} description={t('page.booksHelp')} required>
                        <Combobox multiple id="invite-books" options={bookOptions} selected={chosen} setSelected={setChosen} matchTriggerWidth />
                    </FormField>
                    <FormField label={t('page.days')}>
                        <Combobox
                            id="invite-days"
                            options={dayOptions}
                            selected={dayOptions.find((o) => o.value === days) ?? null}
                            setSelected={(o: ComboboxOption | null) => o && setDays(o.value)}
                            matchTriggerWidth
                        />
                    </FormField>
                    <Button type="submit" variant="primary" disabled={busy || email.trim() === '' || chosen.length === 0} id="invite-submit">
                        {t('page.send')}
                    </Button>
                    {error ? (
                        <p className="text-sm text-content-error" role="alert" data-testid="invite-error">
                            {error}
                        </p>
                    ) : null}
                </form>
                {created ? (
                    <div className="space-y-tight rounded-md border border-border-subtle p-4" role="status" data-testid="invite-created">
                        <p className="text-sm font-medium text-content-emphasis">{t('page.sent')}</p>
                        <p className="text-sm text-content-muted">{created.emailed ? t('page.emailed') : t('page.notEmailed')}</p>
                        <FormField label={t('page.linkOnce')}>
                            <Input id="invite-link" readOnly value={created.link} onFocus={(e) => e.currentTarget.select()} />
                        </FormField>
                    </div>
                ) : null}
            </Card>

            <Card className="space-y-default p-6" id="collaborators-list">
                <h2 className="text-lg font-semibold text-content-emphasis">{t('page.collaboratorsTitle')}</h2>
                {collaborators.filter((c) => !hidden.has(c.membershipId)).length === 0 ? (
                    <p className="text-sm text-content-muted">{t('page.noCollaborators')}</p>
                ) : (
                    <ul className="space-y-default">
                        {collaborators
                            .filter((c) => !hidden.has(c.membershipId))
                            .map((c) => (
                                <li key={c.membershipId} className="space-y-tight" data-testid={`collaborator-${c.membershipId}`}>
                                    <div className="flex flex-wrap items-center gap-tight">
                                        <span className="font-medium text-content-emphasis">{c.name ?? c.email}</span>
                                        <span className="text-sm text-content-muted">{c.email}</span>
                                        <StatusBadge variant="info">{t(`kinds.${c.kind}`)}</StatusBadge>
                                    </div>
                                    <p className="text-sm text-content-muted">{c.bookIds.map(titleOf).join(', ')}</p>
                                    {editing === c.membershipId ? (
                                        <div className="space-y-tight">
                                            <Combobox multiple id={`collaborator-books-${c.membershipId}`} options={bookOptions} selected={editBooks} setSelected={setEditBooks} matchTriggerWidth />
                                            <div className="flex gap-tight">
                                                <Button size="sm" variant="primary" disabled={busy || editBooks.length === 0} onClick={() => void saveBooks(c)}>
                                                    {t('page.saveBooks')}
                                                </Button>
                                                <Button size="sm" variant="secondary" onClick={() => setEditing(null)}>
                                                    {t('comments.cancel')}
                                                </Button>
                                            </div>
                                        </div>
                                    ) : (
                                        <div className="flex gap-tight">
                                            <Button
                                                size="sm"
                                                variant="secondary"
                                                onClick={() => {
                                                    setEditing(c.membershipId);
                                                    setEditBooks(bookOptions.filter((o) => c.bookIds.includes(o.value)));
                                                }}
                                            >
                                                {t('page.editBooks')}
                                            </Button>
                                            <Button size="sm" variant="secondary" onClick={() => remove(c)} aria-label={`${t('page.remove')}: ${c.name ?? c.email}`}>
                                                {t('page.remove')}
                                            </Button>
                                        </div>
                                    )}
                                </li>
                            ))}
                    </ul>
                )}
            </Card>

            <Card className="space-y-default p-6" id="invites-list">
                <h2 className="text-lg font-semibold text-content-emphasis">{t('page.invitesTitle')}</h2>
                {invites.filter((i) => !hidden.has(i.id)).length === 0 ? (
                    <p className="text-sm text-content-muted">{t('page.noInvites')}</p>
                ) : (
                    <ul className="space-y-default">
                        {invites
                            .filter((i) => !hidden.has(i.id))
                            .map((i) => (
                                <li key={i.id} className="flex flex-wrap items-center gap-tight" data-testid={`invite-${i.id}`}>
                                    <span className="text-sm text-content-emphasis">{i.email}</span>
                                    <StatusBadge variant="neutral">{t(`kinds.${i.kind}`)}</StatusBadge>
                                    <StatusBadge variant={i.status === 'PENDING' ? 'info' : 'neutral'}>{t(`page.status.${i.status}`)}</StatusBadge>
                                    <span className="text-sm text-content-muted">{t('page.bookCount', { count: i.bookIds.length })}</span>
                                    {i.status === 'PENDING' ? (
                                        <>
                                            <span className="text-sm text-content-muted">{t('page.expires', { date: formatDate(i.expiresAt) })}</span>
                                            <Button size="sm" variant="secondary" onClick={() => revoke(i)}>
                                                {t('page.revoke')}
                                            </Button>
                                        </>
                                    ) : null}
                                </li>
                            ))}
                    </ul>
                )}
            </Card>
        </div>
    );
}

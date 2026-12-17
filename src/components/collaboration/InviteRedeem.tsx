'use client';

/**
 * The invitation page's client (Phase 7.3, D46). The token is read from the URL's fragment and kept in this tab's
 * sessionStorage across the sign-in round trip (a sign-in redirect drops the fragment); it never reaches a URL the
 * server sees. Accepting POSTs it as the signed-in account, refreshes the session's workspace list, and opens the
 * workspace. A refusal is worded from its `details.reason`.
 */
import { useEffect, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useTranslations } from 'next-intl';
import { Button } from '@/components/ui/button';
import { buttonVariants } from '@/components/ui/button-variants';
import { bibleFetch, reasonOf } from '@/lib/bible/api-client';
import { APP_ROUTES } from '@/lib/app-routes';
import { COLLAB_API, tokenFromHash } from '@/lib/collaboration/api-client';
import { refreshSessionWorkspaces } from '@/lib/auth/session-refresh';
import { INVITE_REFUSALS } from '@/lib/collaboration/vocabulary';

const STORE_KEY = 'inkquisitor.invite-token';

function readStored(): string | null {
    try {
        return window.sessionStorage.getItem(STORE_KEY);
    } catch {
        return null;
    }
}

function store(token: string | null) {
    try {
        if (token) window.sessionStorage.setItem(STORE_KEY, token);
        else window.sessionStorage.removeItem(STORE_KEY);
    } catch {
        // No storage: the link must be opened again after signing in.
    }
}

/**
 * `deletionPending` (#79, owner decision 2026-12-12): the signed-in account asked for its own deletion. Accepting does not
 * cancel that request, only delays it, and the person is told so beside the button.
 */
export function InviteRedeem({ signedIn, deletionPending = false }: { signedIn: boolean; deletionPending?: boolean }) {
    const t = useTranslations('collaboration.invite');
    const router = useRouter();
    const [token, setToken] = useState<string | null | undefined>(undefined);
    const [busy, setBusy] = useState(false);
    const [error, setError] = useState<string | null>(null);
    const [done, setDone] = useState(false);

    useEffect(() => {
        void Promise.resolve().then(() => {
            const fromHash = tokenFromHash(window.location.hash);
            if (fromHash) {
                store(fromHash);
                // Take the token out of the address bar and history.
                window.history.replaceState(null, '', window.location.pathname);
            }
            setToken(fromHash ?? readStored());
        });
    }, []);

    async function accept() {
        if (!token) return;
        setBusy(true);
        setError(null);
        try {
            const r = await bibleFetch<{ workspaceSlug: string; bookIds: string[] }>(COLLAB_API.redeem(), { method: 'POST', body: { token } });
            store(null);
            setDone(true);
            await refreshSessionWorkspaces();
            router.push(r.bookIds.length === 1 ? APP_ROUTES.book(r.workspaceSlug, r.bookIds[0]) : APP_ROUTES.books(r.workspaceSlug));
            router.refresh();
        } catch (err) {
            const reason = reasonOf(err);
            setError((INVITE_REFUSALS as readonly string[]).includes(reason ?? '') || reason === 'PLAN_FEATURE_REQUIRED' ? t(`reasons.${reason}`) : t('reasons.unknown'));
            if (reason && reason !== 'INVITE_EMAIL_MISMATCH' && reason !== 'PLAN_FEATURE_REQUIRED' && reason !== 'COLLABORATORS_FULL' && reason !== 'ACCOUNT_GONE') store(null);
        }
        setBusy(false);
    }

    if (token === undefined) return null;
    if (token === null) {
        return (
            <p className="text-sm text-content-default" role="alert" data-testid="invite-no-token">
                {t('noToken')}
            </p>
        );
    }
    if (!signedIn) {
        return (
            <div className="space-y-default" data-testid="invite-sign-in">
                <p className="text-sm text-content-muted">{t('signInHelp')}</p>
                <Link href={`/login?callbackUrl=${encodeURIComponent('/invite')}`} id="invite-sign-in" className={buttonVariants({ variant: 'primary' })}>
                    {t('signIn')}
                </Link>
            </div>
        );
    }
    return (
        <div className="space-y-default" data-testid="invite-accept">
            {deletionPending ? (
                <p className="text-sm text-content-default" role="note" data-testid="invite-deletion-pending">
                    {t('deletionPending')}
                </p>
            ) : null}
            {done ? (
                <p className="text-sm text-content-default" role="status">
                    {t('accepted')}
                </p>
            ) : (
                <Button id="invite-accept" variant="primary" onClick={() => void accept()} disabled={busy}>
                    {busy ? t('accepting') : t('accept')}
                </Button>
            )}
            {error ? (
                <p className="text-sm text-content-error" role="alert" data-testid="invite-error">
                    {error}
                </p>
            ) : null}
        </div>
    );
}

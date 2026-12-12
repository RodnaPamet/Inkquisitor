'use client';

/**
 * `<AppShell>` with sign-out wired, for pages inside a workspace. A client
 * component because the sign-out handler is a function, which cannot cross
 * from the server layout into the shell as a prop. Signing out clears the
 * local draft buffer first (5.H-b, D37). `SessionClaimsKeeper` keeps the
 * session's membership claims current while a workspace page is open (#12).
 */
import type { ReactNode } from 'react';
import { SessionClaimsKeeper } from '@/components/auth/SessionClaimsKeeper';
import { signOutOfThisBrowser } from '@/components/auth/sign-out';
import { AppShell } from './AppShell';

export function WorkspaceAppShell({ children }: { children: ReactNode }) {
    return (
        <AppShell onLogout={() => void signOutOfThisBrowser()}>
            <SessionClaimsKeeper />
            {children}
        </AppShell>
    );
}

'use client';

/**
 * Signing this browser out (Phase 0.3; 5.H-b, D37): the local draft buffer is cleared FIRST — every scene text this
 * device kept unsaved, of every account — then next-auth's sign-out (POST /api/auth/signout, which revokes the
 * session row) runs and returns to sign-in. The one sign-out every control calls.
 */
import { signOut } from 'next-auth/react';
import { clearDraftBuffer } from '@/lib/manuscript/draft-buffer';

export async function signOutOfThisBrowser(): Promise<void> {
    await clearDraftBuffer();
    await signOut({ callbackUrl: '/login' });
}

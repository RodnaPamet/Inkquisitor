/**
 * The message key for an error a sign-in reports — NextAuth's `?error=` on the sign-in page, or `signIn(…).error`.
 * Client-safe.
 */
export type SignInErrorKey = 'unvouched' | 'throttled' | 'invalid' | 'generic';

export function signInErrorKey(error: string | null | undefined): SignInErrorKey | null {
    if (!error) return null;
    switch (error) {
        // The provider did not vouch for the address (src/auth.ts, UNVOUCHED_EMAIL_SIGN_IN_ERROR).
        case 'EmailNotVerified':
            return 'unvouched';
        // Too many new accounts from this network this hour (src/lib/security/sign-up-rate-limit.ts, 7.H-a).
        case 'SignUpThrottled':
            return 'throttled';
        // The test sign-in refused what it was given.
        case 'CredentialsSignin':
            return 'invalid';
        // Resolving the account failed (src/auth.ts, SIGN_IN_FAILED_SIGN_IN_ERROR): worded as any other failure.
        default:
            return 'generic';
    }
}

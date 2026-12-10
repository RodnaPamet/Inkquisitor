/**
 * The message key for an error a sign-in reports — NextAuth's `?error=` on the sign-in page, or `signIn(…).error`.
 * Client-safe.
 */
export type SignInErrorKey = 'unvouched' | 'invalid' | 'generic';

export function signInErrorKey(error: string | null | undefined): SignInErrorKey | null {
    if (!error) return null;
    switch (error) {
        // The provider did not vouch for the address (src/auth.ts, UNVOUCHED_EMAIL_SIGN_IN_ERROR).
        case 'EmailNotVerified':
            return 'unvouched';
        // The test sign-in refused what it was given.
        case 'CredentialsSignin':
            return 'invalid';
        default:
            return 'generic';
    }
}

/**
 * Which NextAuth POSTs start or finish a sign-in, and so are charged `LOGIN_LIMIT`
 * (src/app/api/auth/[...nextauth]/route.ts): the `/signin/<provider>` starts, and the test sign-in's callback (the
 * one callback that is a POST from the browser; a provider's own callback is the provider's redirect, and Apple's
 * form POST is Apple's). Matched case-insensitively: over-charging costs nothing.
 */
import { TEST_SIGN_IN_PROVIDER_ID } from './sign-in-providers';

export function carriesCredential(segments: readonly string[] | undefined): boolean {
    const [action, provider] = (segments ?? []).map((s) => s.toLowerCase());
    return (action === 'callback' && provider === TEST_SIGN_IN_PROVIDER_ID) || action === 'signin';
}

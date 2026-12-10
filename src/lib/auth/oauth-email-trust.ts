/**
 * WHEN A PROVIDER'S EMAIL ADDRESS IS TRUSTED (Phase 7.2, owner decision 2026-12-10, D44).
 *
 * Sign-in is social only, so an account's address is exactly as good as the provider's claim that the person signing
 * in holds it. A sign-in creates an account for that address, or is linked to the account that already holds it, ONLY
 * when the provider vouches for it. An unvouched sign-in is refused: never linked, never provisioned.
 *
 *   - Google: `email_verified === true`. Google sets it for every address it has confirmed.
 *   - Microsoft (the multi-tenant `common` endpoint): the `email` claim is whatever the person's directory says, and
 *     the administrator of ANY directory can set it to anything. Microsoft's answer is the optional `xms_edov` claim
 *     ("email domain owner verified"), true only when the directory has verified that it owns the address's domain.
 *     Trusted only when the app registration emits `xms_edov` and the claim is true. `preferred_username`, `upn` and
 *     `unique_name` are never read as an address.
 *   - Apple: `email_verified` (Apple sends it as a boolean or the string "true"). An Apple private relay address is a
 *     real, verified address of that person and is taken as it is.
 *   - Any other provider: not trusted. Fail closed.
 *
 * Adapted from inflect-compliance's `src/lib/auth/oauth-email-trust.ts` (see docs/carve-manifest.md): its trust table,
 * with Apple added and Microsoft's id as next-auth 4's `azure-ad`. Its account-claim half is not carried here (the
 * sign-in usecase holds Inkquisitor's own, `resolveSocialSignIn`).
 */
import type { SocialProviderId } from './social-providers';

type Profile = Readonly<Record<string, unknown>> | null | undefined;

/** A claim a provider may send as a boolean or as the string "true" (Apple, Microsoft). */
function claimIsTrue(value: unknown): boolean {
    return value === true || value === 'true';
}

/** Whether `provider` vouches that the person signing in holds `profile`'s email address. */
export function oauthEmailIsVerified(provider: string, profile: Profile): boolean {
    if (!profile) return false;
    switch (provider as SocialProviderId) {
        case 'google':
            return profile.email_verified === true;
        case 'azure-ad':
            return claimIsTrue(profile.xms_edov);
        case 'apple':
            return claimIsTrue(profile.email_verified);
        default:
            return false;
    }
}

/** The address a provider's ID token states, or null. Only the `email` claim: never a username or a UPN. */
export function oauthEmailOf(profile: Profile): string | null {
    const email = profile?.email;
    return typeof email === 'string' && email.trim() !== '' ? email : null;
}

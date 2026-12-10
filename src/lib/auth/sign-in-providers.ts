/**
 * The sign-in providers' ids. Client-safe: no imports (the sign-in page's client component reads these; what is
 * CONFIGURED is the server's to say, `src/lib/auth/social-providers.ts`).
 */

/** The next-auth provider ids, in the order the sign-in page shows them. `azure-ad` is Microsoft. */
export const SOCIAL_PROVIDER_IDS = ['google', 'azure-ad', 'apple'] as const;
export type SocialProviderId = (typeof SOCIAL_PROVIDER_IDS)[number];

/** The test sign-in's provider id (registered only where `testSignInEnabled` says so). */
export const TEST_SIGN_IN_PROVIDER_ID = 'test-sign-in';

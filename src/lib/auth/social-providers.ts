/**
 * WHICH WAYS IN THIS DEPLOYMENT OFFERS (Phase 7.2, owner decision 2026-12-10, D44).
 *
 * Sign-in is social only: Google, Microsoft or Apple. There is no email-and-password form, on any deployment. A
 * provider exists (and its button is shown) only when EVERY variable it needs is set; a provider configured in part
 * is a start-up problem, never a silently missing button. Production refuses to start with no provider at all.
 *
 * THE TEST SIGN-IN (`AUTH_TEST_SIGN_IN=1`) is the way in for the test suites and a local machine, modelled on the
 * loopback-only model stub (D13): it signs in whoever names an address, with no proof, so it exists only
 *
 *   - when the flag is set explicitly (never by default), and
 *   - outside production, or in a production build whose `APP_URL` and `NEXTAUTH_URL` are BOTH loopback addresses
 *     (a local test server: the end-to-end suite runs the production build). In the LOCAL edition (10.3, D70), which is
 *     always on loopback, only in its own test lane. `isTestServer` (`src/lib/edition.ts`) is that answer.
 *
 * Anywhere else the flag is a start-up problem and the provider is never registered. Where it is on, every start says
 * so (`socialProviderWarnings`).
 *
 * A pure function of the environment, so the start-up checks, the provider list and the sign-in page all read ONE
 * answer, and it is unit-tested directly.
 */
import { capabilities, isTestServer, testServerRule, type EditionVariables } from '@/lib/edition';
import { applePrivateKeyProblem } from './apple-client-secret';

/** The edition's variables are required members: a record without them would read as the online edition. */
export type AuthEnvRecord = Readonly<Record<string, string | undefined>> & EditionVariables;

/** The provider ids as next-auth names them (and as `Account.provider` stores them). */
import { SOCIAL_PROVIDER_IDS, TEST_SIGN_IN_PROVIDER_ID, type SocialProviderId } from './sign-in-providers';
export { SOCIAL_PROVIDER_IDS, TEST_SIGN_IN_PROVIDER_ID, type SocialProviderId };

/** The test sign-in's provider id. Never an `Account.provider`: the test sign-in links nothing. */

/** Every variable a provider needs. All set: the provider exists. Some set: a start-up problem. */
export const SOCIAL_PROVIDER_VARIABLES: Readonly<Record<SocialProviderId, readonly string[]>> = Object.freeze({
    google: ['GOOGLE_CLIENT_ID', 'GOOGLE_CLIENT_SECRET'],
    'azure-ad': ['MICROSOFT_CLIENT_ID', 'MICROSOFT_CLIENT_SECRET'],
    apple: ['APPLE_CLIENT_ID', 'APPLE_TEAM_ID', 'APPLE_KEY_ID', 'APPLE_PRIVATE_KEY'],
});

const present = (v: string | undefined): v is string => typeof v === 'string' && v.trim() !== '';

/** The providers whose every variable is set, in the order the sign-in page shows them. */
export function configuredSocialProviders(e: AuthEnvRecord): SocialProviderId[] {
    return SOCIAL_PROVIDER_IDS.filter((id) => SOCIAL_PROVIDER_VARIABLES[id].every((name) => present(e[name])));
}

/** Whether the flag is set at all (it may still be refused: `testSignInEnabled`). */
export function testSignInRequested(e: AuthEnvRecord): boolean {
    return present(e.AUTH_TEST_SIGN_IN) && e.AUTH_TEST_SIGN_IN.trim() === '1';
}

/** Whether the test sign-in is registered: the flag, on a test server. */
export function testSignInEnabled(e: AuthEnvRecord): boolean {
    return testSignInRequested(e) && isTestServer(e);
}

/**
 * Why this environment's sign-in configuration is not fit to run. A provider set in part, or an Apple key that is
 * not a P-256 key, is a problem anywhere; the rest are production's (development may run with no way in configured: the sign-in page says so).
 */
export function socialProviderConfigProblems(e: AuthEnvRecord): string[] {
    const problems: string[] = [];
    // The local edition (10.3) signs in its one owner, not through a provider: none is asked for, and its own start-up
    // rules refuse the variables (`editionConfigProblems`).
    const social = capabilities(e).signIn === 'SOCIAL';
    if (social) for (const id of SOCIAL_PROVIDER_IDS) {
        const names = SOCIAL_PROVIDER_VARIABLES[id];
        const set = names.filter((name) => present(e[name]));
        if (set.length > 0 && set.length < names.length) {
            problems.push(`${names.join(', ')} are set together or not at all (missing: ${names.filter((n) => !set.includes(n)).join(', ')}).`);
        }
    }
    // Apple's key signs the client secret on every request next-auth handles (a session read included): a key that
    // is not one is found here, at start, not by the first visitor.
    if (social && configuredSocialProviders(e).includes('apple')) {
        const keyProblem = applePrivateKeyProblem(e.APPLE_PRIVATE_KEY as string);
        if (keyProblem) problems.push(keyProblem);
    }
    const raw = e.AUTH_TEST_SIGN_IN;
    if (present(raw) && raw.trim() !== '0' && raw.trim() !== '1') problems.push('AUTH_TEST_SIGN_IN must be 1 or unset.');
    if (e.NODE_ENV !== 'production') return problems;

    problems.push(...testSignInProblems(e));
    if (social && configuredSocialProviders(e).length === 0 && !testSignInEnabled(e)) {
        problems.push(
            'No sign-in provider is configured: nobody could sign in. Configure at least one of Google ' +
                '(GOOGLE_CLIENT_ID, GOOGLE_CLIENT_SECRET), Microsoft (MICROSOFT_CLIENT_ID, MICROSOFT_CLIENT_SECRET) or ' +
                'Apple (APPLE_CLIENT_ID, APPLE_TEAM_ID, APPLE_KEY_ID, APPLE_PRIVATE_KEY).',
        );
    }
    return problems;
}

/** The test sign-in asked for where it may not run (`isTestServer`). */
export function testSignInProblems(e: AuthEnvRecord): string[] {
    if (!testSignInRequested(e) || testSignInEnabled(e)) return [];
    return [`AUTH_TEST_SIGN_IN=1 signs in anyone who names an address, with no proof: only a test server may run it (${testServerRule(e)}). Unset it.`];
}

/** What must be said at every start: the test sign-in is on. */
export function socialProviderWarnings(e: AuthEnvRecord): string[] {
    return testSignInEnabled(e)
        ? ['AUTH_TEST_SIGN_IN=1: the test sign-in is on. Anyone who can reach this server can sign in as any address, with no proof. A local test server only.']
        : [];
}

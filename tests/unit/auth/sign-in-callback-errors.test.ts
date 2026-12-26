/**
 * What the sign-in callback and NextAuth's logger let out (audit A-2, A-3): a failure resolving the account is a fixed
 * code in the redirect, never the error's message (a Prisma or driver message names the database host), and a log code
 * NextAuth hands the logger is capped, so no request can make one line as long as its body.
 */
jest.mock('@/app-layer/usecases/sign-up', () => ({
    ...jest.requireActual<typeof import('@/app-layer/usecases/sign-up')>('@/app-layer/usecases/sign-up'),
    resolveSocialSignIn: jest.fn(),
}));

import { authOptions, SIGN_IN_FAILED_SIGN_IN_ERROR, UNVOUCHED_EMAIL_SIGN_IN_ERROR } from '@/auth';
import { resolveSocialSignIn, UnvouchedEmailError } from '@/app-layer/usecases/sign-up';
import { NEXTAUTH_LOG_CODE_MAX } from '@/lib/auth/credential-post';
import { signInErrorKey } from '@/components/auth/sign-in-errors';
import { logger } from '@/lib/observability/logger';

const resolve = resolveSocialSignIn as jest.MockedFunction<typeof resolveSocialSignIn>;

/** The callback with what NextAuth hands it after a Google round trip. */
function signIn(): Promise<string | boolean> {
    const callback = authOptions.callbacks!.signIn! as (p: unknown) => Promise<string | boolean>;
    return callback({
        account: { provider: 'google', providerAccountId: 'g-1', type: 'oauth' },
        profile: { email: 'ada@example.test', email_verified: true, name: 'Ada' },
        user: { id: 'g-1', name: 'Ada' },
    });
}

afterEach(() => jest.restoreAllMocks());

describe('the sign-in callback', () => {
    it('answers a failure it does not name with a fixed code: no message reaches the redirect or the log', async () => {
        const prismaShaped = new Error("\nInvalid `prisma.account.findUnique()` invocation:\n\n\nCan't reach database server at `pgbouncer:6432`");
        resolve.mockRejectedValueOnce(prismaShaped);
        const error = jest.spyOn(logger, 'error').mockImplementation(() => undefined);

        const answer = await signIn();

        expect(answer).toBe(`/login?error=${SIGN_IN_FAILED_SIGN_IN_ERROR}`);
        expect(String(answer)).not.toMatch(/pgbouncer|prisma|\n/);
        expect(error).toHaveBeenCalledWith('auth.sign_in_failed', expect.objectContaining({ component: 'auth', provider: 'google' }));
        expect(JSON.stringify(error.mock.calls)).not.toMatch(/pgbouncer|Can't reach/);
        // The sign-in page words it as any other failure.
        expect(signInErrorKey(SIGN_IN_FAILED_SIGN_IN_ERROR)).toBe('generic');
    });

    it('keeps its named answers: an unvouched address', async () => {
        resolve.mockRejectedValueOnce(new UnvouchedEmailError('google'));
        expect(await signIn()).toBe(`/login?error=${UNVOUCHED_EMAIL_SIGN_IN_ERROR}`);
        resolve.mockResolvedValueOnce(undefined as never);
        expect(await signIn()).toBe(true);
    });
});

describe("NextAuth's logger", () => {
    it('caps the code it records, at error and at warn level', () => {
        const error = jest.spyOn(logger, 'error').mockImplementation(() => undefined);
        const warn = jest.spyOn(logger, 'warn').mockImplementation(() => undefined);
        const forged = 'X'.repeat(200_000);

        authOptions.logger!.error!(forged as never, {} as never);
        authOptions.logger!.warn!(forged as never);

        const errorCode = (error.mock.calls[0]?.[1] as { code: string }).code;
        const warnCode = (warn.mock.calls[0]?.[1] as { code: string }).code;
        expect(errorCode).toHaveLength(NEXTAUTH_LOG_CODE_MAX);
        expect(warnCode).toHaveLength(NEXTAUTH_LOG_CODE_MAX);
        // NextAuth's own codes pass whole.
        authOptions.logger!.error!('OAUTH_CALLBACK_ERROR' as never, new Error('x') as never);
        expect((error.mock.calls[1]?.[1] as { code: string }).code).toBe('OAUTH_CALLBACK_ERROR');
    });
});

/**
 * The integration project's default test timeout. Jest's own default is 5 s.
 *
 * An integration test runs against a real PostgreSQL and Redis, so how long it takes depends on the machine. On 27
 * December 2026 a CI runner about a third slower than usual ran the seeding test of
 * `research-egress-index.test.ts` past 5 s, and main's suite failed on a wall clock the test does not control. No
 * verdict here rests on time (CLAUDE.md, "Testing": count the work, never time it); the timeout only stops a test
 * that hangs. 120 s is what the heavy integration files already set for themselves. A file's own `jest.setTimeout`,
 * or a test's third argument, still decides for that file or test.
 *
 * It is a setup file because Jest reads `testTimeout` from the global configuration only: a project's
 * `testTimeout` is ignored, so it cannot be given to the integration project alone in `jest.config.js`.
 */
export const INTEGRATION_TEST_TIMEOUT_MS = 120_000;

jest.setTimeout(INTEGRATION_TEST_TIMEOUT_MS);

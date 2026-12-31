/**
 * A fixed clock for a script a test runs in a child process (`node --require tests/helpers/fixed-clock.cjs …`).
 *
 * `INK_TEST_NOW` (an ISO instant) becomes the time `Date.now()` and an argument-less `new Date()` answer, so a verdict
 * that depends on the clock (the pattern run's month rule, `patternRunMonthRefusal`) is the test's, never the day the
 * suite happens to run (CLAUDE.md, Testing: no verdict rests on a wall clock the test does not control). It lives under
 * `tests/`, never in a script: a clock a production script read from its environment would let anyone move a run's
 * start past the month rule.
 */
'use strict';
const at = process.env.INK_TEST_NOW;
if (at) {
    const fixed = Date.parse(at);
    if (!Number.isFinite(fixed)) throw new Error('fixed-clock: INK_TEST_NOW is not an instant');
    const RealDate = Date;
    class FixedDate extends RealDate {
        constructor(...args) {
            if (args.length === 0) super(fixed);
            else super(...args);
        }
        static now() {
            return fixed;
        }
    }
    globalThis.Date = FixedDate;
}

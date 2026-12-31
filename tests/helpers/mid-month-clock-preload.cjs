/**
 * A clock that stands in the middle of a UTC month, for a script a test starts as a child process
 * (`NODE_OPTIONS=--require <this file>`, through `midMonthClockEnv`).
 *
 * A paid story pattern run is refused when it could still be sending as its UTC month ends
 * (`src/lib/patterns/evals/run-month.ts`: 320 minutes), so a test of what those scripts refuse AFTER that rule read
 * the real clock, and failed for the last five hours and twenty minutes of every month. CLAUDE.md, Testing: no test's
 * verdict rests on a wall clock it does not control. This moves the whole process's clock to the 15th of the month
 * it is in, 12:00 UTC, and lets it run on from there, so a deadline still passes and a duration is still a duration.
 */
'use strict';
const RealDate = Date;
const real = RealDate.now();
const at = new RealDate(real);
const offset = RealDate.UTC(at.getUTCFullYear(), at.getUTCMonth(), 15, 12) - real;
class MidMonthDate extends RealDate {
    constructor(...args) {
        if (args.length === 0) super(RealDate.now() + offset);
        else super(...args);
    }
    static now() {
        return RealDate.now() + offset;
    }
}
globalThis.Date = MidMonthDate;

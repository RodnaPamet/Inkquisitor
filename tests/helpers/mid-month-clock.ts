import path from 'node:path';

/**
 * The environment that starts a child process on a clock standing in the middle of its UTC month
 * (`tests/helpers/mid-month-clock-preload.cjs`). Spread into a spawned script's `env`: what the script refuses when its run
 * could still be sending as the month ends is then never what a test of its other refusals sees.
 */
export function midMonthClockEnv(): { NODE_OPTIONS: string } {
    return { NODE_OPTIONS: `--require=${path.join(__dirname, 'mid-month-clock-preload.cjs')}` };
}

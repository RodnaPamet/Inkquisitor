/**
 * A paid story pattern run's clock (Phase 8.1, 8.2; D88): how long it may send, and the UTC month it must end in. A
 * run's budget is the throwaway workspace's MONTHLY ceiling, so a run still sending after midnight on the month's last
 * day would be held to a fresh month's ceiling; every paid pattern run is therefore refused when it could still be
 * sending as its month ends, and sends nothing past its deadline or into the next month.
 *
 * Its own module, importing nothing, so the offline catalogue reading (`scripts/patterns-dissect.ts`, 8.2) asks the
 * same rule as the evaluation runner (`run-evaluations.ts`, which re-exports it) without reaching the runner or the
 * evaluation sets.
 */

/** Nothing more is sent this many minutes after a paid pattern run started. */
export const PATTERN_EVAL_DEADLINE_MINUTES = 320;

/** The first instant of the UTC month after the one `at` is in: past it a run's calls are no longer held to its month. */
export function nextUtcMonthStart(at: Date): number {
    return Date.UTC(at.getUTCFullYear(), at.getUTCMonth() + 1, 1);
}

/**
 * The refusal of a story pattern model run that could still be sending when its UTC month ends, or null. Its calls are
 * held to the month it starts in, so every call asked for after midnight would be refused (or held to the next month's
 * ceiling) and the work the earlier calls were paid towards would be cut short: the run's whole deadline must fit in the
 * month. Asked before anything is provisioned (`scripts/evaluate-packs.ts`, `scripts/patterns-dissect.ts`).
 */
export function patternRunMonthRefusal(startedAt: Date, minutes: number = PATTERN_EVAL_DEADLINE_MINUTES): string | null {
    const end = nextUtcMonthStart(startedAt);
    if (startedAt.getTime() + minutes * 60_000 < end) return null;
    return `this story pattern run could still be sending when the UTC month ends (it may send for ${minutes} minutes, and its calls are held to the month it starts in): start it at ${new Date(end).toISOString().slice(0, 16)} UTC or later. Nothing was sent`;
}

/** The instant a paid pattern run started at `startedAt` sends nothing more: its deadline, or the next UTC month, whichever comes first. */
export function patternRunStopAt(startedAt: number, minutes: number = PATTERN_EVAL_DEADLINE_MINUTES): number {
    return Math.min(startedAt + minutes * 60_000, nextUtcMonthStart(new Date(startedAt)));
}

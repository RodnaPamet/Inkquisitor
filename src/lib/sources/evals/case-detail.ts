/**
 * Why a fact-extraction case failed, as a line an evaluation run prints
 * (source fact extraction, 4.0, and the draft reading, 5.3, share it).
 *
 * The cases are the evaluation set's synthetic passages, committed in the
 * repository, so naming a predicate and its subject here names nothing of an
 * author's. A statement or a quote is never printed: the predicate and the
 * subject are enough to tell a missed fact from one filed under the wrong
 * predicate, and the refusals say what the validator would not keep.
 */

export interface DetailFact {
    readonly predicate: string;
    readonly subjectName: string;
}

export interface DetailExpectation {
    readonly predicate: string;
    readonly subject: string;
}

export function factCaseDetail<F extends DetailFact, E extends DetailExpectation>(input: {
    readonly expect: readonly E[];
    /** Everything a kept fact may match to count as correct (the expected and the also-accepted); the expected when absent. */
    readonly accepted?: readonly E[];
    readonly kept: readonly F[];
    readonly covers: (fact: F, expectation: E) => boolean;
    readonly refusals: Partial<Record<string, number>>;
}): string {
    const label = (predicate: string, subject: string) => `${predicate}:${subject}`;
    const missed = input.expect.filter((e) => !input.kept.some((f) => input.covers(f, e))).map((e) => label(e.predicate, e.subject));
    const accepted = input.accepted ?? input.expect;
    const extra = input.kept.filter((f) => !accepted.some((e) => input.covers(f, e))).map((f) => label(f.predicate, f.subjectName));
    const refused = Object.entries(input.refusals)
        .filter(([, n]) => (n ?? 0) > 0)
        .sort(([a], [b]) => a.localeCompare(b))
        .map(([code, n]) => `${code}=${n}`);
    const parts = [`kept ${input.kept.length} of ${input.expect.length} expected`];
    if (missed.length > 0) parts.push(`missed ${missed.join(', ')}`);
    if (extra.length > 0) parts.push(`extra ${extra.join(', ')}`);
    if (refused.length > 0) parts.push(`refused ${refused.join(', ')}`);
    return parts.join('; ');
}

/**
 * THE DEEP CHECK'S SELECTION BENCHMARK — SCORING (reasoning roadmap I0). Pure.
 *
 * A pair is RECOVERED when both ids appear in one planned call of the pass. A pair that is not records every cause
 * that applies, in the pipeline's order:
 *
 *   READ_CAP        a fact was not returned by the 4,000-fact read (whose ascending order loses the newest);
 *   OVER_BUDGET     the subject was passed over: no call could carry it inside the budget;
 *   SUBJECT_CUT     the subject had more facts than a call holds and a fact was outside the call's selection;
 *   HALVED_OLDEST   the budget halved the subject and dropped a fact NEWER than one it kept (the halving keeps the
 *                   front of the subject's list, which for a subject that fits by count is its oldest facts);
 *   HALVED          the budget halved the subject and dropped the fact otherwise;
 *   NOT_PLANNED     neither fact's subject was in the pass (nothing new), or the replay ran out of nights.
 *
 * RULE_GROUP_CAP is recorded beside these, for a pair the rule sweep would raise with no group cap but did not: the
 * sweep compares the OLDEST 400 facts of a subject and the run never records what it left out.
 *
 * DISPLACEMENT (for a candidate arm): facts of the target that newest-first would have shown and the arm did not.
 * Every figure here is counted; nothing is timed.
 */
import type { SelectionCase, SelectionFamily, SelectionSplit } from './cases';
import { replayPass, readOrder, SHIPPED_LIMITS, type PassReplay, type PipelineLimits, type ReadMode } from './pipeline';

export type OmissionCause = 'READ_CAP' | 'OVER_BUDGET' | 'SUBJECT_CUT' | 'HALVED_OLDEST' | 'HALVED' | 'NOT_PLANNED' | 'RULE_GROUP_CAP';

export interface CaseScore {
    readonly id: string;
    readonly split: SelectionSplit;
    readonly family: SelectionFamily;
    readonly kind: string | null;
    readonly expected: number;
    readonly recovered: number;
    readonly causes: readonly OmissionCause[];
    /** Facts of the target shown across the pass. */
    readonly targetShown: number;
    readonly targetFacts: number;
    readonly nights: number;
    readonly factsSent: number;
    /** New facts the pass lost (`PassReplay.newFactsLost`). */
    readonly newFactsLost: PassReplay['newFactsLost'];
}

export interface ArmSummary {
    readonly cases: number;
    readonly expected: number;
    readonly recovered: number;
    readonly byFamily: Readonly<Record<string, { cases: number; expected: number; recovered: number }>>;
    readonly byKind: Readonly<Record<string, { expected: number; recovered: number }>>;
    readonly causes: Readonly<Record<string, number>>;
    readonly factsSent: number;
    readonly newFactsLost: { unread: number; uncompared: number; unshown: number };
}

function causesFor(c: SelectionCase, replay: PassReplay, pair: { a: string; b: string }, limits: PipelineLimits, mode: ReadMode): OmissionCause[] {
    const out: OmissionCause[] = [];
    const ids = [pair.a, pair.b];
    const uncapped = replay.rulePairsUncapped.some(([x, y]) => (x === pair.a && y === pair.b) || (x === pair.b && y === pair.a));
    const raised = replay.rulePairs.some(([x, y]) => (x === pair.a && y === pair.b) || (x === pair.b && y === pair.a));
    if (uncapped && !raised) out.push('RULE_GROUP_CAP');
    if (ids.some((id) => replay.readCut.has(id))) return [...out, 'READ_CAP'];
    const byId = new Map(c.facts.map((f) => [f.id, f] as const));
    const subject = byId.get(pair.b)!.subjectId;
    const subjectKeyBlocked = [...replay.blocked].some((k) => k.endsWith(`:${subject}`));
    if (subjectKeyBlocked) return [...out, 'OVER_BUDGET'];
    const shown = new Set(replay.calls.flat());
    const missing = ids.filter((id) => !shown.has(id));
    if (missing.length === 2 && !shown.has(pair.b)) {
        const subjectShown = c.facts.some((f) => f.subjectId === subject && shown.has(f.id));
        if (!subjectShown) return [...out, 'NOT_PLANNED'];
    }
    // Both shown but in different calls: a subject is never split across calls, so this is a pair across subjects.
    if (missing.length === 0) return out;
    const subjectFacts = readOrder(c.facts, mode).slice(0, limits.readMax).filter((f) => f.subjectId === subject);
    if (subjectFacts.length > limits.maxFacts) return [...out, 'SUBJECT_CUT'];
    const oldestKept = Math.min(...subjectFacts.filter((f) => shown.has(f.id)).map((f) => f.arrivedAt));
    const droppedNewer = missing.some((id) => byId.get(id)!.arrivedAt > oldestKept);
    return [...out, droppedNewer ? 'HALVED_OLDEST' : 'HALVED'];
}

export function scoreCase(c: SelectionCase, replay: PassReplay = replayPass(c), limits: PipelineLimits = SHIPPED_LIMITS, mode: ReadMode = 'NEWEST_FIRST'): CaseScore {
    let recovered = 0;
    const causes: OmissionCause[] = [];
    for (const pair of c.expect) {
        const together = replay.calls.some((call) => call.includes(pair.a) && call.includes(pair.b));
        if (together) recovered++;
        const why = causesFor(c, replay, pair, limits, mode);
        // RULE_GROUP_CAP is about the rule sweep and is recorded whether or not the deep check shows the pair.
        causes.push(...(together ? why.filter((w) => w === 'RULE_GROUP_CAP') : why));
    }
    const shown = new Set(replay.calls.flat());
    const target = c.facts.filter((f) => f.subjectId === c.target);
    return {
        id: c.id,
        split: c.split,
        family: c.family,
        kind: c.kind,
        expected: c.expect.length,
        recovered,
        causes,
        targetShown: target.filter((f) => shown.has(f.id)).length,
        targetFacts: target.length,
        nights: replay.nights,
        factsSent: replay.factsSent,
        newFactsLost: replay.newFactsLost,
    };
}

export function summarise(scores: readonly CaseScore[]): ArmSummary {
    const byFamily: Record<string, { cases: number; expected: number; recovered: number }> = {};
    const byKind: Record<string, { expected: number; recovered: number }> = {};
    const causes: Record<string, number> = {};
    let expected = 0;
    let recovered = 0;
    let factsSent = 0;
    const newFactsLost = { unread: 0, uncompared: 0, unshown: 0 };
    for (const s of scores) {
        newFactsLost.unread += s.newFactsLost.unread;
        newFactsLost.uncompared += s.newFactsLost.uncompared;
        newFactsLost.unshown += s.newFactsLost.unshown;
        expected += s.expected;
        recovered += s.recovered;
        factsSent += s.factsSent;
        const fam = (byFamily[s.family] ??= { cases: 0, expected: 0, recovered: 0 });
        fam.cases++;
        fam.expected += s.expected;
        fam.recovered += s.recovered;
        if (s.kind) {
            const k = (byKind[s.kind] ??= { expected: 0, recovered: 0 });
            k.expected += s.expected;
            k.recovered += s.recovered;
        }
        for (const c of s.causes) causes[c] = (causes[c] ?? 0) + 1;
    }
    return { cases: scores.length, expected, recovered, byFamily, byKind, causes, factsSent, newFactsLost };
}

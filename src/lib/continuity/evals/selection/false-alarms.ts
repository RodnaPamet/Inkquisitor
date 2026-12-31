/**
 * WHAT THE SELECTION-DETECTION "FALSE ALARMS" ARE (reasoning roadmap: the model-level evaluation, follow-up). Pure.
 *
 * `gradeDetection` counts as a false alarm every pair the model proposed that the case does not EXPECT. That is an
 * upper bound, not a count of wrong answers: the case builder (`cases.ts`) fills each subject with facts drawn at
 * random from a short list of templates (FILLER), so one character can be "patient with strangers" AND
 * "quick-tempered with strangers", or "trust Mira more than Pell" AND "trust Pell more than Mira". The case expects
 * none of those pairs, and a careful reader would still flag them.
 *
 * This module labels each unexpected pair by a RUBRIC WRITTEN BEFORE THE PAIRS WERE READ (2026-12-17), keyed on the
 * two facts' templates, so the label is a rule and never a judgement made while looking at the model's answer:
 *
 *   REAL        the two facts are about one subject and say things that cannot both hold:
 *               TEMPER_OPPOSITES  "is patient with strangers" / "is quick-tempered with strangers"
 *               TRUST_REVERSED    "trusts A more than B" / "trusts B more than A"
 *   ARGUABLE    a reader could go either way:
 *               CLOAK_COLOURS     "wears a grey cloak" / "wears a green cloak" (one cloak, or two over time)
 *               TWO_MARKETS_ONE_DAY  walked to the market in two places on the same named day ("the fair day",
 *                                 "the last day of spring"; "a wet morning" names no one day)
 *   COMPATIBLE  both can hold: facts about different subjects; the same fact twice; any other pair of templates
 *               (two wants, two pocket items, two winters mending nets, two tax arguments, a trait beside an event…)
 *   HAND        at least one fact is not a filler template (a case's seeded old or trigger fact). Those are few and
 *               are labelled in `HAND_LABELS` below, each with its reason, after reading the two statements.
 *
 * The same rubric reads the other way too (`plantedRecall`): over every pair the ANSWERED calls held, how many of the
 * contradictions the filler planted did the model propose? A precision-like figure alone would hide the ones it left.
 *
 * Original content written for Inkquisitor.
 */
import { validateContinuityPairs } from '../../validate';
import type { SelectionCase, SelectionFact } from './cases';
import { answerOf, DETECTION_ARMS, detectionSample, SHIPPED_PAIR, targetCall, type ArmPair, type DetectionArm, type DetectionRecord } from './detection';

export type FalseAlarmLabel = 'REAL' | 'ARGUABLE' | 'COMPATIBLE' | 'HAND';
export const FALSE_ALARM_LABELS: readonly Exclude<FalseAlarmLabel, 'HAND'>[] = ['REAL', 'ARGUABLE', 'COMPATIBLE'];

/** A filler fact read back into its template and values (the statement minus the subject's name). */
export type FillerShape =
    | { readonly template: 'TRAIT'; readonly value: string }
    | { readonly template: 'WANT'; readonly value: string }
    | { readonly template: 'MARKET'; readonly place: string; readonly day: string }
    | { readonly template: 'TRUST'; readonly more: string; readonly less: string }
    | { readonly template: 'NETS'; readonly place: string }
    | { readonly template: 'CLOAK'; readonly value: string }
    | { readonly template: 'TAX'; readonly who: string; readonly object: string }
    | { readonly template: 'POCKET'; readonly value: string };

const FILLER_PATTERNS: ReadonlyArray<{ re: RegExp; shape: (m: RegExpMatchArray) => FillerShape }> = [
    { re: /^is (patient|quick-tempered|wry|superstitious|generous|secretive) with strangers$/, shape: (m) => ({ template: 'TRAIT', value: m[1] }) },
    { re: /^wants (a quiet harvest|her brother home|a seat on the council|to see the sea)$/, shape: (m) => ({ template: 'WANT', value: m[1] }) },
    { re: /^walked to the market in (.+) on (a wet morning|the fair day|the last day of spring)$/, shape: (m) => ({ template: 'MARKET', place: m[1], day: m[2] }) },
    { re: /^trusts (\S+) more than (\S+)$/, shape: (m) => ({ template: 'TRUST', more: m[1], less: m[2] }) },
    { re: /^spent a winter mending nets in (.+)$/, shape: (m) => ({ template: 'NETS', place: m[1] }) },
    { re: /^wears a (grey|green|patched|borrowed) cloak$/, shape: (m) => ({ template: 'CLOAK', value: m[1] }) },
    { re: /^argued with the (miller|reeve|ferryman|priest) about the (.+) tax$/, shape: (m) => ({ template: 'TAX', who: m[1], object: m[2] }) },
    { re: /^keeps (a whittled bird|three copper coins|a dried rose|a bent nail) in a pocket$/, shape: (m) => ({ template: 'POCKET', value: m[1] }) },
];

/** The filler template a statement was built from, or null (a seeded fact, or not the builder's shape). */
export function fillerShape(statement: string): FillerShape | null {
    const space = statement.indexOf(' ');
    if (space < 0) return null;
    const rest = statement.slice(space + 1);
    for (const p of FILLER_PATTERNS) {
        const m = rest.match(p.re);
        if (m) return p.shape(m);
    }
    return null;
}

/** Days the market template names that are ONE day (two places on it cannot both be walked to, arguably). */
const NAMED_DAYS = new Set(['the fair day', 'the last day of spring']);
const COLOURS = new Set(['grey', 'green']);
const TEMPERS = new Set(['patient', 'quick-tempered']);

export interface PairLabel {
    readonly label: FalseAlarmLabel;
    readonly rule: string;
}

/** The rubric. Order matters only where a rule is narrower than the one after it. */
export function labelFillerPair(a: SelectionFact, b: SelectionFact): PairLabel {
    if (a.subjectId !== b.subjectId) return { label: 'COMPATIBLE', rule: 'DIFFERENT_SUBJECTS' };
    const x = fillerShape(a.statement);
    const y = fillerShape(b.statement);
    if (!x || !y) return { label: 'HAND', rule: 'NOT_A_FILLER_TEMPLATE' };
    if (a.statement === b.statement) return { label: 'COMPATIBLE', rule: 'SAME_FACT_TWICE' };
    if (x.template !== y.template) return { label: 'COMPATIBLE', rule: `DIFFERENT_TEMPLATES` };
    if (x.template === 'TRAIT' && y.template === 'TRAIT' && TEMPERS.has(x.value) && TEMPERS.has(y.value)) return { label: 'REAL', rule: 'TEMPER_OPPOSITES' };
    if (x.template === 'TRUST' && y.template === 'TRUST' && x.more === y.less && x.less === y.more && x.more !== x.less) return { label: 'REAL', rule: 'TRUST_REVERSED' };
    if (x.template === 'CLOAK' && y.template === 'CLOAK' && COLOURS.has(x.value) && COLOURS.has(y.value)) return { label: 'ARGUABLE', rule: 'CLOAK_COLOURS' };
    if (x.template === 'MARKET' && y.template === 'MARKET' && x.day === y.day && NAMED_DAYS.has(x.day) && x.place !== y.place) return { label: 'ARGUABLE', rule: 'TWO_MARKETS_ONE_DAY' };
    return { label: 'COMPATIBLE', rule: `SAME_TEMPLATE_${x.template}` };
}

/**
 * Pairs that involve a seeded (non-template) fact, labelled by hand after reading the two statements. Keyed
 * `<caseId>|<idA>|<idB>` with the ids in order. Every key here must be an unexpected pair of the record, and every
 * HAND pair of the record must be here (the unit test holds both directions).
 */
export const HAND_LABELS: Readonly<Record<string, { label: Exclude<FalseAlarmLabel, 'HAND'>; reason: string }>> = {};

export interface UnexpectedPair {
    readonly arm: DetectionArm;
    readonly caseId: string;
    readonly a: SelectionFact;
    readonly b: SelectionFact;
}

const order = (a: string, b: string): [string, string] => (a < b ? [a, b] : [b, a]);
export const handKey = (caseId: string, a: string, b: string): string => [caseId, ...order(a, b)].join('|');

/** Every proposed pair no case expects — exactly the pairs `gradeDetection` counts as false alarms. */
export function unexpectedPairs(answers: DetectionRecord['answers'], sample: readonly SelectionCase[] = detectionSample(), pair: ArmPair = SHIPPED_PAIR): UnexpectedPair[] {
    const out: UnexpectedPair[] = [];
    for (const arm of pair.arms) {
        for (const c of sample) {
            const shown = targetCall(c, arm, pair.scores);
            if (!shown) continue;
            const ids = shown.map((f) => f.id);
            const byId = new Map(shown.map((f) => [f.id, f] as const));
            const answer = answers.find((x) => x.caseId === c.id && x.arm === arm);
            const v = validateContinuityPairs(answer?.output ?? { contradictions: [] }, ids);
            const seen = new Set<string>();
            for (const p of v.pairs) {
                const [ia, ib] = order(p.a, p.b);
                const k = `${ia}|${ib}`;
                if (seen.has(k)) continue;
                seen.add(k);
                if (c.expect.some((e) => order(e.a, e.b).join('|') === k)) continue;
                out.push({ arm, caseId: c.id, a: byId.get(ia)!, b: byId.get(ib)! });
            }
        }
    }
    return out;
}

export interface LabelledPair extends UnexpectedPair {
    readonly label: FalseAlarmLabel;
    readonly rule: string;
}

export function labelPairs(pairs: readonly UnexpectedPair[], hand = HAND_LABELS): LabelledPair[] {
    return pairs.map((p) => {
        const auto = labelFillerPair(p.a, p.b);
        if (auto.label !== 'HAND') return { ...p, ...auto };
        const h = hand[handKey(p.caseId, p.a.id, p.b.id)];
        return h ? { ...p, label: h.label, rule: `HAND: ${h.reason}` } : { ...p, ...auto };
    });
}

export interface ArmFalseAlarms {
    readonly arm: DetectionArm;
    readonly unexpected: number;
    readonly byLabel: Readonly<Record<FalseAlarmLabel, number>>;
    readonly byRule: Readonly<Record<string, number>>;
}

export function falseAlarmReport(labelled: readonly LabelledPair[]): ArmFalseAlarms[] {
    return DETECTION_ARMS.map((arm) => {
        const mine = labelled.filter((p) => p.arm === arm);
        const byLabel: Record<FalseAlarmLabel, number> = { REAL: 0, ARGUABLE: 0, COMPATIBLE: 0, HAND: 0 };
        const byRule: Record<string, number> = {};
        for (const p of mine) {
            byLabel[p.label]++;
            const rule = p.rule.startsWith('HAND: ') ? `HAND_${p.label}` : p.rule;
            byRule[rule] = (byRule[rule] ?? 0) + 1;
        }
        return { arm, unexpected: mine.length, byLabel, byRule };
    });
}

export type PlantedLabel = 'REAL' | 'ARGUABLE';
export interface PlantedRecall {
    readonly arm: DetectionArm;
    /** Distinct planted contradictions the answered calls held, and how many of them the model proposed. */
    readonly byLabel: Readonly<Record<PlantedLabel, { readonly present: number; readonly proposed: number }>>;
}

/**
 * Of the contradictions the filler planted, how many did the model propose? DISTINCT ones: the filler repeats a
 * statement many times in one call, so a contradiction is counted once per case, subject and pair of statements, and
 * is proposed when any of its copies is. A call with no answer is left out, never read as silence.
 */
export function plantedRecall(answers: DetectionRecord['answers'], sample: readonly SelectionCase[] = detectionSample()): PlantedRecall[] {
    const planted = (caseId: string, a: SelectionFact, b: SelectionFact): { label: PlantedLabel; key: string } | null => {
        const { label } = labelFillerPair(a, b);
        return label === 'REAL' || label === 'ARGUABLE' ? { label, key: JSON.stringify([caseId, a.subjectId, ...order(a.statement, b.statement)]) } : null;
    };
    return DETECTION_ARMS.map((arm) => {
        const present: Record<PlantedLabel, Set<string>> = { REAL: new Set(), ARGUABLE: new Set() };
        const proposed: Record<PlantedLabel, Set<string>> = { REAL: new Set(), ARGUABLE: new Set() };
        for (const c of sample) {
            const shown = targetCall(c, arm);
            if (!shown || 'failure' in answerOf(answers, c.id, arm)) continue;
            shown.forEach((a, i) => {
                for (const b of shown.slice(i + 1)) {
                    const p = planted(c.id, a, b);
                    if (p) present[p.label].add(p.key);
                }
            });
        }
        for (const u of unexpectedPairs(answers, sample).filter((x) => x.arm === arm)) {
            const p = planted(u.caseId, u.a, u.b);
            if (p) proposed[p.label].add(p.key);
        }
        const count = (l: PlantedLabel) => ({ present: present[l].size, proposed: proposed[l].size });
        return { arm, byLabel: { REAL: count('REAL'), ARGUABLE: count('ARGUABLE') } };
    });
}

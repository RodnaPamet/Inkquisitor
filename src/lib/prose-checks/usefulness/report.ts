/**
 * USEFULNESS PER RULE (Phase 5.H-b, roadmap 5.H item 3, D36): the share of a rule's labelled findings that are USEFUL,
 * each finding's label taken from the OWNER's overrule when there is one, else the rubric's (`rubric.ts`). Pure,
 * client-safe: the review page and the test compute the same figures.
 *
 * A rule with no labelled finding has no rate (null): zero is never complete (rule 6), and a rule the corpus never
 * triggered is reported as not assessed, never as 100 %.
 */
import { rubricLabel, type RubricInput, type UsefulnessLabel } from './rubric';

/** The bar (roadmap 5.H item 3): a rule under it is retuned or removed. */
export const USEFULNESS_BAR = 0.7;

export interface Overrule {
    /** The finding's key (`<sceneId>:<ruleId>:<start>:<end>`). */
    key: string;
    label: UsefulnessLabel;
}

export interface LabelledFinding {
    key: string;
    ruleId: RubricInput['ruleId'];
    label: UsefulnessLabel;
    source: 'OWNER' | 'RUBRIC';
    criterion: string;
}

/** Each finding's label: the owner's overrule first, else the rubric's. */
export function labelFindings(findings: ReadonlyArray<RubricInput & { key: string }>, overrules: readonly Overrule[] = []): LabelledFinding[] {
    const owner = new Map(overrules.map((o) => [o.key, o.label] as const));
    return findings.map((f) => {
        const o = owner.get(f.key);
        if (o) return { key: f.key, ruleId: f.ruleId, label: o, source: 'OWNER' as const, criterion: 'OWNER_OVERRULE' };
        const r = rubricLabel(f);
        return { key: f.key, ruleId: f.ruleId, label: r.label, source: 'RUBRIC' as const, criterion: r.criterion };
    });
}

export interface RuleUsefulness {
    labelled: number;
    useful: number;
    /** useful ÷ labelled, or null when nothing was labelled (not assessed). */
    rate: number | null;
}

export function usefulnessByRule(labelled: readonly LabelledFinding[]): Record<string, RuleUsefulness> {
    const out: Record<string, RuleUsefulness> = {};
    for (const l of labelled) {
        const r = (out[l.ruleId] ??= { labelled: 0, useful: 0, rate: null });
        r.labelled++;
        if (l.label === 'USEFUL') r.useful++;
    }
    for (const r of Object.values(out)) r.rate = r.labelled > 0 ? r.useful / r.labelled : null;
    return out;
}

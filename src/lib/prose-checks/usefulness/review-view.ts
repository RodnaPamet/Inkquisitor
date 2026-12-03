/**
 * The prose-check usefulness review's wire types (Phase 5.H-b): what `GET …/prose-usefulness` answers and the review
 * page renders. Types only, client-safe.
 */
import type { RuleUsefulness } from './report';
import type { UsefulnessLabel } from './rubric';

export interface ProseReviewItemView {
    id: string;
    key: string;
    book: { id: string; title: string; author: string; genre: string };
    ruleId: string;
    params: Record<string, string | number>;
    /** The finding's paragraph cut around it: public-domain text. */
    before: string;
    matched: string;
    after: string;
    rubric: { label: UsefulnessLabel; criterion: string };
    overrule: UsefulnessLabel | null;
}

export interface ProseReviewView {
    rulesVersion: number;
    bar: number;
    items: ProseReviewItemView[];
    /** Per rule: the rubric alone, and with the owner's overrules applied. */
    byRule: Array<{ ruleId: string; raised: number; rubric: RuleUsefulness; withOverrules: RuleUsefulness }>;
    overrules: number;
}

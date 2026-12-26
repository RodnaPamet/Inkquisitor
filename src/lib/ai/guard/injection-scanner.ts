/**
 * AI Guard — injection scanner.
 *
 * `scanInjection(text)` normalizes the text (defeating base64 / homoglyph /
 * zero-width evasion) THEN matches the injection rule table, over the text
 * with its JSON escapes decoded, read as the guard read it before audit A-15,
 * with the escapes decoded before A-15 and A-15's line terminators, and not
 * decoded (`scanViews`'s four views). It returns a
 * verdict + the matched rule ids ONLY — never the raw matched text, so the
 * caller can safely audit/log the result.
 *
 * Verdict mapping:
 *   - malicious  — any `high`-severity injection rule fired.
 *   - suspicious — only `medium`/`low` rules fired.
 *   - clean      — nothing fired.
 *
 * Pure + deterministic.
 *
 * Lifted from inflect-compliance's
 * `src/app-layer/ai/guard/injection-scanner.ts` (see docs/carve-manifest.md);
 * the rules are matched over every one of `scanViews`'s four views (the A-15
 * review, the round-2 review's view with the escapes decoded before A-15, and
 * the round-3 review's reading before A-15, byte for byte).
 */
import { scanViews } from './normalize';
import { INJECTION_RULES, type GuardSeverity } from './patterns';

export type GuardVerdict = 'clean' | 'suspicious' | 'malicious';

export interface ScanResult {
    verdict: GuardVerdict;
    /** Stable rule ids that fired. Safe to log — carry no user content. */
    ruleIds: string[];
    /** Highest severity observed (undefined when clean). */
    maxSeverity?: GuardSeverity;
}

const SEVERITY_RANK: Record<GuardSeverity, number> = { low: 0, medium: 1, high: 2 };

export function scanInjection(text: string | null | undefined): ScanResult {
    if (!text) return { verdict: 'clean', ruleIds: [] };
    // The text with its JSON escapes decoded, read as before A-15, with the
    // escapes decoded before A-15 and A-15's line terminators, and not decoded
    // (`scanViews`): a rule fires on any, so the decode can only add a match.
    const views = scanViews(text);
    if (views.length === 0) return { verdict: 'clean', ruleIds: [] };

    const ruleIds: string[] = [];
    let maxRank = -1;
    let maxSeverity: GuardSeverity | undefined;

    for (const rule of INJECTION_RULES) {
        if (views.some((v) => rule.test(v))) {
            ruleIds.push(rule.id);
            if (SEVERITY_RANK[rule.severity] > maxRank) {
                maxRank = SEVERITY_RANK[rule.severity];
                maxSeverity = rule.severity;
            }
        }
    }

    if (ruleIds.length === 0) return { verdict: 'clean', ruleIds: [] };
    const verdict: GuardVerdict = maxSeverity === 'high' ? 'malicious' : 'suspicious';
    return { verdict, ruleIds, maxSeverity };
}

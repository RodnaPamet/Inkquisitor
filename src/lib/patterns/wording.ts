/**
 * HOW CODE WORDS A STORY PLAN'S QUESTIONS (Phase 8.4b; D59: code words them). The PATTERNS generator asks about what a
 * story plan needs filled and the bible does not hold yet: a field a bound role's element lacks (`role-fields`), or a
 * field of a beat that realizes one of the plan's steps. Its questions name the author's own element and the template's
 * own field label, and NOTHING of a pattern: never a catalogue work, a figure, a move's or a pattern's label or
 * definition, nor a role or step key (D55; `tests/integration/catalogue-text-off-author-path.test.ts`). So the wording
 * here imports nothing of the vocabulary's words, and every word it adds is fixed below.
 *
 * Pure and deterministic, like 4.4's templates (`src/lib/interview/generators/wording.ts`): one question mark each, the
 * author's names cut between grapheme clusters, a `?` inside them made full-width. Counsel reads this file with the
 * pattern wording (`PATTERN_REVIEWED_PATHS`).
 */
import { quoted, WORDED_LABEL_MAX, WORDED_NAME_MAX, type WordedQuestion } from '@/lib/interview/generators/wording';

/** What a story plan's question is about: an element cast in one of the plan's roles, or a beat realizing a step. */
export type PlanQuestionTarget = 'ROLE' | 'BEAT';

/** The question a story plan asks about one empty field of its element or beat. */
export function planFieldQuestion(target: PlanQuestionTarget, elementName: string, fieldLabel: string): WordedQuestion {
    const n = quoted(elementName, WORDED_NAME_MAX);
    const f = quoted(fieldLabel.toLowerCase(), WORDED_LABEL_MAX);
    const text =
        target === 'ROLE'
            ? `Your story plan gives ${n} a part to play: what is ${n}’s ${f}?`
            : `${n} carries a step of your story plan: what is its ${f}?`;
    return { kind: 'OPEN', text, options: null };
}

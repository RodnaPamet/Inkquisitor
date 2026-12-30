/**
 * WHICH QUESTION COMES NEXT IN A SITTING (Phase 17.2; D81): picked by code, from what the study already holds, as the
 * interview's generators pick (`src/lib/interview/generators/`). No model, no clock, no random source: the same study
 * gives the same question.
 *
 * THE ORDER:
 *   1. a question that FOLLOWS ON from the one just answered (its `after` names it: "What did it cost?");
 *   2. a FOLLOW-UP about something the study holds, in this order: a resource the author marked as got and never as
 *      given up (UNSPENT), a move nobody has said how they saw (NO_FEEDBACK: no mark of that move was made on an answer to
 *      a SEEING question), a listed part no sitting has been about (PART_UNDISCUSSED);
 *   3. another question that follows on from an answer given earlier IN THIS SITTING ("What did it give?" after "What
 *      did it cost?" was skipped);
 *   4. the next group round the circle from the group of the last question of the circle asked in the study, its first
 *      template that is ready.
 *
 * A QUESTION THAT FOLLOWS ON is asked only in the sitting whose answer it follows: its "it" and "this" are that answer,
 * and in a later sitting they would name nothing. One whose answer came in an earlier sitting is not asked again.
 *
 * A question ALREADY ASKED IN THIS STUDY IN THE SAME WORDS IS NEVER ASKED AGAIN, answered or skipped: its words are
 * compared folded (case, spacing and punctuation aside), so a follow-up about the same thing is one question, and one
 * about another thing is another. A rejected claim leads to nothing.
 *
 * Pure and client-safe.
 */
import { GAME_MOVES, GAME_SLOT_GIVES, GAME_SLOT_TAKES, gameMoveOf, type GameMoveCode } from '@/lib/game/dissection/vocabulary';
import { PLAY_QUESTION_GROUPS, PLAY_QUESTION_TEMPLATES, wordTemplate, type PlayQuestionGroup, type PlayQuestionTemplate } from './play-questions';

/** A question of the study as it was shown, in the order asked. */
export interface AskedBefore {
    readonly templateKey: string;
    readonly text: string;
    readonly state: 'ASKED' | 'ANSWERED' | 'SKIPPED';
}

/** A claim of the study as the picker reads it: its move, what fills its slots, and the group of the question it was marked on. */
export interface ClaimSeen {
    readonly code: string;
    readonly slots: Readonly<Record<string, { readonly name: string; readonly kind: string }>>;
    readonly rejected: boolean;
    /** The group of the question whose answer it was marked on; null for a note that answered no question. */
    readonly askGroup: PlayQuestionGroup | null;
}

export interface PickInput {
    /** Every question of the study so far, oldest first. */
    readonly asked: readonly AskedBefore[];
    /** The last question of THIS sitting, if it has one. */
    readonly last: AskedBefore | null;
    /** Every question of THIS sitting, oldest first; `[last]` when not given. */
    readonly sitting?: readonly AskedBefore[];
    readonly claims: readonly ClaimSeen[];
    /** The parts the author listed, in their order, and whether any sitting has been about each. */
    readonly parts: readonly { readonly name: string; readonly discussed: boolean }[];
    readonly templates?: readonly PlayQuestionTemplate[];
}

export interface Picked {
    readonly templateKey: string;
    readonly text: string;
}

/** Words compared as a reader would: case, accents' forms, spacing and punctuation aside. */
export function foldQuestion(text: string): string {
    return text
        .normalize('NFKC')
        .toLowerCase()
        .replace(/[^\p{L}\p{N}]+/gu, ' ')
        .trim();
}

/** What the study holds that a follow-up could be about, each in the order it first appeared. */
export function followUpSubjects(input: Pick<PickInput, 'claims' | 'parts'>): { unspent: string[]; noFeedback: GameMoveCode[]; partsUndiscussed: string[] } {
    const got = new Map<string, string>();
    const givenUp = new Set<string>();
    const moves: GameMoveCode[] = [];
    const seen = new Set<string>();
    for (const claim of input.claims) {
        if (claim.rejected) continue;
        const move = gameMoveOf(claim.code);
        if (!move) continue;
        for (const [slot, filler] of Object.entries(claim.slots)) {
            if (filler.kind !== 'RESOURCE') continue;
            const folded = foldQuestion(filler.name);
            if (slot === GAME_SLOT_GIVES && !got.has(folded)) got.set(folded, filler.name);
            if (slot === GAME_SLOT_TAKES) givenUp.add(folded);
        }
        if (!moves.includes(move.code)) moves.push(move.code);
        if (claim.askGroup === 'SEEING') seen.add(move.code);
    }
    return {
        unspent: [...got.entries()].filter(([folded]) => !givenUp.has(folded)).map(([, name]) => name),
        noFeedback: moves.filter((m) => !seen.has(m)),
        partsUndiscussed: input.parts.filter((p) => !p.discussed).map((p) => p.name),
    };
}

const MOVE_LABELS = new Map(GAME_MOVES.map((m) => [m.code, m.label]));

/** The next question of a sitting, or null when nothing is left to ask. */
export function nextPlayQuestion(input: PickInput): Picked | null {
    const templates = input.templates ?? PLAY_QUESTION_TEMPLATES;
    const askedWords = new Set(input.asked.map((a) => foldQuestion(a.text)));
    const sitting = input.sitting ?? (input.last ? [input.last] : []);
    // What a question that follows on may follow: an answer of this sitting, never of an earlier one.
    const answered = new Set(sitting.filter((a) => a.state === 'ANSWERED').map((a) => a.templateKey));
    const marked = input.claims.some((c) => !c.rejected);
    const fresh = (text: string): boolean => !askedWords.has(foldQuestion(text));
    const ready = (t: PlayQuestionTemplate): boolean => t.follows === undefined && (t.after ?? []).every((k) => answered.has(k)) && (!t.needsAMark || marked) && fresh(t.wording);
    const followsOn = (t: PlayQuestionTemplate): boolean => (t.after ?? []).length > 0;

    // 1. What follows on from the answer just given.
    if (input.last?.state === 'ANSWERED') {
        const on = templates.find((t) => (t.after ?? []).includes(input.last!.templateKey) && ready(t));
        if (on) return { templateKey: on.key, text: on.wording };
    }

    // 2. A follow-up about what the study holds.
    const subjects = followUpSubjects(input);
    const names: Record<string, string[]> = {
        UNSPENT: subjects.unspent,
        NO_FEEDBACK: subjects.noFeedback.map((m) => MOVE_LABELS.get(m) ?? m),
        PART_UNDISCUSSED: subjects.partsUndiscussed,
    };
    for (const template of templates.filter((t) => t.follows !== undefined)) {
        for (const name of names[template.follows!] ?? []) {
            const text = wordTemplate(template, name);
            if (fresh(text)) return { templateKey: template.key, text };
        }
    }

    // 3. What follows on from an answer given earlier in this sitting.
    const later = templates.find((t) => followsOn(t) && ready(t));
    if (later) return { templateKey: later.key, text: later.wording };

    // 4. Round the groups, from the one after the last question of the circle asked in the study: a follow-up, asked out
    //    of turn, does not send the circle back to its start.
    const circle = PLAY_QUESTION_GROUPS.filter((g) => g !== 'FOLLOW_UP');
    const groupOf = new Map(templates.map((t) => [t.key, t.group]));
    const lastGroup = [...input.asked].reverse().map((a) => groupOf.get(a.templateKey)).find((g) => g !== undefined && g !== 'FOLLOW_UP');
    const from = lastGroup ? circle.indexOf(lastGroup) + 1 : 0;
    for (let i = 0; i < circle.length; i++) {
        const group = circle[(from + i) % circle.length]!;
        const next = templates.find((t) => t.group === group && !followsOn(t) && ready(t));
        if (next) return { templateKey: next.key, text: next.wording };
    }
    return null;
}

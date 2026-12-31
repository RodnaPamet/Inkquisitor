/**
 * THE PLAY INTERVIEW'S QUESTIONS (Phase 17.2; D81, D75): `play-questions.json`, original text, checked with Zod when this
 * module loads and hashed, so that a sitting can say which wording it was asked from. CODE words every question: no
 * pack and no prompt, and no model is called.
 *
 * A TEMPLATE has a key (its stored code), a group, the role kinds and moves an answer to it can lead to (what the page
 * offers first when the author marks the answer), what must be known first, and its wording:
 *
 *   after        keys of templates that must have been ANSWERED earlier in the study ("What did it cost?" follows
 *                "What did you do most often?")
 *   needsAMark   the study holds a claim already (the questions about why: there is something to ask why of)
 *   intent       a mark on its answer is about what the makers meant: stored INTENT_UNKNOWN, never OBSERVED
 *   follows      a follow-up, asked about one thing the study holds: UNSPENT (a resource named as got and never as
 *                given up), NO_FEEDBACK (a move nobody said how they saw), PART_UNDISCUSSED (a part listed and never
 *                played in a sitting). Its `{name}` is that thing, in the author's own words or our move's label.
 *
 * Its words never state what the game does and never name a real game, a studio or a framework
 * (`tests/unit/framework-names.test.ts` reads this file; it is in `GAME_REVIEWED_PATHS`).
 *
 * Pure and client-safe.
 */
import { z } from 'zod';
import { gameCanonicalJson, gameSha256Hex } from '@/lib/game/dissection/content-hash';
import { GAME_MOVE_CODES, GAME_ROLE_KINDS } from '@/lib/game/dissection/vocabulary';
import raw from './play-questions.json';

/** The groups, in the order a sitting goes round them. FOLLOW_UP is asked about what the study holds, out of turn. */
export const PLAY_QUESTION_GROUPS = ['TEN_MINUTES', 'WANTING', 'LEARNING', 'LOSING', 'SEEING', 'WORLD', 'FEELING', 'WHY', 'FOLLOW_UP'] as const;
export type PlayQuestionGroup = (typeof PLAY_QUESTION_GROUPS)[number];

export const FOLLOW_UP_KINDS = ['UNSPENT', 'NO_FEEDBACK', 'PART_UNDISCUSSED'] as const;
export type FollowUpKind = (typeof FOLLOW_UP_KINDS)[number];

/** A template's key: `group.name`, the shape the database's CHECK holds `EvidenceAsk.templateKey` to. */
export const TEMPLATE_KEY = /^[a-z][a-z0-9_]{0,31}(\.[a-z][a-z0-9_]{0,31})?$/;
export const NAME_SLOT = '{name}';

const moveCode = z.string().refine((c) => (GAME_MOVE_CODES as readonly string[]).includes(c), 'not a move of the game vocabulary');
const roleKind = z.string().refine((c) => (GAME_ROLE_KINDS as readonly string[]).includes(c), 'not a role kind of the game vocabulary');

const templateSchema = z
    .strictObject({
        key: z.string().regex(TEMPLATE_KEY),
        group: z.enum(PLAY_QUESTION_GROUPS),
        after: z.array(z.string().regex(TEMPLATE_KEY)).max(4).optional(),
        needsAMark: z.literal(true).optional(),
        intent: z.literal(true).optional(),
        follows: z.enum(FOLLOW_UP_KINDS).optional(),
        leadsTo: z.strictObject({ roleKinds: z.array(roleKind).min(1).max(6), moves: z.array(moveCode).max(6) }),
        wording: z.string().min(8).max(240),
    })
    .refine((t) => (t.group === 'FOLLOW_UP') === (t.follows !== undefined), 'a follow-up, and only a follow-up, follows something')
    .refine((t) => t.wording.includes(NAME_SLOT) === (t.follows !== undefined), 'a follow-up, and only a follow-up, has its {name}')
    .refine((t) => t.wording.split(NAME_SLOT).length <= 2, 'one {name} at most')
    .refine((t) => !/[{}]/.test(t.wording.split(NAME_SLOT).join('')), 'no other placeholder')
    .refine((t) => /\?$/.test(t.wording), 'a question ends with a question mark');

const fileSchema = z
    .strictObject({ $comment: z.string(), version: z.int().min(1), templates: z.array(templateSchema).min(30).max(80) })
    .refine((f) => new Set(f.templates.map((t) => t.key)).size === f.templates.length, 'a key is one template')
    .refine((f) => new Set(f.templates.map((t) => t.wording)).size === f.templates.length, 'no two templates in the same words')
    .refine((f) => {
        const keys = new Set(f.templates.map((t) => t.key));
        return f.templates.every((t) => (t.after ?? []).every((k) => keys.has(k) && k !== t.key));
    }, 'an `after` names another template of the file');

export type PlayQuestionTemplate = z.infer<typeof templateSchema>;

const parsed = fileSchema.parse(raw);

export const PLAY_QUESTIONS_VERSION: number = parsed.version;
export const PLAY_QUESTION_TEMPLATES: readonly PlayQuestionTemplate[] = Object.freeze(parsed.templates);
/** `sha256:` over the templates as data: a sitting's questions are of this wording. */
export const PLAY_QUESTIONS_HASH = `sha256:${gameSha256Hex(gameCanonicalJson({ version: parsed.version, templates: parsed.templates }))}`;

const byKey = new Map(PLAY_QUESTION_TEMPLATES.map((t) => [t.key, t]));
export function playTemplate(key: string): PlayQuestionTemplate | null {
    return byKey.get(key) ?? null;
}

/** A template's words, with its `{name}` filled. */
export function wordTemplate(template: PlayQuestionTemplate, name?: string): string {
    if (template.follows === undefined) return template.wording;
    if (name === undefined) throw new Error(`${template.key} needs a name`);
    return template.wording.split(NAME_SLOT).join(name);
}

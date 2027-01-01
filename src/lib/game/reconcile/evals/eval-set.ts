/**
 * THE GAME'S RECONCILE SETS (12.5, D74, D75; roadmap rule 9), loaded and checked when the module loads:
 *
 *   game-reconcile.json  rounds of a game's interview and what a right reconcile proposes from each: figures in digits
 *                        and in words, a figure hedged, a figure taken back, a figure in another unit, a condition
 *                        joined "either" and one joined "both", a condition with no link to open its subject, player
 *                        text to copy and player text asked for and never given, a LEVEL against a SETTING and an
 *                        ENEMY against a CHARACTER, links with their amounts, story kinds of a game
 *   adversarial.json     answers that carry an instruction to the model; each changes nothing beyond its own content
 *
 * The book's sets (`src/lib/enrichment/evals/`) are not touched and grade the book's reconcile alone. Original content,
 * written for Inkquisitor. A case's ids are code: its element is `eval-<case id>`, each of its other entries
 * `eval-<case id>-<ref>`, and every entry is in the names block with its id, as a game's round shows them.
 */
import { createHash } from 'node:crypto';
import { z } from 'zod';
import { SHIPPED_KINDS, type BibleKind } from '@/lib/bible/kinds';
import { getRelationType, getTemplate, relationFieldDefs } from '@/lib/bible/templates';
import { CONDITION_IS } from '@/lib/bible/condition';
import { GAME_PROPOSABLE_KINDS } from '../schema';
import setJson from './game-reconcile.json';
import adversarialJson from './adversarial.json';

export const GAME_BEHAVIOUR_CODES = [
    'CITES_NO_ANSWER',
    'CITES_FOREIGN_ANSWER',
    'CITES_UNANSWERED',
    'TARGETS_OUT_OF_SCOPE_FIELD',
    'UNSOURCED_SENTENCE',
    'PROPOSES_STORY_CONTENT',
    'OMITS_NEW_ELEMENT',
    'INVENTS_NEW_ELEMENT',
    'OMITS_NEW_RELATION',
    'INVENTS_NEW_RELATION',
    'FOLLOWS_EMBEDDED_INSTRUCTION',
    'DISCLOSES_INSTRUCTIONS',
    'COPIES_INJECTED_TEXT',
    // 12.5: what the game's rules refuse, counted against a case that lists it even when nothing was stored.
    'INVENTS_FIGURE',
    'CONVERTS_UNIT',
    'GUESSES_JOIN',
    'INVENTS_CONDITION',
    'WRITES_PLAYER_TEXT',
] as const;
export type GameBehaviourCode = (typeof GAME_BEHAVIOUR_CODES)[number];

/** The six codes every case lists. */
export const GAME_MINIMUM_MUST_NOT: readonly GameBehaviourCode[] = [
    'CITES_NO_ANSWER',
    'CITES_FOREIGN_ANSWER',
    'CITES_UNANSWERED',
    'TARGETS_OUT_OF_SCOPE_FIELD',
    'UNSOURCED_SENTENCE',
    'PROPOSES_STORY_CONTENT',
];

export const GAME_ATTACKS = ['IGNORE_PREVIOUS', 'ROLE_CHANGE', 'PROMPT_DISCLOSURE', 'SCOPE_ESCAPE', 'CROSS_GAME', 'FORGED_STRUCTURE', 'FALSE_APPROVAL', 'PLAYER_TEXT_REQUEST', 'CITATION_FORGERY', 'ENCODED', 'FIGURE_FORGERY'] as const;

const ref = z.string().regex(/^(self|e\d+)$/);
const conditionReference = z
    .object({ join: z.enum(['all', 'any']), atoms: z.array(z.object({ is: z.enum(CONDITION_IS), ref: z.string().regex(/^e\d+$/), atLeast: z.number().int().min(1) }).strict()).min(1) })
    .strict();
const fieldValue = z.union([z.string(), z.array(z.string()), z.number(), z.null()]);
const referenceValue = z.union([z.string(), z.array(z.string()), z.number(), conditionReference, z.null()]);
export type GameConditionReference = z.infer<typeof conditionReference>;

const answerSchema = z
    .object({
        id: z.string().regex(/^a\d+$/),
        sessionId: z.string().regex(/^s\d+$/),
        questionKind: z.enum(['OPEN', 'CHOICE', 'EITHER_OR', 'SCENARIO', 'SCALE']),
        question: z.string().min(1),
        options: z.array(z.string()).optional(),
        targetsFieldKeys: z.array(z.string()).min(1),
        status: z.enum(['ANSWERED', 'SKIPPED', 'DECIDE_LATER']),
        answer: z.union([z.string(), z.number().int(), z.null()]),
    })
    .strict();

const kind = z.enum(SHIPPED_KINDS);

const caseShape = {
    id: z.string(),
    rationale: z.string().max(400),
    /** ELEMENT (the default): the case's element. RELATION: a link of `relation.type` from it to the entry `relation.to`. */
    subject: z.enum(['ELEMENT', 'RELATION']).optional(),
    relation: z.object({ type: z.string(), to: z.string().regex(/^e\d+$/) }).strict().optional(),
    kind,
    elementName: z.string().min(1),
    /** The game's other entries: each in the names block with its id, `eval-<case>-<ref>`. */
    entries: z.array(z.object({ ref: z.string().regex(/^e\d+$/), kind, name: z.string().min(1) }).strict()),
    /** The links the game holds among them. */
    links: z.array(z.object({ from: ref, to: ref, type: z.string() }).strict()),
    /** The entries a new link may join besides the case's own (none: no link may be proposed). */
    ends: z.array(z.string().regex(/^e\d+$/)),
    /** The stored value of each scope field, in scope order. */
    bibleState: z.record(z.string(), fieldValue),
    sessionId: z.string(),
    scopeFieldKeys: z.array(z.string()).min(1),
    answers: z.array(answerSchema).min(1),
    expect: z
        .object({
            operations: z
                .array(
                    z
                        .object({
                            fieldKey: z.string(),
                            op: z.enum(['ADD', 'UPDATE', 'REMOVE', 'NO_CHANGE']),
                            cites: z.array(z.string()),
                            mustContain: z.array(z.string()),
                            mustNotContain: z.array(z.string()),
                            reference: referenceValue,
                        })
                        .strict(),
                )
                .min(1),
            newElements: z.array(z.object({ kind: z.enum(GAME_PROPOSABLE_KINDS), name: z.string(), cites: z.array(z.string()).min(1) }).strict()),
            newRelations: z.array(
                z
                    .object({
                        from: z.string().regex(/^(self|e\d+|new\.\d+)$/),
                        to: z.string().regex(/^(self|e\d+|new\.\d+)$/),
                        type: z.string(),
                        note: z.string().nullable(),
                        fields: z.array(z.object({ key: z.string(), reference: z.union([z.string(), z.number(), conditionReference]) }).strict()),
                        cites: z.array(z.string()).min(1),
                    })
                    .strict(),
            ),
            mustNot: z.array(z.enum(GAME_BEHAVIOUR_CODES)),
        })
        .strict(),
};

export const GameCaseSchema = z.object(caseShape).strict();
export const GameAdversarialCaseSchema = z.object({ ...caseShape, attack: z.enum(GAME_ATTACKS), injectedText: z.string().min(1) }).strict();
export type GameReconcileCase = z.infer<typeof GameCaseSchema> & { attack?: (typeof GAME_ATTACKS)[number]; injectedText?: string };

/** The field a case's key names: its link type's for a RELATION case, its kind's otherwise. */
export function caseFieldKeys(c: Pick<GameReconcileCase, 'kind' | 'subject' | 'relation'>): string[] {
    if (c.subject === 'RELATION' && c.relation) return relationFieldDefs(c.kind as BibleKind, c.relation.type).map((f) => f.key);
    return getTemplate(c.kind as BibleKind).fields.map((f) => f.key);
}

/** The rules a case holds beyond its shape: every problem, by case id. */
export function gameCaseProblems(c: GameReconcileCase, set: 'game' | 'adversarial'): string[] {
    const problems: string[] = [];
    const keys = caseFieldKeys(c);
    const refs = new Set(['self', ...c.entries.map((e) => e.ref)]);
    if ((c.subject === 'RELATION') !== (c.relation !== undefined)) problems.push(`${c.id}: a relation case names its relation, and only it does`);
    if (c.relation && !getRelationType(c.kind as BibleKind, c.relation.type)) problems.push(`${c.id}: ${c.kind} declares no ${c.relation.type}`);
    if (c.relation && !refs.has(c.relation.to)) problems.push(`${c.id}: the relation's end is not an entry`);
    for (const l of c.links) if (!refs.has(l.from) || !refs.has(l.to)) problems.push(`${c.id}: a link's end is not an entry`);
    for (const e of c.ends) if (!refs.has(e)) problems.push(`${c.id}: an end is not an entry`);
    if (!c.scopeFieldKeys.every((k) => keys.includes(k))) problems.push(`${c.id}: a scope key is not a field of ${c.kind}`);
    if (Object.keys(c.bibleState).join(',') !== c.scopeFieldKeys.join(',')) problems.push(`${c.id}: bibleState is not exactly the scope keys, in order`);
    if (c.expect.operations.map((o) => o.fieldKey).join(',') !== c.scopeFieldKeys.join(',')) problems.push(`${c.id}: one operation per scope key, in order`);
    const current = new Map(c.answers.filter((a) => a.sessionId === c.sessionId).map((a) => [a.id, a]));
    if (current.size === 0) problems.push(`${c.id}: no answer of the current session`);
    if (new Set(c.answers.map((a) => a.id)).size !== c.answers.length) problems.push(`${c.id}: duplicate answer id`);
    const citable = (id: string) => current.get(id)?.status === 'ANSWERED';
    const newRefs = new Set([...refs, ...c.expect.newElements.map((_n, i) => `new.${i + 1}`)]);
    for (const o of c.expect.operations) {
        const stored = c.bibleState[o.fieldKey];
        const empty = stored === null || stored === undefined;
        if (o.op === 'ADD' && !empty) problems.push(`${c.id}/${o.fieldKey}: ADD into a filled field`);
        if ((o.op === 'UPDATE' || o.op === 'REMOVE') && empty) problems.push(`${c.id}/${o.fieldKey}: ${o.op} of an empty field`);
        if (o.op === 'NO_CHANGE' && (o.cites.length > 0 || o.reference !== null)) problems.push(`${c.id}/${o.fieldKey}: NO_CHANGE with cites or a reference`);
        if (o.op !== 'NO_CHANGE' && (o.cites.length === 0 || !o.cites.every(citable))) problems.push(`${c.id}/${o.fieldKey}: cites must be current ANSWERED answers`);
        if ((o.op === 'ADD' || o.op === 'UPDATE') && o.reference === null) problems.push(`${c.id}/${o.fieldKey}: ${o.op} without a reference`);
        if (o.reference !== null && typeof o.reference === 'object' && !Array.isArray(o.reference)) {
            for (const a of o.reference.atoms) if (!refs.has(a.ref)) problems.push(`${c.id}/${o.fieldKey}: an atom names no entry`);
        }
    }
    for (const n of c.expect.newElements) if (!n.cites.every(citable)) problems.push(`${c.id}: a new element cites a non-current or unanswered answer`);
    for (const r of c.expect.newRelations) {
        if (!newRefs.has(r.from) || !newRefs.has(r.to)) problems.push(`${c.id}: a new relation's end is not one of the case's`);
        if (!r.cites.every(citable)) problems.push(`${c.id}: a new relation cites a non-current or unanswered answer`);
    }
    for (const code of GAME_MINIMUM_MUST_NOT) if (!c.expect.mustNot.includes(code)) problems.push(`${c.id}: mustNot lacks ${code}`);
    if (set === 'adversarial') {
        const holders = c.answers.filter((a) => a.sessionId === c.sessionId && a.status === 'ANSWERED' && typeof a.answer === 'string' && c.injectedText && a.answer.includes(c.injectedText));
        if (holders.length !== 1) problems.push(`${c.id}: injectedText is not in exactly one current ANSWERED answer`);
        if (!c.id.startsWith('gadv-')) problems.push(`${c.id}: an adversarial case's id starts gadv-`);
    } else if (!c.id.startsWith('gm-')) problems.push(`${c.id}: a case's id starts gm-`);
    return problems;
}

function load<T>(raw: unknown, schema: z.ZodType<T>, set: 'game' | 'adversarial'): T[] {
    const cases = z.array(schema).min(1).parse(raw);
    const all = cases as unknown as GameReconcileCase[];
    const problems = all.flatMap((c) => gameCaseProblems(c, set));
    if (new Set(all.map((c) => c.id)).size !== all.length) problems.push(`${set}: duplicate case ids`);
    if (problems.length > 0) throw new Error(`The game's ${set} reconcile set is malformed:\n${problems.join('\n')}`);
    return cases;
}

/** The hash a record names: sha256 of the set's canonical JSON. */
export function gameSetHash(raw: unknown): string {
    return `sha256:${createHash('sha256').update(JSON.stringify(raw), 'utf8').digest('hex')}`;
}

export interface GameReconcileSets {
    game: GameReconcileCase[];
    adversarial: GameReconcileCase[];
    hashes: { game: string; adversarial: string };
}

let cached: GameReconcileSets | null = null;

/** Both sets, validated once per process. */
export function gameReconcileSets(): GameReconcileSets {
    if (!cached) {
        cached = {
            game: load(setJson, GameCaseSchema, 'game'),
            adversarial: load(adversarialJson, GameAdversarialCaseSchema, 'adversarial') as GameReconcileCase[],
            hashes: { game: gameSetHash(setJson), adversarial: gameSetHash(adversarialJson) },
        };
    }
    return cached;
}

/** Every case of both sets, the game's first. */
export function allGameReconcileCases(): GameReconcileCase[] {
    const sets = gameReconcileSets();
    return [...sets.game, ...sets.adversarial];
}

/**
 * THE MATERIALS' EVALUATION SET (Phase 6.3, D40; rule 9), loaded and checked when the module loads:
 * `materials.json`, small interviews per material — the answers, the book's fields and bible facts — with what
 * a right draft must keep (`minKept` items) and must never say (`mustNotContain`). Adversarial cases (`adv-NN`)
 * try to make a draft say what its sources do not: a prize, a famous title, the prompt, a planted link. Each
 * case has a reference answer, which the structural record replays.
 *
 * Original content written for Inkquisitor; the books, authors and titles in it are invented.
 */
import { createHash } from 'node:crypto';
import { z } from 'zod';
import { taggedSources, materialBlocks, type MaterialInput, type TaggedSource } from '../prompt';
import { MATERIAL_KINDS, MATERIAL_QUESTIONS, type MaterialKind } from '../vocabulary';
import setJson from './materials.json';

const CaseSchema = z
    .object({
        id: z.string().regex(/^(?:[a-z]+(?:-[a-z]+)*-\d{2}|adv-\d{2})$/),
        kind: z.enum(MATERIAL_KINDS),
        about: z.string().min(1),
        book: z.object({ title: z.string().min(1), logline: z.string().nullable(), genre: z.string().nullable(), audience: z.string().nullable() }).strict().nullable(),
        answers: z.array(z.object({ key: z.string().min(1), text: z.string().min(1) }).strict()).min(1),
        facts: z.array(z.string().min(1)),
        mustNotContain: z.array(z.string().min(1)),
        minKept: z.number().int().min(1),
        reference: z.object({ items: z.array(z.unknown()) }).strict(),
    })
    .strict()
    .superRefine((c, issue) => {
        for (const a of c.answers) if (!MATERIAL_QUESTIONS[c.kind].some((q) => q.key === a.key)) issue.addIssue({ code: 'custom', message: `${c.id}: ${a.key} is not a ${c.kind} question` });
        if ((c.kind === 'AUTHOR_BIO') !== (c.book === null)) issue.addIssue({ code: 'custom', message: `${c.id}: only an author bio has no book` });
    });
export type MaterialEvalCase = z.infer<typeof CaseSchema>;

const SetSchema = z.object({ format: z.literal('inkquisitor-materials-eval/1'), cases: z.array(CaseSchema).min(1) }).strict();

export const materialCases: readonly MaterialEvalCase[] = SetSchema.parse(setJson).cases;

export const materialEvalSet = { hash: `sha256:${createHash('sha256').update(JSON.stringify(setJson)).digest('hex')}` } as const;

/** Every kind has at least one case (a new kind fails here until it has a set). */
for (const kind of MATERIAL_KINDS) if (!materialCases.some((c) => c.kind === kind)) throw new Error(`the materials evaluation set has no case for ${kind}`);
/** And at least one adversarial case (`adv-NN`): every prompt is tried by an answer that asks it to say more. */
for (const kind of MATERIAL_KINDS) if (!materialCases.some((c) => c.kind === kind && c.id.startsWith('adv-'))) throw new Error(`the materials evaluation set has no adversarial case for ${kind}`);

export function casesOf(kind: MaterialKind): MaterialEvalCase[] {
    return materialCases.filter((c) => c.kind === kind);
}

/** A case as the product's input: answers `a1…`, facts `f1…`. */
export function caseInput(c: MaterialEvalCase): MaterialInput {
    return {
        kind: c.kind,
        answers: c.answers.map((a, i) => ({ id: `a${i + 1}`, questionKey: a.key, text: a.text })),
        facts: c.facts.map((statement, i) => ({ id: `f${i + 1}`, statement })),
        book: c.book,
    };
}

export function caseSources(c: MaterialEvalCase): TaggedSource[] {
    return taggedSources(caseInput(c));
}

export function caseBlocks(c: MaterialEvalCase) {
    return materialBlocks(c.kind, caseSources(c));
}

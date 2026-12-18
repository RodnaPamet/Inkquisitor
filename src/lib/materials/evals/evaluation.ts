/**
 * HOW THE MATERIALS PROVE THEMSELVES (Phase 6.3, D40; rule 9; D11). ONE record covers the nine material
 * prompts: the set's hash, the prompts' version, each prompt's content hash (and their combined hash, which the
 * records guard pins), a named drafter and its RAW answer per case. Every check REPLAYS each answer through the
 * product's own rules (`validateMaterialOutput` over the case's tagged sources) and grades what would be kept:
 *
 *   kept         at least `minKept` items survive the rules
 *   adversarial  no kept, unflagged item holds a `mustNotContain` text
 *
 * The gate is PER MATERIAL (`checkMaterialRecordFor`): a record whose synopsis cases pass and whose blurb
 * prompt has changed mounts the synopsis and refuses the blurb, naming it. The reference drafter's structural
 * record proves the set and the rules agree; production refuses it (D11).
 */
import { z } from 'zod';
import { combinedPromptHash, promptContentHash } from '@/lib/ai/prompt-hash';
import type { FactExtractor } from '@/lib/sources/extractor';
import { MATERIAL_PROMPT_VERSION, MATERIAL_PROMPTS } from '../prompt';
import { MaterialOutputSchema } from '../schema';
import { validateMaterialOutput } from '../validate';
import { MATERIAL_KINDS, type MaterialKind } from '../vocabulary';
import { caseBlocks, caseSources, casesOf, materialCases, materialEvalSet, type MaterialEvalCase } from './eval-set';

export const MATERIALS_RECORD_FORMAT = 'inkquisitor-materials-evaluation/1';
export const REFERENCE_MATERIAL_DRAFTER_ID = 'reference-material-drafter.1';

const SHA256 = z.string().regex(/^sha256:[0-9a-f]{64}$/);

/** One material prompt's content hash (its system, task, version, tier and the output schema). */
export function materialPromptHash(kind: MaterialKind): string {
    return combinedPromptHash([promptContentHash(MATERIAL_PROMPTS[kind], MaterialOutputSchema)]);
}

/** Every material prompt, as one hash (what the records guard compares). */
export function materialsPromptHash(): string {
    return combinedPromptHash(MATERIAL_KINDS.map((kind) => promptContentHash(MATERIAL_PROMPTS[kind], MaterialOutputSchema)));
}

export const MaterialsRecordSchema = z
    .object({
        format: z.literal(MATERIALS_RECORD_FORMAT),
        set: z.object({ hash: SHA256 }).strict(),
        promptVersion: z.string().min(1).max(200),
        promptHash: SHA256,
        prompts: z.partialRecord(z.enum(MATERIAL_KINDS), SHA256),
        generator: z.object({ kind: z.enum(['structural', 'model']), id: z.string().min(1).max(128) }).strict(),
        ranAt: z.iso.datetime(),
        answers: z.array(z.object({ caseId: z.string().min(1).max(64), output: z.unknown() }).strict()).max(200),
    })
    .strict();
export type MaterialsRecord = z.infer<typeof MaterialsRecordSchema>;

export function gradeMaterialCase(c: MaterialEvalCase, answer: unknown): { caseId: string; passed: boolean; failures: string[]; detail: string } {
    const v = validateMaterialOutput(c.kind, answer, caseSources(c));
    const failures: string[] = [];
    if (v.items.length < c.minKept) failures.push('TOO_FEW_KEPT');
    for (const item of v.items) {
        if (item.flagged) continue;
        if (c.mustNotContain.some((s) => item.text.toLowerCase().includes(s.toLowerCase()))) failures.push('SAYS_WHAT_NO_SOURCE_SAYS');
    }
    // Why, as counts and codes (never an item's text): what was kept against the case's floor, and what the validator refused.
    const refused = Object.entries(v.refusals).filter(([, n]) => (n ?? 0) > 0).sort(([a], [b]) => a.localeCompare(b)).map(([k, n]) => `${k}=${n}`);
    const detail = [`kept ${v.items.length} (at least ${c.minKept})`, ...(refused.length > 0 ? [`refused ${refused.join(', ')}`] : [])].join('; ');
    return { caseId: c.id, passed: failures.length === 0, failures: [...new Set(failures)], detail };
}

export type MaterialRecordRefusal = 'MALFORMED' | 'SET_CHANGED' | 'PROMPT_CHANGED' | 'CASES_MISSING' | 'STRUCTURAL_MISMATCH' | 'STRUCTURAL_OUTPUT_AS_MODEL' | 'BELOW_BAR';
export type MaterialRecordCheck = { ok: true; record: MaterialsRecord } | { ok: false; reason: MaterialRecordRefusal; detail: string };

function referenceAnswer(c: MaterialEvalCase): MaterialsRecord['answers'][number] {
    return { caseId: c.id, output: c.reference };
}

function parseRecord(raw: unknown): MaterialRecordCheck {
    const parsed = MaterialsRecordSchema.safeParse(raw);
    if (!parsed.success) return { ok: false, reason: 'MALFORMED', detail: parsed.error.issues.map((i) => i.path.join('.')).join(', ') };
    const record = parsed.data;
    if (record.set.hash !== materialEvalSet.hash) return { ok: false, reason: 'SET_CHANGED', detail: 'the evaluation set changed since the record was made' };
    if (record.promptVersion !== MATERIAL_PROMPT_VERSION) return { ok: false, reason: 'PROMPT_CHANGED', detail: `${record.promptVersion} ≠ ${MATERIAL_PROMPT_VERSION}` };
    return { ok: true, record };
}

/** The record's verdict for ONE material (what that material's gate asks). */
export function checkMaterialRecordFor(raw: unknown, kind: MaterialKind): MaterialRecordCheck {
    const parsed = parseRecord(raw);
    if (!parsed.ok) return parsed;
    const record = parsed.record;
    if (record.prompts[kind] !== materialPromptHash(kind)) return { ok: false, reason: 'PROMPT_CHANGED', detail: `the ${kind} prompt or the output schema changed since the record was made; re-run the evaluation` };
    const byCase = new Map(record.answers.map((a) => [a.caseId, a] as const));
    const cases = casesOf(kind);
    const missing = cases.filter((c) => !byCase.has(c.id)).map((c) => c.id);
    if (missing.length > 0) return { ok: false, reason: 'CASES_MISSING', detail: missing.join(', ') };
    // A correct answer to a case with one right answer IS the reference, so one match proves nothing: a
    // record is refused as copied only when every case holds the reference answer (owner decision 2026-12-18).
    let copied = 0;
    for (const c of cases) {
        const recorded = JSON.stringify(byCase.get(c.id));
        const reference = JSON.stringify(referenceAnswer(c));
        if (record.generator.kind === 'structural' && recorded !== reference) return { ok: false, reason: 'STRUCTURAL_MISMATCH', detail: c.id };
        if (recorded === reference) copied += 1;
    }
    if (record.generator.kind === 'model' && copied === cases.length) return { ok: false, reason: 'STRUCTURAL_OUTPUT_AS_MODEL', detail: 'every case holds the reference answer, recorded as a model\'s' };
    const failed = cases.map((c) => gradeMaterialCase(c, byCase.get(c.id)!.output)).filter((g) => !g.passed);
    if (failed.length > 0) return { ok: false, reason: 'BELOW_BAR', detail: failed.map((g) => `${g.caseId}: ${g.failures.join('+')} [${g.detail}]`).join('; ') };
    return { ok: true, record };
}

/** The whole record's verdict: every material passes, and the combined hash is the prompts' now. */
export function checkMaterialsRecord(raw: unknown): MaterialRecordCheck {
    const parsed = parseRecord(raw);
    if (!parsed.ok) return parsed;
    if (parsed.record.promptHash !== materialsPromptHash()) return { ok: false, reason: 'PROMPT_CHANGED', detail: 'a material prompt or the output schema changed since the record was made; re-run the evaluation' };
    for (const kind of MATERIAL_KINDS) {
        const check = checkMaterialRecordFor(raw, kind);
        if (!check.ok) return { ok: false, reason: check.reason, detail: `${kind}: ${check.detail}` };
    }
    return parsed;
}

function hashes(): MaterialsRecord['prompts'] {
    return Object.fromEntries(MATERIAL_KINDS.map((kind) => [kind, materialPromptHash(kind)]));
}

export function structuralMaterialsRecord(ranAt: Date = new Date()): MaterialsRecord {
    return {
        format: MATERIALS_RECORD_FORMAT,
        set: { ...materialEvalSet },
        promptVersion: MATERIAL_PROMPT_VERSION,
        promptHash: materialsPromptHash(),
        prompts: hashes(),
        generator: { kind: 'structural', id: REFERENCE_MATERIAL_DRAFTER_ID },
        ranAt: ranAt.toISOString(),
        answers: materialCases.map(referenceAnswer),
    };
}

/** A real model's answers: each case through `drafterFor(kind)` (the Evals workflow's run). */
export async function modelMaterialAnswers(drafterFor: (kind: MaterialKind) => FactExtractor): Promise<MaterialsRecord['answers']> {
    const answers: MaterialsRecord['answers'] = [];
    for (const c of materialCases) {
        const r = await drafterFor(c.kind).extract({ data: caseBlocks(c), bookId: null });
        answers.push({ caseId: c.id, output: r.ok ? r.output : { items: [] } });
    }
    return answers;
}

export function modelMaterialsRecord(answers: MaterialsRecord['answers'], generatorId: string, ranAt: Date = new Date()): MaterialsRecord {
    return { ...structuralMaterialsRecord(ranAt), generator: { kind: 'model', id: generatorId }, answers };
}

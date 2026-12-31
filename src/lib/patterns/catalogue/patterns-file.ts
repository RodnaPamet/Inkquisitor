/**
 * THE CATALOGUE'S PATTERNS (Phase 8.2; D61, D64, hazard 12): `catalogue/patterns.json`, written BY HAND from the
 * reviewed occurrences, in our own labels and definitions. ABSTRACT's suggestions (8.1) are an input to whoever writes
 * them, never committed as they are, so nothing here reads a model's output.
 *
 * The file is parsed STRICTLY (`parseCataloguePatterns`): every member known, every bound held, and each pattern held to
 * three rules beside the shape:
 *   POSITIVE ATOMS ONLY   a catalogue pattern matches what a work says, never what it leaves out (hazard 12): the
 *                         constraint kinds are BEFORE, AFTER, DISTINCT, SAME and INSIDE, and NOT / NOT_BETWEEN are not
 *                         in the schema at all; the rule is then built for MATCH (`patternRule`), which refuses
 *                         negation a second time;
 *   EVERY ORDER TAGGED    a BEFORE or AFTER names its order, TELLING or STORY (D64), with no default;
 *   OUR WORDS             every label and definition (the pattern's, each role's, each step's) passes the label refusals
 *                         (`labelRefusalsIn`, D61: no framework name, stage name, translated function name, scholarly
 *                         term of art or index number), and names no role, step or move code.
 * A problem is named by its path, every one at once; nothing is built from a refused file.
 *
 * Client-safe: pure, Zod and the pattern modules only.
 */
import { z } from 'zod';
import { labelRefusalsIn, tagSet } from '../label-refusals';
import { patternRule, type PatternConstraint, type PatternDef, type PatternProblemCode } from '../input-shape';
import { isMoveCode, isTieCode } from '../vocabulary';

/** The file's format. */
export const CATALOGUE_PATTERNS_FORMAT = 'inkquisitor-pattern-catalogue-patterns/1';

/** How many patterns the catalogue may hold (the roadmap asks for at least 17; a bound on what the page reads). */
export const CATALOGUE_PATTERNS_MAX = 60;

const PATTERN_NAME = /^[A-Z][A-Za-z0-9]{0,47}$/;
const PART_NAME = /^[a-z][a-z0-9_]{0,31}$/;

const label = z.string().trim().min(1).max(120);
const definition = z.string().trim().min(1).max(400);
const partName = z.string().regex(PART_NAME);
const order = z.enum(['TELLING', 'STORY']);

const Constraint = z.discriminatedUnion('kind', [
    z.object({ kind: z.literal('BEFORE'), a: partName, b: partName, order }).strict(),
    z.object({ kind: z.literal('AFTER'), a: partName, b: partName, order }).strict(),
    z.object({ kind: z.literal('DISTINCT'), a: partName, b: partName }).strict(),
    z.object({ kind: z.literal('SAME'), a: partName, b: partName }).strict(),
    z.object({ kind: z.literal('INSIDE'), item: partName, frame: partName }).strict(),
]);

const CataloguePatternSchema = z
    .object({
        name: z.string().regex(PATTERN_NAME),
        label,
        definition,
        roles: z.array(z.object({ key: partName, label }).strict()).min(1).max(4),
        steps: z
            .array(
                z
                    .object({
                        key: partName,
                        move: z.string().refine(isMoveCode, { message: 'not a move code of the vocabulary' }),
                        slots: z.record(z.string().max(40), partName),
                        label,
                    })
                    .strict(),
            )
            .min(1)
            .max(8),
        ties: z.array(z.object({ tie: z.string().refine(isTieCode, { message: 'not a tie code of the vocabulary' }), a: partName, b: partName, at: partName.optional() }).strict()).max(6).optional(),
        frames: z.array(z.object({ key: partName, teller: partName.optional(), listener: partName.optional(), label }).strict()).max(4).optional(),
        constraints: z.array(Constraint).max(16).optional(),
    })
    .strict();

const CataloguePatternsFileSchema = z
    .object({
        $comment: z.string().max(2_000).optional(),
        format: z.literal(CATALOGUE_PATTERNS_FORMAT),
        patterns: z.array(CataloguePatternSchema).min(1).max(CATALOGUE_PATTERNS_MAX),
    })
    .strict();

export type CataloguePattern = z.infer<typeof CataloguePatternSchema>;
export type CataloguePatternsFile = z.infer<typeof CataloguePatternsFileSchema>;

export type PatternsFileProblemCode = 'NOT_JSON' | 'SHAPE' | 'DUPLICATE_NAME' | 'LABEL_REFUSED' | 'CODE_IN_WORDING' | PatternProblemCode;

export interface PatternsFileProblem {
    readonly code: PatternsFileProblemCode;
    readonly path: string;
}

export type PatternsFileParse = { readonly ok: true; readonly file: CataloguePatternsFile; readonly defs: readonly PatternDef[] } | { readonly ok: false; readonly problems: readonly PatternsFileProblem[] };

/** A pattern as the engine's input shape takes it (labels left behind). */
export function patternDefOf(p: CataloguePattern): PatternDef {
    return {
        name: p.name,
        roles: p.roles.map((r) => r.key),
        steps: p.steps.map((s) => ({ key: s.key, move: s.move, slots: s.slots })),
        ...(p.ties === undefined ? {} : { ties: p.ties.map((t) => ({ tie: t.tie, a: t.a, b: t.b, ...(t.at === undefined ? {} : { at: t.at }) })) }),
        ...(p.frames === undefined ? {} : { frames: p.frames.map((f) => ({ key: f.key, ...(f.teller === undefined ? {} : { teller: f.teller }), ...(f.listener === undefined ? {} : { listener: f.listener }) })) }),
        ...(p.constraints === undefined ? {} : { constraints: p.constraints as readonly PatternConstraint[] }),
    };
}

/** A code of ours written into wording a reader reads: a move code, or the pattern's own name, role or step key. */
function codeInWording(text: string, codes: readonly string[]): boolean {
    return codes.some((c) => c.length >= 3 && new RegExp(`(?:^|[^A-Za-z0-9_])${c.replace(/[^A-Za-z0-9_]/g, '')}(?:$|[^A-Za-z0-9_])`).test(text));
}

const NO_TAGS = tagSet([]);

/** Every wording a pattern carries, with where it is and what kind of text it is. */
function wordingOf(p: CataloguePattern, i: number): { path: string; text: string; place: 'label' | 'definition' }[] {
    const at = `patterns.${i}`;
    return [
        { path: `${at}.label`, text: p.label, place: 'label' },
        { path: `${at}.definition`, text: p.definition, place: 'definition' },
        ...p.roles.map((r, j) => ({ path: `${at}.roles.${j}.label`, text: r.label, place: 'label' as const })),
        ...p.steps.map((s, j) => ({ path: `${at}.steps.${j}.label`, text: s.label, place: 'label' as const })),
        ...(p.frames ?? []).map((f, j) => ({ path: `${at}.frames.${j}.label`, text: f.label, place: 'label' as const })),
    ];
}

/** `patterns.json`'s bytes, parsed and held to the catalogue's rules. */
export function parseCataloguePatterns(bytes: Uint8Array | string): PatternsFileParse {
    let raw: unknown;
    try {
        raw = JSON.parse(typeof bytes === 'string' ? bytes : new TextDecoder('utf-8', { fatal: true }).decode(bytes));
    } catch {
        return { ok: false, problems: [{ code: 'NOT_JSON', path: '(file)' }] };
    }
    const parsed = CataloguePatternsFileSchema.safeParse(raw);
    if (!parsed.success) return { ok: false, problems: parsed.error.issues.map((issue) => ({ code: 'SHAPE' as const, path: issue.path.join('.') || '(file)' })) };
    const file = parsed.data;
    const problems: PatternsFileProblem[] = [];
    const names = new Set<string>();
    const defs: PatternDef[] = [];
    file.patterns.forEach((p, i) => {
        if (names.has(p.name)) problems.push({ code: 'DUPLICATE_NAME', path: `patterns.${i}.name` });
        names.add(p.name);
        const def = patternDefOf(p);
        const rule = patternRule(def, 'MATCH');
        if (!rule.ok) for (const q of rule.problems) problems.push({ code: q.code, path: `patterns.${i}${q.path ? `.${q.path}` : ''}` });
        const codes = [...new Set([...p.steps.map((s) => s.move), p.name])];
        for (const w of wordingOf(p, i)) {
            if (labelRefusalsIn(w.text, w.place, { shownTags: NO_TAGS }).length > 0) problems.push({ code: 'LABEL_REFUSED', path: w.path });
            if (codeInWording(w.text, codes)) problems.push({ code: 'CODE_IN_WORDING', path: w.path });
        }
        defs.push(def);
    });
    if (problems.length > 0) return { ok: false, problems: problems.sort((a, b) => (a.path < b.path ? -1 : a.path > b.path ? 1 : a.code < b.code ? -1 : 1)) };
    return { ok: true, file, defs };
}

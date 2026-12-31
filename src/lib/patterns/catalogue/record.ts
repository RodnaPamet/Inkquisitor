/**
 * THE CATALOGUE'S RECORD (Phase 8.2; D54, D62, D64, hazard 12): what `catalogue-record.json` holds, and the one
 * computation both its build (`scripts/patterns/build-catalogue-record.ts`) and the mount gate (`./mount.ts`) make,
 * so the gate's recomputation is the build's own and never a copy of it. Pure: the caller reads the files and hands
 * their bytes in; nothing here touches the disk, a model or a clock.
 *
 *   THE REVIEW        `works/<work>/review.json` (part 1's export, `reviewFileOf`), parsed strictly: its format, its work,
 *                     the candidate's SHA-256 it was made over, and `reviewedBy` the owner constant (D45)
 *   MOUNTED           the reading's occurrences the review ACCEPTED or CORRECTED, each by its key and its content hash
 *                     (`occurrenceContentHash`): a verdict counts only for the occurrence whose content hash it names,
 *                     so an occurrence a later reading changed reads as unreviewed. A correction's code and bindings
 *                     (held to the move's slots, `correctionProblem`) and its gloss (rewritten, or dropped) replace the
 *                     reading's. A REJECTED or unreviewed occurrence is not mounted.
 *   UNREVIEWED STRUCTURE  the review judges occurrences only, so the reading's ties, frames and story-order pairs carry
 *                     no verdict, and none is mounted (`STRUCTURE_MOUNTED` is false): a pattern that needs one finds no
 *                     witness until a review covers them (an owner question, recorded in the 8.2b note)
 *   COVERAGE          a unit is COVERED when the reading read it in full (READ) and the review judged every occurrence
 *                     the reading proposed in it; zero proposed in a unit read in full is covered (nothing was left
 *                     unjudged). The mounted dissection marks a covered unit READ and every other unit CUT. Coverage is
 *                     judged PER UNIT (D112): an absence reads NOT_FOUND over a work whose every unit is covered,
 *                     NOT_FOUND_IN_REVIEWED when it is not found over the covered units alone (a second evaluation,
 *                     `reviewedPartDissection`, run only when the whole work's reads UNKNOWN for uncovered units and
 *                     nothing else), and UNKNOWN when nothing is covered or anything else cut it (hazard 12)
 *   EVIDENCE          each pattern's rule (POSITIVE atoms only, `patternRule(…, 'MATCH')`) evaluated over each work's
 *                     mounted dissection: every true tuple with its least witness (T = 0) by stable keys, the roles'
 *                     entities and the steps' occurrences; with none, how the absence reads (NOT_FOUND,
 *                     NOT_FOUND_IN_REVIEWED, UNKNOWN or EMPTY_POPULATION)
 *   SHARED            the patterns with a witness in both works
 *   EMPTY_EVIDENCE    a pattern with no witness in any work: the build refuses to record it, and the gate refuses it
 *
 * The record also pins each work's reading (the prompt it was read with, the evaluation record it was made under,
 * its generator), every file's SHA-256 and `TENSOR_LOGIC_VERSION`.
 */
import { z } from 'zod';
import { compile, evaluate, TENSOR_LOGIC_VERSION, type Evaluation } from '@/lib/tensor-logic';
import { canonicalJson } from '../relations';
import { catalogueWorkUnits, patternProgram, roleVar, stepVar, workInput, type PatternDef, type WorkDissection } from '../input-shape';
import { CATALOGUE_REVIEW_FORMAT, CATALOGUE_VERDICTS, correctionProblem, DISSECTED_WORK_OF, type CatalogueReviewWork, type CatalogueVerdict, type ReviewCandidate, type ReviewEntity } from './review';

/** The record's format. */
export const CATALOGUE_RECORD_FORMAT = 'inkquisitor-pattern-catalogue-record/1';

/** The record's own file, and the patterns file, under the catalogue directory. */
export const CATALOGUE_RECORD_FILE = 'catalogue-record.json';
export const CATALOGUE_PATTERNS_FILE = 'patterns.json';
export const CATALOGUE_TEXTS_FILE = 'texts.json';

/** A work's three committed files beside its texts: the reading, the review of it, and the evaluation record it ran under. */
export const WORK_FILES = ['candidate.json', 'review.json', 'dissection-record.json'] as const;
export type WorkFile = (typeof WORK_FILES)[number];

export function workFilePath(work: CatalogueReviewWork, file: WorkFile): string {
    return `works/${work}/${file}`;
}

/** The files a record must pin for its works: the patterns, the texts' index, and each work's three. */
export function recordFilePaths(works: readonly CatalogueReviewWork[]): string[] {
    return [CATALOGUE_PATTERNS_FILE, CATALOGUE_TEXTS_FILE, ...works.flatMap((w) => WORK_FILES.map((f) => workFilePath(w, f)))].sort();
}

/** Ties, frames and story-order pairs carry no verdict of the review, so none is mounted (see the header). */
export const STRUCTURE_MOUNTED = false;

/** A pattern's witnesses kept for one work (the page shows a few; the record keeps them all up to this). */
export const WITNESSES_PER_WORK_MAX = 500;

// ─── The review file ────────────────────────────────────────────────────────────────────────────────────────────────

const Hash = z.string().regex(/^sha256:[0-9a-f]{64}$/);
const Key = z.string().min(1).max(200);

const ReviewFileSchema = z
    .object({
        format: z.literal(CATALOGUE_REVIEW_FORMAT),
        work: z.enum(['commedia', 'odyssey']),
        candidate: Hash,
        reviewedBy: z.string().min(1).max(200),
        verdicts: z
            .array(
                z
                    .object({
                        occurrence: Key,
                        contentHash: Hash,
                        verdict: z.enum(CATALOGUE_VERDICTS),
                        correction: z.object({ move: z.string().max(80), args: z.record(z.string().max(80), Key), gloss: z.string().max(4_000).nullable() }).strict().optional(),
                    })
                    .strict(),
            )
            .max(20_000),
    })
    .strict();

export type ParsedReviewFile = z.infer<typeof ReviewFileSchema>;

export type ReviewFileRefusal = 'NOT_JSON' | 'SHAPE' | 'WRONG_WORK' | 'OTHER_READING' | 'NOT_THE_OWNERS' | 'DUPLICATE_VERDICT' | 'CORRECTION_SHAPE';

/** `review.json`'s bytes, held to the reading it must be of and the owner who must have made it. */
export function parseReviewFile(bytes: Uint8Array | string, work: CatalogueReviewWork, candidateSha256: string, owner: string | null): { ok: true; review: ParsedReviewFile } | { ok: false; reason: ReviewFileRefusal } {
    let raw: unknown;
    try {
        raw = JSON.parse(typeof bytes === 'string' ? bytes : new TextDecoder('utf-8', { fatal: true }).decode(bytes));
    } catch {
        return { ok: false, reason: 'NOT_JSON' };
    }
    const parsed = ReviewFileSchema.safeParse(raw);
    if (!parsed.success) return { ok: false, reason: 'SHAPE' };
    const r = parsed.data;
    if (r.work !== work) return { ok: false, reason: 'WRONG_WORK' };
    if (r.candidate !== candidateSha256) return { ok: false, reason: 'OTHER_READING' };
    if (owner === null || r.reviewedBy !== owner) return { ok: false, reason: 'NOT_THE_OWNERS' };
    const seen = new Set<string>();
    for (const v of r.verdicts) {
        if (seen.has(v.occurrence)) return { ok: false, reason: 'DUPLICATE_VERDICT' };
        seen.add(v.occurrence);
        if ((v.verdict === 'CORRECT') !== (v.correction !== undefined)) return { ok: false, reason: 'CORRECTION_SHAPE' };
    }
    return { ok: true, review: r };
}

// ─── The reading's whole dissection ─────────────────────────────────────────────────────────────────────────────────

const Place = z.object({ unit: Key, offset: z.number().int().min(0) });
const DissectionSchema = z.object({
    work: z.object({ catalogue: z.string().max(40) }),
    workUnits: z.array(Key).max(1_000),
    units: z.array(z.object({ key: Key, state: z.enum(['READ', 'REFUSED', 'DECLINED', 'CUT']) })).max(1_000),
    entities: z.array(z.object({ key: Key, kind: z.string().max(40) })).max(20_000),
    occurrences: z.array(z.object({ key: Key, move: z.string().max(80), at: Place, args: z.record(z.string().max(80), Key) })).max(20_000),
});

export type ReadingDissection = z.infer<typeof DissectionSchema>;

/** The reading's own dissection (the input shape's form), read from the candidate file; null when it is not one. */
export function readingDissectionOf(candidateBytes: Uint8Array | string): ReadingDissection | null {
    try {
        const raw = JSON.parse(typeof candidateBytes === 'string' ? candidateBytes : new TextDecoder('utf-8', { fatal: true }).decode(candidateBytes)) as { dissection?: unknown };
        const parsed = DissectionSchema.safeParse(raw.dissection);
        return parsed.success ? parsed.data : null;
    } catch {
        return null;
    }
}

// ─── What a work mounts ─────────────────────────────────────────────────────────────────────────────────────────────

export interface MountedOccurrence {
    readonly key: string;
    /** The reading's content hash: what the verdict is keyed on. */
    readonly contentHash: string;
    readonly verdict: Extract<CatalogueVerdict, 'ACCEPT' | 'CORRECT'>;
    readonly unit: string;
    readonly move: string;
    readonly args: Readonly<Record<string, string>>;
    readonly start: number;
    readonly end: number;
    readonly quote: string;
    /** The reading's gloss, the owner's rewritten one, or null when a correction dropped it. */
    readonly gloss: string | null;
    readonly opens: number;
    readonly closes: number;
}

export type MountProblemCode = 'REVIEW_HASH_MISMATCH' | 'REVIEW_UNKNOWN_OCCURRENCE' | 'CORRECTION_INVALID';

export interface WorkMount {
    readonly work: CatalogueReviewWork;
    readonly mounted: readonly MountedOccurrence[];
    readonly covered: readonly string[];
    readonly uncovered: readonly string[];
    /** The dissection the engine reads: the mounted occurrences, covered units READ and every other unit CUT. */
    readonly dissection: WorkDissection;
    readonly problems: readonly { readonly code: MountProblemCode; readonly path: string }[];
}

/** What one work mounts from its reading, its review and its whole dissection. */
export function workMount(work: CatalogueReviewWork, candidate: ReviewCandidate, reading: ReadingDissection, review: ParsedReviewFile): WorkMount {
    const problems: { code: MountProblemCode; path: string }[] = [];
    const byKey = new Map(candidate.occurrences.map((o) => [o.key, o] as const));
    const entities = new Map<string, ReviewEntity>(candidate.entities.map((e) => [e.key, e] as const));
    const verdicts = new Map<string, ParsedReviewFile['verdicts'][number]>();
    review.verdicts.forEach((v, i) => {
        const o = byKey.get(v.occurrence);
        if (o === undefined) problems.push({ code: 'REVIEW_UNKNOWN_OCCURRENCE', path: `${work}.verdicts.${i}` });
        else if (o.contentHash !== v.contentHash) problems.push({ code: 'REVIEW_HASH_MISMATCH', path: `${work}.verdicts.${i}` });
        else verdicts.set(v.occurrence, v);
    });
    const at = new Map(reading.occurrences.map((o) => [o.key, o.at] as const));
    const mounted: MountedOccurrence[] = [];
    for (const o of candidate.occurrences) {
        const v = verdicts.get(o.key);
        if (v === undefined || v.verdict === 'REJECT') continue;
        let move: string = o.move;
        let args: Readonly<Record<string, string>> = o.args;
        let gloss: string | null = o.gloss;
        if (v.verdict === 'CORRECT' && v.correction !== undefined) {
            if (correctionProblem(v.correction.move, v.correction.args, entities) !== null) {
                problems.push({ code: 'CORRECTION_INVALID', path: `${work}.${o.key}` });
                continue;
            }
            move = v.correction.move;
            args = v.correction.args;
            gloss = v.correction.gloss;
        }
        mounted.push({ key: o.key, contentHash: o.contentHash, verdict: v.verdict, unit: o.unit, move, args, start: o.start, end: o.end, quote: o.quote, gloss, opens: o.opens, closes: o.closes });
    }
    const readInFull = new Set(reading.units.filter((u) => u.state === 'READ').map((u) => u.key));
    const unjudged = new Set(candidate.occurrences.filter((o) => !verdicts.has(o.key)).map((o) => o.unit));
    const units = catalogueWorkUnits(DISSECTED_WORK_OF[work]);
    const covered = units.filter((u) => readInFull.has(u) && !unjudged.has(u));
    const coveredSet = new Set(covered);
    const uncovered = units.filter((u) => !coveredSet.has(u));
    const dissection: WorkDissection = {
        work: { catalogue: DISSECTED_WORK_OF[work] },
        workUnits: units,
        units: units.map((u) => ({ key: u, state: coveredSet.has(u) ? 'READ' : 'CUT' })),
        entities: reading.entities.map((e) => ({ key: e.key, kind: e.kind })),
        occurrences: mounted.map((m) => ({ key: m.key, move: m.move, at: at.get(m.key) ?? { unit: m.unit, offset: m.opens }, args: m.args })),
        ties: [],
        frames: [],
        storyOrder: [],
    };
    return { work, mounted, covered, uncovered, dissection, problems };
}

// ─── The evidence ───────────────────────────────────────────────────────────────────────────────────────────────────

export interface PatternWitness {
    /** Role key → entity key. */
    readonly roles: Readonly<Record<string, string>>;
    /** Step key → occurrence key. */
    readonly steps: Readonly<Record<string, string>>;
}

/**
 * How an absence reads in a work (D112: coverage is per unit). NOT_FOUND over a work whose every unit is covered;
 * NOT_FOUND_IN_REVIEWED when some units are not covered and the pattern is not found over the covered ones alone (true
 * of the reviewed part, and worded so: never "absent"); UNKNOWN when nothing is covered, or the evaluation was cut for
 * any other reason; EMPTY_POPULATION when there was nothing to look among.
 */
export type PatternAbsence = 'NOT_FOUND' | 'NOT_FOUND_IN_REVIEWED' | 'UNKNOWN' | 'EMPTY_POPULATION';
export const PATTERN_ABSENCES = ['NOT_FOUND', 'NOT_FOUND_IN_REVIEWED', 'UNKNOWN', 'EMPTY_POPULATION'] as const satisfies readonly PatternAbsence[];

export interface PatternWorkEvidence {
    readonly work: CatalogueReviewWork;
    readonly witnesses: readonly PatternWitness[];
    /** How an absence reads in this work, when there is no witness; null when there is one. */
    readonly absent: PatternAbsence | null;
    /** More true tuples than `WITNESSES_PER_WORK_MAX`, or the evaluation was cut: the witnesses are a lower bound. */
    readonly cut: boolean;
}

export interface PatternEvidence {
    readonly name: string;
    readonly works: readonly PatternWorkEvidence[];
}

export type EvidenceResult = { readonly ok: true; readonly evidence: readonly PatternEvidence[]; readonly shared: readonly string[] } | { readonly ok: false; readonly problems: readonly string[] };

/**
 * The dissection of a work's COVERED units alone (D112): the same entities, every covered unit READ, and only the
 * mounted occurrences inside them. It is keyed as an author's own work, since a catalogue work's units must be all of
 * its units; its keys are the catalogue's, unchanged.
 */
export function reviewedPartDissection(m: WorkMount): WorkDissection {
    const covered = new Set(m.covered);
    return {
        work: { own: true },
        workUnits: [...m.covered],
        units: m.covered.map((u) => ({ key: u, state: 'READ' as const })),
        entities: m.dissection.entities,
        occurrences: m.dissection.occurrences.filter((o) => covered.has(o.at.unit)),
        ties: [],
        frames: [],
        storyOrder: [],
    };
}

/** A head with no witness that reads UNKNOWN only because units were not covered: nothing truncated, every reason UNCOVERED_UNIT. */
function unknownOnlyForCoverage(head: Evaluation['heads'][number]): boolean {
    return head.truncation === null && head.tuples.length === 0 && head.population !== 'EMPTY' && head.absent.value === 'UNKNOWN' && head.absent.reasons.length > 0 && head.absent.reasons.every((r) => r.code === 'UNCOVERED_UNIT');
}

function workEvidence(work: CatalogueReviewWork, defs: readonly PatternDef[], evaluation: Evaluation, reviewedPart: () => Evaluation | null): PatternWorkEvidence[] {
    return defs.map((def) => {
        const head = evaluation.heads.find((h) => h.name === def.name);
        if (head === undefined) return { work, witnesses: [], absent: 'UNKNOWN' as const, cut: true };
        const witnesses: PatternWitness[] = head.tuples.slice(0, WITNESSES_PER_WORK_MAX).map((t) => {
            const bound = new Map(t.witness.binding);
            const roles: Record<string, string> = {};
            for (const r of def.roles) roles[r] = bound.get(roleVar(r)) ?? '';
            const steps: Record<string, string> = {};
            for (const s of def.steps) steps[s.key] = bound.get(stepVar(s.key)) ?? '';
            return { roles, steps };
        });
        const cut = head.truncation !== null || head.tuples.length > WITNESSES_PER_WORK_MAX;
        let absent: PatternAbsence | null = null;
        if (witnesses.length === 0) {
            if (head.population === 'EMPTY') absent = 'EMPTY_POPULATION';
            else if (head.absent.value === 'NOT_FOUND' && !cut) absent = 'NOT_FOUND';
            else {
                absent = 'UNKNOWN';
                if (unknownOnlyForCoverage(head)) {
                    const scoped = reviewedPart()?.heads.find((h) => h.name === def.name);
                    if (scoped !== undefined && scoped.truncation === null && scoped.tuples.length === 0 && scoped.population !== 'EMPTY' && scoped.absent.value === 'NOT_FOUND') absent = 'NOT_FOUND_IN_REVIEWED';
                }
            }
        }
        return { work, witnesses, absent, cut };
    });
}

/** Every pattern's evidence over every work's mounted dissection, and the shared patterns. Deterministic. */
export function catalogueEvidence(defs: readonly PatternDef[], mounts: readonly WorkMount[]): EvidenceResult {
    const program = patternProgram(defs, 'MATCH');
    if (!program.ok) return { ok: false, problems: program.problems.map((p) => `${p.code} ${p.path}`) };
    const compiled = compile(program.program);
    if (!compiled.ok) return { ok: false, problems: compiled.refusals.map((r) => `COMPILE ${r.code}`) };
    const perWork: PatternWorkEvidence[][] = [];
    for (const m of mounts) {
        const input = workInput(m.dissection);
        if (!input.ok) return { ok: false, problems: input.problems.map((p) => `${m.work}: ${p.code} ${p.path}`) };
        // The reviewed part is evaluated at most once a work, and only when some pattern needs it (D112).
        let scoped: Evaluation | null | undefined;
        const reviewedPart = (): Evaluation | null => {
            if (scoped !== undefined) return scoped;
            scoped = null;
            if (m.covered.length === 0 || m.uncovered.length === 0) return scoped;
            const part = workInput(reviewedPartDissection(m));
            if (part.ok) scoped = evaluate(compiled.program, part.input, { mode: 'JOB' });
            return scoped;
        };
        perWork.push(workEvidence(m.work, defs, evaluate(compiled.program, input.input, { mode: 'JOB' }), reviewedPart));
    }
    const evidence: PatternEvidence[] = defs.map((d, i) => ({ name: d.name, works: perWork.map((w) => w[i]) }));
    const shared = mounts.length < 2 ? [] : evidence.filter((e) => e.works.every((w) => w.witnesses.length > 0)).map((e) => e.name);
    return { ok: true, evidence, shared };
}

/** The patterns with no witness in any work (EMPTY_EVIDENCE). */
export function emptyEvidence(evidence: readonly PatternEvidence[]): string[] {
    return evidence.filter((e) => e.works.every((w) => w.witnesses.length === 0)).map((e) => e.name);
}

// ─── The record file ────────────────────────────────────────────────────────────────────────────────────────────────

const Witness = z.object({ roles: z.record(z.string().max(40), Key), steps: z.record(z.string().max(40), Key) }).strict();
const WorkName = z.enum(['commedia', 'odyssey']);

const CatalogueRecordSchema = z
    .object({
        $comment: z.string().max(2_000).optional(),
        format: z.literal(CATALOGUE_RECORD_FORMAT),
        tensorLogicVersion: z.number().int(),
        files: z.array(z.object({ path: z.string().max(200), sha256: Hash }).strict()).max(20),
        works: z
            .array(
                z
                    .object({
                        work: WorkName,
                        reading: z
                            .object({
                                promptId: z.string().max(200),
                                promptVersion: z.string().max(200),
                                promptContentHash: z.string().max(200),
                                record: z.object({ format: z.string().max(200), hash: Hash }).strict(),
                                generatorId: z.string().max(200),
                            })
                            .strict(),
                        mounted: z.array(z.object({ occurrence: Key, contentHash: Hash }).strict()).max(20_000),
                        covered: z.array(Key).max(1_000),
                        uncovered: z.array(Key).max(1_000),
                    })
                    .strict(),
            )
            .min(1)
            .max(2),
        patterns: z
            .array(
                z
                    .object({
                        name: z.string().max(48),
                        works: z.array(z.object({ work: WorkName, witnesses: z.array(Witness).max(WITNESSES_PER_WORK_MAX), absent: z.enum(PATTERN_ABSENCES).nullable(), cut: z.boolean() }).strict()).max(2),
                    })
                    .strict(),
            )
            .max(60),
        shared: z.array(z.string().max(48)).max(60),
    })
    .strict();

export type CatalogueRecord = z.infer<typeof CatalogueRecordSchema>;
export type RecordReading = CatalogueRecord['works'][number]['reading'];

/** The record file's bytes, parsed; null when it is not one. */
export function parseCatalogueRecord(bytes: Uint8Array | string): CatalogueRecord | null {
    try {
        const raw: unknown = JSON.parse(typeof bytes === 'string' ? bytes : new TextDecoder('utf-8', { fatal: true }).decode(bytes));
        const parsed = CatalogueRecordSchema.safeParse(raw);
        return parsed.success ? parsed.data : null;
    } catch {
        return null;
    }
}

export interface RecordWorkInput {
    readonly mount: WorkMount;
    readonly reading: RecordReading;
}

/** The record the build writes, from the files' hashes, each work's mount and reading pin, and the evidence. */
export function catalogueRecordOf(files: readonly { readonly path: string; readonly sha256: string }[], works: readonly RecordWorkInput[], evidence: readonly PatternEvidence[], shared: readonly string[]): CatalogueRecord {
    return {
        $comment:
            'Generated by scripts/patterns/build-catalogue-record.ts (Phase 8.2): every file the catalogue mounts from and its SHA-256, each work\'s reading and what its review mounts, the coverage, each pattern\'s evidence over each work and the shared patterns. Never edit it by hand; build it again. The mount gate (src/lib/patterns/catalogue/mount.ts) recomputes all of it.',
        format: CATALOGUE_RECORD_FORMAT,
        tensorLogicVersion: TENSOR_LOGIC_VERSION,
        files: [...files].sort((a, b) => (a.path < b.path ? -1 : a.path > b.path ? 1 : 0)).map((f) => ({ path: f.path, sha256: f.sha256 })),
        works: works.map((w) => ({
            work: w.mount.work,
            reading: w.reading,
            mounted: w.mount.mounted.map((m) => ({ occurrence: m.key, contentHash: m.contentHash })),
            covered: [...w.mount.covered],
            uncovered: [...w.mount.uncovered],
        })),
        patterns: evidence.map((e) => ({ name: e.name, works: e.works.map((w) => ({ work: w.work, witnesses: w.witnesses.map((x) => ({ roles: x.roles, steps: x.steps })), absent: w.absent, cut: w.cut })) })),
        shared: [...shared],
    };
}

/** The record's bytes as the build writes them: canonical JSON, two-space indented, one newline at the end. */
export function serialiseCatalogueRecord(record: CatalogueRecord): string {
    return `${JSON.stringify(JSON.parse(canonicalJson(record)), null, 2)}\n`;
}

/**
 * THE CATALOGUE'S MOUNT GATE (Phase 8.2; D11, D54, D61, D62, D64, hazard 12). The built-in catalogue is committed,
 * reviewed, hash-pinned data read from `<cwd>` (the image copies the catalogue directory as it copies the packs); it
 * is never computed for a request. This gate decides, once a process, whether it MOUNTS, and answers one of three:
 *
 *   NOT_PRESENT   no `catalogue-record.json` is committed: there is no catalogue yet. Its own state, never a failure
 *                 and never a crash: the patterns page says no catalogue is mounted yet (rule 6).
 *   REFUSED       a record is committed and something below does not hold: every failure is named (`MountFailure`,
 *                 a code and where), the catalogue does not mount, a route that asks answers 503
 *                 CATALOGUE_NOT_MOUNTABLE and a production boot writes `[startup] WARN` with the counts.
 *   MOUNTED       every check holds; the page reads what the record says, never the engine.
 *
 * THE CHECKS, every one asked (none stops the others, so every failure is named at once):
 *   - the record parses, and was made under this engine (`TENSOR_LOGIC_VERSION`);
 *   - it pins exactly the files its works need (`recordFilePaths`), and every file's SHA-256 equals the record's
 *     (FILE_CHANGED, FILE_MISSING), the unit texts through `texts.json`, whose own hash is pinned and which pins each;
 *   - each work's reading parses as part 1's review reads it (`parseCatalogueCandidate`: a real model's Evals run, of
 *     this work, its occurrences its own dissection's), and every occurrence's quote stands at its offsets in the
 *     committed text (QUOTE_MOVED): the parse asks the exact slice, and the verse fold (`spanHolds`: a line break and
 *     its indent one space, the transcription's italic single quotes ignored) is asked again of every mounted quote;
 *   - the dissection record the run named is committed beside the reading (`dissection-record.json`), and is the one:
 *     its pin (its format and the SHA-256 of its canonical JSON, as the reading gate pins it) equals the reading's and
 *     the record's, and so do the prompt's version and content hash (RECORD_PIN_MISMATCH). It is judged FROM THE PIN,
 *     never from the live prompt's gate, so a later prompt edit cannot unmount the catalogue; and in production it must
 *     be a real model's Evals run (STRUCTURAL_RECORD, D11);
 *   - the review is the owner's, of this very reading (`parseReviewFile`), and every occurrence the record mounts
 *     carries a verdict, ACCEPT or CORRECT, whose content hash is its own (UNREVIEWED_OCCURRENCE,
 *     REVIEW_HASH_MISMATCH); what the review mounts now equals what the record says it mounts (MOUNTED_CHANGED);
 *   - the alias and figure tables are reviewed by the owner over exactly their committed content (UNREVIEWED_TABLE,
 *     D62). The roadmap's "named-relation" table, `tie-relation-type` (each tie's bible relation type), is left out by
 *     the owner's decision (D112): no tie is mounted (`STRUCTURE_MOUNTED` is false), so nothing reads it yet, and it
 *     rejoins this list in the subphase that mounts ties;
 *   - the framework-name scan passes over the patterns' labels and definitions (`parseCataloguePatterns`), every
 *     mounted gloss, and the two tables' text (FRAMEWORK_NAME). The work texts are excluded, with the reason:
 *     third-party public-domain wording is not product wording, and those texts are guard-scanned as model input when
 *     they are read;
 *   - every pattern's evidence, recomputed through the engine over the mounted dissections, equals the record, and so
 *     do each work's coverage and the shared patterns (EVIDENCE_CHANGED, COVERAGE_CHANGED, SHARED_CHANGED);
 *   - every pattern has a witness in at least one work (EMPTY_EVIDENCE names each that has none).
 *
 * The answer is kept per process (`processSharedMap`), keyed by the catalogue's directory, the record mode and the
 * record's own SHA-256: the boot asks it, and the page reads the boot's answer.
 *
 * Server-only: it reads the file system.
 */
import { createHash } from 'node:crypto';
import path from 'node:path';
import { z } from 'zod';
import { canonicalJsonStringify } from '@/lib/audit/canonical-hash';
import type { PackRecordMode } from '@/lib/interview/pack-records-config';
import { LAUNCH_RECORD_OWNER } from '@/lib/launch/owner';
import { processSharedMap } from '@/lib/process-shared-cache';
import { TENSOR_LOGIC_VERSION } from '@/lib/tensor-logic';
import { labelRefusalsIn, tagSet } from '../label-refusals';
import { spanHolds } from '../quote-span';
import { TABLES, tableReview, type BuiltTableName, type ReviewedTables } from '../relations';
import { catalogueCandidateRefusal, EVALS_RUN_GENERATOR_ID } from '../dissect/assemble';
import { catalogueRoot, readBoundedFile, unitTextReader } from './candidate-file';
import { parseCataloguePatterns, type CataloguePattern } from './patterns-file';
import {
    CATALOGUE_PATTERNS_FILE,
    CATALOGUE_RECORD_FILE,
    CATALOGUE_TEXTS_FILE,
    catalogueEvidence,
    emptyEvidence,
    parseCatalogueRecord,
    parseReviewFile,
    readingDissectionOf,
    recordFilePaths,
    workFilePath,
    workMount,
    type CatalogueRecord,
    type MountedOccurrence,
    type PatternEvidence,
    type RecordReading,
    type WorkMount,
} from './record';
import { CANDIDATE_FILE_MAX_BYTES, CATALOGUE_REVIEW_WORKS, parseCatalogueCandidate, type CatalogueReviewWork, type ReviewCandidate } from './review';

/** The tables the catalogue reads names and relations through (D62): they must be reviewed for it to mount. */
export const MOUNT_TABLES: readonly BuiltTableName[] = ['aliases', 'figures'];

export const MOUNT_FAILURE_CODES = [
    'RECORD_UNREADABLE',
    'ENGINE_VERSION_CHANGED',
    'RECORD_FILES_INCOMPLETE',
    'FILE_MISSING',
    'FILE_CHANGED',
    'READING_REFUSED',
    'QUOTE_MOVED',
    'DISSECTION_RECORD_UNREADABLE',
    'RECORD_PIN_MISMATCH',
    'STRUCTURAL_RECORD',
    'REVIEW_REFUSED',
    'UNREVIEWED_OCCURRENCE',
    'REVIEW_HASH_MISMATCH',
    'REVIEW_UNKNOWN_OCCURRENCE',
    'CORRECTION_INVALID',
    'MOUNTED_CHANGED',
    'UNREVIEWED_TABLE',
    'PATTERNS_REFUSED',
    'FRAMEWORK_NAME',
    'EVIDENCE_UNCOMPUTABLE',
    'EVIDENCE_CHANGED',
    'COVERAGE_CHANGED',
    'SHARED_CHANGED',
    'EMPTY_EVIDENCE',
] as const;
export type MountFailureCode = (typeof MOUNT_FAILURE_CODES)[number];

export interface MountFailure {
    readonly code: MountFailureCode;
    /** Where: a file, a work, a table, a pattern's name or a path in a file. Never a word of the texts. */
    readonly where: string;
}

/** One mounted work, as the page reads it. */
export interface MountedWork {
    readonly work: CatalogueReviewWork;
    readonly units: number;
    readonly covered: readonly string[];
    readonly uncovered: readonly string[];
    /** The mounted occurrences by key, with the unit text the page cuts each passage from. */
    readonly occurrences: ReadonlyMap<string, MountedOccurrence>;
    readonly textOf: (unit: string) => string | null;
}

export interface MountedCatalogue {
    readonly record: CatalogueRecord;
    readonly patterns: readonly CataloguePattern[];
    readonly works: readonly MountedWork[];
    readonly evidence: readonly PatternEvidence[];
    readonly shared: readonly string[];
}

export type CatalogueMount = { readonly state: 'NOT_PRESENT' } | { readonly state: 'REFUSED'; readonly failures: readonly MountFailure[] } | { readonly state: 'MOUNTED'; readonly catalogue: MountedCatalogue };

export interface CatalogueMountOptions {
    /** The catalogue's directory (a test's fixture); the committed one under `<cwd>` by default. */
    readonly root?: string;
    /** Which evaluation records count (`packRecordModeOf`): production's `model` refuses a structural one. */
    readonly mode: PackRecordMode;
    /** The reviewed tables (a test's reviewed copies); the committed ones by default. */
    readonly tables?: ReviewedTables;
    /** The owner a review must be signed by (D45); the constant by default. */
    readonly owner?: string | null;
    /** Skip the process's cache (a test that changes files in place). */
    readonly fresh?: boolean;
}

const sha256Hex = (bytes: Uint8Array): string => createHash('sha256').update(bytes).digest('hex');
const sha256Tag = (bytes: Uint8Array): string => `sha256:${sha256Hex(bytes)}`;

/** A file's bound when the gate reads it: the reading's (the largest), and a small one for the rest. */
const SMALL_FILE_MAX_BYTES = 4 * 1024 * 1024;

function boundFor(rel: string): number {
    return rel.endsWith('candidate.json') ? CANDIDATE_FILE_MAX_BYTES : SMALL_FILE_MAX_BYTES;
}

/** The dissection record's shape, as far as its pin is judged: its format, the prompt it pins and who made it. */
const DissectionRecordSchema = z.object({
    format: z.string().max(200),
    promptVersion: z.string().max(200),
    promptHash: z.string().max(200),
    generator: z.object({ kind: z.enum(['model', 'structural']), id: z.string().max(200) }),
});

/** A record's pin as the reading gate makes it (`patternDissectRecordPin`): its format and the SHA-256 of its canonical JSON. */
export function dissectionRecordPin(record: unknown, format: string): { format: string; hash: string } {
    return { format, hash: `sha256:${createHash('sha256').update(canonicalJsonStringify(record)).digest('hex')}` };
}

const NO_TAGS = tagSet([]);
const TABLE_SCAN_FAMILIES = new Set(['FRAMEWORK_NAME', 'STAGE_NAME', 'TRANSLATOR_TERM']);

/** Every string a table's rows hold. */
function stringsOf(value: unknown, out: string[] = []): string[] {
    if (typeof value === 'string') out.push(value);
    else if (Array.isArray(value)) for (const v of value) stringsOf(v, out);
    else if (value !== null && typeof value === 'object') for (const v of Object.values(value)) stringsOf(v, out);
    return out;
}

interface WorkRead {
    readonly work: CatalogueReviewWork;
    readonly candidate: ReviewCandidate;
    readonly mount: WorkMount;
    readonly reading: RecordReading;
    readonly textOf: (unit: string) => string | null;
}

/** The gate itself, uncached. */
export function judgeCatalogue(options: CatalogueMountOptions): CatalogueMount {
    const root = options.root ?? catalogueRoot();
    const tables = options.tables ?? TABLES;
    const owner = options.owner === undefined ? LAUNCH_RECORD_OWNER : options.owner;
    const failures: MountFailure[] = [];
    const fail = (code: MountFailureCode, where: string) => failures.push({ code, where });

    const recordBytes = readBoundedFile(path.join(root, CATALOGUE_RECORD_FILE), SMALL_FILE_MAX_BYTES);
    if (recordBytes === 'MISSING') return { state: 'NOT_PRESENT' };
    const record = recordBytes === 'TOO_LARGE' ? null : parseCatalogueRecord(recordBytes);
    if (record === null) return { state: 'REFUSED', failures: [{ code: 'RECORD_UNREADABLE', where: CATALOGUE_RECORD_FILE }] };
    if (record.tensorLogicVersion !== TENSOR_LOGIC_VERSION) fail('ENGINE_VERSION_CHANGED', CATALOGUE_RECORD_FILE);

    // The files.
    const works = record.works.map((w) => w.work).filter((w, i, all) => all.indexOf(w) === i);
    const expected = recordFilePaths(works);
    const pinned = record.files.map((f) => f.path);
    if (pinned.length !== expected.length || pinned.some((p, i) => p !== expected[i])) fail('RECORD_FILES_INCOMPLETE', CATALOGUE_RECORD_FILE);
    const bytesOf = new Map<string, Buffer>();
    for (const f of record.files) {
        if (!expected.includes(f.path)) continue;
        const bytes = readBoundedFile(path.join(root, f.path), boundFor(f.path));
        if (typeof bytes === 'string') {
            fail('FILE_MISSING', f.path);
            continue;
        }
        bytesOf.set(f.path, bytes);
        if (sha256Tag(bytes) !== f.sha256) fail('FILE_CHANGED', f.path);
    }

    // The tables (D62).
    for (const name of MOUNT_TABLES) if (!tableReview(name, tables).reviewed) fail('UNREVIEWED_TABLE', name);
    for (const name of MOUNT_TABLES) {
        for (const text of stringsOf(tables[name].rows)) {
            if (text.length > 2_000) continue;
            if (labelRefusalsIn(text, 'gloss', { shownTags: NO_TAGS }).some((r) => TABLE_SCAN_FAMILIES.has(r.family))) {
                fail('FRAMEWORK_NAME', `table:${name}`);
                break;
            }
        }
    }

    // The patterns.
    const patternsBytes = bytesOf.get(CATALOGUE_PATTERNS_FILE);
    const patterns = patternsBytes === undefined ? null : parseCataloguePatterns(patternsBytes);
    if (patterns !== null && !patterns.ok) {
        for (const p of patterns.problems) fail(p.code === 'LABEL_REFUSED' ? 'FRAMEWORK_NAME' : 'PATTERNS_REFUSED', `${CATALOGUE_PATTERNS_FILE}:${p.path}`);
    }

    // Each work.
    const read: WorkRead[] = [];
    const textsHeld = bytesOf.has(CATALOGUE_TEXTS_FILE);
    for (const entry of record.works) {
        const w = entry.work;
        if (!textsHeld) continue;
        if (!(CATALOGUE_REVIEW_WORKS as readonly string[]).includes(w)) continue;
        const candidateBytes = bytesOf.get(workFilePath(w, 'candidate.json'));
        const reviewBytes = bytesOf.get(workFilePath(w, 'review.json'));
        const dissectionRecordBytes = bytesOf.get(workFilePath(w, 'dissection-record.json'));
        if (candidateBytes === undefined || reviewBytes === undefined || dissectionRecordBytes === undefined) continue;
        let textOf: (unit: string) => string | null;
        try {
            textOf = unitTextReader(w, root);
        } catch {
            fail('FILE_CHANGED', CATALOGUE_TEXTS_FILE);
            continue;
        }
        const parsed = parseCatalogueCandidate(w, candidateBytes, textOf);
        if (!parsed.ok) {
            fail(parsed.reason === 'QUOTE_NOT_IN_TEXT' ? 'QUOTE_MOVED' : 'READING_REFUSED', `${w}:${parsed.reason}`);
            continue;
        }
        const candidate = parsed.candidate;
        const reading = readingDissectionOf(candidateBytes);
        const pins = readingPins(candidateBytes);
        if (reading === null || pins === null) {
            fail('READING_REFUSED', `${w}:SHAPE`);
            continue;
        }

        // The dissection record the run named, judged from its pin (D11, D54).
        let recordRaw: unknown = null;
        try {
            recordRaw = JSON.parse(dissectionRecordBytes.toString('utf8'));
        } catch {
            recordRaw = null;
        }
        const dr = DissectionRecordSchema.safeParse(recordRaw);
        if (!dr.success) fail('DISSECTION_RECORD_UNREADABLE', workFilePath(w, 'dissection-record.json'));
        else {
            const pin = dissectionRecordPin(recordRaw, dr.data.format);
            const named = pins.record;
            const pinsAgree =
                pin.format === named.format &&
                pin.hash === named.hash &&
                pin.hash === entry.reading.record.hash &&
                named.format === entry.reading.record.format &&
                dr.data.promptVersion === pins.prompt.version &&
                dr.data.promptHash === pins.prompt.contentHash &&
                entry.reading.promptVersion === pins.prompt.version &&
                entry.reading.promptContentHash === pins.prompt.contentHash &&
                entry.reading.promptId === pins.prompt.id &&
                entry.reading.generatorId === pins.generator.id;
            if (!pinsAgree) fail('RECORD_PIN_MISMATCH', w);
            if (options.mode === 'model' && (dr.data.generator.kind !== 'model' || !EVALS_RUN_GENERATOR_ID.test(dr.data.generator.id) || catalogueCandidateRefusal(pins.generator) !== null)) fail('STRUCTURAL_RECORD', w);
        }

        // The review, and what it mounts.
        const review = parseReviewFile(reviewBytes, w, candidate.sha256, owner);
        if (!review.ok) {
            fail('REVIEW_REFUSED', `${w}:${review.reason}`);
            continue;
        }
        const mount = workMount(w, candidate, reading, review.review);
        for (const p of mount.problems) fail(p.code, p.path);
        const mountedNow = new Map(mount.mounted.map((m) => [m.key, m] as const));
        const verdictOf = new Map(review.review.verdicts.map((v) => [v.occurrence, v] as const));
        for (const m of entry.mounted) {
            const v = verdictOf.get(m.occurrence);
            if (v === undefined || v.verdict === 'REJECT') fail('UNREVIEWED_OCCURRENCE', `${w}:${m.occurrence}`);
            else if (v.contentHash !== m.contentHash) fail('REVIEW_HASH_MISMATCH', `${w}:${m.occurrence}`);
        }
        const recorded = entry.mounted.map((m) => `${m.occurrence}\u0000${m.contentHash}`).join('\n');
        const now = mount.mounted.map((m) => `${m.key}\u0000${m.contentHash}`).join('\n');
        if (recorded !== now) fail('MOUNTED_CHANGED', w);
        for (const m of mountedNow.values()) {
            const text = textOf(m.unit);
            if (text === null || !spanHolds(text, m.start, m.end, m.quote)) fail('QUOTE_MOVED', `${w}:${m.key}`);
            if (m.gloss !== null && labelRefusalsIn(m.gloss.slice(0, 2_000), 'gloss', { shownTags: NO_TAGS, heldBySource: m.quote }).length > 0) fail('FRAMEWORK_NAME', `${w}:${m.key}:gloss`);
        }
        if (entry.covered.join('\n') !== mount.covered.join('\n') || entry.uncovered.join('\n') !== mount.uncovered.join('\n')) fail('COVERAGE_CHANGED', w);
        read.push({ work: w, candidate, mount, reading: entry.reading, textOf });
    }

    // The evidence, recomputed.
    let evidence: readonly PatternEvidence[] = [];
    let shared: readonly string[] = [];
    if (patterns !== null && patterns.ok && read.length === record.works.length) {
        const result = catalogueEvidence(
            patterns.defs,
            read.map((r) => r.mount),
        );
        if (!result.ok) fail('EVIDENCE_UNCOMPUTABLE', CATALOGUE_PATTERNS_FILE);
        else {
            evidence = result.evidence;
            shared = result.shared;
            const recorded = new Map(record.patterns.map((p) => [p.name, p] as const));
            if (record.patterns.length !== evidence.length || record.patterns.some((p, i) => p.name !== evidence[i].name)) fail('EVIDENCE_CHANGED', CATALOGUE_RECORD_FILE);
            for (const e of evidence) {
                const r = recorded.get(e.name);
                if (r === undefined || canonicalJsonStringify(r.works) !== canonicalJsonStringify(e.works.map((w) => ({ work: w.work, witnesses: w.witnesses, absent: w.absent, cut: w.cut })))) fail('EVIDENCE_CHANGED', e.name);
            }
            if (record.shared.join('\n') !== shared.join('\n')) fail('SHARED_CHANGED', CATALOGUE_RECORD_FILE);
            for (const name of emptyEvidence(evidence)) fail('EMPTY_EVIDENCE', name);
        }
    }

    if (failures.length > 0 || patterns === null || !patterns.ok) {
        return { state: 'REFUSED', failures: failures.length > 0 ? failures : [{ code: 'PATTERNS_REFUSED', where: CATALOGUE_PATTERNS_FILE }] };
    }
    return {
        state: 'MOUNTED',
        catalogue: {
            record,
            patterns: patterns.file.patterns,
            works: read.map((r) => ({
                work: r.work,
                units: r.candidate.units.length,
                covered: r.mount.covered,
                uncovered: r.mount.uncovered,
                occurrences: new Map(r.mount.mounted.map((m) => [m.key, m] as const)),
                textOf: r.textOf,
            })),
            evidence,
            shared,
        },
    };
}

const ReadingPinsSchema = z.object({
    prompt: z.object({ id: z.string().max(200), version: z.string().max(200), contentHash: z.string().max(200) }),
    record: z.object({ format: z.string().max(200), hash: z.string().max(200) }),
    generator: z.object({ kind: z.enum(['model', 'structural']), id: z.string().max(200) }),
});

/** The reading's own pins: the prompt it was read with, the record it was made under, who made it. */
export function readingPins(candidateBytes: Uint8Array): z.infer<typeof ReadingPinsSchema> | null {
    try {
        const parsed = ReadingPinsSchema.safeParse(JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(candidateBytes)));
        return parsed.success ? parsed.data : null;
    } catch {
        return null;
    }
}

const mounts = processSharedMap<CatalogueMount>('pattern-catalogue-mount');

/** The gate's answer, once a process per catalogue directory, record mode and record content. */
export function catalogueMount(options: CatalogueMountOptions): CatalogueMount {
    const root = options.root ?? catalogueRoot();
    if (options.fresh === true || options.tables !== undefined || options.owner !== undefined) return judgeCatalogue(options);
    const bytes = readBoundedFile(path.join(root, CATALOGUE_RECORD_FILE), SMALL_FILE_MAX_BYTES);
    const key = `${root}\u0000${options.mode}\u0000${typeof bytes === 'string' ? bytes : sha256Hex(bytes)}`;
    const hit = mounts.get(key);
    if (hit !== undefined) return hit;
    const answer = judgeCatalogue(options);
    if (mounts.size >= 8) mounts.delete(mounts.keys().next().value as string);
    mounts.set(key, answer);
    return answer;
}

/** The start-up line about the catalogue, or null: counts and codes, never a word of the texts. */
export function catalogueMountReport(mount: CatalogueMount): string | null {
    if (mount.state === 'MOUNTED') return null;
    if (mount.state === 'NOT_PRESENT') return 'no story-pattern catalogue is committed yet (catalogue-record.json): the patterns page says none is mounted.';
    const byCode = new Map<string, number>();
    for (const f of mount.failures) byCode.set(f.code, (byCode.get(f.code) ?? 0) + 1);
    const reasons = [...byCode].map(([c, n]) => `${c} ×${n}`).join(', ');
    return `the story-pattern catalogue cannot mount (${mount.failures.length} failures: ${reasons}): the patterns page answers 503 CATALOGUE_NOT_MOUNTABLE.`;
}

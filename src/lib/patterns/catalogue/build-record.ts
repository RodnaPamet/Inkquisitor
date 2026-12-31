/**
 * THE CATALOGUE RECORD'S BUILD (Phase 8.2; D54, D62, D64): reads the committed catalogue (`patterns.json`, `texts.json`
 * and each work's reading, review and dissection record) and answers the `catalogue-record.json` to commit, or every
 * reason it cannot be built. No network, no model, no clock: the same files give the same bytes.
 *
 * It computes what the mount gate recomputes (`./record.ts`): what each review mounts, each work's coverage, each
 * pattern's T = 0 witnesses over each work by stable keys, the shared patterns, every file's SHA-256 and
 * `TENSOR_LOGIC_VERSION`. It refuses, by name, a reading or review that does not parse, a review that is not the
 * owner's or is of another reading, a correction that breaks its move's slots, patterns that break the catalogue's
 * rules (`parseCataloguePatterns`: positive atoms only, every order tagged TELLING or STORY, our own words), and any
 * pattern with no witness in any work (EMPTY_EVIDENCE). A work with no reading committed is left out of the record; a
 * catalogue with no reading at all is not built.
 *
 * Server-only: it reads the file system. Run by `scripts/patterns/build-catalogue-record.ts`.
 */
import { createHash } from 'node:crypto';
import path from 'node:path';
import { LAUNCH_RECORD_OWNER } from '@/lib/launch/owner';
import { catalogueRoot, readBoundedFile, unitTextReader } from './candidate-file';
import { dissectionRecordPin, readingPins } from './mount';
import { parseCataloguePatterns } from './patterns-file';
import {
    CATALOGUE_PATTERNS_FILE,
    CATALOGUE_TEXTS_FILE,
    catalogueEvidence,
    catalogueRecordOf,
    emptyEvidence,
    parseReviewFile,
    readingDissectionOf,
    recordFilePaths,
    serialiseCatalogueRecord,
    workFilePath,
    workMount,
    type CatalogueRecord,
    type RecordWorkInput,
} from './record';
import { CANDIDATE_FILE_MAX_BYTES, CATALOGUE_REVIEW_WORKS, parseCatalogueCandidate } from './review';

export type BuildRecordResult = { readonly ok: true; readonly record: CatalogueRecord; readonly bytes: string } | { readonly ok: false; readonly problems: readonly string[] };

const SMALL_FILE_MAX_BYTES = 4 * 1024 * 1024;

export interface BuildRecordOptions {
    /** Write a record with a witnessless pattern anyway: the tests' way to show the gate refuses one (EMPTY_EVIDENCE). Never the script's. */
    readonly allowEmptyEvidence?: boolean;
}

/** The record for the catalogue under `root`, or why it cannot be built. */
export function buildCatalogueRecord(root: string = catalogueRoot(), owner: string | null = LAUNCH_RECORD_OWNER, options: BuildRecordOptions = {}): BuildRecordResult {
    const problems: string[] = [];
    const read = (rel: string): Buffer | null => {
        const bytes = readBoundedFile(path.join(root, rel), rel.endsWith('candidate.json') ? CANDIDATE_FILE_MAX_BYTES : SMALL_FILE_MAX_BYTES);
        return typeof bytes === 'string' ? null : bytes;
    };

    const patternsBytes = read(CATALOGUE_PATTERNS_FILE);
    if (patternsBytes === null) return { ok: false, problems: [`${CATALOGUE_PATTERNS_FILE}: not committed`] };
    const patterns = parseCataloguePatterns(patternsBytes);
    if (!patterns.ok) return { ok: false, problems: patterns.problems.map((p) => `${CATALOGUE_PATTERNS_FILE}: ${p.code} ${p.path}`) };
    if (read(CATALOGUE_TEXTS_FILE) === null) return { ok: false, problems: [`${CATALOGUE_TEXTS_FILE}: not committed`] };

    const works: RecordWorkInput[] = [];
    for (const w of CATALOGUE_REVIEW_WORKS) {
        const candidateBytes = read(workFilePath(w, 'candidate.json'));
        if (candidateBytes === null) continue;
        const reviewBytes = read(workFilePath(w, 'review.json'));
        const recordBytes = read(workFilePath(w, 'dissection-record.json'));
        if (reviewBytes === null) problems.push(`${w}: review.json not committed`);
        if (recordBytes === null) problems.push(`${w}: dissection-record.json not committed`);
        if (reviewBytes === null || recordBytes === null) continue;
        const parsed = parseCatalogueCandidate(w, candidateBytes, unitTextReader(w, root));
        if (!parsed.ok) {
            problems.push(`${w}: the reading is refused (${parsed.reason})`);
            continue;
        }
        const reading = readingDissectionOf(candidateBytes);
        const pins = readingPins(candidateBytes);
        if (reading === null || pins === null) {
            problems.push(`${w}: the reading's dissection or pins do not parse`);
            continue;
        }
        let recordRaw: unknown;
        try {
            recordRaw = JSON.parse(recordBytes.toString('utf8'));
        } catch {
            problems.push(`${w}: dissection-record.json is not JSON`);
            continue;
        }
        const format = typeof (recordRaw as { format?: unknown })?.format === 'string' ? (recordRaw as { format: string }).format : '';
        const pin = dissectionRecordPin(recordRaw, format);
        if (pin.hash !== pins.record.hash || pin.format !== pins.record.format) problems.push(`${w}: dissection-record.json is not the record the reading names`);
        const review = parseReviewFile(reviewBytes, w, parsed.candidate.sha256, owner);
        if (!review.ok) {
            problems.push(`${w}: the review is refused (${review.reason})`);
            continue;
        }
        const mount = workMount(w, parsed.candidate, reading, review.review);
        for (const p of mount.problems) problems.push(`${w}: ${p.code} ${p.path}`);
        works.push({ mount, reading: { promptId: pins.prompt.id, promptVersion: pins.prompt.version, promptContentHash: pins.prompt.contentHash, record: { format: pins.record.format, hash: pins.record.hash }, generatorId: pins.generator.id } });
    }
    if (works.length === 0 && problems.length === 0) problems.push('no work has a reading committed');
    if (problems.length > 0) return { ok: false, problems };

    const evidence = catalogueEvidence(
        patterns.defs,
        works.map((w) => w.mount),
    );
    if (!evidence.ok) return { ok: false, problems: evidence.problems.map((p) => `evidence: ${p}`) };
    const empty = emptyEvidence(evidence.evidence);
    if (empty.length > 0 && options.allowEmptyEvidence !== true) return { ok: false, problems: empty.map((name) => `EMPTY_EVIDENCE ${name}: no witness in any work`) };

    const files = recordFilePaths(works.map((w) => w.mount.work)).map((rel) => {
        const bytes = read(rel);
        return { path: rel, sha256: `sha256:${createHash('sha256').update(bytes ?? Buffer.alloc(0)).digest('hex')}` };
    });
    const record = catalogueRecordOf(files, works, evidence.evidence, evidence.shared);
    return { ok: true, record, bytes: serialiseCatalogueRecord(record) };
}

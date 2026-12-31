/**
 * The committed catalogue files as the review reads them (Phase 8.2; D53, D111): a work's reading
 * (`works/<work>/candidate.json`, committed with its record once the Evals run has made it) and its unit texts
 * (`works/<work>/text/<unit>.txt`, each held to its SHA-256 in `texts.json`). Read from `<cwd>` at run time, as the
 * packs are, bounded, and parsed once per file content (a small cache keyed by the candidate's hash).
 *
 * Server-only: it reads the file system.
 */
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { CANDIDATE_FILE_MAX_BYTES, parseCatalogueCandidate, sha256Of, type CandidateParse, type CatalogueReviewWork } from './review';

/** The catalogue's directory, under the process's working directory (the image copies it there, beside the packs). */
export function catalogueRoot(cwd: string = process.cwd()): string {
    return path.join(cwd, 'src', 'lib', 'patterns', 'catalogue');
}

/** Where a work's committed reading is. */
export function candidatePath(work: CatalogueReviewWork, root: string = catalogueRoot()): string {
    return path.join(root, 'works', work, 'candidate.json');
}

/** A unit text's bound: a canto is a few kilobytes, the longest book of the Odyssey under 100 KB. */
const UNIT_TEXT_MAX_BYTES = 512 * 1024;

/**
 * A file read through ONE open handle: it is opened once, its kind and size are asked of that handle, and at most
 * `max + 1` bytes are read from it, so nothing can replace the file between the check and the read (CodeQL
 * js/file-system-race). Answers `MISSING` for a path that is not a regular file, `TOO_LARGE` past `max`.
 */
export function readBoundedFile(file: string, max: number): Buffer | 'MISSING' | 'TOO_LARGE' {
    let fd: number;
    try {
        fd = fs.openSync(file, 'r');
    } catch {
        return 'MISSING';
    }
    try {
        const stat = fs.fstatSync(fd);
        if (!stat.isFile()) return 'MISSING';
        if (stat.size > max) return 'TOO_LARGE';
        const buffer = Buffer.alloc(Math.min(stat.size, max) + 1);
        let length = 0;
        for (;;) {
            const read = fs.readSync(fd, buffer, length, buffer.length - length, null);
            if (read === 0) break;
            length += read;
            if (length > max) return 'TOO_LARGE';
            if (length === buffer.length) break;
        }
        return buffer.subarray(0, length);
    } finally {
        fs.closeSync(fd);
    }
}

interface TextsIndexEntry {
    readonly unit: string;
    readonly file: string;
    readonly sha256: string;
}

function textsIndex(root: string, work: CatalogueReviewWork): ReadonlyMap<string, TextsIndexEntry> {
    const raw = JSON.parse(fs.readFileSync(path.join(root, 'texts.json'), 'utf8')) as Record<string, unknown>;
    const entries = Array.isArray(raw[work]) ? (raw[work] as TextsIndexEntry[]) : [];
    return new Map(entries.map((e) => [e.unit, e] as const));
}

/**
 * The unit texts of one work, each read and held to its recorded SHA-256 on first use; a text that is missing, past its
 * bound or other than recorded answers null (and so every occurrence quoting it refuses the reading).
 */
export function unitTextReader(work: CatalogueReviewWork, root: string = catalogueRoot()): (unit: string) => string | null {
    const index = textsIndex(root, work);
    const cache = new Map<string, string | null>();
    return (unit) => {
        if (cache.has(unit)) return cache.get(unit) ?? null;
        const entry = index.get(unit);
        let text: string | null = null;
        if (entry !== undefined && /^works\/[a-z]+\/text\/[a-z]+\.\d{1,3}\.txt$/.test(entry.file)) {
            const file = path.join(root, entry.file);
            const bytes = readBoundedFile(file, UNIT_TEXT_MAX_BYTES);
            if (typeof bytes !== 'string' && createHash('sha256').update(bytes).digest('hex') === entry.sha256) text = bytes.toString('utf8');
        }
        cache.set(unit, text);
        return text;
    };
}

export type CandidateRead = { readonly present: false } | ({ readonly present: true } & CandidateParse);

const parsed = new Map<string, CandidateParse>();
const PARSED_CACHE_MAX = 4;

/** A work's committed reading, or `present: false` when none is committed; a file past the bound is TOO_LARGE, unread. */
export function readCatalogueCandidate(work: CatalogueReviewWork, file: string = candidatePath(work), root: string = catalogueRoot()): CandidateRead {
    const bytes = readBoundedFile(file, CANDIDATE_FILE_MAX_BYTES);
    if (bytes === 'MISSING') return { present: false };
    if (bytes === 'TOO_LARGE') return { present: true, ok: false, reason: 'TOO_LARGE' };
    const key = `${work}:${sha256Of(bytes)}`;
    const hit = parsed.get(key);
    if (hit !== undefined) return { present: true, ...hit };
    const result = parseCatalogueCandidate(work, bytes, unitTextReader(work, root));
    if (parsed.size >= PARSED_CACHE_MAX) parsed.delete(parsed.keys().next().value as string);
    parsed.set(key, result);
    return { present: true, ...result };
}

/** A unit's committed text (for the passage around a quote), or null. */
export function readUnitText(work: CatalogueReviewWork, unit: string, root: string = catalogueRoot()): string | null {
    return unitTextReader(work, root)(unit);
}

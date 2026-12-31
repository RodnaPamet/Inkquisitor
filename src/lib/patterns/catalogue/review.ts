/**
 * THE OWNER'S REVIEW OF A CATALOGUE READING (Phase 8.2; D54, D62, D111; rule 1). Pure: no database, no file, no model.
 * The owner reviews the occurrences a catalogue work's reading proposed (its CANDIDATE, `../dissect/assemble.ts`), each
 * accepted, corrected or rejected, and the verdicts are exported as `review.json` to commit beside the candidate. Only
 * a reviewed occurrence mounts (8.2's mount gate, a later pull request).
 *
 *   THE WORKS          `commedia` and `odyssey`, the catalogue's two directories, and the dissected work each names
 *   THE CANDIDATE      the fields the review reads, parsed strictly (`parseCatalogueCandidate`); a candidate that is not a
 *                      real model's Evals run (`catalogueCandidateRefusal`), of another work, or whose occurrences do not
 *                      match its own dissection is refused by name, never shown
 *   THE CONTENT HASH   a verdict is keyed on the occurrence's CONTENT (`occurrenceContentHash`: its code, its bindings,
 *                      its unit and offsets, its quote and its gloss), never on its key alone: a later reading that keeps
 *                      the key and changes the occurrence reads as unreviewed
 *   A CORRECTION       rebinds a slot or changes the code (`correctionProblem`: the move's slots, the required ones bound,
 *                      each to an entity of the reading whose kind the slot takes); its gloss is dropped, or rewritten by
 *                      the owner and judged again by the reading's own gloss rules (`judgeGlossOutsideACall`)
 *   THE EXPORT         `review.json` (`reviewFileOf`): the candidate's hash, `reviewedBy` the owner constant (D45), and
 *                      every verdict whose occurrence the candidate still holds, by key
 */
import { createHash } from 'node:crypto';
import { z } from 'zod';
import { canonicalJson } from '../relations';
import { slotTakesKind } from '../slot-kinds';
import { CANTOS_OF, isMoveCode, moveByCode, passageLocator, ROLE_KINDS, type Cantica, type MoveCode, type Passage, type RoleKind } from '../vocabulary';
import { catalogueWorkUnits, type CatalogueWork } from '../input-shape';
import { catalogueCandidateRefusal, DISSECTION_CANDIDATE_FORMAT } from '../dissect/assemble';

/** The catalogue's two works as the review names them: their directories under `src/lib/patterns/catalogue/works/`. */
export const CATALOGUE_REVIEW_WORKS = ['commedia', 'odyssey'] as const;
export type CatalogueReviewWork = (typeof CATALOGUE_REVIEW_WORKS)[number];

export function isCatalogueReviewWork(value: unknown): value is CatalogueReviewWork {
    return typeof value === 'string' && (CATALOGUE_REVIEW_WORKS as readonly string[]).includes(value);
}

/** The dissected work a directory's reading is of: the whole Commedia (D111: a single cantica is refused), the Odyssey. */
export const DISSECTED_WORK_OF: Readonly<Record<CatalogueReviewWork, CatalogueWork>> = { commedia: 'COMMEDIA', odyssey: 'ODYSSEY' };

/** The three verdicts. */
export const CATALOGUE_VERDICTS = ['ACCEPT', 'CORRECT', 'REJECT'] as const;
export type CatalogueVerdict = (typeof CATALOGUE_VERDICTS)[number];

/** The `review.json` format. */
export const CATALOGUE_REVIEW_FORMAT = 'inkquisitor-pattern-catalogue-review/1';

/** The candidate file's size bound: a whole work's reading is a few megabytes. */
export const CANDIDATE_FILE_MAX_BYTES = 32 * 1024 * 1024;

/** Occurrences a reading may propose in all (a bound on what the review page and the export read). */
export const CANDIDATE_OCCURRENCES_MAX = 20_000;

// ─── The candidate, as the review reads it ──────────────────────────────────────────────────────────────────────────

const Key = z.string().min(1).max(200);
const Place = z.object({ unit: Key, offset: z.number().int().min(0) });
const Occurrence = z.object({
    key: Key,
    unit: Key,
    call: z.number().int().min(0),
    start: z.number().int().min(0),
    end: z.number().int().min(0),
    quote: z.string().min(1).max(4_000),
    gloss: z.string().max(4_000),
    opens: Place,
    closes: Place,
    flags: z.array(z.string().max(60)).max(10),
});
const Entity = z.object({ key: Key, kind: z.enum(ROLE_KINDS), name: z.string().min(1).max(200) });
const DissectionOccurrence = z.object({ key: Key, move: z.string().max(80), at: Place, args: z.record(z.string().max(80), Key) });

const CandidateSchema = z.object({
    format: z.literal(DISSECTION_CANDIDATE_FORMAT),
    domain: z.string().max(40),
    prompt: z.object({ id: z.string().max(200), version: z.string().max(200), contentHash: z.string().max(200) }),
    record: z.object({ format: z.string().max(200), hash: z.string().max(200) }),
    generator: z.object({ kind: z.enum(['model', 'structural']), id: z.string().max(200) }),
    dissection: z.object({
        work: z.object({ catalogue: z.string().max(40) }),
        workUnits: z.array(Key).max(1_000),
        occurrences: z.array(DissectionOccurrence).max(CANDIDATE_OCCURRENCES_MAX),
    }),
    entities: z.array(Entity).max(CANDIDATE_OCCURRENCES_MAX),
    occurrences: z.array(Occurrence).max(CANDIDATE_OCCURRENCES_MAX),
});

/** One occurrence as the review shows and judges it. */
export interface ReviewOccurrence {
    readonly key: string;
    readonly unit: string;
    readonly move: MoveCode;
    /** Slot key → entity key, in the move's slot order. */
    readonly args: Readonly<Record<string, string>>;
    readonly start: number;
    readonly end: number;
    readonly quote: string;
    readonly gloss: string;
    readonly opens: number;
    readonly closes: number;
    readonly flags: readonly string[];
    readonly contentHash: string;
}

export interface ReviewEntity {
    readonly key: string;
    readonly kind: RoleKind;
    readonly name: string;
}

/** A catalogue reading the review may show. */
export interface ReviewCandidate {
    readonly work: CatalogueReviewWork;
    /** SHA-256 of the file's bytes, `sha256:<hex>`. */
    readonly sha256: string;
    readonly generatorId: string;
    readonly promptVersion: string;
    readonly units: readonly string[];
    readonly entities: readonly ReviewEntity[];
    readonly occurrences: readonly ReviewOccurrence[];
}

/** Why a candidate file is not shown. */
export const CANDIDATE_REFUSALS = ['NOT_JSON', 'TOO_LARGE', 'SHAPE', 'NOT_A_MODEL', 'NOT_AN_EVALS_RUN', 'WRONG_WORK', 'WORK_UNITS_MISMATCH', 'OCCURRENCES_MISMATCH', 'UNKNOWN_MOVE', 'UNKNOWN_ENTITY', 'QUOTE_NOT_IN_TEXT'] as const;
export type CandidateRefusal = (typeof CANDIDATE_REFUSALS)[number];

export type CandidateParse = { readonly ok: true; readonly candidate: ReviewCandidate } | { readonly ok: false; readonly reason: CandidateRefusal };

export function sha256Of(bytes: Uint8Array | string): string {
    return `sha256:${createHash('sha256').update(bytes).digest('hex')}`;
}

/**
 * A candidate file's bytes as the review reads them. `textOf` answers a unit's committed text (or null when the
 * catalogue holds none): every occurrence's quote must stand at its offsets in it (QUOTE_NOT_IN_TEXT otherwise), so a
 * reading made over other text than the catalogue's is never reviewed.
 */
export function parseCatalogueCandidate(work: CatalogueReviewWork, bytes: Uint8Array, textOf: (unit: string) => string | null): CandidateParse {
    if (bytes.byteLength > CANDIDATE_FILE_MAX_BYTES) return { ok: false, reason: 'TOO_LARGE' };
    let raw: unknown;
    try {
        raw = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(bytes));
    } catch {
        return { ok: false, reason: 'NOT_JSON' };
    }
    const parsed = CandidateSchema.safeParse(raw);
    if (!parsed.success) return { ok: false, reason: 'SHAPE' };
    const c = parsed.data;
    const refusal = catalogueCandidateRefusal(c.generator);
    if (refusal !== null) return { ok: false, reason: refusal };
    const dissected = DISSECTED_WORK_OF[work];
    if (c.dissection.work.catalogue !== dissected) return { ok: false, reason: 'WRONG_WORK' };
    const units = catalogueWorkUnits(dissected);
    if (c.dissection.workUnits.length !== units.length || c.dissection.workUnits.some((u, i) => u !== units[i])) return { ok: false, reason: 'WORK_UNITS_MISMATCH' };
    const unitSet = new Set(units);
    const entities = new Map(c.entities.map((e) => [e.key, e] as const));
    const byKey = new Map(c.dissection.occurrences.map((o) => [o.key, o] as const));
    if (byKey.size !== c.dissection.occurrences.length || c.occurrences.length !== byKey.size) return { ok: false, reason: 'OCCURRENCES_MISMATCH' };
    const seen = new Set<string>();
    const texts = new Map<string, string | null>();
    const occurrences: ReviewOccurrence[] = [];
    for (const o of c.occurrences) {
        const d = byKey.get(o.key);
        if (d === undefined || seen.has(o.key) || d.at.unit !== o.unit || !unitSet.has(o.unit) || o.opens.unit !== o.unit || o.closes.unit !== o.unit) return { ok: false, reason: 'OCCURRENCES_MISMATCH' };
        seen.add(o.key);
        if (!isMoveCode(d.move)) return { ok: false, reason: 'UNKNOWN_MOVE' };
        const move = moveByCode(d.move);
        const slotKeys = new Set(move.slots.map((s) => s.key));
        if (Object.entries(d.args).some(([slot, key]) => !slotKeys.has(slot) || !entities.has(key))) return { ok: false, reason: 'UNKNOWN_ENTITY' };
        if (!texts.has(o.unit)) texts.set(o.unit, textOf(o.unit));
        const text = texts.get(o.unit) ?? null;
        if (text === null || o.end <= o.start || text.slice(o.start, o.end) !== o.quote) return { ok: false, reason: 'QUOTE_NOT_IN_TEXT' };
        const args: Record<string, string> = {};
        for (const s of move.slots) if (d.args[s.key] !== undefined) args[s.key] = d.args[s.key];
        occurrences.push({
            key: o.key,
            unit: o.unit,
            move: d.move,
            args,
            start: o.start,
            end: o.end,
            quote: o.quote,
            gloss: o.gloss,
            opens: o.opens.offset,
            closes: o.closes.offset,
            flags: o.flags,
            contentHash: occurrenceContentHash({ move: d.move, args, unit: o.unit, start: o.start, end: o.end, quote: o.quote, gloss: o.gloss }),
        });
    }
    return {
        ok: true,
        candidate: {
            work,
            sha256: sha256Of(bytes),
            generatorId: c.generator.id,
            promptVersion: c.prompt.version,
            units,
            entities: c.entities.map((e) => ({ key: e.key, kind: e.kind, name: e.name })),
            occurrences,
        },
    };
}

// ─── The content hash ───────────────────────────────────────────────────────────────────────────────────────────────

/** What a verdict is about: the occurrence's code, bindings, unit and offsets, quote and gloss. */
export interface OccurrenceContent {
    readonly move: string;
    readonly args: Readonly<Record<string, string>>;
    readonly unit: string;
    readonly start: number;
    readonly end: number;
    readonly quote: string;
    readonly gloss: string;
}

/** SHA-256 over the canonical JSON of the occurrence's content (keys sorted), `sha256:<hex>`; the key is not in it. */
export function occurrenceContentHash(o: OccurrenceContent): string {
    const args: Record<string, string> = {};
    for (const slot of Object.keys(o.args).sort()) args[slot] = o.args[slot];
    return sha256Of(canonicalJson({ format: 'inkquisitor-pattern-occurrence/1', move: o.move, args, unit: o.unit, start: o.start, end: o.end, quote: o.quote, gloss: o.gloss }));
}

// ─── A correction ───────────────────────────────────────────────────────────────────────────────────────────────────

export const CORRECTION_PROBLEMS = ['UNKNOWN_MOVE', 'UNKNOWN_SLOT', 'SLOT_REQUIRED', 'UNKNOWN_ENTITY', 'KIND_NOT_ACCEPTED'] as const;
export type CorrectionProblem = (typeof CORRECTION_PROBLEMS)[number];

/** Why a corrected code and bindings cannot stand (the reading's own slot rules), or null. */
export function correctionProblem(move: string, args: Readonly<Record<string, string>>, entities: ReadonlyMap<string, ReviewEntity>): CorrectionProblem | null {
    if (!isMoveCode(move)) return 'UNKNOWN_MOVE';
    const def = moveByCode(move);
    const slots = new Map(def.slots.map((s) => [s.key, s] as const));
    for (const [slot, key] of Object.entries(args)) {
        const s = slots.get(slot);
        if (s === undefined) return 'UNKNOWN_SLOT';
        const e = entities.get(key);
        if (e === undefined) return 'UNKNOWN_ENTITY';
        if (!slotTakesKind(s, e.kind)) return 'KIND_NOT_ACCEPTED';
    }
    if (def.slots.some((s) => s.required && args[s.key] === undefined)) return 'SLOT_REQUIRED';
    return null;
}

// ─── The citation ───────────────────────────────────────────────────────────────────────────────────────────────────

const CANTICA_OF_PREFIX: Readonly<Record<string, Cantica>> = { inf: 'INFERNO', purg: 'PURGATORIO', par: 'PARADISO' };

/** The citation of an occurrence in the translator's own numbering (D53): `Inf. 5.4–15`, or `Butler V ¶3`. */
export function occurrenceCitation(o: Pick<ReviewOccurrence, 'unit' | 'opens' | 'closes'>): string {
    const [prefix, n] = o.unit.split('.');
    const number = Number(n);
    const range: [number, number] = [o.opens, Math.max(o.opens, o.closes)];
    const cantica = CANTICA_OF_PREFIX[prefix];
    let p: Passage;
    if (cantica !== undefined && number >= 1 && number <= CANTOS_OF[cantica]) p = { work: 'COMMEDIA', cantica, canto: number, lines: range };
    else p = { work: 'ODYSSEY', book: number, paragraphs: range };
    return passageLocator(p);
}

// ─── The export ─────────────────────────────────────────────────────────────────────────────────────────────────────

/** A stored verdict, as the export reads it. */
export interface StoredVerdict {
    readonly occurrenceKey: string;
    readonly contentHash: string;
    readonly verdict: CatalogueVerdict;
    readonly correctedMove: string | null;
    readonly correctedArgs: Readonly<Record<string, string>> | null;
    /** The owner's rewritten gloss, or null (dropped) — a correction only. */
    readonly correctedGloss: string | null;
}

export interface ReviewFileVerdict {
    readonly occurrence: string;
    readonly contentHash: string;
    readonly verdict: CatalogueVerdict;
    readonly correction?: { readonly move: string; readonly args: Readonly<Record<string, string>>; readonly gloss: string | null };
}

export interface ReviewFile {
    readonly format: typeof CATALOGUE_REVIEW_FORMAT;
    readonly work: CatalogueReviewWork;
    readonly candidate: string;
    readonly reviewedBy: string;
    readonly verdicts: readonly ReviewFileVerdict[];
}

/** `review.json`: every verdict whose occurrence the candidate still holds, in the candidate's order. */
export function reviewFileOf(candidate: ReviewCandidate, verdicts: readonly StoredVerdict[], reviewedBy: string): ReviewFile {
    const byHash = new Map(verdicts.map((v) => [v.contentHash, v] as const));
    const out: ReviewFileVerdict[] = [];
    for (const o of candidate.occurrences) {
        const v = byHash.get(o.contentHash);
        if (v === undefined) continue;
        out.push(
            v.verdict === 'CORRECT'
                ? { occurrence: o.key, contentHash: o.contentHash, verdict: v.verdict, correction: { move: v.correctedMove ?? o.move, args: v.correctedArgs ?? {}, gloss: v.correctedGloss } }
                : { occurrence: o.key, contentHash: o.contentHash, verdict: v.verdict },
        );
    }
    return { format: CATALOGUE_REVIEW_FORMAT, work: candidate.work, candidate: candidate.sha256, reviewedBy, verdicts: out };
}

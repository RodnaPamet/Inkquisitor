/**
 * THE KINDS OF EVIDENCE a claim about a studied game may rest on (Phase 17.1; D81), each with a LOCATOR that code can
 * check again, and the three statuses of a claim. Pure and client-safe: shapes and checks, no table, no file, no clock.
 *
 *   kind           its locator                                        what code checks (`checkEvidence`)
 *   PLAY_NOTE      note id, character span, session, date, the quote  the quote is in the note, exactly, at that span
 *   SCREENSHOT     file SHA-256, optional box, optional OCR span      the file is held; the text is in the OCR output there
 *   VIDEO_SPAN     file SHA-256, start and end in ms, the frames      the frames were cut by us at those times, in the span
 *   MANUAL_PAGE    source chunk, page, the quote                      `locateQuote` finds it, as for any source
 *   WEB_PAGE       address, date, the quote, the page's hash          the page fetched has that hash and holds the quote;
 *                                                                     one we never fetched (17.2: the author's own note of
 *                                                                     a guide or a review) has no hash and is NOT CHECKED
 *   REA_EVIDENCE   `ev_` id, bundle SHA-256, file SHA-256             the bundle is stored under its hash and holds both
 *   TELEMETRY      build id, log hash, row range                      the rows are there; the author's own builds only
 *   EXPERIMENT     the question, the steps, the notes or spans        each part above
 *
 * WHAT EACH CAN SUPPORT is not for code to stretch: a screenshot shows what was on the screen, never what caused it; a
 * video span shows an order in this one run; a web page is what someone else says, kept as a short quote; an experiment
 * ("I did this three times and that followed") is the strongest evidence of a cause; a play note is the only evidence
 * of what the player felt.
 *
 * A LOCATOR IS NEVER A MODEL'S WORD. Code cut the frame, so code knows its time; code read the note, so code knows the
 * span. `checkEvidence` is given what the application itself HOLDS (`EvidenceHeld`), looked up by the locator's ids and
 * hashes, and answers a code. A kind it is handed no holdings for is refused, never passed (rule 6).
 *
 * A CLAIM is OBSERVED (it is in the evidence), WORKED_OUT (it follows from several pieces) or INTENT_UNKNOWN: what the
 * makers meant stays unknown until a cited source states it or the author marks it as their own reading. How many
 * different KINDS of evidence stand behind a claim is shown as that count (`evidenceKindsBehind`) and never turned
 * into a score. A NUMBER carries its unit, how many samples it rests on, the game's version and the platform: patches
 * change games.
 *
 * EVERY WORD HERE IS THE STUDIED GAME'S OR THE AUTHOR'S ABOUT IT (a quote, a question, a step, a unit, a version, a
 * limit): 17.1's second part keeps each sealed in the evidence room, after `plainLine` or `plainBlock`. The bounds
 * below are what a writer there is held to; a hash and an id are the only parts of a locator that are not such words,
 * and a file's plain hash names the game, so it is sealed with them.
 */
import { z } from 'zod';
import { locateQuote } from '@/lib/sources/quote';

export const EVIDENCE_KINDS = ['PLAY_NOTE', 'SCREENSHOT', 'VIDEO_SPAN', 'MANUAL_PAGE', 'WEB_PAGE', 'REA_EVIDENCE', 'TELEMETRY', 'EXPERIMENT'] as const;
export type EvidenceKind = (typeof EVIDENCE_KINDS)[number];

/** A quote is a span, not a page. */
export const EVIDENCE_QUOTE_MAX_CHARS = 600;
/** What someone else wrote on the web is kept short. */
export const WEB_QUOTE_MAX_CHARS = 300;
/** The least a quote that is looked for by folding may be (`FACT_QUOTE_MIN_CHARS` of the source library's check). */
export const FOLDED_QUOTE_MIN_CHARS = 12;
export const VIDEO_FRAMES_MAX = 64;
export const EXPERIMENT_STEPS_MAX = 20;
export const EXPERIMENT_PARTS_MAX = 20;
export const REA_LIMITS_MAX = 12;
export const CLAIM_CITES_MAX = 20;

const sha256 = z.string().regex(/^[0-9a-f]{64}$/);
const id = z.string().regex(/^[A-Za-z0-9][A-Za-z0-9_-]{0,63}$/);
const whole = z.int().min(0);
const day = z.iso.date();
/** Words that say something: at least one character that is not blank. A unit of spaces is no unit. */
const line = (max: number) =>
    z
        .string()
        .min(1)
        .max(max)
        .refine((text) => text.trim() !== '');
/** A page's address: https, and no name or password in it (an address is kept, and a secret is never evidence). */
const address = z
    .url({ protocol: /^https$/ })
    .max(2000)
    .refine((text) => {
        const parsed = URL.canParse(text) ? new URL(text) : null;
        return parsed !== null && parsed.username === '' && parsed.password === '';
    });

const span = z.strictObject({ start: whole, end: whole }).refine((s) => s.start < s.end);

const playNote = z.strictObject({
    kind: z.literal('PLAY_NOTE'),
    locator: z.strictObject({ noteId: id, span, sessionId: id, date: day, quote: line(EVIDENCE_QUOTE_MAX_CHARS) }),
});

const screenshot = z.strictObject({
    kind: z.literal('SCREENSHOT'),
    locator: z
        .strictObject({
            fileSha256: sha256,
            /** A part of the picture, in its own pixels. */
            box: z.strictObject({ x: whole, y: whole, width: z.int().min(1), height: z.int().min(1) }).optional(),
            /** Where the text stands in the OCR output of this file, and the text itself. */
            ocrSpan: span.optional(),
            quote: line(EVIDENCE_QUOTE_MAX_CHARS).optional(),
        })
        .refine((l) => (l.ocrSpan === undefined) === (l.quote === undefined)),
});

const videoSpan = z.strictObject({
    kind: z.literal('VIDEO_SPAN'),
    locator: z
        .strictObject({ fileSha256: sha256, startMs: whole, endMs: whole, frames: z.array(whole).min(1).max(VIDEO_FRAMES_MAX) })
        .refine((l) => l.startMs <= l.endMs && l.frames.every((f, i) => f >= l.startMs && f <= l.endMs && (i === 0 || l.frames[i - 1]! < f))),
});

const manualPage = z.strictObject({
    kind: z.literal('MANUAL_PAGE'),
    locator: z.strictObject({ chunkId: id, page: z.int().min(1).nullable(), quote: z.string().min(FOLDED_QUOTE_MIN_CHARS).max(EVIDENCE_QUOTE_MAX_CHARS) }),
});

/**
 * A page of published writing. `pageSha256` is the hash of the page as WE fetched it; null for a page nobody fetched
 * (the author wrote down what a guide says: we fetch nothing, 17.2), which no check can pass. The quote is optional
 * there: the author may give only their own words.
 */
const webPage = z.strictObject({
    kind: z.literal('WEB_PAGE'),
    locator: z.strictObject({ address, date: day, quote: z.string().min(FOLDED_QUOTE_MIN_CHARS).max(WEB_QUOTE_MAX_CHARS).optional(), pageSha256: sha256.nullable() }),
});

/** How sure REA itself says it is. Kept as it was given, never raised. */
export const REA_CONFIDENCES = ['observed', 'derived', 'inferred'] as const;

const reaEvidence = z.strictObject({
    kind: z.literal('REA_EVIDENCE'),
    locator: z.strictObject({ evidenceId: z.string().regex(/^ev_[0-9a-f]{64}$/), bundleSha256: sha256, fileSha256: sha256 }),
    confidence: z.enum(REA_CONFIDENCES),
    /** What REA says its own finding does not show. */
    limits: z.array(line(400)).max(REA_LIMITS_MAX),
});

const telemetry = z.strictObject({
    kind: z.literal('TELEMETRY'),
    locator: z.strictObject({ buildId: id, logSha256: sha256, rows: z.strictObject({ from: whole, to: whole }).refine((r) => r.from <= r.to) }),
});

const experiment = z.strictObject({
    kind: z.literal('EXPERIMENT'),
    locator: z.strictObject({
        question: line(400),
        steps: z.array(line(400)).min(1).max(EXPERIMENT_STEPS_MAX),
        /** The notes, screenshots and video spans it rests on, by their evidence ids. */
        parts: z.array(id).min(1).max(EXPERIMENT_PARTS_MAX).refine((p) => new Set(p).size === p.length),
    }),
});

export const evidenceSchema = z.discriminatedUnion('kind', [playNote, screenshot, videoSpan, manualPage, webPage, reaEvidence, telemetry, experiment]);
export type Evidence = z.infer<typeof evidenceSchema>;
export type EvidenceOf<K extends EvidenceKind> = Extract<Evidence, { kind: K }>;

/** What an experiment may rest on: what the author noted and what was captured, never another experiment or a file's reading. */
export const EXPERIMENT_PART_KINDS = ['PLAY_NOTE', 'SCREENSHOT', 'VIDEO_SPAN'] as const satisfies readonly EvidenceKind[];

// ─── Checking a locator again ───────────────────────────────────────────────────────────────────────────────────────

/**
 * What the application itself holds, looked up by a locator's ids and hashes. Each answers null (or false) for what is
 * not held. A lookup that is left out holds nothing.
 */
export interface EvidenceHeld {
    /** A play note's text. */
    readonly note?: (noteId: string) => string | null;
    /** Whether a file of this hash is held (the hash is of the bytes held, computed by us). */
    readonly file?: (sha256: string) => boolean;
    /** The OCR output we made from a held file. */
    readonly ocrText?: (fileSha256: string) => string | null;
    /** The times, in ms, at which we cut frames from a held video. */
    readonly framesCut?: (fileSha256: string) => readonly number[] | null;
    /** A source chunk's text and the page it is on. */
    readonly chunk?: (chunkId: string) => { readonly text: string; readonly page: number | null } | null;
    /** The page as we fetched it from that address on that day: its text and the hash of what was fetched. */
    readonly page?: (address: string, date: string) => { readonly text: string; readonly sha256: string } | null;
    /** A stored REA bundle, by the hash of its stored bytes: the evidence ids and the file hashes it holds. */
    readonly bundle?: (bundleSha256: string) => { readonly evidenceIds: readonly string[]; readonly fileSha256s: readonly string[] } | null;
    /** How many rows a held log of this build has. */
    readonly logRows?: (buildId: string, logSha256: string) => number | null;
    /** Another piece of evidence of the same study, for an experiment's parts. */
    readonly evidence?: (evidenceId: string) => Evidence | null;
}

export const EVIDENCE_REFUSALS = [
    'NOTE_NOT_HELD',
    'QUOTE_NOT_IN_NOTE',
    'FILE_NOT_HELD',
    'OCR_NOT_HELD',
    'TEXT_NOT_IN_OCR',
    'FRAMES_NOT_CUT',
    'CHUNK_NOT_HELD',
    'PAGE_NUMBER_DIFFERS',
    'QUOTE_NOT_FOUND',
    'PAGE_NOT_HELD',
    'PAGE_CHANGED',
    'PAGE_NOT_CHECKED',
    'BUNDLE_NOT_HELD',
    'EVIDENCE_NOT_IN_BUNDLE',
    'FILE_NOT_IN_BUNDLE',
    'TELEMETRY_NOT_OWN_BUILD',
    'LOG_NOT_HELD',
    'ROWS_NOT_HELD',
    'PART_NOT_HELD',
    'PART_KIND_NOT_ALLOWED',
    'PART_REFUSED',
] as const;
export type EvidenceRefusal = (typeof EVIDENCE_REFUSALS)[number];

export type EvidenceCheck =
    /** The locator still points at what it says. `at` is where a folded quote was found, in the held text's own characters. */
    | { readonly ok: true; readonly at?: { readonly start: number; readonly end: number } }
    | { readonly ok: false; readonly reason: EvidenceRefusal; /** The part of an experiment that was refused, and why. */ readonly part?: { readonly id: string; readonly reason: EvidenceRefusal } };

export interface EvidenceCheckOptions {
    /** The study is of a build the author made themselves. Telemetry counts nowhere else. */
    readonly ownBuild: boolean;
}

const refused = (reason: EvidenceRefusal): EvidenceCheck => ({ ok: false, reason });
const HELD: EvidenceCheck = { ok: true };

/** Whether a locator still points at what it says, by what the application itself holds. */
export function checkEvidence(item: Evidence, held: EvidenceHeld, options: EvidenceCheckOptions): EvidenceCheck {
    switch (item.kind) {
        case 'PLAY_NOTE': {
            const text = held.note?.(item.locator.noteId) ?? null;
            if (text === null) return refused('NOTE_NOT_HELD');
            const { start, end } = item.locator.span;
            return text.slice(start, end) === item.locator.quote ? HELD : refused('QUOTE_NOT_IN_NOTE');
        }
        case 'SCREENSHOT': {
            if (held.file?.(item.locator.fileSha256) !== true) return refused('FILE_NOT_HELD');
            if (item.locator.ocrSpan === undefined) return HELD;
            const text = held.ocrText?.(item.locator.fileSha256) ?? null;
            if (text === null) return refused('OCR_NOT_HELD');
            return text.slice(item.locator.ocrSpan.start, item.locator.ocrSpan.end) === item.locator.quote ? HELD : refused('TEXT_NOT_IN_OCR');
        }
        case 'VIDEO_SPAN': {
            if (held.file?.(item.locator.fileSha256) !== true) return refused('FILE_NOT_HELD');
            const cut = held.framesCut?.(item.locator.fileSha256) ?? null;
            if (cut === null) return refused('FRAMES_NOT_CUT');
            const times = new Set(cut);
            return item.locator.frames.every((f) => times.has(f)) ? HELD : refused('FRAMES_NOT_CUT');
        }
        case 'MANUAL_PAGE': {
            const chunk = held.chunk?.(item.locator.chunkId) ?? null;
            if (chunk === null) return refused('CHUNK_NOT_HELD');
            if (chunk.page !== item.locator.page) return refused('PAGE_NUMBER_DIFFERS');
            const at = locateQuote(item.locator.quote, chunk.text);
            return at === null ? refused('QUOTE_NOT_FOUND') : { ok: true, at };
        }
        case 'WEB_PAGE': {
            if (item.locator.pageSha256 === null) return refused('PAGE_NOT_CHECKED');
            const page = held.page?.(item.locator.address, item.locator.date) ?? null;
            if (page === null) return refused('PAGE_NOT_HELD');
            if (page.sha256 !== item.locator.pageSha256) return refused('PAGE_CHANGED');
            if (item.locator.quote === undefined) return HELD;
            const at = locateQuote(item.locator.quote, page.text);
            return at === null ? refused('QUOTE_NOT_FOUND') : { ok: true, at };
        }
        case 'REA_EVIDENCE': {
            const bundle = held.bundle?.(item.locator.bundleSha256) ?? null;
            if (bundle === null) return refused('BUNDLE_NOT_HELD');
            if (!bundle.evidenceIds.includes(item.locator.evidenceId)) return refused('EVIDENCE_NOT_IN_BUNDLE');
            return bundle.fileSha256s.includes(item.locator.fileSha256) ? HELD : refused('FILE_NOT_IN_BUNDLE');
        }
        case 'TELEMETRY': {
            if (!options.ownBuild) return refused('TELEMETRY_NOT_OWN_BUILD');
            const rows = held.logRows?.(item.locator.buildId, item.locator.logSha256) ?? null;
            if (rows === null) return refused('LOG_NOT_HELD');
            return item.locator.rows.to < rows ? HELD : refused('ROWS_NOT_HELD');
        }
        case 'EXPERIMENT': {
            for (const partId of item.locator.parts) {
                const part = held.evidence?.(partId) ?? null;
                if (part === null) return { ok: false, reason: 'PART_NOT_HELD', part: { id: partId, reason: 'PART_NOT_HELD' } };
                if (!(EXPERIMENT_PART_KINDS as readonly EvidenceKind[]).includes(part.kind)) return { ok: false, reason: 'PART_KIND_NOT_ALLOWED', part: { id: partId, reason: 'PART_KIND_NOT_ALLOWED' } };
                const checked = checkEvidence(part, held, options);
                if (!checked.ok) return { ok: false, reason: 'PART_REFUSED', part: { id: partId, reason: checked.reason } };
            }
            return HELD;
        }
    }
}

// ─── Claims ─────────────────────────────────────────────────────────────────────────────────────────────────────────

/**
 *   OBSERVED         it is in the evidence cited
 *   WORKED_OUT       it follows from several pieces of evidence, none of which says it alone
 *   INTENT_UNKNOWN   it is about what the makers meant, and nothing cited states it
 */
export const CLAIM_STATUSES = ['OBSERVED', 'WORKED_OUT', 'INTENT_UNKNOWN'] as const;
export type ClaimStatus = (typeof CLAIM_STATUSES)[number];

/** The least evidence a status needs: one piece to have observed, two to have worked something out, none to not know. */
export const CLAIM_CITES_MIN: Readonly<Record<ClaimStatus, number>> = { OBSERVED: 1, WORKED_OUT: 2, INTENT_UNKNOWN: 0 };

/** A figure never stands alone: its unit, how many samples it rests on, and the version and platform it was seen on. */
export const gameNumberSchema = z.strictObject({
    value: z.number().refine(Number.isFinite),
    unit: line(40),
    samples: z.int().min(1),
    gameVersion: line(80),
    platform: line(80),
});
export type GameNumber = z.infer<typeof gameNumberSchema>;

/** What a claim holds beside its words: its status, the evidence it cites by id, and its figure where it has one. */
export const claimSchema = z
    .strictObject({
        status: z.enum(CLAIM_STATUSES),
        cites: z.array(id).max(CLAIM_CITES_MAX).refine((c) => new Set(c).size === c.length),
        number: gameNumberSchema.optional(),
    })
    .refine((c) => c.cites.length >= CLAIM_CITES_MIN[c.status]);
export type Claim = z.infer<typeof claimSchema>;

/** How many different kinds of evidence stand behind a claim. A count to show, never a score. */
export function evidenceKindsBehind(cited: readonly { readonly kind: EvidenceKind }[]): number {
    return new Set(cited.map((e) => e.kind)).size;
}

/**
 * WHAT A `sealed` COLUMN HOLDS, MADE FIT TO STORE (Phase 17.1; D82). Each function here takes what a person, a tool or
 * a model gave, passes every text through `plainLine` or `plainBlock` (`src/lib/bible/text.ts`), holds it to its
 * bounds, and answers the one document `seal.ts` will seal. Nothing else may make a `Sealable`
 * (`tests/guards/evidence-columns.test.ts`), so nothing unclean is sealed.
 *
 * Everything in these documents is the studied game's, or the author's about it: a title, a store, a quote, a file's
 * path and its hash (a public file's plain hash names the game). That is why none of it is a column of its own.
 *
 * `read…` opens nothing: it checks the shape of a document `openEvidence` returned.
 */
import { z } from 'zod';
import { createHmac } from 'node:crypto';
import { plainBlock, plainLine } from '@/lib/bible/text';
import { claimSchema, evidenceSchema, gameNumberSchema, type Evidence } from '@/lib/game/dissection/evidence';
import { workspaceSubkey } from '@/lib/security/encryption';
import { STUDY_ACTS } from './rights';
import { fitToSeal, type Sealable } from './seal';
import { DECLARED_FILES_MAX, DECLARED_PARTS_MAX, EVIDENCE_TEXT_MAX, MARKED_SPANS_MAX, PICTURE_POINTER_MAX, STUDY_LINE_MAX, STUDY_TITLE_MAX, UNIT_NAME_MAX } from './vocabulary';

/** Raw input is bounded before it is sanitised (CLAUDE.md, Sanitising author text). */
const RAW = 4;
const rawLine = (max: number) => z.string().max(max * RAW);
const day = z.iso.date();

export class EvidenceTextError extends Error {
    constructor(readonly problem: 'EMPTY' | 'TOO_LONG' | 'SHAPE', readonly field: string) {
        super(`not a document to seal: ${field} ${problem}`);
        this.name = 'EvidenceTextError';
    }
}

function line(value: string, max: number, field: string, required: boolean): string {
    const clean = plainLine(value);
    if (required && clean === '') throw new EvidenceTextError('EMPTY', field);
    if (clean.length > max) throw new EvidenceTextError('TOO_LONG', field);
    return clean;
}
function block(value: string, max: number, field: string): string {
    const clean = plainBlock(value);
    if (clean.length > max) throw new EvidenceTextError('TOO_LONG', field);
    return clean;
}

// ─── A study ────────────────────────────────────────────────────────────────────────────────────────────────────────

export const studyDetailsInput = z.strictObject({ title: rawLine(STUDY_TITLE_MAX), version: rawLine(STUDY_LINE_MAX), platform: rawLine(STUDY_LINE_MAX).default(''), store: rawLine(STUDY_LINE_MAX).default('') });
export interface StudyDetails {
    title: string;
    /** Required: patches change games. */
    version: string;
    platform: string;
    store: string;
}
const studyDetailsStored = z.strictObject({ title: z.string(), version: z.string(), platform: z.string(), store: z.string() });

export function studyDetailsForStorage(input: z.infer<typeof studyDetailsInput>): Sealable<StudyDetails> {
    return fitToSeal({
        title: line(input.title, STUDY_TITLE_MAX, 'title', true),
        version: line(input.version, STUDY_LINE_MAX, 'version', true),
        platform: line(input.platform, STUDY_LINE_MAX, 'platform', false),
        store: line(input.store, STUDY_LINE_MAX, 'store', false),
    });
}
export const readStudyDetails = (document: unknown): StudyDetails => studyDetailsStored.parse(document);

const ONE_GAME_INFO = 'inkquisitor-evidence-one-game/1';
/**
 * The same game, said the same way: a keyed hash of the folded title under the workspace's own subkey, so that cards
 * out of one game can be counted (17.4) while the column says nothing of which game it is.
 */
export function oneGameKey(workspaceId: string, cleanTitle: string): string {
    const folded = cleanTitle.normalize('NFKC').toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
    return createHmac('sha256', workspaceSubkey(ONE_GAME_INFO, workspaceId)).update(folded, 'utf8').digest('hex');
}

// ─── A declaration's texts ──────────────────────────────────────────────────────────────────────────────────────────

/** What a file or tool study states beside its plain answers (section 7.1 of the settlement). A play study states none of it. */
export const declarationDetailsInput = z.strictObject({
    /** Who holds the rights, when it is not the author. */
    rightsHolderName: rawLine(STUDY_TITLE_MAX).optional(),
    /** The parts that belong to others: those folders are skipped. */
    thirdPartyParts: z.array(rawLine(STUDY_TITLE_MAX)).max(DECLARED_PARTS_MAX).optional(),
    permission: z.strictObject({ from: rawLine(STUDY_TITLE_MAX), grantedOn: day, acts: z.array(z.enum(STUDY_ACTS)).max(STUDY_ACTS.length), endsOn: day.nullable() }).optional(),
    codeLicence: rawLine(STUDY_LINE_MAX).optional(),
    assetLicence: rawLine(STUDY_LINE_MAX).optional(),
    licenceReadFrom: rawLine(STUDY_TITLE_MAX).optional(),
    /** The public domain: the years D57 asks for, or the address of a CC0 notice. */
    publicDomainGround: rawLine(STUDY_TITLE_MAX).optional(),
    termsReadOn: day.optional(),
    /** Each listed file by its path and SHA-256. A changed hash makes the declaration stale. */
    files: z.array(z.strictObject({ path: rawLine(1024), sha256: z.string().regex(/^[0-9a-f]{64}$/) })).max(DECLARED_FILES_MAX).optional(),
});
export type DeclarationDetailsInput = z.infer<typeof declarationDetailsInput>;
export interface DeclarationDetails {
    rightsHolderName?: string;
    thirdPartyParts?: string[];
    permission?: { from: string; grantedOn: string; acts: Array<(typeof STUDY_ACTS)[number]>; endsOn: string | null };
    codeLicence?: string;
    assetLicence?: string;
    licenceReadFrom?: string;
    publicDomainGround?: string;
    termsReadOn?: string;
    files?: Array<{ path: string; sha256: string }>;
}

export function declarationDetailsForStorage(input: DeclarationDetailsInput): Sealable<DeclarationDetails> {
    const out: DeclarationDetails = {};
    const optional = (key: 'rightsHolderName' | 'codeLicence' | 'assetLicence' | 'licenceReadFrom' | 'publicDomainGround', max: number): void => {
        const value = input[key];
        if (value !== undefined) out[key] = line(value, max, key, true);
    };
    optional('rightsHolderName', STUDY_TITLE_MAX);
    optional('codeLicence', STUDY_LINE_MAX);
    optional('assetLicence', STUDY_LINE_MAX);
    optional('licenceReadFrom', STUDY_TITLE_MAX);
    optional('publicDomainGround', STUDY_TITLE_MAX);
    if (input.thirdPartyParts) out.thirdPartyParts = input.thirdPartyParts.map((p) => line(p, STUDY_TITLE_MAX, 'thirdPartyParts', true));
    if (input.permission) out.permission = { from: line(input.permission.from, STUDY_TITLE_MAX, 'permission.from', true), grantedOn: input.permission.grantedOn, acts: [...new Set(input.permission.acts)], endsOn: input.permission.endsOn };
    if (input.termsReadOn) out.termsReadOn = input.termsReadOn;
    if (input.files) out.files = input.files.map((f) => ({ path: line(f.path, 1024, 'files.path', true), sha256: f.sha256 }));
    return fitToSeal(out);
}
export const readDeclarationDetails = (document: unknown): DeclarationDetails => declarationDetailsInput.parse(document) as DeclarationDetails;

// ─── A listed part, a piece of evidence, a claim ────────────────────────────────────────────────────────────────────

export interface UnitDetails {
    name: string;
}
export function unitForStorage(input: { name: string }): Sealable<UnitDetails> {
    if (input.name.length > UNIT_NAME_MAX * RAW) throw new EvidenceTextError('TOO_LONG', 'name');
    return fitToSeal({ name: line(input.name, UNIT_NAME_MAX, 'name', true) });
}
export const readUnitDetails = (document: unknown): UnitDetails => z.strictObject({ name: z.string() }).parse(document);

/**
 * How much a value handed to `cleanTexts` may hold before anything of it is sanitised: the deepest and the largest
 * document the schemas take (a locator inside a piece of evidence, an experiment's steps, a video's frames) with room to
 * spare. Past either the value is refused unread, never cleaned first and judged after (CLAUDE.md: raw input is
 * bounded before it is sanitised).
 */
const CLEAN_DEPTH_MAX = 6;
const CLEAN_NODES_MAX = 512;

/** Every string of a value through `plainBlock`, once the whole value was measured; a key is never a text. */
function cleanTexts(value: unknown, field: string): unknown {
    // Measured whole first, nothing sanitised: a value past a bound is refused before its first text is cleaned.
    let nodes = 0;
    const measure = (v: unknown, at: string, depth: number): void => {
        if (++nodes > CLEAN_NODES_MAX || depth > CLEAN_DEPTH_MAX) throw new EvidenceTextError('SHAPE', field);
        if (typeof v === 'string') {
            if (v.length > EVIDENCE_TEXT_MAX * RAW) throw new EvidenceTextError('TOO_LONG', at);
        } else if (Array.isArray(v)) {
            if (v.length > CLEAN_NODES_MAX) throw new EvidenceTextError('SHAPE', field);
            for (const x of v) measure(x, at, depth + 1);
        } else if (v !== null && typeof v === 'object') {
            for (const [k, x] of Object.entries(v)) measure(x, `${at}.${k}`, depth + 1);
        }
    };
    measure(value, field, 0);
    const clean = (v: unknown, at: string): unknown => {
        if (typeof v === 'string') return block(v, EVIDENCE_TEXT_MAX, at);
        if (Array.isArray(v)) return v.map((x) => clean(x, at));
        if (v !== null && typeof v === 'object') return Object.fromEntries(Object.entries(v).map(([k, x]) => [k, clean(x, `${at}.${k}`)]));
        return v;
    };
    return clean(value, field);
}

/** A span of a note, in its characters: what the author marked in it. */
export interface MarkedSpan {
    start: number;
    end: number;
}
const markedSpan = z.strictObject({ start: z.int().min(0), end: z.int().min(1) }).refine((s) => s.start < s.end);

export interface ItemDetails {
    /** The kind and its locator (`src/lib/game/dissection/evidence.ts`), a file's hash among it. */
    evidence: Evidence;
    /** The words themselves, where the application holds them: a note the author wrote, a passage read. */
    text: string;
    /**
     * Spans of `text` the author marked (17.2): the GAME'S OWN WORDS (a line it showed, a name it gave), and SOMEONE
     * ELSE'S (a quote of a guide). Neither is ever sent to a model (17.3), and both go into the copied-words check (17.4).
     */
    marks?: { gameWords: MarkedSpan[]; othersWords: MarkedSpan[] };
    /** The note this one corrects: an answer is never edited, a correction is a new item naming the old one. */
    corrects?: string;
    /** A picture the author keeps on their own computer, pointed at and never imported: a time in the play, or its file's name. */
    picture?: { at: string; file: string };
}
const itemStored = z.strictObject({
    evidence: evidenceSchema,
    text: z.string(),
    marks: z.strictObject({ gameWords: z.array(markedSpan), othersWords: z.array(markedSpan) }).optional(),
    corrects: z.string().optional(),
    picture: z.strictObject({ at: z.string(), file: z.string() }).optional(),
});

/** What a note may carry beside its words. Its spans are checked against the CLEAN text, after `plainBlock`. */
export interface ItemExtras {
    marks?: { gameWords?: readonly MarkedSpan[]; othersWords?: readonly MarkedSpan[] };
    corrects?: string;
    picture?: { at?: string; file?: string };
}

function spansWithin(spans: readonly MarkedSpan[] | undefined, length: number, field: string): MarkedSpan[] {
    const list = spans ?? [];
    if (list.length > MARKED_SPANS_MAX) throw new EvidenceTextError('TOO_LONG', field);
    const parsed = list.map((s) => markedSpan.safeParse(s));
    if (parsed.some((p) => !p.success)) throw new EvidenceTextError('SHAPE', field);
    const out = parsed.map((p) => p.data!).sort((a, b) => a.start - b.start || a.end - b.end);
    if (out.some((s) => s.end > length)) throw new EvidenceTextError('SHAPE', field);
    return out.map((s) => ({ start: s.start, end: s.end }));
}

export function itemForStorage(input: { evidence: unknown; text?: string } & ItemExtras): Sealable<ItemDetails> {
    if ((input.text?.length ?? 0) > EVIDENCE_TEXT_MAX * RAW) throw new EvidenceTextError('TOO_LONG', 'text');
    // Cleaned, then held to its shape: a quote that sanitises to nothing is no quote.
    const evidence = evidenceSchema.safeParse(cleanTexts(input.evidence, 'evidence'));
    if (!evidence.success) throw new EvidenceTextError('SHAPE', 'evidence');
    const text = block(input.text ?? '', EVIDENCE_TEXT_MAX, 'text');
    const out: ItemDetails = { evidence: evidence.data, text };
    if (input.marks) out.marks = { gameWords: spansWithin(input.marks.gameWords, text.length, 'marks.gameWords'), othersWords: spansWithin(input.marks.othersWords, text.length, 'marks.othersWords') };
    if (input.corrects !== undefined) {
        if (!/^[A-Za-z0-9][A-Za-z0-9_-]{0,63}$/.test(input.corrects)) throw new EvidenceTextError('SHAPE', 'corrects');
        out.corrects = input.corrects;
    }
    if (input.picture) {
        if ((input.picture.at?.length ?? 0) > PICTURE_POINTER_MAX * RAW || (input.picture.file?.length ?? 0) > PICTURE_POINTER_MAX * RAW) throw new EvidenceTextError('TOO_LONG', 'picture');
        const at = line(input.picture.at ?? '', PICTURE_POINTER_MAX, 'picture.at', false);
        const file = line(input.picture.file ?? '', PICTURE_POINTER_MAX, 'picture.file', false);
        if (at !== '' || file !== '') out.picture = { at, file };
    }
    return fitToSeal(out);
}
export const readItemDetails = (document: unknown): ItemDetails => itemStored.parse(document) as ItemDetails;

export interface ClaimDetails {
    /** The claim in the words of whoever made it. */
    text: string;
    number?: z.infer<typeof gameNumberSchema>;
    /** The exact words of the note it was marked on (17.2), where `locateQuote` found them. */
    quote?: { itemId: string; start: number; end: number };
    /** What fills each slot of its move: a name in the author's words and a role kind. */
    slots?: Record<string, { name: string; kind: string }>;
    /** The author marked it as their own reading of why the game does it. */
    ownReading?: boolean;
}
const claimStored = z.strictObject({
    text: z.string(),
    number: gameNumberSchema.optional(),
    quote: z.strictObject({ itemId: z.string(), start: z.int().min(0), end: z.int().min(1) }).optional(),
    slots: z.record(z.string(), z.strictObject({ name: z.string(), kind: z.string() })).optional(),
    ownReading: z.boolean().optional(),
});

/** A role's name, as a slot holds it. */
export const ROLE_NAME_MAX = UNIT_NAME_MAX;

export function claimForStorage(input: { text: string; number?: unknown; quote?: { itemId: string; start: number; end: number }; slots?: Record<string, { name: string; kind: string }>; ownReading?: boolean }): Sealable<ClaimDetails> {
    if (input.text.length > EVIDENCE_TEXT_MAX * RAW) throw new EvidenceTextError('TOO_LONG', 'text');
    const text = block(input.text, EVIDENCE_TEXT_MAX, 'text');
    if (text === '') throw new EvidenceTextError('EMPTY', 'text');
    const out: ClaimDetails = { text };
    if (input.number !== undefined) {
        const number = gameNumberSchema.safeParse(cleanTexts(input.number, 'number'));
        if (!number.success) throw new EvidenceTextError('SHAPE', 'number');
        out.number = number.data;
    }
    if (input.quote !== undefined) out.quote = { itemId: input.quote.itemId, start: input.quote.start, end: input.quote.end };
    if (input.slots !== undefined) {
        const slots: Record<string, { name: string; kind: string }> = {};
        for (const [key, value] of Object.entries(input.slots)) {
            if (!/^[a-z]{1,16}$/.test(key) || !/^[A-Z][A-Z_]{0,31}$/.test(value.kind)) throw new EvidenceTextError('SHAPE', 'slots');
            if (value.name.length > ROLE_NAME_MAX * RAW) throw new EvidenceTextError('TOO_LONG', `slots.${key}`);
            slots[key] = { name: line(value.name, ROLE_NAME_MAX, `slots.${key}`, true), kind: value.kind };
        }
        out.slots = slots;
    }
    if (input.ownReading) out.ownReading = true;
    return fitToSeal(out);
}
export const readClaimDetails = (document: unknown): ClaimDetails => claimStored.parse(document) as ClaimDetails;

// ─── A question as it was shown (17.2) ──────────────────────────────────────────────────────────────────────────────

export interface AskDetails {
    /** The question's words as the author saw them, a follow-up's quoted name among them. */
    text: string;
}
/** A question is short. */
export const ASK_TEXT_MAX = 400;
export function askForStorage(input: { text: string }): Sealable<AskDetails> {
    if (input.text.length > ASK_TEXT_MAX * RAW) throw new EvidenceTextError('TOO_LONG', 'text');
    return fitToSeal({ text: line(input.text, ASK_TEXT_MAX, 'text', true) });
}
export const readAskDetails = (document: unknown): AskDetails => z.strictObject({ text: z.string() }).parse(document);

/** A claim's status and what it cites, held to 17.1's own rule (`claimSchema`): how much evidence each status needs. */
export const claimShapeOk = (status: string, cites: readonly string[]): boolean => claimSchema.safeParse({ status, cites: [...cites] }).success;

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
import { DECLARED_FILES_MAX, DECLARED_PARTS_MAX, EVIDENCE_TEXT_MAX, STUDY_LINE_MAX, STUDY_TITLE_MAX, UNIT_NAME_MAX } from './vocabulary';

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

export interface ItemDetails {
    /** The kind and its locator (`src/lib/game/dissection/evidence.ts`), a file's hash among it. */
    evidence: Evidence;
    /** The words themselves, where the application holds them: a note the author wrote, a passage read. */
    text: string;
}
const itemStored = z.strictObject({ evidence: evidenceSchema, text: z.string() });

export function itemForStorage(input: { evidence: unknown; text?: string }): Sealable<ItemDetails> {
    if ((input.text?.length ?? 0) > EVIDENCE_TEXT_MAX * RAW) throw new EvidenceTextError('TOO_LONG', 'text');
    // Cleaned, then held to its shape: a quote that sanitises to nothing is no quote.
    const evidence = evidenceSchema.safeParse(cleanTexts(input.evidence, 'evidence'));
    if (!evidence.success) throw new EvidenceTextError('SHAPE', 'evidence');
    return fitToSeal({ evidence: evidence.data, text: block(input.text ?? '', EVIDENCE_TEXT_MAX, 'text') });
}
export const readItemDetails = (document: unknown): ItemDetails => itemStored.parse(document);

export interface ClaimDetails {
    /** The claim in the words of whoever made it. */
    text: string;
    number?: z.infer<typeof gameNumberSchema>;
}
const claimStored = z.strictObject({ text: z.string(), number: gameNumberSchema.optional() });

export function claimForStorage(input: { text: string; number?: unknown }): Sealable<ClaimDetails> {
    if (input.text.length > EVIDENCE_TEXT_MAX * RAW) throw new EvidenceTextError('TOO_LONG', 'text');
    const text = block(input.text, EVIDENCE_TEXT_MAX, 'text');
    if (text === '') throw new EvidenceTextError('EMPTY', 'text');
    if (input.number === undefined) return fitToSeal({ text });
    const number = gameNumberSchema.safeParse(cleanTexts(input.number, 'number'));
    if (!number.success) throw new EvidenceTextError('SHAPE', 'number');
    return fitToSeal({ text, number: number.data });
}
export const readClaimDetails = (document: unknown): ClaimDetails => claimStored.parse(document);

/** A claim's status and what it cites, held to 17.1's own rule (`claimSchema`): how much evidence each status needs. */
export const claimShapeOk = (status: string, cites: readonly string[]): boolean => claimSchema.safeParse({ status, cites: [...cites] }).success;

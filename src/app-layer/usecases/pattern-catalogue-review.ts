/**
 * THE CATALOGUE REVIEW (Phase 8.2; D54, D62, D111; rule 1): the owner accepts, corrects or rejects each occurrence a
 * catalogue work's reading proposed, and exports the verdicts as `review.json` to commit beside the reading. A tool for
 * the product's owner, not an author feature, and behind three things at once, every one asked by each verb here:
 *
 *   the switch     `PATTERN_CATALOGUE_REVIEW` (on outside production unless set; in production only when set `on`) and
 *                  the PATTERNS switch (`patternsSwitchOn`, D65); off, every call is a 404
 *   the key        `workspace.manage` (an OWNER), audited as every refusal of a key is
 *   the operator   the workspace is `OPERATOR_WORKSPACE_ID` (`isOperatorContext`); every other workspace gets a 404
 *
 *   view     one work's reading (`works/<work>/candidate.json`) unit by unit: each occurrence's code, bindings and gloss,
 *            its quote with the passage around it as bounded plain text, its citation and the stored verdict, if any;
 *            a work with no reading committed says so, and a reading that is not a real model's Evals run (or of other
 *            text) says why and shows nothing
 *   verdict  ACCEPT, REJECT or CORRECT one occurrence, keyed on its content hash (or clear it, `verdict: null`); a
 *            correction's code and bindings are held to the move's slots, and its gloss is dropped or rewritten, a
 *            rewritten one judged by the reading's own gloss rules over the unit's text (`judgeGlossOutsideACall`);
 *            audited PATTERN_CATALOGUE_VERDICT_SET (the work, the key, the hash and the verdict: never a gloss)
 *   export   `review.json` (`reviewFileOf`): `reviewedBy` the owner constant (D45), the reading's hash, every verdict
 *            whose occurrence the reading still holds
 *
 * Nothing here reads author text or calls a model: the catalogue's texts are public domain and committed.
 */
import { z } from 'zod';
import { env } from '@/env';
import type { WorkspaceRequestContext } from '@/app-layer/types';
import { logEvent } from '@/app-layer/events/audit';
import { assertPermission } from '@/app-layer/policies/permission.policy';
import { PatternCatalogueReviewRepository, type CatalogueVerdictRow } from '@/app-layer/repositories/pattern-catalogue-review.repository';
import { isOperatorContext } from '@/app-layer/usecases/operations';
import { plainLine } from '@/lib/bible/text';
import { runInWorkspaceContext } from '@/lib/db/rls-middleware';
import { ConflictError, NotFoundError, ValidationError } from '@/lib/errors/types';
import { LAUNCH_RECORD_OWNER } from '@/lib/launch/owner';
import { candidatePath, catalogueRoot, readCatalogueCandidate, readUnitText } from '@/lib/patterns/catalogue/candidate-file';
import {
    CANDIDATE_OCCURRENCES_MAX,
    CATALOGUE_REVIEW_WORKS,
    CATALOGUE_VERDICTS,
    DISSECTED_WORK_OF,
    correctionProblem,
    occurrenceCitation,
    reviewFileOf,
    type CatalogueReviewWork,
    type ReviewCandidate,
    type ReviewEntity,
    type ReviewFile,
    type ReviewOccurrence,
} from '@/lib/patterns/catalogue/review';
import { REVIEW_CONTEXT_CHARS, type CatalogueReviewView, type ReviewOccurrenceView, type ReviewSlotView, type ReviewWorkView } from '@/lib/patterns/catalogue/review-view';
import { catalogueEntityLookup } from '@/lib/patterns/dissect/catalogue-lookup';
import { NO_ENTITY_LOOKUP, type EntityLookup } from '@/lib/patterns/dissect/identity';
import { DISSECT_GLOSS_MAX_CHARS } from '@/lib/patterns/dissect/bounds';
import { judgeGlossOutsideACall } from '@/lib/patterns/dissect/validate';
import { patternsSwitchOn } from '@/lib/patterns/switch';
import { MOVES, isMoveCode, moveByCode } from '@/lib/patterns/vocabulary';

/** Where the review reads a work's reading and texts; the tests point it at a fixture. */
export interface CatalogueReviewDeps {
    readonly candidateFile?: (work: CatalogueReviewWork) => string;
    readonly root?: string;
}

/** Is the review page on in this deployment (the switch and the PATTERNS switch)? */
export function patternCatalogueReviewEnabled(): boolean {
    if (!patternsSwitchOn(env.PATTERNS)) return false;
    const v = env.PATTERN_CATALOGUE_REVIEW;
    if (v === 'on' || v === 'off') return v === 'on';
    return env.NODE_ENV !== 'production';
}

/** Is it offered to this context: the switches, and the operator's workspace (the page and the Settings link ask). */
export function patternCatalogueReviewOffered(ctx: WorkspaceRequestContext): boolean {
    return patternCatalogueReviewEnabled() && isOperatorContext(ctx);
}

async function gate(ctx: WorkspaceRequestContext): Promise<void> {
    await assertPermission(ctx, 'workspace.manage');
    if (!patternCatalogueReviewOffered(ctx)) throw new NotFoundError('Not found.');
}

/** The translator named beside a work's passages. */
const TRANSLATOR: Readonly<Record<CatalogueReviewWork, string>> = { commedia: 'Longfellow', odyssey: 'Butler' };

function readingOf(work: CatalogueReviewWork, deps: CatalogueReviewDeps) {
    const root = deps.root ?? catalogueRoot();
    const file = deps.candidateFile?.(work) ?? candidatePath(work, root);
    return { read: readCatalogueCandidate(work, file, root), root };
}

function readyCandidate(work: CatalogueReviewWork, deps: CatalogueReviewDeps): { candidate: ReviewCandidate; root: string } {
    const { read, root } = readingOf(work, deps);
    if (!read.present) throw new ConflictError('No reading of this work is committed.', { reason: 'NO_READING' });
    if (!read.ok) throw new ConflictError('This work’s reading cannot be reviewed.', { reason: 'READING_REFUSED', refusal: read.reason });
    return { candidate: read.candidate, root };
}

function lookupOf(work: CatalogueReviewWork): EntityLookup {
    const l = catalogueEntityLookup(DISSECTED_WORK_OF[work]);
    return l.ok ? l.lookup : NO_ENTITY_LOOKUP;
}

/** The passage around a quote, cut at whitespace so no word is halved. */
function around(text: string, start: number, end: number): { before: string; after: string } {
    let from = Math.max(0, start - REVIEW_CONTEXT_CHARS);
    if (from > 0) {
        const space = text.indexOf(' ', from);
        const line = text.indexOf('\n', from);
        const cut = [space, line].filter((i) => i >= 0 && i < start);
        if (cut.length > 0) from = Math.min(...cut) + 1;
    }
    let to = Math.min(text.length, end + REVIEW_CONTEXT_CHARS);
    if (to < text.length) {
        const space = text.lastIndexOf(' ', to);
        const line = text.lastIndexOf('\n', to);
        const cut = Math.max(space, line);
        if (cut > end) to = cut;
    }
    return { before: text.slice(from, start), after: text.slice(end, to) };
}

function slotsOf(args: Readonly<Record<string, string>>, entities: ReadonlyMap<string, ReviewEntity>): ReviewSlotView[] {
    return Object.entries(args).map(([slot, key]) => ({ slot, entityKey: key, entityName: entities.get(key)?.name ?? key }));
}

const StoredQuery = z.object({ work: z.enum(CATALOGUE_REVIEW_WORKS).optional(), unit: z.string().max(40).optional() }).strict();

export async function getPatternCatalogueReview(ctx: WorkspaceRequestContext, query: unknown = {}, deps: CatalogueReviewDeps = {}): Promise<CatalogueReviewView> {
    await gate(ctx);
    const q = StoredQuery.parse(query);
    const works: ReviewWorkView[] = [];
    const ready = new Map<CatalogueReviewWork, { candidate: ReviewCandidate; root: string; rows: CatalogueVerdictRow[] }>();
    for (const work of CATALOGUE_REVIEW_WORKS) {
        const { read, root } = readingOf(work, deps);
        if (!read.present || !read.ok) {
            works.push({ work, reading: read.present && !read.ok ? { state: 'REFUSED', reason: read.reason } : { state: 'NO_READING' }, units: [], occurrences: 0, reviewed: 0, staleVerdicts: 0 });
            continue;
        }
        const candidate = read.candidate;
        const rows = await runInWorkspaceContext(ctx, (db) => PatternCatalogueReviewRepository.list(db, ctx.workspaceId, work, CANDIDATE_OCCURRENCES_MAX + 1));
        const hashes = new Set(candidate.occurrences.map((o) => o.contentHash));
        const reviewedHashes = new Set(rows.map((r) => r.contentHash).filter((h) => hashes.has(h)));
        const perUnit = new Map<string, { occurrences: number; reviewed: number }>();
        for (const o of candidate.occurrences) {
            const u = perUnit.get(o.unit) ?? { occurrences: 0, reviewed: 0 };
            u.occurrences++;
            if (reviewedHashes.has(o.contentHash)) u.reviewed++;
            perUnit.set(o.unit, u);
        }
        works.push({
            work,
            reading: { state: 'READY', candidate: candidate.sha256, generatorId: candidate.generatorId },
            units: candidate.units.map((unit) => ({ unit, occurrences: perUnit.get(unit)?.occurrences ?? 0, reviewed: perUnit.get(unit)?.reviewed ?? 0 })),
            occurrences: candidate.occurrences.length,
            reviewed: reviewedHashes.size,
            staleVerdicts: rows.length - reviewedHashes.size,
        });
        ready.set(work, { candidate, root, rows });
    }
    const work = q.work !== undefined && ready.has(q.work) ? q.work : CATALOGUE_REVIEW_WORKS.find((w) => ready.has(w));
    if (work === undefined) return { works, shown: null };
    const { candidate, root, rows } = ready.get(work)!;
    const units = candidate.units.filter((u) => candidate.occurrences.some((o) => o.unit === u));
    const unit = q.unit !== undefined && candidate.units.includes(q.unit) ? q.unit : (units[0] ?? candidate.units[0]);
    const entities = new Map(candidate.entities.map((e) => [e.key, e] as const));
    const byHash = new Map(rows.map((r) => [r.contentHash, r] as const));
    const text = readUnitText(work, unit, root) ?? '';
    const occurrences: ReviewOccurrenceView[] = candidate.occurrences
        .filter((o) => o.unit === unit)
        .map((o) => {
            const v = byHash.get(o.contentHash);
            const { before, after } = around(text, o.start, o.end);
            return {
                key: o.key,
                contentHash: o.contentHash,
                move: o.move,
                moveLabel: moveByCode(o.move).label,
                slots: slotsOf(o.args, entities),
                gloss: o.gloss,
                before,
                quote: o.quote,
                after,
                citation: occurrenceCitation(o),
                flags: o.flags,
                verdict:
                    v === undefined
                        ? null
                        : { verdict: v.verdict, move: v.correctedMove, slots: v.correctedArgs === null ? null : slotsOf(v.correctedArgs, entities), gloss: v.correctedGloss },
            };
        });
    return {
        works,
        shown: {
            work,
            unit,
            translator: TRANSLATOR[work],
            occurrences,
            entities: candidate.entities.map((e) => ({ key: e.key, kind: e.kind, name: e.name })),
            moves: MOVES.map((m) => ({ code: m.code, label: m.label, slots: m.slots.map((s) => ({ key: s.key, required: s.required })) })),
        },
    };
}

const VerdictInput = z
    .object({
        work: z.enum(CATALOGUE_REVIEW_WORKS),
        contentHash: z.string().regex(/^sha256:[0-9a-f]{64}$/),
        verdict: z.enum(CATALOGUE_VERDICTS).nullable(),
        move: z.string().max(80).optional(),
        args: z.record(z.string().max(80), z.string().max(200)).optional(),
        /** A correction's rewritten gloss; null or absent drops it. Bounded raw before it is sanitised. */
        gloss: z.string().max(DISSECT_GLOSS_MAX_CHARS * 4).nullable().optional(),
    })
    .strict();

export interface CatalogueVerdictResult {
    readonly contentHash: string;
    readonly verdict: (typeof CATALOGUE_VERDICTS)[number] | null;
    readonly gloss: string | null;
}

export async function setPatternCatalogueVerdict(ctx: WorkspaceRequestContext, input: unknown, deps: CatalogueReviewDeps = {}): Promise<CatalogueVerdictResult> {
    await gate(ctx);
    const parsed = VerdictInput.parse(input);
    const { candidate, root } = readyCandidate(parsed.work, deps);
    const occurrence: ReviewOccurrence | undefined = candidate.occurrences.find((o) => o.contentHash === parsed.contentHash);
    if (occurrence === undefined) throw new ValidationError('That occurrence is not in the reading.', { reason: 'UNKNOWN_OCCURRENCE' });
    const correcting = parsed.verdict === 'CORRECT';
    if (!correcting && (parsed.move !== undefined || parsed.args !== undefined || (parsed.gloss !== undefined && parsed.gloss !== null))) {
        throw new ValidationError('Only a correction names a code, bindings or a gloss.', { reason: 'CORRECTION_NOT_ALLOWED' });
    }
    let correctedMove: string | null = null;
    let correctedArgs: Readonly<Record<string, string>> | null = null;
    let correctedGloss: string | null = null;
    if (correcting) {
        if (parsed.move === undefined || parsed.args === undefined) throw new ValidationError('A correction names its code and its bindings.', { reason: 'CORRECTION_INCOMPLETE' });
        const entities = new Map(candidate.entities.map((e) => [e.key, e] as const));
        const problem = correctionProblem(parsed.move, parsed.args, entities);
        if (problem !== null || !isMoveCode(parsed.move)) throw new ValidationError('That correction does not fit the move.', { reason: 'CORRECTION_INVALID', problem: problem ?? 'UNKNOWN_MOVE' });
        correctedMove = parsed.move;
        const ordered: Record<string, string> = {};
        for (const s of moveByCode(parsed.move).slots) if (parsed.args[s.key] !== undefined) ordered[s.key] = parsed.args[s.key];
        correctedArgs = ordered;
        const written = parsed.gloss === undefined || parsed.gloss === null ? '' : plainLine(parsed.gloss);
        if (written !== '') {
            const unitText = readUnitText(parsed.work, occurrence.unit, root);
            if (unitText === null) throw new ConflictError('This work’s reading cannot be reviewed.', { reason: 'READING_REFUSED', refusal: 'QUOTE_NOT_IN_TEXT' });
            const lookup = lookupOf(parsed.work);
            const names = Object.values(ordered).flatMap((key) => {
                const name = entities.get(key)?.name;
                return name === undefined ? [] : [name, ...lookup.aliasesOf(name)];
            });
            const judged = judgeGlossOutsideACall({
                gloss: written,
                unitText,
                quote: { start: occurrence.start, end: occurrence.end, quote: occurrence.quote },
                names,
                move: parsed.move,
                domain: 'NARRATIVE',
            });
            if (!judged.ok) throw new ValidationError('That gloss does not stand on the passage.', { reason: 'GLOSS_REFUSED', refusal: judged.code });
            correctedGloss = judged.gloss;
        }
    }
    await runInWorkspaceContext(ctx, async (db) => {
        if (parsed.verdict === null) await PatternCatalogueReviewRepository.clear(db, ctx.workspaceId, parsed.work, occurrence.contentHash);
        else
            await PatternCatalogueReviewRepository.set(db, ctx.workspaceId, parsed.work, {
                contentHash: occurrence.contentHash,
                occurrenceKey: occurrence.key,
                verdict: parsed.verdict,
                correctedMove,
                correctedArgs,
                correctedGloss,
            });
        // AUDIT LAST (3.H): the work, the occurrence's key and hash, the verdict. Never a gloss.
        await logEvent(
            ctx,
            { action: 'PATTERN_CATALOGUE_VERDICT_SET', entityType: 'PatternCatalogueReview', entityId: occurrence.key, details: { work: parsed.work, contentHash: occurrence.contentHash, verdict: parsed.verdict ?? 'CLEARED' } },
            { db },
        );
    });
    return { contentHash: occurrence.contentHash, verdict: parsed.verdict, gloss: correctedGloss };
}

const ExportQuery = z.object({ work: z.enum(CATALOGUE_REVIEW_WORKS) }).strict();

/** The workspace's verdicts on one work as `review.json`. */
export async function exportPatternCatalogueReview(ctx: WorkspaceRequestContext, query: unknown, deps: CatalogueReviewDeps = {}): Promise<ReviewFile> {
    await gate(ctx);
    const { work } = ExportQuery.parse(query);
    if (LAUNCH_RECORD_OWNER === null) throw new ConflictError('No owner is configured to sign the review.', { reason: 'OWNER_NOT_CONFIGURED' });
    const { candidate } = readyCandidate(work, deps);
    const rows = await runInWorkspaceContext(ctx, (db) => PatternCatalogueReviewRepository.list(db, ctx.workspaceId, work, CANDIDATE_OCCURRENCES_MAX + 1));
    return reviewFileOf(candidate, rows, LAUNCH_RECORD_OWNER);
}

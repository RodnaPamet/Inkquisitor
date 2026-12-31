/**
 * The catalogue review (Phase 8.2; D54, D111), against a real PostgreSQL, over a SYNTHETIC reading of the Divine
 * Comedy (`tests/fixtures/patterns/catalogue-review/`: three made-up occurrences quoting the committed text, never a
 * real reading):
 *
 *   - the gate: a 404 for an OWNER of any workspace but the operator's, and with PATTERN_CATALOGUE_REVIEW or PATTERNS
 *     off; an EDITOR of the operator's workspace is refused 403;
 *   - a work with no reading committed says so;
 *   - a verdict is keyed on the occurrence's content hash, so a later reading that changes an occurrence reads it as
 *     unreviewed (and the old verdict as stale, never exported);
 *   - a correction's rewritten gloss is judged by the reading's own gloss rules and stored encrypted; one that does not
 *     stand on the passage is refused, nothing written;
 *   - the audit row names the work, the key, the hash and the verdict, never a gloss;
 *   - `review.json`'s shape.
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { prisma } from '@/lib/db';
import { runWithoutRls } from '@/lib/db/rls-middleware';
import { NotFoundError } from '@/lib/errors/types';
import { LAUNCH_RECORD_OWNER } from '@/lib/launch/owner';
import { exportPatternCatalogueReview, getPatternCatalogueReview, setPatternCatalogueVerdict, type CatalogueReviewDeps } from '@/app-layer/usecases/pattern-catalogue-review';
import { createAccount, workspaceCtx } from '../helpers/workspaces';

const FIXTURE = path.join(process.cwd(), 'tests/fixtures/patterns/catalogue-review/commedia-candidate.json');
const NONE = path.join(process.cwd(), 'tests/fixtures/patterns/catalogue-review/no-such-reading.json');
const fixtureDeps: CatalogueReviewDeps = { candidateFile: (work) => (work === 'commedia' ? FIXTURE : NONE) };

const saved = { op: process.env.OPERATOR_WORKSPACE_ID, review: process.env.PATTERN_CATALOGUE_REVIEW, patterns: process.env.PATTERNS };
const restore = (name: string, value: string | undefined) => {
    if (value === undefined) delete process.env[name];
    else process.env[name] = value;
};
afterEach(() => {
    restore('OPERATOR_WORKSPACE_ID', saved.op);
    restore('PATTERN_CATALOGUE_REVIEW', saved.review);
    restore('PATTERNS', saved.patterns);
});
afterAll(async () => {
    await prisma.$disconnect();
});

async function operator() {
    const account = await createAccount();
    process.env.OPERATOR_WORKSPACE_ID = account.workspaceId;
    return { account, ctx: workspaceCtx(account) };
}

describe('the gate', () => {
    it('answers 404 to an OWNER of any other workspace, and with either switch off; refuses an EDITOR 403', async () => {
        const { account, ctx } = await operator();
        await expect(getPatternCatalogueReview(ctx, {}, fixtureDeps)).resolves.toBeDefined();

        const other = workspaceCtx(await createAccount());
        await expect(getPatternCatalogueReview(other, {}, fixtureDeps)).rejects.toBeInstanceOf(NotFoundError);
        await expect(exportPatternCatalogueReview(other, { work: 'commedia' }, fixtureDeps)).rejects.toBeInstanceOf(NotFoundError);

        await expect(getPatternCatalogueReview(workspaceCtx(account, 'EDITOR'), {}, fixtureDeps)).rejects.toMatchObject({ status: 403 });

        process.env.PATTERN_CATALOGUE_REVIEW = 'off';
        await expect(getPatternCatalogueReview(ctx, {}, fixtureDeps)).rejects.toBeInstanceOf(NotFoundError);
        delete process.env.PATTERN_CATALOGUE_REVIEW;
        process.env.PATTERNS = 'off';
        await expect(getPatternCatalogueReview(ctx, {}, fixtureDeps)).rejects.toBeInstanceOf(NotFoundError);
    });

    it('answers 404 to every OWNER while no operator workspace is named', async () => {
        const account = await createAccount();
        delete process.env.OPERATOR_WORKSPACE_ID;
        await expect(getPatternCatalogueReview(workspaceCtx(account), {}, fixtureDeps)).rejects.toBeInstanceOf(NotFoundError);
    });
});

describe('the review', () => {
    it('shows each work’s reading: the synthetic one ready, a work with no reading said so', async () => {
        const { ctx } = await operator();
        const view = await getPatternCatalogueReview(ctx, {}, fixtureDeps);
        expect(view.works.map((w) => [w.work, w.reading.state, w.occurrences])).toEqual([
            ['commedia', 'READY', 3],
            ['odyssey', 'NO_READING', 0],
        ]);
        expect(view.shown?.unit).toBe('inf.1');
        expect(view.shown?.occurrences.map((o) => o.key)).toEqual(['inf.1:o1', 'inf.1:o2']);
        const o1 = view.shown!.occurrences[0];
        expect(o1.citation).toBe('Inf. 1.2');
        expect(`${o1.before}${o1.quote}${o1.after}`).toContain('Midway upon the journey of our life');
        const inf2 = await getPatternCatalogueReview(ctx, { work: 'commedia', unit: 'inf.2' }, fixtureDeps);
        expect(inf2.shown?.occurrences.map((o) => o.key)).toEqual(['inf.2:o1']);
    });

    it('keys a verdict on the content hash: a reading that changes an occurrence reads it as unreviewed, its old verdict stale', async () => {
        const { account, ctx } = await operator();
        const view = await getPatternCatalogueReview(ctx, {}, fixtureDeps);
        const o1 = view.shown!.occurrences[0];
        await setPatternCatalogueVerdict(ctx, { work: 'commedia', contentHash: o1.contentHash, verdict: 'ACCEPT' }, fixtureDeps);
        const after = await getPatternCatalogueReview(ctx, {}, fixtureDeps);
        expect(after.works[0].reviewed).toBe(1);
        expect(after.shown!.occurrences[0].verdict).toEqual({ verdict: 'ACCEPT', move: null, slots: null, gloss: null });

        // The audit row: the work, the key, the hash and the verdict. Never a gloss.
        const audit = await runWithoutRls({ reason: 'test' }, (db) => db.auditLog.findFirstOrThrow({ where: { workspaceId: account.workspaceId, action: 'PATTERN_CATALOGUE_VERDICT_SET' }, select: { entityId: true, detailsJson: true } }));
        expect(audit.entityId).toBe('inf.1:o1');
        expect(audit.detailsJson).toEqual({ work: 'commedia', contentHash: o1.contentHash, verdict: 'ACCEPT' });

        // A later reading keeps the key and changes the gloss: the occurrence is unreviewed, the verdict stale.
        const changed = JSON.parse(fs.readFileSync(FIXTURE, 'utf8'));
        changed.occurrences[0].gloss = 'Dante, lost, finds himself in a dark forest.';
        const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'catalogue-review-'));
        const file = path.join(dir, 'candidate.json');
        fs.writeFileSync(file, JSON.stringify(changed));
        const later = await getPatternCatalogueReview(ctx, {}, { candidateFile: (w) => (w === 'commedia' ? file : NONE) });
        expect(later.works[0]).toMatchObject({ reviewed: 0, staleVerdicts: 1 });
        expect(later.shown!.occurrences[0].verdict).toBeNull();
        fs.rmSync(dir, { recursive: true, force: true });

        // Cleared.
        await setPatternCatalogueVerdict(ctx, { work: 'commedia', contentHash: o1.contentHash, verdict: null }, fixtureDeps);
        expect((await getPatternCatalogueReview(ctx, {}, fixtureDeps)).works[0].reviewed).toBe(0);
    });

    it('holds a correction to the move’s slots and its rewritten gloss to the reading’s gloss rules; stores the gloss encrypted', async () => {
        const { account, ctx } = await operator();
        const view = await getPatternCatalogueReview(ctx, {}, fixtureDeps);
        const o1 = view.shown!.occurrences[0];
        const base = { work: 'commedia', contentHash: o1.contentHash, verdict: 'CORRECT' as const };

        await expect(setPatternCatalogueVerdict(ctx, { ...base, move: 'WAKE_IN_A_STRANGE_PLACE', args: { waker: 'e.dante' } }, fixtureDeps)).rejects.toMatchObject({ details: { reason: 'CORRECTION_INVALID', problem: 'SLOT_REQUIRED' } });
        await expect(setPatternCatalogueVerdict(ctx, { ...base, move: 'WAKE_IN_A_STRANGE_PLACE', args: { waker: 'e.dante', place: 'e.forest' }, gloss: 'Dante sails the wine-dark sea home to Ithaca.' }, fixtureDeps)).rejects.toMatchObject({
            details: { reason: 'GLOSS_REFUSED', refusal: 'NOT_GROUNDED' },
        });
        await expect(setPatternCatalogueVerdict(ctx, { work: 'commedia', contentHash: o1.contentHash, verdict: 'ACCEPT', gloss: 'A gloss.' }, fixtureDeps)).rejects.toMatchObject({ details: { reason: 'CORRECTION_NOT_ALLOWED' } });
        await expect(setPatternCatalogueVerdict(ctx, { ...base, contentHash: `sha256:${'a'.repeat(64)}`, move: 'DEPART', args: { traveller: 'e.dante' } }, fixtureDeps)).rejects.toMatchObject({ details: { reason: 'UNKNOWN_OCCURRENCE' } });
        expect((await getPatternCatalogueReview(ctx, {}, fixtureDeps)).works[0].reviewed).toBe(0);

        const gloss = 'Dante finds himself within a dark forest.';
        const saved = await setPatternCatalogueVerdict(ctx, { ...base, move: 'WAKE_IN_A_STRANGE_PLACE', args: { place: 'e.forest', waker: 'e.dante' }, gloss }, fixtureDeps);
        expect(saved).toEqual({ contentHash: o1.contentHash, verdict: 'CORRECT', gloss });

        const raw = await runWithoutRls({ reason: 'test' }, (db) => db.$queryRaw<{ correctedGloss: string }[]>`SELECT "correctedGloss" FROM "PatternCatalogueReview" WHERE "workspaceId" = ${account.workspaceId}`);
        expect(raw).toHaveLength(1);
        expect(raw[0].correctedGloss.startsWith('v2:')).toBe(true);
        expect(raw[0].correctedGloss).not.toContain('forest');

        const file = await exportPatternCatalogueReview(ctx, { work: 'commedia' }, fixtureDeps);
        expect(file).toMatchObject({ format: 'inkquisitor-pattern-catalogue-review/1', work: 'commedia', reviewedBy: LAUNCH_RECORD_OWNER });
        expect(file.candidate).toMatch(/^sha256:[0-9a-f]{64}$/);
        expect(file.verdicts).toEqual([{ occurrence: 'inf.1:o1', contentHash: o1.contentHash, verdict: 'CORRECT', correction: { move: 'WAKE_IN_A_STRANGE_PLACE', args: { waker: 'e.dante', place: 'e.forest' }, gloss } }]);

        // A correction that drops the gloss stores none.
        await setPatternCatalogueVerdict(ctx, { ...base, move: 'DEPART', args: { traveller: 'e.dante' }, gloss: null }, fixtureDeps);
        expect((await exportPatternCatalogueReview(ctx, { work: 'commedia' }, fixtureDeps)).verdicts[0].correction).toEqual({ move: 'DEPART', args: { traveller: 'e.dante' }, gloss: null });
    });

    it('refuses to export or set a verdict on a work with no reading committed', async () => {
        const { ctx } = await operator();
        await expect(exportPatternCatalogueReview(ctx, { work: 'odyssey' }, fixtureDeps)).rejects.toMatchObject({ status: 409, details: { reason: 'NO_READING' } });
    });

    it('the database refuses a verdict that is not one of three, or a correction without its code', async () => {
        const { account } = await operator();
        const hash = `sha256:${'b'.repeat(64)}`;
        const row = (data: Record<string, unknown>) => runWithoutRls({ reason: 'test' }, (db) => db.patternCatalogueReview.create({ data: { workspaceId: account.workspaceId, work: 'commedia', contentHash: hash, occurrenceKey: 'inf.1:o1', verdict: 'ACCEPT', ...data } as never }));
        await expect(row({ verdict: 'MAYBE' })).rejects.toThrow();
        await expect(row({ verdict: 'CORRECT' })).rejects.toThrow();
        await expect(row({ work: 'aeneid' })).rejects.toThrow();
        await expect(row({ contentHash: 'not a hash' })).rejects.toThrow();
    });
});

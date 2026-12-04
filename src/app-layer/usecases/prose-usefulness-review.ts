/**
 * THE PROSE-CHECK USEFULNESS REVIEW (Phase 5.H-b, roadmap 5.H item 3, D36): the OWNER spot-checks the rubric's label
 * on each of the 500 sampled findings and overrules any of them. A quality tool for the product's owner, not an author
 * feature: behind `PROSE_REVIEW` (on outside production unless set; in production only when set `on`; off, every
 * call is a 404), and `workspace.manage` (OWNER) — the route asks it, and so does each usecase here.
 *
 *   view      the frozen sample (`sample.json`, public-domain text), each finding with the rubric's label and
 *             criterion, the owner's overrule if any, and per rule the usefulness by the rubric alone and with the
 *             overrules applied (`report.ts`, the figures the test and the sampling script compute)
 *   overrule  set (USEFUL | NOT_USEFUL) or clear one finding's overrule; a key not in the sample is 400
 *             UNKNOWN_FINDING; audited PROSE_USEFULNESS_OVERRULED (the key and the label: no text)
 *   export    the workspace's overrules as `overrules.json`'s format, to commit beside the corpus: an exported
 *             overrule takes precedence over the rubric in `npm run prose:usefulness` and the usefulness test
 *
 * Nothing here reads author text or calls a model: the sample's text is public domain and committed.
 */
import { z } from 'zod';
import { env } from '@/env';
import type { WorkspaceRequestContext } from '@/app-layer/types';
import { logEvent } from '@/app-layer/events/audit';
import { assertPermission } from '@/app-layer/policies/permission.policy';
import { ProseUsefulnessRepository } from '@/app-layer/repositories/prose-usefulness.repository';
import { runInWorkspaceContext } from '@/lib/db/rls-middleware';
import { NotFoundError, ValidationError } from '@/lib/errors/types';
import { corpusBookInfo, CORPUS_BOOKS } from '@/lib/prose-checks/usefulness/books';
import { labelFindings, usefulnessByRule, USEFULNESS_BAR, type Overrule, type RuleUsefulness } from '@/lib/prose-checks/usefulness/report';
import { rubricLabel, type UsefulnessLabel } from '@/lib/prose-checks/usefulness/rubric';
import type { UsefulnessSample } from '@/lib/prose-checks/usefulness/sample';
import type { ProseReviewItemView, ProseReviewView } from '@/lib/prose-checks/usefulness/review-view';
import sampleJson from '@/lib/prose-checks/usefulness/sample.json';

const SAMPLE = sampleJson as unknown as UsefulnessSample;
const SAMPLE_KEYS: ReadonlySet<string> = new Set(SAMPLE.items.map((i) => i.key));

/** Is the review page on in this deployment (the header)? */
export function proseReviewEnabled(): boolean {
    const v = env.PROSE_REVIEW;
    if (v === 'on' || v === 'off') return v === 'on';
    return env.NODE_ENV !== 'production';
}

async function gate(ctx: WorkspaceRequestContext): Promise<void> {
    await assertPermission(ctx, 'workspace.manage');
    if (!proseReviewEnabled()) throw new NotFoundError('Not found.');
}

/** Characters of context shown each side of a finding. */
const CONTEXT_CHARS = 180;

export async function getProseUsefulnessReview(ctx: WorkspaceRequestContext): Promise<ProseReviewView> {
    await gate(ctx);
    const rows = await runInWorkspaceContext(ctx, (db) => ProseUsefulnessRepository.list(db, ctx.workspaceId, SAMPLE.items.length + 1));
    const overrules: Overrule[] = rows.filter((r) => SAMPLE_KEYS.has(r.sampleKey)).map((r) => ({ key: r.sampleKey, label: r.label === 'USEFUL' ? 'USEFUL' : 'NOT_USEFUL' }));
    const owner = new Map(overrules.map((o) => [o.key, o.label] as const));
    const inputs = SAMPLE.items.map((i) => ({ ...i, person: corpusBookInfo(i.bookId)?.person ?? null }));
    const items: ProseReviewItemView[] = inputs.map((i) => {
        const book = corpusBookInfo(i.bookId);
        return {
            id: i.id,
            key: i.key,
            book: { id: i.bookId, title: book?.title ?? i.bookId, author: book?.author ?? '', genre: book?.genre ?? '' },
            ruleId: i.ruleId,
            params: i.params,
            before: i.paragraph.slice(Math.max(0, i.at - CONTEXT_CHARS), i.at),
            matched: i.matched,
            after: i.paragraph.slice(i.end, i.end + CONTEXT_CHARS),
            rubric: rubricLabel(i),
            overrule: owner.get(i.key) ?? null,
        };
    });
    const rubricOnly = usefulnessByRule(labelFindings(inputs));
    const withOverrules = usefulnessByRule(labelFindings(inputs, overrules));
    const empty: RuleUsefulness = { labelled: 0, useful: 0, rate: null };
    return {
        rulesVersion: SAMPLE.rulesVersion,
        bar: USEFULNESS_BAR,
        items,
        byRule: Object.keys(SAMPLE.raised)
            .sort()
            .map((ruleId) => ({ ruleId, raised: SAMPLE.raised[ruleId], rubric: rubricOnly[ruleId] ?? empty, withOverrules: withOverrules[ruleId] ?? empty })),
        overrules: overrules.length,
    };
}

const OverruleInput = z.object({ key: z.string().min(1).max(120), label: z.enum(['USEFUL', 'NOT_USEFUL']).nullable() }).strict();

export async function setProseUsefulnessOverrule(ctx: WorkspaceRequestContext, input: unknown): Promise<{ key: string; overrule: UsefulnessLabel | null }> {
    await gate(ctx);
    const parsed = OverruleInput.parse(input);
    if (!SAMPLE_KEYS.has(parsed.key)) throw new ValidationError('That finding is not in the sample.', { reason: 'UNKNOWN_FINDING' });
    return runInWorkspaceContext(ctx, async (db) => {
        if (parsed.label === null) await ProseUsefulnessRepository.clear(db, ctx.workspaceId, parsed.key);
        else await ProseUsefulnessRepository.set(db, ctx.workspaceId, parsed.key, parsed.label);
        // AUDIT LAST (3.H): the key names a public-domain corpus finding; no text.
        await logEvent(ctx, { action: 'PROSE_USEFULNESS_OVERRULED', entityType: 'ProseUsefulnessReview', entityId: parsed.key, details: { label: parsed.label ?? 'CLEARED' } }, { db });
        return { key: parsed.key, overrule: parsed.label };
    });
}

/** The workspace's overrules in `tests/fixtures/prose-corpus/overrules.json`'s format. */
export async function exportProseUsefulnessOverrules(ctx: WorkspaceRequestContext): Promise<{ about: string; books: string[]; overrules: Overrule[] }> {
    await gate(ctx);
    const rows = await runInWorkspaceContext(ctx, (db) => ProseUsefulnessRepository.list(db, ctx.workspaceId, SAMPLE.items.length + 1));
    return {
        about: "The owner's overrules of the rubric's labels (Phase 5.H-b, roadmap 5.H item 3, D36), exported from the review page and committed as tests/fixtures/prose-corpus/overrules.json. Each takes precedence over the rubric's label in `npm run prose:usefulness` and in tests/unit/prose-checks/usefulness.test.ts. Keys are corpus finding keys; no author text.",
        books: CORPUS_BOOKS.map((b) => b.id),
        overrules: rows.filter((r) => SAMPLE_KEYS.has(r.sampleKey)).map((r) => ({ key: r.sampleKey, label: r.label === 'USEFUL' ? ('USEFUL' as const) : ('NOT_USEFUL' as const) })),
    };
}

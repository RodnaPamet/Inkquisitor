/**
 * A story plan for the integration suites (8.3b): the synthetic catalogue's patterns mounted in place of a real one,
 * and a plan in a book with one pattern laid over it, so every plan table holds a row (the plan, its pinned pattern,
 * its roles and their sources, its steps and its composed constraints), and the structure it proposes (8.4a), made
 * with the reviewed-table rule of development (so every kind the fixture's gaps ask for is made).
 */
import fs from 'node:fs';
import { addPattern, createPlan, type PlanDeps } from '@/app-layer/usecases/recombination-plans';
import { proposeStructure } from '@/app-layer/usecases/pattern-proposals';
import type { WorkspaceRequestContext } from '@/app-layer/types';
import type { CatalogueMount } from '@/lib/patterns/catalogue/mount';
import { parseCataloguePatterns } from '@/lib/patterns/catalogue/patterns-file';
import { FIXTURE_PATTERNS } from './pattern-catalogue';

/** The fixture patterns as a mounted catalogue; no work, evidence or record (the plan reads only its patterns). */
export function fixturePlanMount(): CatalogueMount {
    const parsed = parseCataloguePatterns(fs.readFileSync(FIXTURE_PATTERNS, 'utf8'));
    if (!parsed.ok) throw new Error('the fixture patterns do not parse');
    return { state: 'MOUNTED', catalogue: { patterns: parsed.file.patterns, works: [], evidence: [], shared: [], record: {} as never } } as CatalogueMount;
}

export const FIXTURE_PLAN_DEPS: PlanDeps = { mount: fixturePlanMount };

/** A plan titled after `tag`, with FixtureDescentWithAGuide laid over the book and its structure proposed. */
export async function seedPlan(ctx: WorkspaceRequestContext, bookId: string, tag: string): Promise<{ planId: string; version: number }> {
    const plan = await createPlan(ctx, bookId, { title: `Plan ${tag}` });
    const { version } = await addPattern(ctx, bookId, plan.id, { expectedVersion: plan.version, patternKey: 'FixtureDescentWithAGuide' }, FIXTURE_PLAN_DEPS);
    const { made } = await proposeStructure(ctx, bookId, plan.id, { strictTables: false });
    if (made === 0) throw new Error('the fixture plan proposed nothing');
    return { planId: plan.id, version };
}

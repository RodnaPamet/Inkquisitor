/**
 * Recombination plans (Phase 8.3; D55, D58, D63, D64) against the real database: the usecases and their refusals, the
 * version every change names, the bindings a deleted element or beat leaves lost (the cascade's SET NULL), the tables'
 * CHECKs and triggers, row-level security, and a check whose statements do not grow with the book.
 */
import fs from 'node:fs';
import { prisma } from '@/lib/db';
import { createBook } from '@/app-layer/usecases/books';
import { createElement, deleteElement } from '@/app-layer/usecases/bible-elements';
import { addPattern, bindRole, createPlan, deletePlan, getPlan, listPlans, removeLastPattern, repinPattern, setStep, updatePlan, type PlanDeps } from '@/app-layer/usecases/recombination-plans';
import { PLANS_PER_BOOK_MAX } from '@/app-layer/repositories/recombination-plan.repository';
import type { WorkspaceRequestContext } from '@/app-layer/types';
import type { CatalogueMount } from '@/lib/patterns/catalogue/mount';
import { parseCataloguePatterns } from '@/lib/patterns/catalogue/patterns-file';
import { FIXTURE_PATTERNS } from '../helpers/pattern-catalogue';
import { countStatements } from '../helpers/statement-count';
import { addMember, createAccount, createBareUser, workspaceCtx } from '../helpers/workspaces';

function fixtureMount(): CatalogueMount {
    const parsed = parseCataloguePatterns(fs.readFileSync(FIXTURE_PATTERNS, 'utf8'));
    if (!parsed.ok) throw new Error('the fixture patterns do not parse');
    return { state: 'MOUNTED', catalogue: { patterns: parsed.file.patterns, works: [], evidence: [], shared: [], record: {} as never } } as CatalogueMount;
}
const deps: PlanDeps = { mount: fixtureMount };

let ctx: WorkspaceRequestContext;
let other: WorkspaceRequestContext;
let reader: WorkspaceRequestContext;
let bookId: string;

beforeAll(async () => {
    const account = await createAccount({ workspaceName: 'Plans' });
    ctx = workspaceCtx(account);
    other = workspaceCtx(await createAccount({ workspaceName: 'Someone else' }));
    const user = await createBareUser();
    await addMember(account.workspaceId, user.id, 'READER');
    reader = workspaceCtx({ userId: user.id, workspaceId: account.workspaceId, workspaceSlug: account.workspaceSlug }, 'READER');
    bookId = (await createBook(ctx, { title: 'The crossing' })).id;
});

afterAll(async () => {
    await prisma.$disconnect();
});

async function freshPlan(title = 'A plan') {
    return createPlan(ctx, bookId, { title });
}

async function kindedElement(kinds: readonly string[], name: string) {
    return createElement(ctx, bookId, { kind: kinds[0] as never, name });
}

it('a plan composes a pattern, reads its roles and steps, and checks from its own rows', async () => {
    const plan = await freshPlan();
    const { version } = await addPattern(ctx, bookId, plan.id, { expectedVersion: plan.version, patternKey: 'FixtureDescentWithAGuide' }, deps);
    const view = await getPlan(ctx, bookId, plan.id, deps);
    expect(view.version).toBe(version);
    expect(view.patterns).toEqual([expect.objectContaining({ position: 1, patternKey: 'FixtureDescentWithAGuide', operator: null, pin: { state: 'CURRENT' } })]);
    expect(view.roles.map((r) => r.key).sort()).toEqual(['p1:guide', 'p1:realm', 'p1:traveller']);
    expect(view.steps.map((s) => s.key)).toEqual(['p1:offer', 'p1:descent']);
    expect(view.check.verdict).toBe('NO_VERDICT');
    expect(view.check.gaps.filter((g) => g.code === 'ROLE_UNBOUND')).toHaveLength(3);
    // With no catalogue mounted here, the pin reads "not assessed", never "changed", and the check still runs.
    const bare = await getPlan(ctx, bookId, plan.id, { mount: () => ({ state: 'NOT_PRESENT' }) });
    expect(bare.patterns[0].pin).toEqual({ state: 'NOT_ASSESSED', reason: 'CATALOGUE_NOT_PRESENT' });
    expect(bare.check.verdict).toBe('NO_VERDICT');
});

it('every change names the version it read: a stale one is 409 VERSION_CONFLICT and writes nothing', async () => {
    const plan = await freshPlan();
    const { version } = await updatePlan(ctx, bookId, plan.id, { expectedVersion: plan.version, notes: 'Later.' });
    expect(version).toBeGreaterThan(plan.version);
    await expect(updatePlan(ctx, bookId, plan.id, { expectedVersion: plan.version, title: 'Stale' })).rejects.toMatchObject({ status: 409, details: { reason: 'VERSION_CONFLICT', currentVersion: version } });
    expect((await getPlan(ctx, bookId, plan.id, deps)).title).toBe('A plan');
    await expect(addPattern(ctx, bookId, plan.id, { expectedVersion: plan.version, patternKey: 'FixtureLeading' }, deps)).rejects.toMatchObject({ status: 409 });
    expect((await getPlan(ctx, bookId, plan.id, deps)).patterns).toEqual([]);
});

it('binding takes only an element of a kind the role takes, and a deleted element or beat is lost, not forgotten', async () => {
    const plan = await freshPlan();
    let { version } = await addPattern(ctx, bookId, plan.id, { expectedVersion: plan.version, patternKey: 'FixtureDescentWithAGuide' }, deps);
    const view = await getPlan(ctx, bookId, plan.id, deps);
    const traveller = view.roles.find((r) => r.key === 'p1:traveller')!;
    const wrongKind = ['WORLD_RULE', 'OBJECT', 'SETTING', 'FACTION', 'CHARACTER'].find((k) => !traveller.kinds.includes(k as never))!;
    const wrong = await kindedElement([wrongKind], 'The underworld');
    await expect(bindRole(ctx, bookId, plan.id, { expectedVersion: version, roleKey: 'p1:traveller', elementId: wrong.id })).rejects.toMatchObject({ status: 400, details: { reason: 'ROLE_KIND' } });
    const kiri = await kindedElement(traveller.kinds, 'Kiri');
    ({ version } = await bindRole(ctx, bookId, plan.id, { expectedVersion: version, roleKey: 'p1:traveller', elementId: kiri.id }));
    const beat = await createElement(ctx, bookId, { kind: 'PLOT_BEAT', name: 'She goes down' });
    ({ version } = await setStep(ctx, bookId, plan.id, { expectedVersion: version, stepKey: 'p1:descent', beatId: beat.id }));
    await expect(setStep(ctx, bookId, plan.id, { expectedVersion: version, stepKey: 'p1:offer', beatId: kiri.id })).rejects.toMatchObject({ status: 400, details: { reason: 'NOT_A_BEAT' } });
    await expect(setStep(ctx, bookId, plan.id, { expectedVersion: version, stepKey: 'p1:offer', beatId: beat.id, skipped: true })).rejects.toMatchObject({ details: { reason: 'SKIPPED_WITH_BEAT' } });

    await deleteElement(ctx, bookId, kiri.id);
    await deleteElement(ctx, bookId, beat.id);
    const after = await getPlan(ctx, bookId, plan.id, deps);
    // The cascade's SET NULL bumped the plan, so a page that read it before is refused.
    expect(after.version).toBeGreaterThan(version);
    expect(after.roles.find((r) => r.key === 'p1:traveller')).toMatchObject({ element: null, elementLost: true });
    expect(after.steps.find((s) => s.key === 'p1:descent')).toMatchObject({ beat: null, beatLost: true });
    expect(after.check.gaps).toEqual(expect.arrayContaining([{ code: 'ROLE_UNBOUND', role: 'p1:traveller', elementLost: true }]));
    // The author's own unbind is not a loss.
    const guide = after.roles.find((r) => r.key === 'p1:guide')!;
    const ada = await kindedElement(guide.kinds, 'Ada');
    const v = (await bindRole(ctx, bookId, plan.id, { expectedVersion: after.version, roleKey: 'p1:guide', elementId: ada.id })).version;
    await bindRole(ctx, bookId, plan.id, { expectedVersion: v, roleKey: 'p1:guide', elementId: null });
    expect((await getPlan(ctx, bookId, plan.id, deps)).roles.find((r) => r.key === 'p1:guide')).toMatchObject({ element: null, elementLost: false });
});

it('patterns join by CHAIN or OVERLAY, only the last is removed, and keys never move', async () => {
    const plan = await freshPlan();
    let { version } = await addPattern(ctx, bookId, plan.id, { expectedVersion: plan.version, patternKey: 'FixtureDescentWithAGuide' }, deps);
    await expect(addPattern(ctx, bookId, plan.id, { expectedVersion: version, patternKey: 'FixtureLeading' }, deps)).rejects.toMatchObject({ status: 400, details: { reason: 'COMPOSITION_INVALID' } });
    ({ version } = await addPattern(ctx, bookId, plan.id, { expectedVersion: version, patternKey: 'FixtureLeading', operator: 'OVERLAY', shares: [{ role: 'guide', planRole: 'p1:guide' }] }, deps));
    let view = await getPlan(ctx, bookId, plan.id, deps);
    expect(view.patterns.map((p) => [p.position, p.operator])).toEqual([[1, null], [2, 'OVERLAY']]);
    const shared = view.roles.find((r) => r.key === 'p1:guide')!;
    expect(shared.sources.map((s) => [s.position, s.role])).toEqual([[1, 'guide'], [2, 'guide']]);
    expect(view.roles.some((r) => r.key === 'p2:guide')).toBe(false);
    const keysBefore = view.roles.map((r) => r.key).filter((k) => k.startsWith('p1:')).sort();
    ({ version } = await removeLastPattern(ctx, bookId, plan.id, String(view.version), deps));
    view = await getPlan(ctx, bookId, plan.id, deps);
    expect(view.patterns.map((p) => p.position)).toEqual([1]);
    expect(view.roles.map((r) => r.key).sort()).toEqual(keysBefore);
    expect(view.roles.find((r) => r.key === 'p1:guide')!.sources).toEqual([expect.objectContaining({ position: 1, role: 'guide' })]);
    await expect(repinPattern(ctx, bookId, plan.id, { expectedVersion: version, position: 1 }, deps)).rejects.toMatchObject({ status: 409, details: { reason: 'PATTERN_NOT_CHANGED' } });
});

it('a reader reads and changes nothing; another workspace sees no plan at all', async () => {
    const plan = await freshPlan('Readable');
    await expect(listPlans(reader, bookId)).resolves.toMatchObject({ canCreate: false });
    await expect(getPlan(reader, bookId, plan.id, deps)).resolves.toMatchObject({ canChange: false });
    await expect(createPlan(reader, bookId, { title: 'No' })).rejects.toMatchObject({ status: 403 });
    await expect(updatePlan(reader, bookId, plan.id, { expectedVersion: plan.version, title: 'No' })).rejects.toMatchObject({ status: 403 });
    await expect(getPlan(other, bookId, plan.id, deps)).rejects.toMatchObject({ status: 404 });
});

it('binding a role while its element is being deleted never deadlocks (40P01)', async () => {
    for (let i = 0; i < 5; i++) {
        const plan = await freshPlan(`Race ${i}`);
        const { version } = await addPattern(ctx, bookId, plan.id, { expectedVersion: plan.version, patternKey: 'FixtureLeading' }, deps);
        const role = (await getPlan(ctx, bookId, plan.id, deps)).roles[0];
        const element = await kindedElement(role.kinds, `Racer ${i}`);
        const outcomes = await Promise.allSettled([bindRole(ctx, bookId, plan.id, { expectedVersion: version, roleKey: role.key, elementId: element.id }), deleteElement(ctx, bookId, element.id)]);
        for (const o of outcomes) if (o.status === 'rejected') expect(String((o.reason as { code?: string; message?: string }).code ?? (o.reason as Error).message)).not.toMatch(/40P01|deadlock/i);
        // Whichever went first, the role is not left bound to an element that is gone.
        const after = await getPlan(ctx, bookId, plan.id, deps);
        expect(after.roles.find((r) => r.key === role.key)!.element).toBeNull();
    }
});

it('a book holds at most PLANS_PER_BOOK_MAX plans, and a deleted one makes room', async () => {
    const book = (await createBook(ctx, { title: 'Full of plans' })).id;
    const made: { id: string; version: number }[] = [];
    for (let i = 0; i < PLANS_PER_BOOK_MAX; i++) made.push(await createPlan(ctx, book, { title: `Plan ${i}` }));
    await expect(createPlan(ctx, book, { title: 'One more' })).rejects.toMatchObject({ status: 409, details: { reason: 'PLANS_FULL', max: PLANS_PER_BOOK_MAX } });
    await deletePlan(ctx, book, made[0].id, String(made[0].version));
    await expect(createPlan(ctx, book, { title: 'One more' })).resolves.toMatchObject({ version: 1 });
});

it('a pinned pattern never changes in place, and the CHECKs hold a step that is skipped and realized at once', async () => {
    const plan = await freshPlan();
    await addPattern(ctx, bookId, plan.id, { expectedVersion: plan.version, patternKey: 'FixtureLeading' }, deps);
    await expect(prisma.recombinationPlanPattern.updateMany({ where: { planId: plan.id }, data: { pin: `FixtureLeading@sha256:${'0'.repeat(64)}` } })).rejects.toThrow(/RECOMBINATION_PIN_FIXED/);
    const beat = await createElement(ctx, bookId, { kind: 'PLOT_BEAT', name: 'A beat' });
    await expect(prisma.recombinationStep.updateMany({ where: { planId: plan.id }, data: { beatId: beat.id, skipped: true } })).rejects.toThrow();
    const character = await createElement(ctx, bookId, { kind: 'CHARACTER', name: 'Not a beat' });
    await expect(prisma.recombinationStep.updateMany({ where: { planId: plan.id }, data: { beatId: character.id } })).rejects.toThrow();
});

it('the check reads what the plan names: its statements are the same for a small book and a larger one', async () => {
    const countFor = async (extra: number) => {
        const book = (await createBook(ctx, { title: `Sized ${extra}` })).id;
        for (let i = 0; i < extra; i++) await createElement(ctx, book, { kind: 'PLOT_BEAT', name: `Beat ${i}` });
        const plan = await createPlan(ctx, book, { title: 'Sized' });
        let { version } = await addPattern(ctx, book, plan.id, { expectedVersion: plan.version, patternKey: 'FixtureDescentWithAGuide' }, deps);
        const beat = await createElement(ctx, book, { kind: 'PLOT_BEAT', name: 'The descent' });
        ({ version } = await setStep(ctx, book, plan.id, { expectedVersion: version, stepKey: 'p1:descent', beatId: beat.id }));
        const offerBeat = await createElement(ctx, book, { kind: 'PLOT_BEAT', name: 'The offer' });
        ({ version } = await setStep(ctx, book, plan.id, { expectedVersion: version, stepKey: 'p1:offer', beatId: offerBeat.id }));
        const view = await getPlan(ctx, book, plan.id, deps);
        // The pattern orders its steps in the TELLING only; no scene is linked to either beat, so that is not assessed.
        expect(view.check.constraints.map((k) => k.result)).toContainEqual({ state: 'NOT_ASSESSED', reason: 'NO_LINKED_SCENES' });
        return (await countStatements(() => getPlan(ctx, book, plan.id, deps))).count;
    };
    expect(await countFor(40)).toBe(await countFor(2));
});

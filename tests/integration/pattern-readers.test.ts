/**
 * Subphase 8.3, deploy 1 of 2 (D55, D59, 7.H item 10), and 8.4: a PATTERN version names its plan step and pin, and only
 * it does (on an element's version and a relation's), and the step is one of its own book (8.4's trigger); a stored
 * `generatorsOff` may name PATTERNS, which 8.3's release read and dropped and 8.4b runs; and the two version writers write a PATTERN
 * version only with its step and pin, and no other version with either.
 */
import { randomUUID } from 'node:crypto';
import { prisma } from '@/lib/db';
import { runInWorkspaceContext } from '@/lib/db/rls-middleware';
import { BibleElementRepository } from '@/app-layer/repositories/bible.repository';
import { recordVersion } from '@/app-layer/usecases/bible-common';
import { createBook } from '@/app-layer/usecases/books';
import { createElement } from '@/app-layer/usecases/bible-elements';
import { addRelation } from '@/app-layer/usecases/bible-relations';
import { getWorkspaceInterviewDefaults } from '@/app-layer/usecases/interview-defaults';
import { createAccount, workspaceCtx } from '../helpers/workspaces';
import { seedPlan } from '../helpers/recombination-plans';


afterAll(async () => {
    await prisma.$disconnect();
});

async function fixture() {
    const ctx = workspaceCtx(await createAccount());
    const bookId = (await createBook(ctx, { title: 'The plan' })).id;
    const a = await createElement(ctx, bookId, { kind: 'CHARACTER', name: 'Ilse' });
    const b = await createElement(ctx, bookId, { kind: 'CHARACTER', name: 'Oren' });
    const relation = await addRelation(ctx, bookId, { fromElementId: a.id, toElementId: b.id, type: 'related_to' });
    const { planId } = await seedPlan(ctx, bookId, 'readers');
    const step = await prisma.recombinationStep.findFirstOrThrow({ where: { planId }, select: { id: true } });
    // A step of another book of the same workspace: a PATTERN version may not name it.
    const otherBook = (await createBook(ctx, { title: 'Another' })).id;
    const other = await seedPlan(ctx, otherBook, 'readers-other');
    const otherStep = await prisma.recombinationStep.findFirstOrThrow({ where: { planId: other.planId }, select: { id: true } });
    return { ctx, bookId, elementId: a.id, relationId: relation.id, stepId: step.id, otherStepId: otherStep.id };
}

/** A copy of the newest version of the row `where` names, as the owning role, with `source` and the two columns set. */
async function copyVersion(table: 'BibleEntryVersion' | 'BibleRelationVersion', owner: 'elementId' | 'relationId', ownerId: string, source: string, step: string | null, pin: string | null) {
    return prisma.$executeRawUnsafe(
        `INSERT INTO "${table}" ("id", "workspaceId", "bookId", "${owner}", "versionNumber", "snapshot", "source", "sourcePatternStepId", "sourcePatternPin")
         SELECT $1, "workspaceId", "bookId", "${owner}", "versionNumber" + 1, "snapshot", $2::"BibleVersionSource", $3, $4
         FROM "${table}" WHERE "${owner}" = $5 ORDER BY "versionNumber" DESC LIMIT 1`,
        randomUUID(),
        source,
        step,
        pin,
        ownerId,
    );
}

describe('a PATTERN version names its plan step and pin, and only it does (8.3, deploy 1)', () => {
    it.each([
        ['BibleEntryVersion', 'elementId'],
        ['BibleRelationVersion', 'relationId'],
    ] as const)('on %s', async (table, owner) => {
        const f = await fixture();
        const id = owner === 'elementId' ? f.elementId : f.relationId;
        await expect(copyVersion(table, owner, id, 'PATTERN', null, null)).rejects.toThrow(/pattern_names_step/);
        await expect(copyVersion(table, owner, id, 'PATTERN', f.stepId, null)).rejects.toThrow(/pattern_names_step/);
        await expect(copyVersion(table, owner, id, 'MANUAL', f.stepId, 'journey@sha256:abc')).rejects.toThrow(/pattern_names_step/);
        // 8.4: the step is a plan step of the version's own book, whoever writes it.
        await expect(copyVersion(table, owner, id, 'PATTERN', 'step-1', 'journey@sha256:abc')).rejects.toThrow(/PATTERN_STEP_OF_BOOK/);
        await expect(copyVersion(table, owner, id, 'PATTERN', f.otherStepId, 'journey@sha256:abc')).rejects.toThrow(/PATTERN_STEP_OF_BOOK/);
        expect(await copyVersion(table, owner, id, 'PATTERN', f.stepId, 'journey@sha256:abc')).toBe(1);
        expect(await copyVersion(table, owner, id, 'MANUAL', null, null)).toBe(1);
    });

    it('the element version writer writes PATTERN only with its step and pin, and no other source with either', async () => {
        const f = await fixture();
        const before = await prisma.bibleEntryVersion.count({ where: { elementId: f.elementId } });
        const write = (meta: Parameters<typeof recordVersion>[4]) =>
            runInWorkspaceContext(f.ctx, async (db) => {
                await BibleElementRepository.lock(db, f.elementId);
                return recordVersion(db, f.ctx, f.bookId, f.elementId, meta);
            });
        await expect(write({ source: 'PATTERN' })).rejects.toMatchObject({ details: { reason: 'VERSION_SOURCE_PATTERN' } });
        await expect(write({ source: 'MANUAL', sourcePattern: { stepId: f.stepId, pin: 'Journey@sha256:' + 'a'.repeat(64) } })).rejects.toMatchObject({ details: { reason: 'VERSION_SOURCE_PATTERN' } });
        expect(await prisma.bibleEntryVersion.count({ where: { elementId: f.elementId } })).toBe(before);
        const v = await write({ source: 'PATTERN', sourcePattern: { stepId: f.stepId, pin: 'Journey@sha256:' + 'a'.repeat(64) } });
        expect(await prisma.bibleEntryVersion.findUniqueOrThrow({ where: { id: v.id }, select: { source: true, sourcePatternStepId: true, sourcePatternPin: true } })).toEqual({ source: 'PATTERN', sourcePatternStepId: f.stepId, sourcePatternPin: 'Journey@sha256:' + 'a'.repeat(64) });
    });
});

describe('a stored generatorsOff may name PATTERNS (8.3, deploy 1; run since 8.4b)', () => {
    it('the CHECKs take it, at most five of six, and the list is read as stored', async () => {
        const f = await fixture();
        const set = (list: unknown) =>
            prisma.$executeRawUnsafe(
                `INSERT INTO "WorkspaceInterviewDefaults" ("workspaceId", "generatorsOff", "updatedAt") VALUES ($1, $2::jsonb, now())
                 ON CONFLICT ("workspaceId") DO UPDATE SET "generatorsOff" = EXCLUDED."generatorsOff"`,
                f.ctx.workspaceId,
                JSON.stringify(list),
            );
        await expect(set(['FRONTIER', 'LADDER', 'RELATIONS', 'SOURCES', 'CONTINUITY', 'PATTERNS'])).rejects.toThrow(/generators_off_known/);
        await expect(set(['SOMETHING'])).rejects.toThrow(/generators_off_known/);
        await set(['LADDER', 'PATTERNS']);
        expect((await getWorkspaceInterviewDefaults(f.ctx)).stored.generatorsOff).toEqual(['LADDER', 'PATTERNS']);
        // Five of six leaves the plan's generator on: 8.3's release read this as unset, 8.4b runs it.
        await set(['FRONTIER', 'LADDER', 'RELATIONS', 'SOURCES', 'CONTINUITY']);
        expect((await getWorkspaceInterviewDefaults(f.ctx)).stored.generatorsOff).toEqual(['FRONTIER', 'LADDER', 'RELATIONS', 'SOURCES', 'CONTINUITY']);
    });
});

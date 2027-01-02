/**
 * Subphase 8.3, deploy 1 of 2 (D55, D59, 7.H item 10): the database already holds what 8.4 will write, and this release
 * reads it. A PATTERN version names its plan step and pin, and only it does (on an element's version and a relation's);
 * a stored `generatorsOff` may name PATTERNS, which this release reads and drops; and the two version writers refuse a
 * PATTERN version until 8.4 gives them the columns.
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


afterAll(async () => {
    await prisma.$disconnect();
});

async function fixture() {
    const ctx = workspaceCtx(await createAccount());
    const bookId = (await createBook(ctx, { title: 'The plan' })).id;
    const a = await createElement(ctx, bookId, { kind: 'CHARACTER', name: 'Ilse' });
    const b = await createElement(ctx, bookId, { kind: 'CHARACTER', name: 'Oren' });
    const relation = await addRelation(ctx, bookId, { fromElementId: a.id, toElementId: b.id, type: 'related_to' });
    return { ctx, bookId, elementId: a.id, relationId: relation.id };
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
        await expect(copyVersion(table, owner, id, 'PATTERN', 'step-1', null)).rejects.toThrow(/pattern_names_step/);
        await expect(copyVersion(table, owner, id, 'MANUAL', 'step-1', 'journey@sha256:abc')).rejects.toThrow(/pattern_names_step/);
        expect(await copyVersion(table, owner, id, 'PATTERN', 'step-1', 'journey@sha256:abc')).toBe(1);
        expect(await copyVersion(table, owner, id, 'MANUAL', null, null)).toBe(1);
    });

    it('the element version writer refuses PATTERN until 8.4, writing nothing', async () => {
        const f = await fixture();
        const before = await prisma.bibleEntryVersion.count({ where: { elementId: f.elementId } });
        await expect(
            runInWorkspaceContext(f.ctx, async (db) => {
                await BibleElementRepository.lock(db, f.elementId);
                return recordVersion(db, f.ctx, f.bookId, f.elementId, { source: 'PATTERN' });
            }),
        ).rejects.toMatchObject({ details: { reason: 'VERSION_SOURCE_PATTERN' } });
        expect(await prisma.bibleEntryVersion.count({ where: { elementId: f.elementId } })).toBe(before);
    });
});

describe('a stored generatorsOff may name PATTERNS (8.3, deploy 1)', () => {
    it('the CHECKs take it, at most five of six, and this release reads the list without it', async () => {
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
        expect((await getWorkspaceInterviewDefaults(f.ctx)).stored.generatorsOff).toEqual(['LADDER']);
        // Five of six is a setting 8.4 may write; this release runs none of the generators it leaves on, so reads it as unset.
        await set(['FRONTIER', 'LADDER', 'RELATIONS', 'SOURCES', 'CONTINUITY']);
        expect((await getWorkspaceInterviewDefaults(f.ctx)).stored.generatorsOff).toBeNull();
    });
});

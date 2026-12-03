/**
 * Phase 5.H-a (issue #71): backdate a deleted scene past its 30-day window, as the superuser (for app_user the
 * database stamps `deletedAt` with its own clock), so a test can run the purge over it.
 */
import { runWithoutRls } from '@/lib/db/rls-middleware';
import { purgeDeletedScenes } from '@/app-layer/usecases/scene-purge';

export async function backdateSceneDeletion(sceneId: string, days = 31): Promise<void> {
    await runWithoutRls({ reason: 'test' }, (db) => db.$executeRaw`UPDATE "ManuscriptScene" SET "deletedAt" = (now() AT TIME ZONE 'UTC') - make_interval(days => ${days}) WHERE "id" = ${sceneId} AND "deletedAt" IS NOT NULL`);
}

/** Backdate, then purge (every due scene); the purge's result. */
export async function purgeScene(sceneId: string) {
    await backdateSceneDeletion(sceneId);
    return purgeDeletedScenes();
}

/** Backdate a deleted chapter, and the scenes its deletion hid, past the window (the D36 addendum, decision D). */
export async function backdateChapterDeletion(chapterId: string, days = 31): Promise<void> {
    await runWithoutRls({ reason: 'test' }, async (db) => {
        await db.$executeRaw`UPDATE "ManuscriptChapter" SET "deletedAt" = (now() AT TIME ZONE 'UTC') - make_interval(days => ${days}) WHERE "id" = ${chapterId} AND "deletedAt" IS NOT NULL`;
        await db.$executeRaw`UPDATE "ManuscriptScene" SET "deletedAt" = (now() AT TIME ZONE 'UTC') - make_interval(days => ${days}) WHERE "chapterId" = ${chapterId} AND "deletedWith" = 'CHAPTER'`;
    });
}

/** Backdate a deleted part, and the chapters and scenes its deletion hid, past the window. */
export async function backdatePartDeletion(partId: string, days = 31): Promise<void> {
    await runWithoutRls({ reason: 'test' }, async (db) => {
        await db.$executeRaw`UPDATE "ManuscriptPart" SET "deletedAt" = (now() AT TIME ZONE 'UTC') - make_interval(days => ${days}) WHERE "id" = ${partId} AND "deletedAt" IS NOT NULL`;
        await db.$executeRaw`UPDATE "ManuscriptChapter" SET "deletedAt" = (now() AT TIME ZONE 'UTC') - make_interval(days => ${days}) WHERE "partId" = ${partId} AND "deletedWith" = 'PART'`;
        await db.$executeRaw`UPDATE "ManuscriptScene" s SET "deletedAt" = (now() AT TIME ZONE 'UTC') - make_interval(days => ${days}) FROM "ManuscriptChapter" c WHERE s."chapterId" = c."id" AND c."partId" = ${partId} AND s."deletedWith" = 'PART'`;
    });
}

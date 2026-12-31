/**
 * A PACK'S RECORD IS REPLAYED WITH NO TRANSACTION OPEN. The first session of a process replays every pack it may mount:
 * for a whole book seconds of work, and inside the start's transaction it ran past that transaction's ten seconds on a
 * busy machine. Where the work is done is counted here, never how long it takes; and this file is a process of its own, so
 * nothing was replayed before.
 */
let open = 0;
const replays: { pack: string; inTransaction: boolean }[] = [];
jest.mock('@/lib/db/rls-middleware', () => {
    const real = jest.requireActual<typeof import('@/lib/db/rls-middleware')>('@/lib/db/rls-middleware');
    return {
        ...real,
        runInWorkspaceContext: (async (ctx, run, ...rest) =>
            real.runInWorkspaceContext(
                ctx,
                async (db) => {
                    open += 1;
                    try {
                        return await run(db);
                    } finally {
                        open -= 1;
                    }
                },
                ...rest,
            )) as typeof real.runInWorkspaceContext,
    };
});
jest.mock('@/lib/interview/pack-evaluation', () => {
    const real = jest.requireActual<typeof import('@/lib/interview/pack-evaluation')>('@/lib/interview/pack-evaluation');
    return {
        ...real,
        checkPackRecord: ((raw, file, registry) => {
            replays.push({ pack: file.name, inTransaction: open > 0 });
            return real.checkPackRecord(raw, file, registry);
        }) as typeof real.checkPackRecord,
    };
});

import { prisma } from '@/lib/db';
import { SHIPPED_GAME_KINDS } from '@/lib/bible/kinds';
import { craftPackName } from '@/lib/interview/packs';
import { createElement } from '@/app-layer/usecases/bible-elements';
import { createBook } from '@/app-layer/usecases/books';
import { startInterview } from '@/app-layer/usecases/interviews';
import { fakeGenerator } from '../helpers/fake-question-generator';
import { createAccount, workspaceCtx } from '../helpers/workspaces';

afterAll(() => prisma.$disconnect());

it('the first whole-book session of a process replays each pack once, before its transaction', async () => {
    const ctx = workspaceCtx(await createAccount());
    const book = await createBook(ctx, { title: 'The First Session' });
    await createElement(ctx, book.id, { kind: 'CHARACTER', name: 'Ada' });
    replays.length = 0;
    const view = await startInterview(ctx, book.id, { scope: 'BOOK', depth: 1, detail: 1, personaKeys: ['socratic'] }, { generator: fakeGenerator(), embedder: null });
    const pinned = view.session.packs!.map((p) => p.name).sort();
    expect(pinned.length).toBeGreaterThan(10);
    // 12.5a: the packs are named before the project is read, so a whole-book start also replays a game's sixteen (a
    // game's own first session then replays nothing in its transaction); each pack once, and every pinned one.
    const replayed = replays.map((r) => r.pack);
    expect(new Set(replayed).size).toBe(replayed.length);
    expect(pinned.filter((name) => !replayed.includes(name))).toEqual([]);
    expect(replayed.filter((name) => !pinned.includes(name)).sort()).toEqual([...SHIPPED_GAME_KINDS.map((k) => craftPackName(k)), 'game-relations'].sort());
    expect(replays.filter((r) => r.inTransaction)).toEqual([]);
}, 60_000);

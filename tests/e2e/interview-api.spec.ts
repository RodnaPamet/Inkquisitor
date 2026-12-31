import { expect, test } from '@playwright/test';
import { signUp } from './helpers';

/**
 * The interview API against the production build (Phase 2.2; since 2.3 under
 * decision D11). Production mounts an interview pack only on a REAL MODEL's
 * evaluation record; since 2026-12-18 every pack carries one (the `Evals`
 * workflow's), so every pack mounts and the packs endpoint says so per pack.
 * This server runs with the kill switch on, so an interview starts and pauses
 * KILL_SWITCH before any call, never a round run without the model. A scope
 * with nothing to ask about is refused before the packs are asked. (No UI:
 * that is 2.4.)
 */

const GAME_CRAFT = ['core_loop', 'system', 'mechanic', 'resource', 'ability', 'item', 'enemy', 'level', 'encounter', 'quest', 'asset'].map((k) => `craft-${k}`);

test('a production server mounts every book pack on its real-model record, and refuses a game’s structural ones; with the kill switch on an interview starts paused', async ({ page }) => {
    const slug = await signUp(page);
    const api = page.request;
    const base = `/api/w/${slug}/books`;
    const bookId = (await (await api.post(base, { data: { title: 'The Tuner’s Year' } })).json()).book.id as string;
    const elementId = (await (await api.post(`${base}/${bookId}/elements`, { data: { kind: 'CHARACTER', name: 'Aurel Pask' } })).json()).element.id as string;

    const started = await api.post(`${base}/${bookId}/interviews`, { data: { scope: 'ELEMENT', elementId, depth: 2, detail: 3, personaKeys: ['socratic'] } });
    expect(started.status()).toBe(201);
    expect((await started.json()).interview.session).toMatchObject({ status: 'PAUSED', stopReason: 'KILL_SWITCH' });

    const empty = await api.post(`${base}/${bookId}/interviews`, { data: { scope: 'KIND', kind: 'FACTION' } });
    expect(empty.status()).toBe(400);
    expect((await empty.json()).error.details).toMatchObject({ reason: 'SCOPE_EMPTY' });

    const list = await api.get(`${base}/${bookId}/interviews`);
    expect(list.status()).toBe(200);
    expect((await list.json()).sessions).toHaveLength(1);

    const packs = await api.get(`/api/w/${slug}/interview-packs`);
    expect(packs.status()).toBe(200);
    const body = await packs.json();
    // Six personas, the book-level panel's three (Phase 4.3), sixteen craft packs, the relations pack (Phase 3.3) and the
    // scene pack beside it (Phase 5.3, "Grill me on this scene"): a book's 27, every one mounted. A game's sixteen (12.5a:
    // four voices, eleven craft packs and its relations pack) are listed too, refused until a model's record lands.
    expect(body).toMatchObject({ recordMode: 'model', mountable: 27, total: 43 });
    type Listed = { name: string; refusal: { reason: string } | null };
    const all: Listed[] = [...body.personas, ...body.craft, ...body.relations];
    const game = (p: Listed) => p.name.startsWith('persona-game-') || p.name === 'game-relations' || GAME_CRAFT.includes(p.name);
    expect(all.filter((p) => !game(p)).every((p) => p.refusal === null)).toBe(true);
    expect(all.filter(game).map((p) => p.refusal?.reason)).toEqual(Array(16).fill('STRUCTURAL_RECORD_REFUSED'));
    expect(body.personas).toHaveLength(13);
    expect(body.relations).toHaveLength(3);
});

test('the dial defaults: a workspace layer and a book layer, resolved book over workspace', async ({ page }) => {
    const slug = await signUp(page);
    const api = page.request;
    const bookId = (await (await api.post(`/api/w/${slug}/books`, { data: { title: 'Defaults' } })).json()).book.id as string;

    const ws = await api.put(`/api/w/${slug}/interview-defaults`, { data: { depth: 4, personaKeys: ['gentle-mentor', 'target-reader'] } });
    expect(ws.status()).toBe(200);
    const book = await api.put(`/api/w/${slug}/books/${bookId}/interview-defaults`, { data: { depth: 2, preferChoice: true } });
    expect(book.status()).toBe(200);
    const read = await (await api.get(`/api/w/${slug}/books/${bookId}/interview-defaults`)).json();
    expect(read.defaults).toMatchObject({
        effective: { depth: 2, detail: 3, personaKeys: ['gentle-mentor', 'target-reader'], offerRecommended: true, preferChoice: true },
        sources: { depth: 'book', detail: 'code', personaKeys: 'workspace', offerRecommended: 'code', preferChoice: 'book' },
        // Phase 4.4: the round budget is the session length's (four rounds by default), no longer the depth's.
        effects: { roundBudget: 4, generationCallsPerRound: 2 },
    });
    const bad = await api.put(`/api/w/${slug}/interview-defaults`, { data: { personaKeys: ['socratic', 'socratic'] } });
    expect(bad.status()).toBe(400);
});

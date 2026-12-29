/**
 * THE DEMONSTRATION GAME (12.4, D74), made through the ordinary usecases: one level and its setting, two characters, one
 * item, one ability, and one locked door. The structure checks (12.7), the kit's start (14.3) and the slice read it, so
 * its shape is part of what they test: add beside it, never change what is here.
 *
 *   THE DROWNED VAULT (LEVEL, where play begins) ── set in ──> the setting of the same story
 *        │  leads to, needing the Bell Key OR the Deep Breath        <── the locked door
 *        ▼
 *   the Bell Gallery (LEVEL, an ending)
 *
 * A door is a link from one level to another, so it needs something on its far side: the gallery is that and nothing
 * more (its goal, and that play may end there). The key lies in the vault; the key and the ability each open the
 * gallery, and `needs` on the door says how the two combine.
 */
import type { WorkspaceRequestContext } from '@/app-layer/types';
import { createElement } from '@/app-layer/usecases/bible-elements';
import { addRelation, saveRelationFields } from '@/app-layer/usecases/bible-relations';
import { createBook } from '@/app-layer/usecases/books';

export interface SeededGame {
    gameId: string;
    /** The level play begins in, with every figure filled. */
    levelId: string;
    settingId: string;
    /** She plays; he keeps the door. */
    maraId: string;
    orenId: string;
    /** The key: `item_role` key, found in the level. */
    itemId: string;
    abilityId: string;
    /** The door's far side. */
    beyondId: string;
    /** The locked door: `leads_to`, its `needs` any of the item and the ability. */
    doorId: string;
}

/** The switch that lets a game be made is the caller's (`GAME=on`, 12.1). */
export async function seedGame(ctx: WorkspaceRequestContext, title = 'The Drowned Bell'): Promise<SeededGame> {
    const gameId = (await createBook(ctx, { title, medium: 'GAME' })).id;
    const make = async (kind: string, name: string, fields: Record<string, unknown>, summary: string | null = null) =>
        (await createElement(ctx, gameId, { kind, name, summary, fields: Object.entries(fields).map(([key, value]) => ({ key, value })) })).id;
    const link = async (fromElementId: string, toElementId: string, type: string, fields: Record<string, unknown> = {}) => {
        const id = (await addRelation(ctx, gameId, { fromElementId, toElementId, type })).id;
        const values = Object.entries(fields).map(([key, value]) => ({ key, value }));
        if (values.length > 0) await saveRelationFields(ctx, gameId, id, { baseVersion: 1, fields: values });
        return id;
    };

    const settingId = await make('SETTING', 'The flooded chapel', {}, 'A chapel the river took, its bell still hanging under the water.');
    const maraId = await make('CHARACTER', 'Mara Quell', {}, 'A diver who grew up on the quay.');
    const orenId = await make('CHARACTER', 'Oren', {}, 'The last ringer. He will not go down again.');
    const levelId = await make('LEVEL', 'The Drowned Vault', {
        shown_name: 'The Vault',
        goal: 'Find a way up to the bell.',
        path: '<p>Down the broken stair, through the nave, and up to the gallery door.</p>',
        pacing: 'Quiet, then short of air, then quiet again.',
        play_minutes: 12.5,
        width_metres: 18,
        length_metres: 42,
        height_metres: 9.5,
        place_type: 'indoor',
        flow_role: 'start',
    });
    const beyondId = await make('LEVEL', 'The Bell Gallery', { goal: 'Ring the bell.', flow_role: 'ending' });
    const itemId = await make('ITEM', 'Bell Key', { shown_name: 'Bell Key', shown_text: 'Green with age, and heavier than it looks.', use: 'Turns the lock of the gallery door.', item_role: 'key', rarity: 'unique', stack_limit: 1, weight_kg: 0.4 });
    const abilityId = await make('ABILITY', 'Deep Breath', { shown_name: 'Deep Breath', effect: 'Swim the flooded shaft that comes up behind the gallery door.', cooldown_seconds: 30, use_mode: 'active' });

    await link(levelId, settingId, 'set_in', { why_it_matters: 'The water sets how long the player can stay in one place.' });
    await link(itemId, levelId, 'found_in', { amount: 1 });
    await link(itemId, beyondId, 'opens');
    await link(abilityId, beyondId, 'opens');
    await link(maraId, orenId, 'related_to');
    const doorId = await link(levelId, beyondId, 'leads_to', {
        needs: { any: [{ is: 'HAS', id: itemId, atLeast: 1 }, { is: 'HAS', id: abilityId, atLeast: 1 }] },
        why_it_matters: 'The first lock, and it has two answers.',
    });
    return { gameId, levelId, settingId, maraId, orenId, itemId, abilityId, beyondId, doorId };
}

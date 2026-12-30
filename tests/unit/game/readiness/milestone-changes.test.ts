/**
 * "What changed since" a milestone (12.9): two specs compared row by row with the version left out, so an edit of a design
 * note alone is no change, and a change a tool would read is one.
 */
import { buildGameSpec } from '@/lib/game/spec/build';
import { milestoneChanges } from '@/lib/game/readiness/milestone-changes';
import { sanitiseMilestoneTitle } from '@/lib/game/readiness/storage';
import { MILESTONE_TITLE_MAX } from '@/lib/game/readiness/vocabulary';
import type { GameSnapshot } from '@/lib/game/snapshot';
import { changed, entry, EXAMPLE_GAME, HALL, HOOK, link, OLD_ARCHIVE, SWIM } from '../../../helpers/game-spec';

const spec = (game: GameSnapshot) => buildGameSpec(game, { language: 'en', detail: 'DATA_ONLY' });
const since = (now: GameSnapshot) => milestoneChanges('m1', spec(EXAMPLE_GAME), spec(now));
const totals = (v: ReturnType<typeof since>) => [v.added.total, v.changed.total, v.removed.total];

it('the same game has no change', () => {
    expect(totals(since(EXAMPLE_GAME))).toEqual([0, 0, 0]);
});

it('a design note edited, which writes a new version of its entry, changes no line', () => {
    const noted = changed(EXAMPLE_GAME, HALL, (e) => ({ version: e.version + 3, summary: 'A wholly new note on what the hall is for.', fields: { ...e.fields, pacing: 'Slower than before, with one long silence.' } }));
    // The version moved, and the spec with design text would differ: the comparison reads neither.
    expect(spec(noted).rows.find((r) => r.id === HALL)!.source).not.toEqual(spec(EXAMPLE_GAME).rows.find((r) => r.id === HALL)!.source);
    expect(totals(since(noted))).toEqual([0, 0, 0]);
});

it('a figure, a name a player reads or a state that changed is a change of that entry alone', () => {
    const renamed = changed(EXAMPLE_GAME, HOOK, (e) => ({ fields: { ...e.fields, shown_name: 'Storm Hook' } }));
    const v = since(renamed);
    expect(totals(v)).toEqual([0, 1, 0]);
    expect(v.changed.shown).toEqual([expect.objectContaining({ id: HOOK, what: 'entry', kind: 'ITEM' })]);
    expect(totals(since(changed(EXAMPLE_GAME, SWIM, () => ({ status: 'SETTLED' }))))).toEqual([0, 1, 0]);
});

it('an entry or a link added or taken away is named, a link by its two ends', () => {
    const more: GameSnapshot = {
        ...EXAMPLE_GAME,
        entries: [...EXAMPLE_GAME.entries, entry({ id: 'ckenem0000000000000000001', kind: 'ENEMY', name: 'The Eel' })],
        links: [...EXAMPLE_GAME.links, link({ id: 'ckrel00000000000000000009', type: 'appears_in', fromId: 'ckenem0000000000000000001', toId: HALL })],
    };
    const v = since(more);
    expect(v.added.shown).toEqual([
        { id: 'ckenem0000000000000000001', what: 'entry', kind: 'ENEMY', name: 'The Eel', to: null },
        { id: 'ckrel00000000000000000009', what: 'link', kind: 'appears_in', name: 'The Eel', to: EXAMPLE_GAME.entries.find((e) => e.id === HALL)!.name },
    ]);
    const back = milestoneChanges('m1', spec(more), spec(EXAMPLE_GAME));
    expect(back.removed.total).toBe(2);
    expect(back.removed.shown.map((r) => r.name)).toEqual(['The Eel', 'The Eel']);
});

it('a story entry a link points at is in the file by its name and key, so renaming it is a change; a note on it is none', () => {
    // The setting is no row of the spec: it is there as a ref, because a level is set in it.
    expect(spec(EXAMPLE_GAME).refs.map((r) => r.id)).toContain(OLD_ARCHIVE);
    expect(spec(EXAMPLE_GAME).rows.map((r) => r.id)).not.toContain(OLD_ARCHIVE);
    const renamed = changed(EXAMPLE_GAME, OLD_ARCHIVE, (e) => ({ name: 'The Sunken Archive', version: e.version + 1 }));
    // The two files differ, and no row or link of them does.
    expect(spec(renamed).refs).not.toEqual(spec(EXAMPLE_GAME).refs);
    expect(spec(renamed).rows).toEqual(spec(EXAMPLE_GAME).rows);
    const v = since(renamed);
    expect(totals(v)).toEqual([0, 1, 0]);
    expect(v.changed.shown).toEqual([{ id: OLD_ARCHIVE, what: 'entry', kind: 'SETTING', name: 'The Sunken Archive', to: null }]);
    expect(totals(since(changed(EXAMPLE_GAME, OLD_ARCHIVE, (e) => ({ slug: 'the-sunken-archive', version: e.version + 1 }))))).toEqual([0, 1, 0]);
    // Its summary and its version are not in the file at all.
    expect(totals(since(changed(EXAMPLE_GAME, OLD_ARCHIVE, (e) => ({ summary: 'Shelves to the ceiling, and all of it under water.', version: e.version + 4 }))))).toEqual([0, 0, 0]);
});

describe('a milestone\'s title', () => {
    it('is one clean line, and refused when empty, unseen or too long', () => {
        expect(sanitiseMilestoneTitle('  First  playable\n design ')).toBe('First playable design');
        expect(sanitiseMilestoneTitle('<b>Slice</b> one')).toBe('Slice one');
        expect(sanitiseMilestoneTitle('   ')).toBeNull();
        expect(sanitiseMilestoneTitle('\u200b\u2800')).toBeNull();
        expect(sanitiseMilestoneTitle('a'.repeat(MILESTONE_TITLE_MAX))).toHaveLength(MILESTONE_TITLE_MAX);
        expect(sanitiseMilestoneTitle('a'.repeat(MILESTONE_TITLE_MAX + 1))).toBeNull();
    });
});

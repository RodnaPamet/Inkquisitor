/**
 * The game spec's builder, its check in code and its readable copy (12.4, D77): the same bible gives the same bytes in any
 * process, time zone and language; every field is there and an empty one is null; ids and text ids never follow a word;
 * design prose is out by default and counted; nothing that is not asked for is in; and a broken condition or a dangling id
 * is refused, never written away.
 */
import { spawnSync } from 'node:child_process';
import * as path from 'node:path';
import { SHIPPED_GAME_KINDS } from '@/lib/bible/kinds';
import { getRelationType, getTemplate } from '@/lib/bible/templates';
import type { GameSnapshot } from '@/lib/game/snapshot';
import { buildGameSpec, foldTag, serialiseGameSpec, specSha256 } from '@/lib/game/spec/build';
import { gameSpecMarkdown } from '@/lib/game/spec/markdown';
import { refuseGameSpec, snapshotProblems } from '@/lib/game/spec/refuse';
import { isDesignText, type GameSpec, type SpecDetail } from '@/lib/game/spec/schema';
import { ARCHIVE, changed, DOOR, entry, everyKindGame, EXAMPLE_GAME, HALL, HOOK, link, OLD_ARCHIVE, SWIM } from '../../helpers/game-spec';

const spec = (game: GameSnapshot, detail: SpecDetail = 'DATA_ONLY') => buildGameSpec(game, { language: 'en', detail });
const text = (game: GameSnapshot, detail: SpecDetail = 'DATA_ONLY') => serialiseGameSpec(spec(game, detail));
const countOf = (s: GameSpec, what: string) => s.leftOut.find((l) => l.what === what)!.count;
const rowOf = (s: GameSpec, id: string) => s.rows.find((r) => r.id === id)!;
/** The spec without what a version number moves. */
const withoutSource = (s: GameSpec) => ({ ...s, rows: s.rows.map((r) => ({ ...r, source: null })), links: s.links.map((l) => ({ ...l, source: null })) });

describe('the same bible gives the same bytes', () => {
    it('twice, and in whatever order it was read', () => {
        const game = everyKindGame();
        const shuffled: GameSnapshot = {
            ...game,
            entries: [...game.entries].reverse().map((e) => ({ ...e, fields: Object.fromEntries(Object.entries(e.fields).reverse()) })),
            links: [...game.links].reverse(),
        };
        expect(text(shuffled, 'WITH_DESIGN_TEXT')).toBe(text(game, 'WITH_DESIGN_TEXT'));
        expect(gameSpecMarkdown(spec(shuffled))).toBe(gameSpecMarkdown(spec(game)));
        // Building changes nothing it was given.
        expect(game).toEqual(everyKindGame());
    });

    it('in another process, in two time zones and two languages', () => {
        const run = (env: Record<string, string>) => {
            const r = spawnSync(process.execPath, [path.resolve('node_modules/tsx/dist/cli.mjs'), path.join(__dirname, 'fixtures/print-spec.ts')], {
                encoding: 'utf8',
                env: { PATH: process.env.PATH, HOME: process.env.HOME, NODE_ENV: 'test', SKIP_ENV_VALIDATION: '1', ...env } as unknown as NodeJS.ProcessEnv,
            });
            expect([r.status, r.stderr]).toEqual([0, '']);
            return r.stdout;
        };
        const here = [EXAMPLE_GAME, everyKindGame()].map((g) => text(g, 'WITH_DESIGN_TEXT') + gameSpecMarkdown(spec(g, 'WITH_DESIGN_TEXT'))).join('');
        expect(run({ TZ: 'Pacific/Kiritimati', LANG: 'tr_TR.UTF-8', LC_ALL: 'tr_TR.UTF-8' })).toBe(here);
        expect(run({ TZ: 'America/Los_Angeles', LANG: 'en_US.UTF-8', LC_ALL: 'en_US.UTF-8' })).toBe(here);
    }, 60_000);

    it('after a field is changed and changed back, but for the version it was read at', () => {
        const before = spec(EXAMPLE_GAME);
        const once = changed(EXAMPLE_GAME, HOOK, (e) => ({ version: e.version + 1, fields: { ...e.fields, stack_limit: 3 } }));
        const back = changed(once, HOOK, (e) => ({ version: e.version + 1, fields: { ...e.fields, stack_limit: 1 } }));
        expect(serialiseGameSpec(spec(once))).not.toBe(serialiseGameSpec(before));
        expect(withoutSource(spec(back))).toEqual(withoutSource(before));
        expect(rowOf(spec(back), HOOK).source).toEqual({ id: HOOK, version: 6 });
    });

    it('is UTF-8 text with sorted keys, two spaces and one line end, and says no date and no number of an export', () => {
        const out = text(EXAMPLE_GAME);
        expect(out.endsWith('}\n')).toBe(true);
        expect(out).not.toContain('\r');
        expect(out.split('\n')[1]).toBe('  "bookId": "ckbook0000000000000000001",');
        expect(out).not.toMatch(/\d{4}-\d{2}-\d{2}|exportId|specNumber|createdAt/);
        expect(specSha256(out)).toMatch(/^[0-9a-f]{64}$/);
    });
});

describe('what a row holds', () => {
    it.each([['DATA_ONLY'], ['WITH_DESIGN_TEXT']] as const)('every field %s carries, and an empty one is null', (detail) => {
        const game = everyKindGame();
        const s = spec(game, detail);
        expect(s.rows).toHaveLength(SHIPPED_GAME_KINDS.length * 2);
        const carried = (def: Parameters<typeof isDesignText>[0]) => detail === 'WITH_DESIGN_TEXT' || !isDesignText(def);
        for (const row of s.rows) {
            const keys = getTemplate(row.kind).fields.filter(carried).map((f) => f.key);
            expect(Object.keys(row.fields).sort()).toEqual(keys.sort());
            if (row.name.startsWith('Bare')) expect(new Set(Object.values(row.fields))).toEqual(new Set([null]));
            else expect(Object.values(row.fields)).not.toContain(null);
        }
        const kinds = new Map(s.rows.map((r) => [r.id, r.kind]));
        for (const l of s.links) {
            const keys = getRelationType(kinds.get(l.from)!, l.type)!.fields.filter(carried).map((f) => f.key);
            expect(Object.keys(l.fields).sort()).toEqual(keys.sort());
        }
        // Every link type is there, and the one with nothing on it has nulls alone.
        expect(s.links).toHaveLength(game.links.length);
        for (const v of Object.values(s.links.find((l) => l.id.startsWith('cklonk'))!.fields)) expect(v).toBeNull();
    });

    it('a figure carries its template’s unit, and zero is not empty', () => {
        const s = spec(changed(EXAMPLE_GAME, HOOK, (e) => ({ fields: { ...e.fields, power: 0 } })));
        expect(rowOf(s, HOOK).fields).toMatchObject({ power: { n: 0, unit: 'point' }, weight_kg: { n: 2.5, unit: 'kilogram' } });
        expect(gameSpecMarkdown(s)).toContain('0 points');
    });

    it('a new name changes the name, a new slug the key, and neither an id nor a text’s id', () => {
        const before = rowOf(spec(EXAMPLE_GAME), HOOK);
        const renamed = rowOf(spec(changed(EXAMPLE_GAME, HOOK, () => ({ name: 'Rope Dart' }))), HOOK);
        expect(renamed).toEqual({ ...before, name: 'Rope Dart' });
        const moved = rowOf(spec(changed(EXAMPLE_GAME, HOOK, () => ({ slug: 'rope-dart' }))), HOOK);
        expect(moved).toEqual({ ...before, key: 'rope-dart' });
        const reworded = rowOf(spec(changed(EXAMPLE_GAME, HOOK, (e) => ({ fields: { ...e.fields, shown_name: 'Harpoon' } }))), HOOK);
        expect(reworded.fields.shown_name).toEqual({ textId: `${HOOK}.shown_name`, text: 'Harpoon' });
        expect(before.fields.shown_name).toEqual({ textId: `${HOOK}.shown_name`, text: 'Grapple Hook' });
    });

    it('an empty text the player would read stays null, in both files, and is never filled in', () => {
        const s = spec(EXAMPLE_GAME);
        expect(rowOf(s, HOOK).fields.shown_text).toBeNull();
        const lines = gameSpecMarkdown(s).split('\n');
        const head = lines.find((l) => l.startsWith('| Name |') && l.includes('Rarity'))!.split(' | ');
        const cells = lines.find((l) => l.startsWith('| Grapple Hook | `'))!.split(' | ');
        expect(cells[head.indexOf('Text shown')]).toBe('`null`');
        // The author's own word is not the mark.
        const typed = gameSpecMarkdown(spec(changed(EXAMPLE_GAME, HOOK, (e) => ({ fields: { ...e.fields, shown_text: '`null`' } }))));
        expect(typed).toContain('\\`null\\`');
    });

    it('rich text leaves as plain text', () => {
        const s = spec(changed(EXAMPLE_GAME, HALL, (e) => ({ fields: { ...e.fields, path: '<p>In by the <strong>door</strong>.</p><p>Out &amp; down.</p>' } })), 'WITH_DESIGN_TEXT');
        expect(rowOf(s, HALL).fields.path).toBe('In by the door.\nOut & down.');
    });
});

describe('design prose', () => {
    it('is not in the file by default, and is counted', () => {
        const out = text(everyKindGame('zebra'));
        const s = spec(everyKindGame('zebra'));
        // The mark is in every text; what is left of it is the words players read and the author's own tags.
        const held = JSON.stringify(s.rows.map((r) => ({ ...r, tags: [], fields: Object.fromEntries(Object.entries(r.fields).filter(([, v]) => !(v && typeof v === 'object' && 'textId' in v))) }))) + JSON.stringify(s.links);
        expect(held).not.toContain('zebra');
        expect(out).toContain('zebra shown_name');
        const design = SHIPPED_GAME_KINDS.flatMap((k) => [...getTemplate(k).fields.filter((f) => isDesignText(f) && f.key !== 'tags'), ...getTemplate(k).relationTypes.flatMap((r) => r.fields.filter(isDesignText))]);
        expect(countOf(s, 'DESIGN_TEXT')).toBe(design.length);
        expect(design.length).toBeGreaterThan(40);
    });

    it('is there when it is asked for, and then nothing of it is counted', () => {
        const s = spec(EXAMPLE_GAME, 'WITH_DESIGN_TEXT');
        expect(countOf(s, 'DESIGN_TEXT')).toBe(0);
        expect(rowOf(s, HOOK).fields.use).toBe('Pulls the player up to any ring they can see.');
        expect(rowOf(s, ARCHIVE).fields.goal).toBeNull();
        expect(s.links.find((l) => l.id === DOOR)!.fields.why_it_matters).toBe('The first door the player opens by thinking.');
    });

    it('a link’s note has no place in the file, so it is counted whatever was asked', () => {
        const game: GameSnapshot = { ...EXAMPLE_GAME, links: EXAMPLE_GAME.links.map((l) => (l.id === DOOR ? { ...l, note: 'walrus' } : l)) };
        expect(countOf(spec(game), 'DESIGN_TEXT')).toBe(4);
        expect(countOf(spec(game, 'WITH_DESIGN_TEXT'), 'DESIGN_TEXT')).toBe(1);
        expect(text(game, 'WITH_DESIGN_TEXT')).not.toContain('walrus');
    });
});

describe('what is left out is counted', () => {
    const ANNA = 'ckchar0000000000000000001';
    const game: GameSnapshot = {
        ...EXAMPLE_GAME,
        title: 'walrus title',
        unknown: 2,
        entries: [
            ...EXAMPLE_GAME.entries.map((e) => ({ ...e, summary: 'walrus summary' })),
            entry({ id: ANNA, kind: 'CHARACTER', name: 'walrus Anna', fields: { want: 'walrus' } }),
            entry({ id: 'ckcust0000000000000000001', kind: 'CUSTOM', customLabel: 'walrus label', name: 'walrus thing' }),
        ],
        links: [
            ...EXAMPLE_GAME.links,
            link({ id: 'ckrela0000000000000000001', type: 'related_to', fromId: HOOK, toId: ANNA, fields: { nature: 'walrus' } }),
            link({ id: 'ckrela0000000000000000002', type: 'related_to', fromId: ANNA, toId: OLD_ARCHIVE, fields: { nature: 'walrus' } }),
            link({ id: 'ckrela0000000000000000003', type: 'from_a_later_release', fromId: HOOK, toId: HALL }),
        ],
    };

    it('summaries, story entries nothing points at, entries of the author’s own kind, plain “related to” links and what is not known', () => {
        const s = spec(game, 'WITH_DESIGN_TEXT');
        // A related link does not make a story entry pointed at; one between two story entries was never the file's to hold.
        expect(Object.fromEntries(s.leftOut.map((l) => [l.what, l.count]))).toEqual({ CUSTOM_ENTRY: 1, DESIGN_TEXT: 0, NOT_KNOWN: 3, RELATED_LINK: 1, SUMMARY: 4, UNLINKED_STORY_ENTRY: 1, UNWRITABLE_TAG: 0 });
        expect(s.refs).toEqual([{ id: OLD_ARCHIVE, kind: 'SETTING', key: 'the-old-archive', name: 'The Old Archive' }]);
        expect(serialiseGameSpec(s)).not.toContain('walrus');
        expect(gameSpecMarkdown(s)).not.toContain('walrus');
        expect(refuseGameSpec(s)).toEqual([]);
    });

    it('every count is written, a zero too', () => {
        expect(spec(EXAMPLE_GAME).leftOut).toHaveLength(7);
        expect(gameSpecMarkdown(spec(EXAMPLE_GAME))).toContain('- Summaries: 0');
    });
});

describe('tags', () => {
    it('say the kind, each choice whose template names a key, and the author’s own words', () => {
        expect(rowOf(spec(changed(EXAMPLE_GAME, HOOK, (e) => ({ fields: { ...e.fields, tags: ['First hour', 'first-hour', 'Ünder Wasser'] } }))), HOOK).tags).toEqual(['ink.kind.item', 'ink.rarity.rare', 'ink.role.tool', 'own.first_hour', 'own.under_wasser']);
        const keys = Object.fromEntries(SHIPPED_GAME_KINDS.flatMap((k) => getTemplate(k).fields.flatMap((f) => (f.type === 'choice' && f.tagKey ? [[`${k}.${f.key}`, f.tagKey]] : []))));
        expect(keys).toEqual({ 'ITEM.item_role': 'role', 'ITEM.rarity': 'rarity', 'ENEMY.size_role': 'role', 'QUEST.quest_role': 'role', 'ASSET.asset_type': 'type', 'LEVEL.place_type': 'type', 'ENCOUNTER.encounter_type': 'type' });
    });

    it('one with nothing left of it is counted, never sent empty', () => {
        const s = spec(changed(EXAMPLE_GAME, HOOK, (e) => ({ fields: { ...e.fields, tags: ['Огонь', '!!!', 'fire'] } })));
        expect(rowOf(s, HOOK).tags.filter((t) => t.startsWith('own'))).toEqual(['own.fire']);
        expect(countOf(s, 'UNWRITABLE_TAG')).toBe(2);
        // The list itself is not design prose left out: it went in as tags.
        expect(countOf(s, 'DESIGN_TEXT')).toBe(3);
    });

    it.each([
        ['A  B', 'a_b'],
        ['  .x. ', 'x'],
        ['Crème Brûlée', 'creme_brulee'],
        ['İstanbul', 'istanbul'],
        ['２nd', '2nd'],
        ['…', ''],
    ])('%s folds to %s', (words, folded) => expect(foldTag(words)).toBe(folded));
});

describe('a broken condition', () => {
    it('is found on a link and on an entry, named by its entry and its field', () => {
        expect(snapshotProblems(EXAMPLE_GAME)).toEqual([]);
        const without = { ...EXAMPLE_GAME, entries: EXAMPLE_GAME.entries.filter((e) => e.id !== SWIM) };
        expect(snapshotProblems(without)).toEqual([{ code: 'BROKEN_CONDITION', entryId: HALL, linkId: DOOR, field: 'needs' }]);
        const quest = entry({ id: 'ckques0000000000000000001', kind: 'QUEST', fields: { needs: { is: 'HAS', id: 'gone', atLeast: 1 } } });
        expect(snapshotProblems({ ...EXAMPLE_GAME, entries: [...EXAMPLE_GAME.entries, quest] })).toEqual([{ code: 'BROKEN_CONDITION', entryId: quest.id, linkId: null, field: 'needs' }]);
    });

    it('and one that is no condition at all is a problem too, never read as none', () => {
        expect(snapshotProblems(changed({ ...EXAMPLE_GAME, entries: [...EXAMPLE_GAME.entries, entry({ id: 'ckques0000000000000000001', kind: 'QUEST', fields: { needs: '{"all":[]}' } })] }, HOOK, () => ({})))).toHaveLength(1);
    });

    it('is never written as null: the file it would be in is refused', () => {
        const s = spec({ ...EXAMPLE_GAME, entries: EXAMPLE_GAME.entries.filter((e) => e.id !== SWIM) });
        expect(s.links.find((l) => l.id === DOOR)!.fields.needs).not.toBeNull();
        expect(refuseGameSpec(s)).toEqual([{ code: 'UNKNOWN_ID', at: `links.${DOOR}.needs.${SWIM}` }]);
    });
});

describe('the check a JSON Schema cannot make', () => {
    const faults = (edit: (s: GameSpec) => void, detail: SpecDetail = 'DATA_ONLY') => {
        const s = JSON.parse(text(EXAMPLE_GAME, detail)) as GameSpec;
        edit(s);
        return refuseGameSpec(s);
    };
    const NOBODY = 'cknone0000000000000000001';
    const linkIn = (s: GameSpec, id = DOOR) => s.links.find((l) => l.id === id)!;
    const atom = (id: string) => ({ is: 'HAS' as const, id, atLeast: 1 });

    it('a link to an id the file does not hold', () => {
        expect(faults((s) => (linkIn(s).to = NOBODY))).toEqual([{ code: 'UNKNOWN_ID', at: `links.${DOOR}.to` }]);
        expect(faults((s) => (linkIn(s).from = NOBODY))).toEqual([{ code: 'UNKNOWN_ID', at: `links.${DOOR}.from` }]);
    });

    it('a condition too deep, or of too many atoms', () => {
        expect(faults((s) => (linkIn(s).fields.needs = { all: [{ any: [{ all: [atom(HOOK)] }] }] }))).toEqual([{ code: 'CONDITION_TOO_DEEP', at: `links.${DOOR}.needs` }]);
        const eight = { any: Array.from({ length: 8 }, () => atom(HOOK)) };
        expect(faults((s) => (linkIn(s).fields.needs = { all: [eight, eight] }))).toEqual([]);
        expect(faults((s) => (linkIn(s).fields.needs = { all: [eight, eight, atom(HOOK)] }))).toEqual([{ code: 'CONDITION_TOO_MANY', at: `links.${DOOR}.needs` }]);
    });

    it('an atom of a kind it may not name, and two of what is had once', () => {
        const at = `links.${DOOR}.needs`;
        expect(faults((s) => (linkIn(s).fields.needs = { is: 'REACHED', id: HALL, atLeast: 1 }))).toEqual([]);
        expect(faults((s) => (linkIn(s).fields.needs = { is: 'DONE', id: HALL, atLeast: 1 }))).toEqual([{ code: 'CONDITION_KIND', at }]);
        // A story entry is in the file, in `refs`, and is still nothing a player can have.
        expect(faults((s) => (linkIn(s).fields.needs = atom(OLD_ARCHIVE)))).toEqual([{ code: 'CONDITION_KIND', at }]);
        expect(faults((s) => (linkIn(s).fields.needs = { ...atom(HOOK), atLeast: 2 }))).toEqual([]);
        expect(faults((s) => (linkIn(s).fields.needs = { ...atom(SWIM), atLeast: 2 }))).toEqual([{ code: 'CONDITION_KIND', at }]);
    });

    it('design prose where the file says there is none, and a design field missing where it says there is', () => {
        expect(faults((s) => (rowOf(s, HOOK).fields.use = 'Pulls.'))).toEqual([{ code: 'DESIGN_TEXT_PRESENT', at: `rows.${HOOK}.use` }]);
        expect(faults((s) => (linkIn(s).fields.why_it_matters = null))).toEqual([{ code: 'DESIGN_TEXT_PRESENT', at: `links.${DOOR}.why_it_matters` }]);
        expect(faults((s) => delete rowOf(s, HOOK).fields.use, 'WITH_DESIGN_TEXT')).toEqual([{ code: 'DESIGN_TEXT_MISSING', at: `rows.${HOOK}.use` }]);
    });

    it('an id twice, a wrong source or text id, a list out of order, a link its end does not declare', () => {
        expect(faults((s) => s.rows.push(s.rows.at(-1)!))).toEqual([{ code: 'ID_TWICE', at: ARCHIVE }]);
        expect(faults((s) => s.rows.reverse())).toEqual([{ code: 'OUT_OF_ORDER', at: 'rows' }]);
        expect(faults((s) => rowOf(s, HOOK).tags.reverse())).toEqual([{ code: 'OUT_OF_ORDER', at: `rows.${HOOK}.tags` }]);
        expect(faults((s) => (rowOf(s, HOOK).source.id = SWIM))).toEqual([{ code: 'SOURCE_WRONG', at: `rows.${HOOK}` }]);
        expect(faults((s) => (rowOf(s, HOOK).fields.shown_text = { textId: `${SWIM}.shown_text`, text: 'x' }))).toEqual([{ code: 'TEXT_ID_WRONG', at: `rows.${HOOK}.shown_text` }]);
        // An item starts no `leads_to`, and a level leads to no item.
        expect(faults((s) => (linkIn(s).from = HOOK))).toEqual([{ code: 'LINK_NOT_DECLARED', at: `links.${DOOR}` }]);
        expect(faults((s) => (linkIn(s).to = HOOK))).toEqual([{ code: 'LINK_NOT_DECLARED', at: `links.${DOOR}` }]);
        expect(faults((s) => s.leftOut.push({ what: 'SUMMARY', count: 1 }))).toEqual([{ code: 'LEFT_OUT_TWICE', at: 'leftOut' }]);
    });

    it('says where, never what: no word of the author’s is in a fault', () => {
        const all = [...faults((s) => (rowOf(s, HOOK).fields.shown_name = 'walrus')), ...faults((s) => ((rowOf(s, HOOK) as unknown as Record<string, string>).note = 'walrus'))];
        expect(all.length).toBeGreaterThan(1);
        expect(JSON.stringify(all)).not.toContain('walrus');
    });
});

describe('the readable copy', () => {
    it('has a table for each kind that has an entry, then the links, and words a condition with the names as they stand', () => {
        const md = gameSpecMarkdown(spec(EXAMPLE_GAME));
        expect(md.split('\n').filter((l) => l.startsWith('#'))).toEqual(['# Game spec', '## Ability', '## Item', '## Level', '## Links', '## Story entries the game points at', '## Left out of this file']);
        expect(md).toContain('| Entry Hall | leads to | Drowned Archive | What it needs: Grapple Hook or Long Breath | 3 |');
        expect(md).toContain(specSha256(text(EXAMPLE_GAME)));
    });

    it('a word of the author’s cannot break a table or become markup', () => {
        const hostile = '| a | <img src=x onerror=y> [z](javascript:1) & &lt; \\';
        const plain = gameSpecMarkdown(spec(EXAMPLE_GAME));
        const md = gameSpecMarkdown(spec(changed(EXAMPLE_GAME, HOOK, (e) => ({ name: hostile, fields: { ...e.fields, shown_text: hostile } }))));
        expect(md.split('\n')).toHaveLength(plain.split('\n').length);
        const row = (doc: string) => doc.split('\n').find((l) => l.includes(`\`${HOOK}\``))!;
        const bars = (line: string) => line.replace(/\\\\/g, '').replace(/\\\|/g, '').split('|').length;
        expect(bars(row(md))).toBe(bars(row(plain)));
        expect(row(md)).not.toMatch(/(^|[^\\])<img|(^|[^\\])\[z/);
        expect(row(md)).toContain('&amp;lt;');
    });
});

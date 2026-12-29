/**
 * THE FIRST ELEVEN GAME KINDS AS TEMPLATES (12.4, D74): what each holds and what it links to, transcribed from the
 * design (docs/game/research/game-spec-and-bridge-contract.md, sections 3.3 and 3.4) apart from the files, so a field that
 * is renamed, retyped or dropped fails here. A stored value names its field by key, and the game spec will too: changing
 * one after it shipped loses what authors wrote.
 *
 *   - exactly four relation field keys over every game template, each meaning one thing everywhere;
 *   - `playerText` on a shown name and a shown text and nowhere else (D75);
 *   - a link goes to its own kind or a later one, and no story template changed by a byte for any of it.
 */
import { createHash } from 'node:crypto';
import * as fs from 'node:fs';
import * as path from 'node:path';
import { CONDITION_ATOM_KINDS } from '@/lib/bible/condition-kinds';
import { BOOK_KINDS, isGameKind, isShippedKind, kindRank, SHIPPED_GAME_KINDS, type BibleKind } from '@/lib/bible/kinds';
import type { FieldDef } from '@/lib/bible/template-schema';
import { getTemplate, isSymmetric, RAW_TEMPLATES, relationAllowed, relationFieldKeysFor, relationTypesInto } from '@/lib/bible/templates';
import { relationOptionsFor } from '@/lib/bible/ui-model';

const DIR = path.resolve(__dirname, '../../../src/lib/bible/templates');
type GameKind = (typeof SHIPPED_GAME_KINDS)[number];

/** `key type`, `!` when required, `*` for the words the player reads. A figure names its unit, a choice its options. */
const FIELDS: Readonly<Record<GameKind, readonly string[]>> = {
    CORE_LOOP: ['repeated_action text!', 'return_reason text!', 'loop_minutes minute', 'variation text'],
    SYSTEM: ['purpose text!', 'rules richtext!', 'player_control direct|indirect|none', 'failure_mode text'],
    MECHANIC: ['player_action text!', 'rule text!', 'feedback text', 'failure text', 'input_kind press|hold|aim|choose|move|automatic', 'duration_seconds second'],
    RESOURCE: ['shown_name text*', 'purpose text!', 'start_amount count', 'cap count', 'lost_on_failure none|some|all'],
    ABILITY: ['shown_name text*', 'shown_text text*', 'effect text!', 'cooldown_seconds second', 'reach_metres metre', 'power point', 'use_mode active|passive'],
    ITEM: ['shown_name text*', 'shown_text text*', 'use text!', 'item_role tool|weapon|armour|consumable|key|material|keepsake!', 'rarity common|uncommon|rare|unique', 'stack_limit count', 'power point', 'weight_kg kilogram'],
    ENEMY: ['shown_name text*', 'behaviour richtext!', 'counter text!', 'threat scale', 'health point', 'damage point', 'move_speed metre_per_second', 'sight_metres metre', 'size_role minor|standard|heavy|boss'],
    LEVEL: ['shown_name text*', 'goal text!', 'path richtext', 'pacing text', 'play_minutes minute', 'width_metres metre', 'length_metres metre', 'height_metres metre', 'place_type indoor|outdoor|mixed', 'flow_role start|between|ending'],
    ENCOUNTER: ['setup text!', 'choices list', 'win_state text!', 'lose_state text', 'difficulty scale', 'encounter_type combat|puzzle|chase|stealth|talk|discovery'],
    QUEST: ['shown_name text*', 'shown_text text*', 'goal text!', 'steps list!', 'failure text', 'needs condition', 'quest_role main|side|repeatable'],
    ASSET: ['purpose text!', 'asset_type character|creature|prop|building_piece|material|effect|audio|interface_art!', 'look richtext', 'triangle_limit triangle', 'texture_pixels pixel', 'height_metres metre', 'skeleton rigged|static'],
};

/** Each link: where it goes, then the fields it carries beside "Why it matters". */
const LINKS: Readonly<Record<GameKind, readonly string[]>> = {
    CORE_LOOP: ['runs_through MECHANIC', 'pays_out RESOURCE amount'],
    SYSTEM: ['contains MECHANIC', 'governs RESOURCE'],
    MECHANIC: ['produces RESOURCE amount', 'consumes RESOURCE amount', 'uses ABILITY', 'obeys WORLD_RULE', 'expresses THEME'],
    RESOURCE: ['converts_to RESOURCE amount', 'pays_for ABILITY|ITEM amount', 'earned_from ENEMY|LEVEL|ENCOUNTER|QUEST amount chance', 'opens LEVEL|QUEST', 'shown_by ASSET', 'is_in_the_world OBJECT'],
    ABILITY: ['opens LEVEL|QUEST', 'granted_by ITEM|LEVEL|QUEST', 'shown_by ASSET'],
    ITEM: ['opens LEVEL|QUEST', 'found_in LEVEL|ENCOUNTER amount', 'earned_from ENEMY|LEVEL|ENCOUNTER|QUEST amount chance', 'shown_by ASSET', 'is_in_the_world OBJECT'],
    ENEMY: ['appears_in LEVEL|ENCOUNTER amount', 'shown_by ASSET', 'is_in_the_world CHARACTER|FACTION'],
    LEVEL: ['leads_to LEVEL needs', 'opens LEVEL|QUEST', 'opened_by QUEST', 'holds ENCOUNTER', 'shown_by ASSET', 'set_in SETTING'],
    ENCOUNTER: ['serves QUEST', 'plays PLOT_BEAT'],
    QUEST: ['requires QUEST', 'takes_place_in SETTING', 'shown_by ASSET', 'involves CHARACTER|FACTION', 'plays PLOT_BEAT'],
    ASSET: ['depends_on ASSET', 'depicts CHARACTER|SETTING|OBJECT'],
};

/** The prompt's own count of each: fields before "Tags", and links. */
const COUNTS: Readonly<Record<GameKind, readonly [number, number]>> = {
    CORE_LOOP: [4, 2], SYSTEM: [4, 2], MECHANIC: [6, 5], RESOURCE: [5, 6], ABILITY: [7, 3], ITEM: [8, 5], ENEMY: [9, 3], LEVEL: [10, 6], ENCOUNTER: [6, 2], QUEST: [7, 5], ASSET: [7, 2],
};

const line = (f: FieldDef) => `${f.key} ${f.type === 'number' ? f.unit : f.type === 'choice' ? f.options.map((o) => o.value).join('|') : f.type}${'playerText' in f && f.playerText ? '*' : ''}${f.required ? '!' : ''}`;
const linkFields = SHIPPED_GAME_KINDS.flatMap((kind) => getTemplate(kind).relationTypes.flatMap((r) => r.fields.map((f) => ({ at: `${kind}.${r.key}.${f.key}`, f }))));
const allFields = [...SHIPPED_GAME_KINDS.flatMap((kind) => getTemplate(kind).fields.map((f) => ({ at: `${kind}.${f.key}`, f }))), ...linkFields];
const help = (kind: GameKind, relation: string, key: string) => getTemplate(kind).relationTypes.find((r) => r.key === relation)!.fields.find((f) => f.key === key)!.help!;

it('ships exactly these eleven, in the enum’s order', () => {
    expect([...SHIPPED_GAME_KINDS]).toEqual(Object.keys(FIELDS));
    expect(SHIPPED_GAME_KINDS.map(kindRank)).toEqual([...SHIPPED_GAME_KINDS.map(kindRank)].sort((a, b) => a - b));
});

describe.each(SHIPPED_GAME_KINDS)('%s', (kind) => {
    const t = getTemplate(kind);

    it('holds these fields and then its tags', () => {
        expect(t.fields.map(line)).toEqual([...FIELDS[kind], 'tags list']);
        expect(t.fields.map((f) => f.order)).toEqual(t.fields.map((_, i) => i + 1));
        expect(t.fields.at(-1)).toMatchObject({ label: 'Tags', dependsOn: [] });
        expect(t.fields.length - 1).toBe(COUNTS[kind][0]);
    });

    it('declares these links, each with why it matters', () => {
        expect(t.relationTypes.map((r) => [r.key, r.targetKinds.join('|'), ...r.fields.map((f) => f.key).filter((k) => k !== 'why_it_matters')].join(' '))).toEqual([...LINKS[kind]]);
        expect(t.relationTypes.filter((r) => !r.fields.some((f) => f.key === 'why_it_matters')).map((r) => r.key)).toEqual([]);
        expect(t.relationTypes).toHaveLength(COUNTS[kind][1]);
    });

    it('goes to its own kind or a later one, and can be offered from both ends', () => {
        for (const r of t.relationTypes) {
            expect(isSymmetric(r)).toBe(false);
            for (const target of r.targetKinds) {
                expect(isShippedKind(target)).toBe(true);
                expect([r.key, target, kindRank(target) >= kindRank(kind)]).toEqual([r.key, target, true]);
                expect(relationAllowed(kind, r.key, target)).toBe(true);
                expect(relationTypesInto(target, 'GAME').some((o) => o.fromKind === kind && o.type.key === r.key)).toBe(true);
            }
        }
    });

    it('says what each thing is, in words', () => {
        expect(t.description.length).toBeGreaterThan(40);
        for (const f of [...t.fields, ...t.relationTypes.flatMap((r) => r.fields)]) expect([f.key, (f.help ?? '').length > 10]).toEqual([f.key, true]);
    });
});

describe('what a link carries', () => {
    it('has four field keys over every game kind, and no fifth', () => {
        expect([...new Set(linkFields.map(({ f }) => f.key))].sort()).toEqual(['amount', 'chance', 'needs', 'why_it_matters']);
        expect([...relationFieldKeysFor('GAME').keys].sort()).toEqual(['amount', 'chance', 'needs', 'why_it_matters']);
        // The figures and the condition are a game's alone: no story link carries one.
        expect(relationFieldKeysFor('BOOK').keys.filter((k) => ['amount', 'chance', 'needs'].includes(k))).toEqual([]);
    });

    it('each is one type with one label everywhere', () => {
        const shapes = new Map<string, Set<string>>();
        for (const { f } of linkFields) shapes.set(f.key, (shapes.get(f.key) ?? new Set()).add(JSON.stringify({ ...f, help: null, order: null })));
        expect([...shapes].map(([key, s]) => [key, s.size])).toEqual(expect.arrayContaining([['why_it_matters', 1], ['amount', 1], ['chance', 1], ['needs', 1]]));
        const one = (key: string) => linkFields.find((x) => x.f.key === key)!.f;
        expect(one('amount')).toMatchObject({ type: 'number', unit: 'count', min: 1, max: 1_000_000, decimals: 0 });
        expect(one('chance')).toMatchObject({ type: 'number', unit: 'percent', min: 0, max: 100, decimals: 1 });
        expect(one('needs').type).toBe('condition');
        expect(one('why_it_matters')).toMatchObject({ type: 'text', label: 'Why it matters', required: false });
    });

    it('its help says what the figure or the direction means, where two readings are possible', () => {
        expect(help('RESOURCE', 'converts_to', 'amount')).toContain('How much of the first makes ONE of the second.');
        expect(help('RESOURCE', 'pays_for', 'amount')).toMatch(/price/i);
        expect(help('LEVEL', 'leads_to', 'why_it_matters')).toMatch(/one way[^]*two links/);
        expect(help('LEVEL', 'leads_to', 'needs')).toMatch(/exact door[^]*side by side are one link[^]*“Any of”/);
        for (const kind of ['RESOURCE', 'ABILITY', 'ITEM', 'LEVEL'] as const) expect(help(kind, 'opens', 'why_it_matters')).toMatch(/any way in/);
        expect(help('ITEM', 'found_in', 'amount')).toMatch(/lies in the world[^]*earned/);
        for (const kind of ['RESOURCE', 'ITEM'] as const) expect(help(kind, 'earned_from', 'amount')).toMatch(/paid out for winning or finishing/);
        expect(getTemplate('ITEM').fields.find((f) => f.key === 'rarity')!.help).toMatch(/sets no chance/);
    });
});

describe('a game entry and its twin in the story', () => {
    it.each([
        ['ITEM', 'object', 'is_in_the_world'],
        ['LEVEL', 'setting', 'set_in'],
        ['ENEMY', 'character', 'is_in_the_world'],
    ] as const)('%s and the %s are told apart, and %s is the way across', (kind, twin, link) => {
        expect(getTemplate(kind).description).toMatch(new RegExp(`; an? ${twin} is `));
        expect(getTemplate(kind).relationTypes.map((r) => r.key)).toContain(link);
        expect(help(kind, link, 'why_it_matters')).toMatch(/this link joins the two/);
    });

    it('a system is told apart from a world rule', () => {
        expect(getTemplate('SYSTEM').description).toMatch(/A system is how the game works; a world rule is /);
    });
});

describe('the fields', () => {
    it('only a shown name and a shown text are the words the player reads, and each says whose they are (D75)', () => {
        const player = allFields.filter(({ f }) => 'playerText' in f && f.playerText);
        expect(player.map(({ f }) => f.key).filter((k) => k !== 'shown_name' && k !== 'shown_text')).toEqual([]);
        expect(player).toHaveLength(allFields.filter(({ f }) => f.key === 'shown_name' || f.key === 'shown_text').length);
        expect(new Set(player.map(({ f }) => f.help))).toEqual(new Set(['The words the player reads. Yours: nothing writes them for you.']));
        // The player's choices and a quest's steps are the design's notes, and say so.
        for (const [kind, key] of [['ENCOUNTER', 'choices'], ['QUEST', 'steps']] as const) expect(getTemplate(kind).fields.find((f) => f.key === key)!.help).toMatch(/not words the player reads/);
    });

    it('a figure starts at 0 and stops at a million, whole where the thing is counted', () => {
        const whole = ['count', 'point', 'triangle', 'pixel'];
        const wrong = SHIPPED_GAME_KINDS.flatMap((kind) => getTemplate(kind).fields.flatMap((f) => (f.type === 'number' && !(f.min === 0 && f.max === 1_000_000 && f.decimals === (whole.includes(f.unit) ? 0 : 2)) ? [`${kind}.${f.key}`] : [])));
        expect(wrong).toEqual([]);
    });

    it('a condition may name only kinds this version has a template for', () => {
        const kinds = [...new Set(Object.values(CONDITION_ATOM_KINDS).flat())];
        expect(kinds.sort()).toEqual(['ABILITY', 'ITEM', 'LEVEL', 'QUEST', 'RESOURCE']);
        expect(kinds.filter((k) => !(SHIPPED_GAME_KINDS as readonly string[]).includes(k))).toEqual([]);
    });
});

it('the help guide names every kind, every link that needs a word of care, and who writes the words a player reads', () => {
    const guide = fs.readFileSync(path.resolve(DIR, '../../../../docs/user/game.md'), 'utf8');
    expect(SHIPPED_GAME_KINDS.filter((k) => !guide.includes(`| ${getTemplate(k).label} |`))).toEqual([]);
    for (const [kind, link] of [['LEVEL', 'leads_to'], ['ITEM', 'opens'], ['ITEM', 'found_in'], ['ITEM', 'earned_from'], ['RESOURCE', 'converts_to'], ['RESOURCE', 'pays_for'], ['ITEM', 'is_in_the_world'], ['LEVEL', 'set_in'], ['ASSET', 'depicts']] as const) {
        expect(guide).toContain(`**${getTemplate(kind).relationTypes.find((r) => r.key === link)!.label}**`);
    }
    expect(guide).toMatch(/nothing writes them for\s+you/);
});

describe('the files', () => {
    it('one for each kind, filed under its name, and no other', () => {
        expect(fs.readdirSync(path.join(DIR, 'game')).sort()).toEqual(SHIPPED_GAME_KINDS.map((k) => `${k.toLowerCase()}.json`).sort());
        for (const kind of SHIPPED_GAME_KINDS) expect(JSON.parse(fs.readFileSync(path.join(DIR, 'game', `${kind.toLowerCase()}.json`), 'utf8'))).toEqual(RAW_TEMPLATES[kind]);
    });
});

/** SHA-256 of each story template as 12.3 left it. A game links to the story from its own side, so none of them moves. */
const STORY_FILES: ReadonlyArray<readonly [string, string]> = [
    ['premise', '1b00a21c4a7b5e6743a1f6ecbda6479105787f5b0140fdaf244eafb578d59d28'],
    ['plot', '0a51622bc65214cd312b799ab509b2e388665bea5a9071a687984ad0f421bcbd'],
    ['plot_beat', 'f583c66ca63662b526917aea652f809c5065f2b9f2e8caa839eefaf2329c5703'],
    ['character', 'aeb08f8de922d50dbbde77fbf7b3ecf55d8b8b3bed34be6be3af47eecc880fed'],
    ['setting', '07ab40ed12dc5c1c153fa364b5644c8e17f9ee809d5783c89099f52748d40d68'],
    ['theme', 'a3c557f467b5c6232d4a507000215a60d5156fda727225001cea0f3ce98ef0a0'],
    ['mood', '6106696f04b71cd4f8a44a1d0c34f101ba0bd2041413696246e76c1940a01138'],
    ['texture', 'c5ac5ee0d9d0c8e79280f3bb92aefaa1c4b38d478b02803b513a972324bd7227'],
    ['style', 'bb4a33cad9d6c35480450cfcbda01f37b824af6241302519ead675e6b282398a'],
    ['pov', 'f987f40248373a0295c8021b051e773b5e8b7e277b46c091af19904be6453f8a'],
    ['world_rule', '0baa2de69991385f3adc22d438d9b0ff191ceb1fdd9c5fe4b8ca54e1ee6365ee'],
    ['timeline_event', '8bf72d502f5d5802012ed109d3bae277f1a42f0ce08821beea4f4865c01a84b0'],
    ['faction', 'e3b2f902098394aff861254eb8a891a21c935bf711318eea07c52ca5425fdff7'],
    ['object', 'b8b9882ebb0e8a7fe7870df67277b4a2e02c33b9e393e1593bc2d6775a67249b'],
    ['research', '9babd693ee2c6429a82ced5a061cd3083da80e2974ec5f8be5e7352ec5670a09'],
    ['custom', '2a02d786f9fa4ccd7a77eac6da0177ffda78ec4fa850d1fd4ee0506d3a727ff0'],
];

describe('the story’s templates', () => {
    it.each(STORY_FILES)('%s.json is what it was, to the byte', (name, sha256) => {
        expect(createHash('sha256').update(fs.readFileSync(path.join(DIR, `${name}.json`))).digest('hex')).toBe(sha256);
    });

    it('are all listed here, and a book is offered no link to a game kind', () => {
        // What may end at a story kind in a book is what a story kind declares, whatever a game's kinds link to.
        expect(BOOK_KINDS.flatMap((k) => relationTypesInto(k).map((r) => r.fromKind)).filter(isGameKind)).toEqual([]);
        expect(STORY_FILES.map(([n]) => n)).toEqual(BOOK_KINDS.map((k) => k.toLowerCase()));
        for (const kind of BOOK_KINDS as readonly BibleKind[]) expect(relationOptionsFor(kind, 'BOOK').flatMap((o) => o.otherKinds.filter(isGameKind))).toEqual([]);
    });
});

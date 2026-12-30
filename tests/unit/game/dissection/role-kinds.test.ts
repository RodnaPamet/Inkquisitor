/**
 * The game role-kinds table (17.1): one row a role kind, each naming only kinds a game's bible offers in this version;
 * it is loaded as the story tables are, so a review is bound to the content it read; the committed table is left for
 * the owner, with empty review fields; and a planted broken copy is refused by name.
 */
import { createHash } from 'node:crypto';
import * as fs from 'node:fs';
import * as path from 'node:path';
import { kindsForMedium, SHIPPED_GAME_KINDS, UNKNOWN_KINDS } from '@/lib/bible/kinds';
import { LAUNCH_RECORD_OWNER } from '@/lib/launch/owner';
import { gameCanonicalJson, gameSha256Hex, gameTableContentHash } from '@/lib/game/dissection/content-hash';
import { canonicalJson, tableContentHash } from '@/lib/patterns/relations';
import {
    bibleKindsForRole,
    GAME_ROLE_KINDS_ROWS,
    GAME_ROLE_KINDS_TABLE,
    GAME_TABLE_OWNER_WORDS,
    gameRoleKindsReview,
    parseGameRoleKinds,
    RAW_GAME_ROLE_KINDS,
    roleMayBind,
    type GameRoleKindsTable,
} from '@/lib/game/dissection/role-kinds';
import { GAME_ROLE_KINDS } from '@/lib/game/dissection/vocabulary';
import { frameworkNamesIn, stringsIn } from '../../../helpers/banned-framework-terms';

type Raw = GameRoleKindsTable & { rows: Array<{ roleKind: string; bibleKinds: string[]; reason: string }> };
const copy = (): Raw => JSON.parse(JSON.stringify(RAW_GAME_ROLE_KINDS)) as Raw;
const problemsOf = (edit: (raw: Raw) => void, owner: string | null = LAUNCH_RECORD_OWNER): string => {
    const raw = copy();
    edit(raw);
    return parseGameRoleKinds(raw, owner).problems.join('\n');
};

describe('the table', () => {
    it('has one row a role kind, in the vocabulary\'s order', () => {
        expect(GAME_ROLE_KINDS_ROWS.table).toBe(GAME_ROLE_KINDS_TABLE);
        expect(GAME_ROLE_KINDS_ROWS.rows.map((r) => r.roleKind)).toEqual([...GAME_ROLE_KINDS]);
    });

    it('maps each role kind to kinds of the bible, as the specification gives two of them', () => {
        expect(bibleKindsForRole('OPPONENT')).toEqual(['ENEMY', 'CHARACTER']);
        expect(bibleKindsForRole('SKILL')).toEqual(['MECHANIC']);
        expect(Object.fromEntries(GAME_ROLE_KINDS.map((k) => [k, bibleKindsForRole(k)]))).toEqual({
            PLAYER: ['CHARACTER'],
            OPPONENT: ['ENEMY', 'CHARACTER'],
            HELPER: ['CHARACTER'],
            PLACE: ['LEVEL', 'SETTING'],
            ITEM: ['ITEM', 'OBJECT'],
            RESOURCE: ['RESOURCE'],
            ABILITY: ['ABILITY'],
            SKILL: ['MECHANIC'],
            GOAL: ['QUEST'],
            RULE: ['SYSTEM', 'MECHANIC', 'WORLD_RULE'],
            SCREEN: [],
        });
    });

    it('names only kinds a game\'s bible offers in this version, and a kind that is stored without a template stands in for nothing', () => {
        const offered: readonly string[] = kindsForMedium('GAME');
        const named = GAME_ROLE_KINDS_ROWS.rows.flatMap((r) => r.bibleKinds);
        expect(named.filter((k) => !offered.includes(k))).toEqual([]);
        expect(named.filter((k) => (UNKNOWN_KINDS as readonly string[]).includes(k))).toEqual([]);
        // The three the research found no kind for have one since 12.4.
        for (const k of ['RESOURCE', 'ABILITY', 'MECHANIC']) expect(SHIPPED_GAME_KINDS as readonly string[]).toContain(k);
        expect(roleMayBind('OPPONENT', 'ENEMY')).toBe(true);
        expect(roleMayBind('OPPONENT', 'LEVEL')).toBe(false);
        expect(roleMayBind('SCREEN', 'UI_SCREEN')).toBe(false);
    });

    it('every row says why, in words that name no framework', () => {
        const words = stringsIn(RAW_GAME_ROLE_KINDS);
        for (const r of GAME_ROLE_KINDS_ROWS.rows) expect(r.reason.length).toBeGreaterThan(40);
        expect(frameworkNamesIn(words.join('\n'))).toEqual([]);
    });

    it('is the file the module reads', () => {
        const onDisk = JSON.parse(fs.readFileSync(path.join(process.cwd(), 'src/lib/game/dissection/role-kinds.json'), 'utf8')) as unknown;
        expect(RAW_GAME_ROLE_KINDS).toEqual(onDisk);
    });
});

describe('a broken table is refused, by name', () => {
    it.each([
        ['a role kind with no row', (r: Raw) => void r.rows.pop(), /one row a role kind/],
        ['a role kind twice', (r: Raw) => void r.rows.push({ ...r.rows[0]! }), /one row a role kind/],
        ['rows out of the vocabulary\'s order', (r: Raw) => void r.rows.reverse(), /one row a role kind/],
        ['a kind that is stored and has no template', (r: Raw) => void r.rows[10]!.bibleKinds.push('UI_SCREEN'), /UI_SCREEN is not a kind a game's bible offers/],
        ['a kind that is no kind', (r: Raw) => void r.rows[0]!.bibleKinds.push('HERO'), /HERO is not a kind/],
        ['a bible kind twice in a row', (r: Raw) => void r.rows[0]!.bibleKinds.push('CHARACTER'), /names a bible kind twice/],
        ['bible kinds out of the bible\'s order', (r: Raw) => void r.rows[1]!.bibleKinds.reverse(), /in the bible's own order/],
        ['a role kind that is none', (r: Raw) => void Object.assign(r.rows[0]!, { roleKind: 'CHARACTER' }), /rows\.0\.roleKind/],
        ['a member the schema does not know', (r: Raw) => void Object.assign(r.rows[0]!, { standsFor: 'HELPER' }), /rows\.0/],
        ['an empty reason', (r: Raw) => void (r.rows[0]!.reason = ''), /rows\.0\.reason/],
        ['another table\'s name', (r: Raw) => void Object.assign(r, { table: 'role-kinds' }), /table/],
    ])('%s', (_name, edit, problem) => {
        expect(problemsOf(edit)).toMatch(problem);
    });

    it('the unbroken copy is accepted, so each case above fails for its own break', () => {
        expect(problemsOf(() => undefined)).toBe('');
    });
});

describe('the owner\'s review', () => {
    const reviewed = (at: string | null, by: string | null, hash: string | null | 'CONTENT', edit?: (r: Raw) => void, owner: string | null = LAUNCH_RECORD_OWNER) => {
        const raw = copy();
        Object.assign(raw, { reviewedAt: at, reviewedBy: by, reviewedHash: hash === 'CONTENT' ? gameTableContentHash(GAME_ROLE_KINDS_ROWS) : hash });
        edit?.(raw);
        return parseGameRoleKinds(raw, owner);
    };

    it('the committed table carries empty review fields: it is left for the owner', () => {
        expect(RAW_GAME_ROLE_KINDS).toMatchObject({ reviewedAt: null, reviewedBy: null, reviewedHash: null });
        expect(gameRoleKindsReview()).toEqual({ reviewed: false, stale: false, reviewedAt: null, reviewedBy: null, reviewedHash: null, contentHash: gameTableContentHash(GAME_ROLE_KINDS_ROWS) });
        expect(gameRoleKindsReview().contentHash).toMatch(/^sha256:[0-9a-f]{64}$/);
    });

    it('with every field set by the owner over the content it has, it reads as reviewed', () => {
        for (const by of [GAME_TABLE_OWNER_WORDS, LAUNCH_RECORD_OWNER]) {
            if (by === null) continue;
            const { table, problems } = reviewed('2026-12-30', by, 'CONTENT');
            expect(problems).toEqual([]);
            expect(gameRoleKindsReview(table!)).toMatchObject({ reviewed: true, stale: false });
        }
    });

    it('an edit after the review leaves it unreviewed: the review is of other content', () => {
        const { table, problems } = reviewed('2026-12-30', GAME_TABLE_OWNER_WORDS, 'CONTENT', (r) => void (r.rows[10]!.reason = `${r.rows[10]!.reason} And so it waits.`));
        expect(problems).toEqual([]);
        expect(gameRoleKindsReview(table!)).toMatchObject({ reviewed: false, stale: true });
    });

    it('the hash is of the content, not the comment or the review fields', () => {
        const { table } = reviewed('2026-12-30', GAME_TABLE_OWNER_WORDS, 'CONTENT', (r) => void Object.assign(r, { $comment: 'another comment' }));
        expect(gameRoleKindsReview(table!).contentHash).toBe(gameRoleKindsReview().contentHash);
    });

    it('the hash is the story tables\' rule, written a second time: the same answer over the same table, and node\'s SHA-256', () => {
        const node = (t: string) => createHash('sha256').update(t, 'utf8').digest('hex');
        const inputs = ['', 'abc', 'a'.repeat(55), 'a'.repeat(56), 'a'.repeat(64), 'a'.repeat(1000), 'ore \u2192 coin \u00b6 \u5fc3 \ud83d\udf02', gameCanonicalJson(GAME_ROLE_KINDS_ROWS)];
        for (const t of inputs) expect([t.length, gameSha256Hex(t)]).toEqual([t.length, node(t)]);
        expect(gameSha256Hex('abc')).toBe('ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad');
        expect(gameCanonicalJson(RAW_GAME_ROLE_KINDS)).toBe(canonicalJson(RAW_GAME_ROLE_KINDS));
        expect(gameCanonicalJson({ b: [2, { d: null, c: 'x' }], a: undefined, z: true })).toBe('{"b":[2,{"c":"x","d":null}],"z":true}');
        expect(gameTableContentHash(GAME_ROLE_KINDS_ROWS)).toBe(tableContentHash(GAME_ROLE_KINDS_ROWS));
        expect(gameTableContentHash(GAME_ROLE_KINDS_ROWS)).toBe(`sha256:${node(JSON.stringify({ provenance: GAME_ROLE_KINDS_ROWS.provenance, rows: GAME_ROLE_KINDS_ROWS.rows.map((r) => ({ bibleKinds: r.bibleKinds, reason: r.reason, roleKind: r.roleKind })), table: GAME_ROLE_KINDS_ROWS.table, version: 1 }))}`);
    });

    it('some review fields without the others, a reviewer who is not the owner, and a date that is none are refused', () => {
        expect(reviewed('2026-12-30', null, null).problems.join()).toMatch(/set together/);
        expect(reviewed('2026-12-30', 'Somebody Else', 'CONTENT').problems.join()).toMatch(/must be the owner/);
        expect(reviewed('2026-12-30', 'Somebody Else', 'CONTENT', undefined, null).problems.join()).toMatch(/must be the owner/);
        expect(reviewed('30 December', GAME_TABLE_OWNER_WORDS, 'CONTENT').table).toBeNull();
        expect(reviewed('2026-13-45', GAME_TABLE_OWNER_WORDS, 'CONTENT').table).toBeNull();
        expect(reviewed('2026-12-30', GAME_TABLE_OWNER_WORDS, 'abc').table).toBeNull();
    });
});

/** An asset's states (14.1): who may move them, what the checks make of a version, and why an approval is refused. */
import fs from 'node:fs';
import path from 'node:path';
import { recipeSha256, versionSha256, briefSha256 } from '@/lib/game/asset/hash';
import type { LicenceStanding } from '@/lib/game/asset/licences';
import { ASSET_DECISIONS, ASSET_REFUSALS, ASSET_STATES, checkOutcome, DECIDED_STATES, decisionRefusal, engineVerdicts, isOutOfDate, REPAIRS_IN_A_ROW_MAX, repairsSpent, VERSION_MOVES, VERSION_STATES, type DecisionFacts, type Made } from '@/lib/game/asset/states';
import { ASSET_ORIGINS, ASSET_TYPES, TARGET_PROFILE_IDS } from '@/lib/game/asset/vocabulary';
import { file, manifestOf, readyCheck, sourceCheck } from '../../../helpers/game-assets';
import { REPO_ROOT } from '../../../helpers/repo-files';

describe('the words are the database’s', () => {
    const sql = fs.readFileSync(path.join(REPO_ROOT, 'prisma/migrations/20261230130000_game_assets/migration.sql'), 'utf8');
    const wordsIn = (text: string): string[] => [...text.matchAll(/'([A-Za-z_-]+)'/g)].map((m) => m[1]);
    const statement = (name: string): string => {
        const at = sql.indexOf(`"${name}" CHECK`);
        if (at < 0) throw new Error(`no ${name}`);
        return sql.slice(at, sql.indexOf(';', at));
    };

    it.each([
        ['GameAsset_state_known', ASSET_STATES],
        ['GameAsset_type_known', ASSET_TYPES],
        ['GameAssetVersion_state_known', VERSION_STATES],
        ['GameAssetVersion_origin_known', ASSET_ORIGINS],
    ] as Array<[string, readonly string[]]>)('%s', (name, list) => {
        expect(wordsIn(statement(name)).sort()).toEqual([...list].sort());
    });

    it('target profiles, and the states a decision led to', () => {
        expect([...new Set(wordsIn(statement('GameAsset_target_profiles')))].sort()).toEqual([...TARGET_PROFILE_IDS].sort());
        expect(wordsIn(statement('GameAssetVersion_decision')).sort()).toEqual([...DECIDED_STATES].sort());
    });

    it('every move, and no other', () => {
        const moves = sql.slice(sql.indexOf('IF NEW."state" IS DISTINCT FROM OLD."state" AND NOT ('), sql.indexOf("% to % refused"));
        const held = [...moves.matchAll(/OLD\."state" = '(\w+)' AND NEW\."state" (?:= '(\w+)'|IN \(([^)]*)\))/g)].flatMap(([, from, one, many]) => (one ? [one] : wordsIn(many)).map((to) => `${from}>${to}`));
        expect(held.sort()).toEqual(VERSION_STATES.flatMap((from) => VERSION_MOVES[from].map((to) => `${from}>${to}`)).sort());
    });
});

it('only a checked version waits for a person, and nothing leads back to being undecided', () => {
    for (const from of VERSION_STATES) {
        expect([from, VERSION_MOVES[from].some((to) => (ASSET_DECISIONS as readonly string[]).includes(to))]).toEqual([from, from === 'CHECKED']);
        if ((DECIDED_STATES as readonly string[]).includes(from)) expect(VERSION_MOVES[from].every((to) => to === 'SUPERSEDED')).toBe(true);
    }
});

describe('what the checks make of a version', () => {
    const outcome = (...results: Parameters<typeof checkOutcome>[0]) => checkOutcome(results);

    it('is CHECKED only when every check that must hold of any file passed', () => {
        expect(outcome(sourceCheck(), sourceCheck({ check: 'names' }))).toBe('CHECKED');
        expect(outcome(sourceCheck(), sourceCheck({ check: 'names', verdict: 'FAIL' }))).toBe('CHECK_FAILED');
        // "Not assessed" is not "nothing wrong": an empty model is no pass (rule 6), and no check at all is a file nobody read.
        expect(outcome(sourceCheck(), sourceCheck({ check: 'triangles', verdict: 'NOT_ASSESSED', reason: 'EMPTY' }))).toBe('CHECK_FAILED');
        expect(outcome()).toBe('CHECK_FAILED');
        expect(outcome(readyCheck('unity-desktop-urp'))).toBe('CHECK_FAILED');
    });

    it('is not held back by a warning, by what an engine needs, or by what only a tool can check', () => {
        expect(outcome(sourceCheck(), sourceCheck({ check: 'pivot', blocks: false, verdict: 'FAIL' }))).toBe('CHECKED');
        expect(outcome(sourceCheck(), readyCheck('unity-desktop-urp', { verdict: 'FAIL' }))).toBe('CHECKED');
        expect(outcome(sourceCheck(), sourceCheck({ check: 'round_trip', stage: 'TOOL', verdict: 'NOT_ASSESSED', reason: 'NOT_CHECKED_HERE' }))).toBe('CHECKED');
    });
});

const ALLOWED: LicenceStanding = { standing: 'ALLOWED', code: 'cc0-1.0', name: 'CC0', reviewed: false, shareAlike: false };
const HASH = 'a'.repeat(64);
const asked = (over: Partial<DecisionFacts> = {}): DecisionFacts => ({
    decision: 'APPROVED',
    shownSha256: HASH,
    versionSha256: HASH,
    state: 'CHECKED',
    plan: { targetProfiles: ['unity-desktop-urp'], budgetClass: 'prop.medium', solid: false },
    manifest: { budgetClass: 'prop.medium', solid: false, representations: [file('master'), file('engine-unity')], results: [sourceCheck(), readyCheck('unity-desktop-urp')] },
    licence: ALLOWED,
    shareAlikeSeen: false,
    ...over,
});

describe('an approval', () => {
    it('is taken when everything holds', () => expect(decisionRefusal(asked())).toBeNull());

    it('a sound file with no collision shape is CHECKED, and no engine takes it', () => {
        const results = [sourceCheck(), readyCheck('unity-desktop-urp', { verdict: 'FAIL', reason: 'NONE_FOUND' })];
        expect(checkOutcome(results)).toBe('CHECKED');
        expect(decisionRefusal(asked({ manifest: { budgetClass: 'prop.medium', solid: false, representations: [file('master'), file('engine-unity')], results } }))).toEqual({
            reason: 'NOT_ENGINE_READY',
            details: { engines: [{ engine: 'unity', profile: 'unity-desktop-urp', reason: 'CHECK_FAILED' }] },
        });
    });

    it('a check only an engine can make never holds a version back', () => {
        const results = [sourceCheck(), readyCheck('unity-desktop-urp'), sourceCheck({ check: 'round_trip', stage: 'TOOL', profile: 'unity-desktop-urp', verdict: 'NOT_ASSESSED', reason: 'NOT_CHECKED_HERE' })];
        expect(decisionRefusal(asked({ manifest: { budgetClass: 'prop.medium', solid: false, representations: [file('engine-unity')], results } }))).toBeNull();
    });

    it('for both engines needs both: with only Unity ready it is refused and names Unreal; with both, one approval covers both', () => {
        const plan = { targetProfiles: ['unity-desktop-urp', 'unreal-desktop'] as const, budgetClass: 'prop.medium', solid: false };
        const unity = { budgetClass: 'prop.medium', solid: false, representations: [file('engine-unity')], results: [sourceCheck(), readyCheck('unity-desktop-urp')] };
        expect(decisionRefusal(asked({ plan, manifest: unity }))).toEqual({ reason: 'NOT_ENGINE_READY', details: { engines: [{ engine: 'unreal', profile: 'unreal-desktop', reason: 'NO_FILE' }] } });
        // A file that nobody checked for that engine is not ready either, and neither is one judged by another profile of it.
        const unchecked = { ...unity, representations: [file('engine-unity'), file('engine-unreal')] };
        expect(engineVerdicts(plan, unchecked)).toEqual([
            { engine: 'unity', profile: 'unity-desktop-urp', ready: true, reason: null },
            { engine: 'unreal', profile: 'unreal-desktop', ready: false, reason: 'NOT_CHECKED' },
        ]);
        expect(engineVerdicts({ ...plan, targetProfiles: ['unreal-desktop'] }, { ...unchecked, results: [readyCheck('unreal-desktop-nanite')] })[0].reason).toBe('NOT_CHECKED');
        expect(decisionRefusal(asked({ plan, manifest: { ...unchecked, results: [...unity.results, readyCheck('unreal-desktop')] } }))).toBeNull();
    });

    it('with no engine picked is refused: nothing was judged, and nothing judged is not ready', () => {
        expect(decisionRefusal(asked({ plan: { targetProfiles: [], budgetClass: null, solid: false } }))).toEqual({ reason: 'NOT_ENGINE_READY', details: { engines: [] } });
    });

    it('a blocking check nobody could make holds an engine back; one that only warns does not', () => {
        const with_ = (over: Parameters<typeof readyCheck>[1]) => decisionRefusal(asked({ manifest: { budgetClass: 'prop.medium', solid: false, representations: [file('engine-unity')], results: [readyCheck('unity-desktop-urp'), readyCheck('unity-desktop-urp', { check: 'triangles', ...over })] } }));
        expect(with_({ verdict: 'NOT_ASSESSED', reason: 'NO_LIMIT_SET' })?.reason).toBe('NOT_ENGINE_READY');
        expect(with_({ verdict: 'NOT_ASSESSED', reason: 'NO_LIMIT_SET', blocks: false })).toBeNull();
    });

    it('every file of an engine has to have been looked at: a second level of detail nobody read is not ready', () => {
        const second = { ...file('engine-unity'), path: 'mill/engine-unity_lod1.glb' };
        const of = (...results: Parameters<typeof checkOutcome>[0]) => decisionRefusal(asked({ manifest: { budgetClass: 'prop.medium', solid: false, representations: [file('engine-unity'), second], results: [...results] } }));
        const notChecked = { reason: 'NOT_ENGINE_READY', details: { engines: [{ engine: 'unity', profile: 'unity-desktop-urp', reason: 'NOT_CHECKED' }] } };
        expect(of(readyCheck('unity-desktop-urp'))).toEqual(notChecked);
        expect(of(readyCheck('unity-desktop-urp'), readyCheck('unity-desktop-urp', { file: null }))).toEqual(notChecked);
        expect(of(readyCheck('unity-desktop-urp'), readyCheck('unity-desktop-urp', { file: second.path }))).toBeNull();
    });

    it('limits that were changed after the checks have judged nothing yet', () => {
        const { manifest } = asked();
        for (const budgetClass of ['prop.small', null]) {
            expect(engineVerdicts({ targetProfiles: ['unity-desktop-urp'], budgetClass, solid: false }, manifest)).toEqual([{ engine: 'unity', profile: 'unity-desktop-urp', ready: false, reason: 'NOT_CHECKED' }]);
        }
        // Marked as solid since: whether its surface is closed was never asked.
        expect(engineVerdicts({ ...asked().plan, solid: true }, manifest)[0]).toMatchObject({ ready: false, reason: 'NOT_CHECKED' });
        expect(engineVerdicts({ ...asked().plan, solid: true }, { ...manifest, solid: true })[0]).toMatchObject({ ready: true });
    });

    it('is refused before it is checked, for another hash, and for its licence, which it names', () => {
        for (const state of VERSION_STATES.filter((s) => s !== 'CHECKED')) expect(decisionRefusal(asked({ state }))?.reason).toBe('ASSET_NOT_CHECKED');
        expect(decisionRefusal(asked({ shownSha256: 'b'.repeat(64) }))?.reason).toBe('ASSET_CHANGED');
        expect(decisionRefusal(asked({ licence: { standing: 'UNKNOWN', code: null } }))).toEqual({ reason: 'LICENCE_UNKNOWN', details: { licence: null } });
        expect(decisionRefusal(asked({ licence: { standing: 'REFUSED', code: 'x', name: 'The X Licence', reviewed: false, because: 'NOT_COMMERCIAL' } }))).toEqual({ reason: 'LICENCE_NOT_ALLOWED', details: { licence: 'x', name: 'The X Licence', because: 'NOT_COMMERCIAL' } });
    });

    it('under a share-alike licence waits for a yes to what it asks, after every wall and never instead of one', () => {
        const licence: LicenceStanding = { ...ALLOWED, code: 'sa', name: 'SA', shareAlike: true };
        expect(decisionRefusal(asked({ licence }))).toEqual({ reason: 'SHARE_ALIKE_NOT_SEEN', details: { licence: 'sa', name: 'SA' } });
        expect(decisionRefusal(asked({ licence, shareAlikeSeen: true }))).toBeNull();
        expect(decisionRefusal(asked({ licence, plan: { targetProfiles: [], budgetClass: null, solid: false } }))?.reason).toBe('NOT_ENGINE_READY');
        for (const decision of ['RETAKE', 'REJECTED'] as const) expect(decisionRefusal(asked({ licence, decision }))).toBeNull();
    });

    it('a retake and a rejection ask for the version that was shown, and nothing of its licence or its engines', () => {
        for (const decision of ['RETAKE', 'REJECTED'] as const) {
            const poor = asked({ decision, licence: { standing: 'UNKNOWN', code: null }, plan: { targetProfiles: [], budgetClass: null, solid: false }, manifest: { budgetClass: null, solid: false, representations: [], results: [] } });
            expect(decisionRefusal(poor)).toBeNull();
            expect(decisionRefusal({ ...poor, shownSha256: 'b'.repeat(64) })?.reason).toBe('ASSET_CHANGED');
        }
    });
});

it('five repairs in a row, and then a person looks; one that passed in between starts the count again', () => {
    const repairs = (n: number, state: Made['state'] = 'CHECK_FAILED'): Made[] => Array.from({ length: n }, () => ({ state, parent: 'CHECK_FAILED' }));
    const first: Made = { state: 'CHECK_FAILED', parent: null };
    expect([repairsSpent([]), repairsSpent([first]), repairsSpent([...repairs(REPAIRS_IN_A_ROW_MAX - 1), first]), repairsSpent([...repairs(REPAIRS_IN_A_ROW_MAX), first])]).toEqual([false, false, false, true]);
    // One nobody checked yet is a repair like the others, or a hundred could wait in line.
    expect(repairsSpent([...repairs(3, 'REGISTERED'), ...repairs(2)])).toBe(true);
    for (const passed of ['CHECKED', 'RETAKE', 'APPROVED'] as const) expect(repairsSpent([...repairs(4), { state: passed, parent: 'CHECK_FAILED' }, ...repairs(9)])).toBe(false);
    expect(repairsSpent([...repairs(4), first, ...repairs(9)])).toBe(false);
});

it('out of date is the entry saved since, and an entry that is gone is no answer', () => {
    const made = manifestOf();
    expect([isOutOfDate(made, made.bibleVersionId), isOutOfDate(made, 'cversion00000000000000002'), isOutOfDate(made, null)]).toEqual([false, true, null]);
});

describe('what an approval is for', () => {
    const base = manifestOf();
    const hash = versionSha256(base);

    it('is the same before the checks and after them, and once it is approved', () => {
        const later = { ...base, targetProfiles: ['unreal-desktop' as const], budgetClass: null, checkSetVersion: 2, results: [sourceCheck()], meshes: [{ file: 'mill/master.glb', name: 'a', triangles: 1, vertices: 3, placed: 1, size: { x: 1, y: 1, z: 1 } }], approval: { role: 'OWNER' as const, at: '2026-12-29T10:00:00.000Z' } };
        expect(versionSha256(later)).toBe(hash);
    });

    it('is another for one other byte, another origin, another parent, another entry or another thing it depends on', () => {
        const others: Array<Partial<typeof base>> = [
            { representations: [{ ...base.representations[0], sha256: 'f'.repeat(64) }] },
            { representations: [...base.representations, file('engine-unity')] },
            { licence: 'own-work' },
            { author: null },
            { sourceSha256: null },
            { obtainedAt: '2026-12-28' },
            { version: 2, parentVersion: 1 },
            { bibleVersionId: 'cversion00000000000000002' },
            { briefSha256: 'f'.repeat(64) },
            { dependsOn: [{ assetId: 'casset0000000000000000002', version: 1, sha256: 'b'.repeat(64) }] },
        ];
        const seen = new Set([hash, ...others.map((o) => versionSha256({ ...base, ...o }))]);
        expect(seen.size).toBe(others.length + 1);
    });
});

it('a recipe is another for another argument, and a brief for another figure', () => {
    const recipe = { tool: 'BLENDER' as const, toolVersion: '5.2.6', commands: [{ id: 'scene.create', version: 1, argsSha256: 'c'.repeat(64) }], inputs: [] };
    expect(recipeSha256({ ...recipe, commands: [{ ...recipe.commands[0], argsSha256: 'd'.repeat(64) }] })).not.toBe(recipeSha256(recipe));
    const brief = { asset_type: 'prop', triangle_limit: 1_000, texture_pixels: null, height_metres: 2, skeleton: null };
    expect(briefSha256({ ...brief, height_metres: 3 })).not.toBe(briefSha256(brief));
});

it('every refusal is a code', () => {
    for (const code of ASSET_REFUSALS) expect(code).toMatch(/^[A-Z][A-Z_]+$/);
});

/** The effect classes and the command catalogue (Phase 13.1, D77). */
import { z } from 'zod';
import { COMMANDS, PICTURE_SIDE_MAX, type CatalogueEntry } from '@/lib/tools/catalogue';
import { checkCommand } from '@/lib/tools/command';
import { TOOLS, type Command } from '@/lib/tools/contract';
import { EFFECTS, effectsOfWrites, effectsWhenStarting, isExactlyRead, isSwitchedOff, mergeEffects, needsCheckpoint, strictestOf, type Effect } from '@/lib/tools/effects';
import { FAKE_CATALOGUE, FAKE_COMMANDS } from '@/lib/tools/fake';

const entries = Object.entries(COMMANDS) as [keyof typeof COMMANDS, CatalogueEntry][];
const READING = ['project.check', 'scene.describe', 'views.capture', 'asset.validate'];

describe('the effect classes', () => {
    it('are eight, mildest first, each with its rule', () => {
        expect(EFFECTS.map((r) => r.effect)).toEqual(['READ', 'WRITE_SCENE', 'WRITE_FILE', 'BUILD', 'NETWORK', 'DESTROY', 'EXEC_CODE', 'PUBLISH']);
        for (const r of EFFECTS) expect(r.rule.length).toBeGreaterThan(20);
        expect(EFFECTS.filter((r) => r.approval === 'NONE').map((r) => r.effect)).toEqual(['READ']);
        expect(EFFECTS.filter((r) => r.approval === 'OFF').map((r) => r.effect)).toEqual(['EXEC_CODE', 'PUBLISH']);
        expect(EFFECTS.filter((r) => r.checkpoint).map((r) => r.effect)).toEqual(['WRITE_SCENE', 'WRITE_FILE', 'DESTROY', 'EXEC_CODE']);
        expect(EFFECTS.filter((r) => r.approval === 'ALWAYS').map((r) => r.effect)).toEqual(['NETWORK', 'DESTROY']);
        expect(EFFECTS.filter((r) => r.approval === 'RUN').map((r) => r.effect)).toEqual(['BUILD']);
    });
    it('the strictest of a set decides, and an empty set decides nothing', () => {
        expect(strictestOf(['DESTROY', 'READ', 'BUILD'])).toBe('DESTROY');
        expect(strictestOf(['BUILD', 'WRITE_FILE'])).toBe('BUILD');
        expect(strictestOf([])).toBeNull();
        expect(isExactlyRead([])).toBe(false);
        expect(isExactlyRead(['READ', 'BUILD'])).toBe(false);
        expect(needsCheckpoint(['BUILD'])).toBe(false);
        expect(isSwitchedOff(['WRITE_FILE', 'EXEC_CODE'])).toBe(true);
    });
    it('what a dry run finds is added, and nothing is dropped', () => {
        expect(mergeEffects(['WRITE_FILE'], ['DESTROY', 'WRITE_FILE'])).toEqual(['WRITE_FILE', 'DESTROY']);
        expect(mergeEffects(['WRITE_SCENE', 'WRITE_FILE'], [])).toEqual(['WRITE_SCENE', 'WRITE_FILE']);
    });
    it('a file an engine loads as code is new code; starting an engine runs what is there', () => {
        expect(effectsOfWrites(['Assets/Inkquisitor/Gate.prefab'])).toEqual(['WRITE_FILE']);
        for (const p of ['Assets/Door.CS', 'Plugins/x/x.uplugin', 'Content/Python/init_unreal.py', 'a/userSetup.mel', 'Assets/a.asmdef', 'b.dll', 'Packages/manifest.json', 'Assets/Plugins/iOS/x.mm']) expect(effectsOfWrites(['a.png', p])).toEqual(['WRITE_FILE', 'EXEC_CODE']);
        expect(effectsOfWrites(['Assets/Data/manifest.json'])).toEqual(['WRITE_FILE']);
        expect(effectsOfWrites([])).toEqual([]);
        for (const tool of TOOLS) expect(effectsWhenStarting(tool, ['READ'])).toEqual(tool === 'BLENDER' ? ['READ'] : ['READ', 'BUILD']);
    });
});

describe('the catalogue', () => {
    it('lists the fourteen commands, and those that read, the preparing, the export and the grey level have their arguments', () => {
        expect(entries.map(([id]) => id)).toEqual([...READING, 'asset.import', 'asset.prepare', 'asset.export', 'rig.build', 'data.apply', 'level.greybox', 'level.assemble', 'nav.bake', 'verify.run', 'project.package']);
        expect(entries.filter(([, e]) => e.args !== 'LATER').map(([id]) => id)).toEqual([...READING, 'asset.prepare', 'asset.export', 'level.greybox']);
    });
    it.each(entries)('%s has effects in every tool, limits and a read-back, and none that is switched off', (id, e) => {
        for (const tool of TOOLS) {
            const effects = e.effectsOf(tool, {});
            expect(effects.length).toBeGreaterThan(0);
            expect(new Set(effects).size).toBe(effects.length);
            expect(isSwitchedOff(effects)).toBe(false);
            expect(effects.includes('NETWORK')).toBe(false);
            if (READING.includes(id)) expect(isExactlyRead(effects)).toBe(true);
        }
        expect(e.version).toBeGreaterThanOrEqual(1);
        expect(e.timeLimitMs).toBeGreaterThan(0);
        expect(e.answerMaxBytes).toBeGreaterThan(0);
        expect(e.does.length).toBeGreaterThan(10);
        expect(e.readBack.length).toBeGreaterThan(5);
        for (const ending of e.writes) expect(ending).toMatch(/^\.[a-z0-9]+$/);
        expect(isSwitchedOff(effectsOfWrites(e.writes.map((ending) => `x${ending}`)))).toBe(false); // no command writes what an engine loads as code
        // a command that writes nothing in the project has no list; one whose arguments come later has none yet
        if (e.args !== 'LATER') expect(e.writes.length > 0).toBe(!isExactlyRead(e.effectsOf('UNREAL', {})));
    });
    it("an import changes the scene in Maya and a file in the engines, as the report's table says", () => {
        const of = (id: keyof typeof COMMANDS, tool: (typeof TOOLS)[number]): readonly Effect[] => (COMMANDS[id] as CatalogueEntry).effectsOf(tool, {});
        expect(TOOLS.map((t) => of('asset.import', t))).toEqual([['READ'], ['WRITE_SCENE'], ['WRITE_FILE'], ['WRITE_FILE']]);
        expect(of('data.apply', 'UNITY')).toEqual(['WRITE_FILE', 'DESTROY']);
        expect(of('level.greybox', 'UNREAL')).toEqual(['WRITE_SCENE', 'WRITE_FILE']);
        expect(of('project.package', 'UNREAL')).toEqual(['WRITE_FILE', 'BUILD']);
        for (const id of ['asset.prepare', 'rig.build'] as const) expect(of(id, 'BLENDER')).toEqual(['READ']); // the job folder alone
    });
    it('no argument is a free text, a path that leaves the project, a web address or code', () => {
        const texts: unknown[] = [];
        const walk = (node: unknown): void => {
            if (Array.isArray(node)) return node.forEach(walk);
            if (node === null || typeof node !== 'object') return;
            const n = node as Record<string, unknown>;
            // every text is one of a list, a word of ours, one of our ids, or a file of the project
            if (n.type === 'string' && !n.enum && n.const === undefined && n.format !== 'project-file' && !n.pattern) texts.push(n);
            if (n.type === 'object') expect(n.additionalProperties).toBe(false);
            Object.values(n).forEach(walk);
        };
        for (const [, e] of entries) if (e.args !== 'LATER') walk(z.toJSONSchema(e.args, { unrepresentable: 'any' }));
        expect(texts).toEqual([]);
        const file = (f: string) => (COMMANDS['asset.validate'].args.safeParse({ file: f }).success);
        expect(file('Art/gate.glb')).toBe(true);
        for (const bad of ['/etc/a.glb', '../a.glb', 'C:/a.glb', 'C:a.glb', '\\\\host\\share\\a.glb', 'https://x/a.glb', 'a.glb; rm -rf x', 'Art/gate.py', 'gate', '.glb']) expect([bad, file(bad)]).toEqual([bad, false]);
        const views = { file: null, views: ['TOP'], width: 64, height: 64 };
        expect(COMMANDS['views.capture'].args.safeParse(views).success).toBe(true);
        for (const bad of [{ views: [] }, { views: ['TOP', 'TOP'] }, { width: PICTURE_SIDE_MAX + 1 }, { height: 1.5 }, { camera: [0, 0, 0] }]) expect(COMMANDS['views.capture'].args.safeParse({ ...views, ...bad }).success).toBe(false);
    });
    it.each(entries.filter(([, e]) => e.args === 'LATER').map(([id]) => id))('%s is refused UNSUPPORTED_COMMAND', (id) => {
        for (const tool of TOOLS) expect(checkCommand(COMMANDS, tool, { id, version: 1, args: {}, plan: null } as unknown as Command)).toMatchObject({ ok: false, error: { code: 'UNSUPPORTED_COMMAND' } });
    });
    it("never lists the fake's own commands, one for each kind of change", () => {
        const fake = Object.entries(FAKE_COMMANDS);
        expect(fake.map(([id]) => id).filter((id) => id in COMMANDS)).toEqual([]);
        expect(fake.map(([, e]) => strictestOf(e.effectsOf())).sort()).toEqual(['BUILD', 'DESTROY', 'WRITE_FILE', 'WRITE_SCENE']);
        expect(Object.keys(FAKE_CATALOGUE)).toHaveLength(entries.length + fake.length);
    });
});

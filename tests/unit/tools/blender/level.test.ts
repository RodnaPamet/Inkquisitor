/**
 * A grey level built through the adapter, on a runner that starts nothing (Phase 14.3): what a second build changes, what
 * somebody moved by hand, what is never opened, and that a build which took left for right is found out. The same on Blender
 * itself is `tests/blender/adapter.test.ts`.
 */
import { appendFile, mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { checkLayout, checkPart, CRATE, MARKER_PIECE, memoryDesk, SPAWN, type MemoryDesk } from '@/lib/tools/adapters/blender/check-level';
import { apart, differencesOf, measuredOf, planLevel, seenIn, seenInGlb, standsOf, wantedOf, type Seen } from '@/lib/tools/adapters/blender/levels';
import { COMMANDS } from '@/lib/tools/catalogue';
import type { ApplyOutcome, Command, DryRun, ReadBack, Session } from '@/lib/tools/contract';
import type { LayoutPart, LevelLayout } from '@/lib/game/layout/schema';
import { aCall, allowed, carriedOut, connected, dryRunOf, planned } from '../../../helpers/adapter-contract';
import { makeBlenderSubject, type BlenderSubject } from '../../../helpers/blender-tool';
import { editScene, sceneOf, type FakeRunner } from '../../../helpers/fake-runner';
import MARKER from '../../../fixtures/game/marker-places.json';

const FOLDER = 'Inkquisitor/levels/check';
const BLEND = `${FOLDER}/level.blend`;
const GLB = `${FOLDER}/level.glb`;
const ONE = 'documentone00001';
const TWO = 'documenttwo00001';

const withCrate = (over: object): LayoutPart => {
    const part = checkPart();
    return { ...part, pieces: part.pieces.map((p) => (p.id === CRATE ? { ...p, ...over } : p)) };
};

let s: BlenderSubject;
let desk: MemoryDesk;
let session: Session;
let runner: FakeRunner;
const inProject = (file: string) => path.join(s.projectRoot, file);
type HandEdits = { inkId: string; choice: 'PUT_BACK' | 'LEAVE' }[];
const level = (documentId = ONE, handEdits: HandEdits = [], buildPartly = false): Command => ({ id: 'level.greybox', version: COMMANDS['level.greybox'].version, args: { documentId, buildPartly, handEdits }, plan: null }) as unknown as Command;

async function build(command: Command): Promise<{ outcome: ApplyOutcome; dry: DryRun; back: ReadBack | null; callId: string }> {
    const c = await planned(s, command);
    const { outcome, dry, call } = await carriedOut(s, session, c);
    const back = outcome.outcome === 'EXECUTED' ? await s.adapter.readBack(session, c, aCall()) : null;
    return { outcome, dry, back: back?.ok ? back.value : null, callId: call.callId };
}
const refusalOf = async (command: Command): Promise<string> => {
    const r = await s.adapter.dryRun(session, await planned(s, command), aCall());
    return r.ok ? 'PLANNED' : `${r.error.code} ${r.error.detail ?? ''}`.trim();
};
const said = (d: DryRun) => d.changes.map((c) => `${c.op} ${c.where}${c.fields.length ? ` ${c.fields.join('+')}` : ''}${c.editedByHand ? ' BY_HAND' : ''}`);
const byHand = async (edit: Parameters<typeof editScene>[1]) => writeFile(inProject(BLEND), editScene(await readFile(inProject(BLEND)), edit));
const crateNow = async () => sceneOf(await readFile(inProject(BLEND))).things.find((t) => t.inkId === CRATE);

beforeEach(async () => {
    desk = memoryDesk({ [ONE]: checkLayout(), [TWO]: checkLayout(withCrate({ size: [2, 0.8, 1.2] }), 2) });
    s = await makeBlenderSubject({ levels: desk });
    runner = s.runner!;
    session = await connected(s);
});
afterEach(() => s.dispose());

describe('building', () => {
    it('a new level is a write of two files, reads back whole, and leaves its picture', async () => {
        const { outcome, dry, back, callId } = await build(level());
        expect(dry).toMatchObject({ effects: ['WRITE_FILE'], writes: [BLEND, GLB], truncated: false });
        expect(said(dry)).toEqual(expect.arrayContaining(['CREATE level.blend: BOX_000001', `CREATE ${BLEND} file`, `CREATE ${GLB} file`]));
        expect(outcome).toMatchObject({ outcome: 'EXECUTED', value: { wrote: [{ path: BLEND }, { path: GLB }], outputs: [{ kind: 'PICTURE', jobPath: 'out/sheet.png' }, { kind: 'REPORT', jobPath: 'level.json' }] } });
        expect(back).toMatchObject({ verdict: 'MATCHED', checked: 9, expected: 9, differences: [] });
        const report = await readFile(path.join(s.jobsRoot, callId, 'level.json'), 'utf8');
        expect(JSON.parse(report)).toMatchObject({ layoutNumber: 1 });
        expect(desk.builds).toMatchObject([{ documentId: ONE, enginePath: BLEND, left: [], comparedWith: null }]);
        // what is kept is in our frame, whichever way Blender counts
        expect(desk.builds[0]!.measured[CRATE]!.slice(0, 3)).toEqual([-3, 0, -2]);
        expect(desk.builds[0]!.measured[CRATE]!.slice(7).map((n) => Math.round(n * 1_000) / 1_000)).toEqual([1, 0.8, 1.2]);
        expect(desk.builds[0]!.measured[SPAWN]).toHaveLength(7);
    });

    it('the same level again changes nothing, and starts no program for the change', async () => {
        await build(level());
        const before = runner.jobs.length;
        const { outcome, dry } = await build(level());
        expect(dry).toMatchObject({ changes: [], writes: [], effects: ['WRITE_FILE'] });
        expect(outcome).toMatchObject({ outcome: 'EXECUTED', value: { changes: [], wrote: [], outputs: [] } });
        // one Blender for the read-back, and none that builds
        expect(runner.jobs.length - before).toBeLessThanOrEqual(1);
    });

    it('one size changed is one thing changed', async () => {
        await build(level());
        const { dry, back } = await build(level(TWO));
        expect(said(dry)).toEqual(['UPDATE level.blend: BOX_000001 size', `UPDATE ${GLB} places`]);
        expect(dry.effects).toEqual(['WRITE_FILE', 'DESTROY']);
        expect(back).toMatchObject({ verdict: 'MATCHED' });
    });

    it('a thing the layout has no more is removed, and one it has now is made', async () => {
        await build(level());
        const part = checkPart();
        desk.layouts.set(TWO, checkLayout({ ...part, pieces: part.pieces.filter((p) => p.id !== CRATE) }, 2));
        expect((await build(level(TWO))).back).toMatchObject({ verdict: 'MATCHED', expected: 8 });
        expect(await crateNow()).toBeUndefined();
        const { dry, back } = await build(level());
        expect(said(dry)[0]).toBe('CREATE level.blend: BOX_000001');
        expect(back).toMatchObject({ verdict: 'MATCHED' });
    });

    it('a build that takes left for right is found out', async () => {
        runner.mirrored = true;
        const { outcome, back } = await build(level());
        expect(outcome.outcome).toBe('EXECUTED');
        expect(back!.verdict).toBe('MISMATCHED');
        expect(back!.differences.map((d) => d.where)).toContain('level.blend: MARKER_MODEL_r00001');
    });

    it('a model that is not the scene it came with is found out, now and by the next plan', async () => {
        runner.mirrored = 'GLB';
        expect((await build(level())).back).toMatchObject({ verdict: 'MISMATCHED', differences: [{ where: GLB, fields: ['places'] }] });
        runner.mirrored = false;
        const { dry, back } = await build(level());
        expect(said(dry)).toEqual([`UPDATE ${GLB} places`]);
        expect(back).toMatchObject({ verdict: 'MATCHED' });
    });

    it('a layout with a rule that has to hold and does not is built only when the author says so', async () => {
        const part = checkPart();
        desk.layouts.set(TWO, checkLayout({ ...part, rules: [{ id: 'checkrule0000001', rule: 'NEAR', a: CRATE, b: MARKER_PIECE, value: 1, must: true }] }, 2));
        expect(desk.layouts.get(TWO)!.solver.state).toBe('PARTLY_SOLVED');
        expect(await refusalOf(level(TWO))).toBe('INVALID_ARGS PARTLY_SOLVED');
        expect((await build(level(TWO, [], true))).back).toMatchObject({ verdict: 'MATCHED' });
    });

    it('no layout, or no desk at all, builds nothing', async () => {
        expect(await refusalOf(level('documentnone0001'))).toBe('INVALID_ARGS NO_LAYOUT');
        const without = await makeBlenderSubject();
        const r = await without.adapter.dryRun(await connected(without), await planned(without, level()), aCall());
        await without.dispose();
        expect(r).toMatchObject({ ok: false, error: { code: 'INVALID_ARGS', detail: 'NO_LAYOUT' } });
    });
});

describe('moved by hand', () => {
    beforeEach(async () => {
        await build(level());
        await byHand((scene, thing) => {
            thing(CRATE).base = [0, 0, 0];
            scene.things.push({ name: 'My lamp', inkId: null, copyOf: null, kind: null, base: [1, 1, 1], rotation: { x: 0, y: 0, z: 0, w: 1 }, size: [1, 1, 1] });
        });
    });

    it('stops the build and writes nothing', async () => {
        const before = await readFile(inProject(BLEND));
        const { outcome, dry } = await build(level());
        expect(said(dry)).toContain('UPDATE level.blend: BOX_000001 position BY_HAND');
        expect(outcome).toMatchObject({ outcome: 'FAILED', error: { code: 'EDITED_BY_HAND' } });
        expect((await readFile(inProject(BLEND))).equals(before)).toBe(true);
    });

    it('left where it is, it stays there, the model is made to show it, and the build says which it left', async () => {
        const receipt = desk.builds.length;
        const { back } = await build(level(ONE, [{ inkId: CRATE, choice: 'LEAVE' }]));
        expect(back).toMatchObject({ verdict: 'MATCHED' });
        expect((await crateNow())!.base).toEqual([0, 0, 0]);
        expect(desk.builds.at(-1)).toMatchObject({ left: [CRATE], comparedWith: `checkreceipt${String(receipt).padStart(4, '0')}` });
        expect(desk.builds.at(-1)!.measured[CRATE]!.slice(0, 3)).toEqual([0, 0, 0]);
        // While its new place waits for the author, nobody touches it and nobody asks again.
        const layout = desk.layouts.get(ONE)!;
        const proposedPin = { position: [0, 0, 0], rotation: [0, 0, 0, 1], receiptId: 'checkreceipt0002' };
        desk.layouts.set(TWO, { ...layout, layoutNumber: 2, pieces: layout.pieces.map((p) => (p.id === CRATE ? { ...p, proposedPin } : p)) } as LevelLayout);
        expect((await dryRunOf(s, session, await planned(s, level(TWO)))).changes).toEqual([]);
    });

    it('a thing made flat has no size, and that is no reason to stop', async () => {
        await byHand((_, thing) => void (thing(CRATE).size = [1, 1.2, 0]));
        const { back } = await build(level(ONE, [{ inkId: CRATE, choice: 'LEAVE' }]));
        expect(back).toMatchObject({ verdict: 'MATCHED' });
        expect(desk.builds.at(-1)!.measured[CRATE]).toHaveLength(7);
        expect((await build(level(ONE, [{ inkId: CRATE, choice: 'PUT_BACK' }]))).back).toMatchObject({ verdict: 'MATCHED' });
        expect(desk.builds.at(-1)!.measured[CRATE]).toHaveLength(10);
    });

    it('put back, it goes where the layout has it, and the author’s own object stays as it was', async () => {
        const { back } = await build(level(ONE, [{ inkId: CRATE, choice: 'PUT_BACK' }]));
        expect(back).toMatchObject({ verdict: 'MATCHED' });
        expect((await crateNow())!.base).toEqual([-3, 2, 0]);
        expect(sceneOf(await readFile(inProject(BLEND))).things.find((t) => t.name === 'My lamp')).toMatchObject({ inkId: null, base: [1, 1, 1] });
        expect(desk.builds.at(-1)!.left).toEqual([]);
    });

    it('a thing somebody took out is asked about, and stays out when they say so', async () => {
        await byHand((scene) => void scene.things.splice(scene.things.findIndex((t) => t.inkId === SPAWN), 1));
        const moved: HandEdits = [{ inkId: CRATE, choice: 'PUT_BACK' }];
        expect(said(await dryRunOf(s, session, await planned(s, level(ONE, moved))))).toContain('CREATE level.blend: SPAWN_000001 BY_HAND');
        const { back } = await build(level(ONE, [...moved, { inkId: SPAWN, choice: 'LEAVE' }]));
        expect(back).toMatchObject({ verdict: 'MATCHED', expected: 8 });
        expect(desk.builds.at(-1)).toMatchObject({ left: [] });
        // kept in the receipt, so that the next build that finds the file changed asks again
        expect(desk.builds.at(-1)!.measured[SPAWN]).toHaveLength(7);
    });
});

describe('whose file it is', () => {
    it('one of the author’s at the place of a new level is never opened, and stays', async () => {
        await mkdir(inProject(FOLDER), { recursive: true });
        await writeFile(inProject(BLEND), 'theirs');
        const { outcome, dry } = await build(level());
        expect(said(dry)).toContain(`UPDATE ${BLEND} file BY_HAND`);
        expect(outcome).toMatchObject({ outcome: 'FAILED', error: { code: 'EDITED_BY_HAND' } });
        expect(await readFile(inProject(BLEND), 'utf8')).toBe('theirs');
        expect(runner.jobs).toEqual([]);
    });

    it('a scene is described only where a level was built', async () => {
        await writeFile(inProject('mine.blend'), 'theirs');
        const describe = async (file: string) => {
            const r = await s.adapter.observe(session, { id: 'scene.describe', version: COMMANDS['scene.describe'].version, args: { file, inkIds: [CRATE], limit: 5 }, plan: null } as unknown as Command, aCall());
            return r.ok ? r.value.outputs.length : `${r.error.code} ${r.error.detail}`;
        };
        expect(await describe('mine.blend')).toBe('INVALID_ARGS NOT_BUILT_HERE');
        expect(runner.jobs).toEqual([]);
        await build(level());
        expect(await describe(BLEND)).toBe(1);
    });

    it('a model somebody saved over is asked about, and one that is gone is made again', async () => {
        await build(level());
        await appendFile(inProject(GLB), 'x');
        expect(said(await dryRunOf(s, session, await planned(s, level())))).toEqual([`UPDATE ${GLB} file BY_HAND`]);
        await rm(inProject(GLB));
        const { back } = await build(level());
        expect(back).toMatchObject({ verdict: 'MATCHED' });
    });

    it('a scene that is gone is built anew', async () => {
        await build(level());
        await rm(inProject(BLEND));
        expect((await build(level())).back).toMatchObject({ verdict: 'MATCHED', checked: 9 });
    });

    it('a scene that holds a file of another’s is refused in words of its own', async () => {
        await build(level());
        await byHand((_, thing) => void (thing(CRATE).base = [0, 0, 0]));
        runner.next = (_, answer) => {
            Object.assign(answer.result, { status: 'REFUSED', commands: [], outputs: [], error: { code: 'OPENS_OTHER_FILES', detail: 'it links another file' } });
            answer.exitCode = 4;
        };
        expect(await refusalOf(level())).toMatch(/^INVALID_ARGS OPENS_OTHER_FILES/);
    });

    it('a model that could not be written after the scene is a part done, never a refusal', async () => {
        const c = await planned(s, level());
        const dry = await dryRunOf(s, session, c);
        const call = aCall();
        runner.next = async () => {
            await mkdir(inProject(FOLDER), { recursive: true });
            await writeFile(inProject(GLB), 'theirs');
        };
        expect(await s.adapter.apply(session, c, allowed(s, session, c, dry, call), call)).toMatchObject({ outcome: 'PARTIAL', value: { wrote: [{ path: BLEND }] }, error: { code: 'STATE_CHANGED' } });
        expect(await readFile(inProject(GLB), 'utf8')).toBe('theirs');
    });
});

describe('the planning, by itself', () => {
    const layout = checkLayout();
    const wanted = wantedOf(layout);
    const asBuilt = (): Seen => ({ things: new Map(wanted.map((w) => [w.inkId, w])), twice: new Set() });
    const receipt = standsOf(measuredOf(new Map(wanted.map((w) => [w.inkId, w])), wanted.map((w) => w.inkId)));
    const plan = (over: Partial<Parameters<typeof planLevel>[0]>) => planLevel({ wanted, seen: asBuilt(), receipt, byHand: true, choices: new Map(), proposed: new Set(), where: 'x', ...over });

    it('the marker stands in Blender where the fixture says, and the way back is the way there', () => {
        const marker = wanted.find((w) => w.inkId === MARKER_PIECE)!;
        const { position, rotation, size } = MARKER.tools.BLENDER;
        expect(apart(marker, { position, rotation, size })).toEqual([]);
        for (const w of wanted) expect(apart(receipt.get(w.inkId)!, w)).toEqual([]);
    });

    it('a thing nothing had room for is not built', () => {
        const without = { ...layout, pieces: layout.pieces.map((p) => (p.id === CRATE ? { ...p, pin: null, solved: null } : p)) };
        expect(wantedOf(without).map((w) => w.inkId)).not.toContain(CRATE);
    });

    it.each([
        ['a millimetre is no move', { x: 0.0009, y: 0, z: 0 }, []],
        ['two are one', { x: 0.002, y: 0, z: 0 }, ['position']],
    ])('%s', (_, by, fields) => {
        const [one] = wanted;
        expect(apart(one!, { ...one!, position: { x: one!.position.x + by.x, y: one!.position.y + by.y, z: one!.position.z + by.z } })).toEqual(fields);
    });

    it('a thing left behind by hand that no layout has any more is the author’s from then on', () => {
        const seen = asBuilt();
        const crate = wanted.find((w) => w.inkId === CRATE)!;
        (seen.things as Map<string, unknown>).set(CRATE, { ...crate, position: { x: 9, y: 9, z: 0 } });
        const rest = wanted.filter((w) => w.inkId !== CRATE);
        expect(plan({ wanted: rest, seen }).changes).toMatchObject([{ op: 'REMOVE', editedByHand: true }]);
        expect(plan({ wanted: rest, seen, choices: new Map([[CRATE, 'LEAVE']]) })).toMatchObject({ changes: [], release: [CRATE] });
        // and one that carries an id we never put there
        (seen.things as Map<string, unknown>).set(CRATE, crate);
        expect(plan({ wanted: rest, seen, receipt: new Map([...receipt].filter(([id]) => id !== CRATE)) })).toMatchObject({ changes: [], release: [CRATE] });
    });

    it('an id that stands twice, or a list nobody could read, is no match', () => {
        const thing = (over: object) => ({ inkId: CRATE, copyOf: null, kind: 'BOX', base: [0, 0, 0], rotation: { x: 0, y: 0, z: 0, w: 1 }, size: [1, 1, 1], ...over });
        const seen = seenIn([thing({}), thing({ inkId: null, copyOf: CRATE })])!;
        expect(differencesOf(wanted.filter((w) => w.inkId === CRATE), seen, { staying: new Set([CRATE]), absent: new Set(), where: 'x' }).differences).toMatchObject([{ fields: ['twice'] }]);
        for (const bad of [null, 'x', [{}], [thing({ base: [1, 2] })], [thing({ base: [1, 2, Infinity] })], [thing({ inkId: '../x' })]]) expect(seenIn(bad)).toBeNull();
    });

    it('a model that no build of ours could have made says nothing', () => {
        expect(seenInGlb(Buffer.from('theirs'))).toBeNull();
        expect(seenInGlb(Buffer.alloc(0))).toBeNull();
    });
});

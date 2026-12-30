/** What a model is called in an engine (Phase 14.4): made from the asset's key, whatever stood in its file. */
import { collisionName, engineNames, mapName, NAME_RULES } from '@/lib/game/asset/name-rules';
import { ASSET_KEY_MAX, isAssetKey } from '@/lib/game/asset/names';
import { readJob } from '@/lib/tools/adapters/blender/job';

it('the names the prompt of 14.4 gives', () => {
    expect(engineNames('crate')).toEqual({ mesh: 'SM_Crate', material: 'M_Crate', texture: 'T_Crate' });
    expect([collisionName('SM_Crate'), `SM_Crate${NAME_RULES.level}0`, NAME_RULES.materialInstance]).toEqual(['UCX_SM_Crate_00', 'SM_Crate_LOD0', 'MI_']);
});

it('two keys are two names, also where small and capital letters are the same', () => {
    const keys = ['ab_c', 'a_bc', 'abc', 'old_mill_2', 'old_mill2', 'oldmill_2'];
    expect(new Set(keys.map((k) => engineNames(k).mesh.toLowerCase())).size).toBe(keys.length);
});

it('the longest key gives names a job takes', () => {
    const key = 'a'.repeat(ASSET_KEY_MAX);
    expect(isAssetKey(key)).toBe(true);
    const job = { schema: 'blender-job/4', jobId: 'one', budget: { seconds: 1, inputBytes: 1, triangles: 1 }, inputs: [], commands: [{ id: 'out', name: 'export.gltf', version: 3, params: { file: 'out/a.glb', names: engineNames(key) } }] };
    expect(readJob(Buffer.from(JSON.stringify(job)))).toMatchObject({ ok: true });
});

it('a picture is named for the material that wears it, and for nothing another file called one', () => {
    expect([mapName('M_Old_Mill', 'BASE_COLOUR'), mapName('M_Old_Mill_02', 'NORMAL'), mapName('M_Old_Mill', 'PACKED'), mapName('M_Old_Mill', 'MASK')]).toEqual(['T_Old_Mill_BC', 'T_Old_Mill_02_N', 'T_Old_Mill_ORM', 'T_Old_Mill_MASK']);
    expect([mapName('../Wood', 'NORMAL'), mapName('', 'NORMAL')]).toEqual([null, null]);
});

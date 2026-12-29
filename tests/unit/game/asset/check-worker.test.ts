/** The checks' worker (14.1), started as the tool host starts it: apart, bounded, and with a code for whatever goes wrong. */
import { mkdtempSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { CHECK_WORKER, checkWorkerScript, measureInWorker } from '@/lib/game/asset/checks/run';
import { sha256Of } from '@/lib/tools/command';
import { crateGlb } from '../../../helpers/asset-files';
import { claiming, oneBox } from '../../../helpers/glb';

const SCRIPT = checkWorkerScript(path.resolve('scripts/tool-host.ts'));
let folder: string;
beforeAll(() => {
    folder = mkdtempSync(path.join(tmpdir(), 'ink-check-'));
});
afterAll(() => rmSync(folder, { recursive: true, force: true }));
const kept = (name: string, bytes: Uint8Array) => {
    const at = path.join(folder, name);
    writeFileSync(at, bytes);
    return { path: at, sha256: sha256Of(bytes) };
};

it('the script stands beside whatever runs: the source, or the bundle', () => {
    expect(SCRIPT).toBe(path.resolve('scripts/asset-check-worker.ts'));
    expect(checkWorkerScript('/app/dist/tool-host.mjs')).toBe('/app/dist/asset-check-worker.mjs');
});

it('a sound model comes back measured, its pictures decoded; one that claims too much is refused before it is opened', async () => {
    expect(await measureInWorker(SCRIPT, kept('crate.glb', crateGlb()))).toMatchObject({ ok: true, validator: { errors: 0 }, facts: { triangles: 12, textures: [{ width: 512, channels: 3 }] } });
    expect(await measureInWorker(SCRIPT, kept('bomb.glb', claiming(100_000_000)))).toMatchObject({ ok: false, reason: 'TOO_MANY_TRIANGLES' });
}, 60_000);

it('a file that is not the one that was registered, a link, and none at all are not measured', async () => {
    const box = kept('box.glb', oneBox());
    symlinkSync(box.path, path.join(folder, 'link.glb'));
    const said = [{ ...box, sha256: '0'.repeat(64) }, { ...box, path: path.join(folder, 'link.glb') }, { ...box, path: path.join(folder, 'none.glb') }].map((f) => measureInWorker(SCRIPT, f));
    expect((await Promise.all(said)).map((m) => !m.ok && m.reason)).toEqual(['FILE_CHANGED', 'FILE_MISSING', 'FILE_MISSING']);
}, 60_000);

it('time and memory run out by name, and a worker that cannot start broke', async () => {
    const crate = kept('slow.glb', crateGlb());
    expect(await measureInWorker(SCRIPT, crate, { ...CHECK_WORKER, timeoutMs: 1 })).toMatchObject({ ok: false, reason: 'TOOK_TOO_LONG' });
    expect(await measureInWorker(SCRIPT, crate, { ...CHECK_WORKER, memoryMb: 1 })).toMatchObject({ ok: false, reason: 'TOO_MUCH_MEMORY' });
    expect(await measureInWorker(path.join(folder, 'no-worker.mjs'), crate)).toMatchObject({ ok: false, reason: 'CHECK_BROKE' });
}, 60_000);

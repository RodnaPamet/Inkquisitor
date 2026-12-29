/** A read-only file is not written (13.6, Q25): in a Perforce project nobody checked it out, and its flag is not ours to clear. */
import { chmodSync, mkdtempSync, readdirSync, readFileSync, realpathSync, rmSync, statSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { sha256Of } from '@/lib/tools/command';
import { removeProjectFile, sourceFileRule, writeProjectFile } from '@/lib/tools/paths';
import { readOnlyFiles } from '@/lib/tools/vcs/perforce';

let root: string;
const OLD = Buffer.from('old\n');
beforeEach(() => {
    root = realpathSync(mkdtempSync(path.join(os.tmpdir(), 'ink-p4-')));
    writeFileSync(path.join(root, 'a.txt'), OLD);
    chmodSync(path.join(root, 'a.txt'), 0o444);
    writeFileSync(path.join(root, 'open.txt'), OLD);
});
afterEach(() => rmSync(root, { recursive: true, force: true }));
const write = (file: string, text: string, beforeRename?: () => Promise<void>) => writeProjectFile(root, file, Buffer.from(text), { rule: sourceFileRule(['.txt']), expected: sha256Of(OLD), beforeRename });
const asItWas = () => {
    const s = statSync(path.join(root, 'a.txt'));
    return [readFileSync(path.join(root, 'a.txt'), 'utf8'), s.mode & 0o777];
};

it.each([
    ['in a Perforce project', '.p4config', 'NOT_CHECKED_OUT'],
    ['anywhere else', null, 'READ_ONLY'],
])('%s', async (_where, mark, why) => {
    if (mark) writeFileSync(path.join(root, mark), '');
    const names = readdirSync(root);
    const before = asItWas();
    const refusal = { ok: false, error: { code: 'PATH_REFUSED', detail: why } };
    expect(await write('a.txt', 'new\n')).toMatchObject({ ...refusal, mayHaveChanged: false });
    expect(await removeProjectFile(root, 'a.txt', sha256Of(OLD))).toMatchObject(refusal);
    expect([asItWas(), readdirSync(root)]).toEqual([before, names]);
    // The same content is no write, and a file that may be written is written.
    expect(await write('a.txt', 'old\n')).toMatchObject({ ok: true, value: { changed: false } });
    expect(await write('open.txt', 'new\n')).toMatchObject({ ok: true, value: { changed: true } });
    expect(await readOnlyFiles(root, ['open.txt', 'a.txt', 'nothing.txt'])).toEqual({ why, files: ['a.txt'] });
    expect(await readOnlyFiles(root, ['open.txt'])).toBeNull();
});

it('one that was put back while we wrote is seen at the last moment', async () => {
    const said = await write('open.txt', 'new\n', async () => chmodSync(path.join(root, 'open.txt'), 0o444));
    expect(said).toMatchObject({ ok: false, error: { detail: 'READ_ONLY' }, mayHaveChanged: false });
    expect([readFileSync(path.join(root, 'open.txt'), 'utf8'), readdirSync(root).length]).toEqual(['old\n', 2]);
});

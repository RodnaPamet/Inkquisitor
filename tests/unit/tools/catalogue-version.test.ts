/**
 * The catalogue's version moves with the catalogue (Phase 13.1). A run stores the version it was planned under, so an
 * edit to what a command takes or does must move it. This hashes the files the catalogue is made of and fails when they
 * change without the version: bump `COMMAND_CATALOGUE_VERSION` by one and add the new hash under it in `RECORDED` (the
 * old entries stay). The mechanism is `tests/unit/ai/guard-rules-version.test.ts`'s.
 */
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { COMMAND_CATALOGUE_VERSION } from '@/lib/tools/catalogue';
import { resolveSpecifier } from '../../helpers/client-import-graph';

const FILES = ['src/lib/tools/catalogue.ts', 'src/lib/tools/ink-id.ts', 'src/lib/tools/path-text.ts'] as const;
/** The version itself: changing the number is no change of the catalogue. */
const VERSION_FILE = 'src/lib/tools/catalogue-version.ts';
const ROOT = path.join(__dirname, '../../..');
const textOf = (file: string): string => readFileSync(path.join(ROOT, file), 'utf8').replace(/\r\n/g, '\n');

const RECORDED: Readonly<Record<number, string>> = {
    // Phase 13.1: fourteen commands, four with their arguments.
    1: 'sha256:069df73ba7a52fbb1803f5003432b85057c3a5d3e99c72338f9cab4f5ace164d',
    // Phase 14.2: the arguments of `asset.export`, and the one ending it writes.
    2: 'sha256:fe06598f356b196bcd956b4a186113e444037830b4036ef89826170d9675b4d5',
    // Phase 14.3: the arguments of `level.greybox` and what it writes; `scene.describe` opens a `.blend` too.
    3: 'sha256:39d63ae04579695d80ffbcf395ff421e4b6467cf6f478ccc4423b6c534ee0b91',
    // Phase 14.4: the arguments of `asset.prepare`, its steps each with a version of its own.
    4: 'sha256:390d5ce62eb5b97ee999915bc9e0689d606e3e860cf421a18d08ae0245e85f7b',
    // Phase 14.4, its second part: a collision shape, an FBX for an engine, and an approved version as what is exported.
    5: 'sha256:c99f259161649ddbe18f10d11a1b54a1fd0e2106471bf345bdb1a1d166fdbad2',
};

function hashOf(read: (file: string) => string): string {
    const h = createHash('sha256');
    for (const f of FILES) h.update(`${f}\0${read(f)}\0`);
    return `sha256:${h.digest('hex')}`;
}

it('the catalogue hashes to what its version records (else bump COMMAND_CATALOGUE_VERSION and record the hash)', () => {
    expect({ version: COMMAND_CATALOGUE_VERSION, hash: hashOf(textOf) }).toEqual({ version: COMMAND_CATALOGUE_VERSION, hash: RECORDED[COMMAND_CATALOGUE_VERSION] });
});

it('an edit to a command moves the hash', () => {
    const edited = (file: string) => textOf(file).replace("effectsOf: () => ['BUILD'],", "effectsOf: () => ['READ'],");
    expect(edited(FILES[0])).not.toBe(textOf(FILES[0]));
    expect(hashOf(edited)).not.toBe(hashOf(textOf));
});

it('versions only move forward', () => {
    expect(Object.keys(RECORDED).map(Number)).toEqual(Array.from({ length: COMMAND_CATALOGUE_VERSION }, (_, i) => i + 1));
});

it('the hashed files are the catalogue and everything it reads, so nothing changes a command unseen', () => {
    const seen = new Set<string>();
    const queue: string[] = [FILES[0]];
    while (queue.length > 0) {
        const file = queue.pop()!;
        if (seen.has(file)) continue;
        seen.add(file);
        for (const m of textOf(file).matchAll(/^(?:import|export)\s+(?!type\b)[^'";]*?from\s+'([^']+)'/gm)) {
            const found = resolveSpecifier(m[1], path.join(ROOT, file));
            if (found) queue.push(path.relative(ROOT, found).split(path.sep).join('/'));
        }
    }
    seen.delete(VERSION_FILE);
    expect([...seen].sort()).toEqual([...FILES].sort());
});

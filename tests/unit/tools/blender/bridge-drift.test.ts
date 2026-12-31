/**
 * ONE BYTE OF THE RUNNER, AND THE VERSIONS AROUND OURS (Phase 14.H, items 3 and 14). The landed record for Blender 5.2.6
 * on Linux holds for the folder as it is; a copy of the folder with one byte changed, a file more or a link in it makes
 * every command of that record stale, which closes every write in a real Blender (`engineChecked`), and the copy put back
 * as it was makes the record hold again. A 5.1 is refused by name before anything starts; a 5.3 is looked at and never
 * written to (`side.test.ts` holds the calls; here, that no record could let it write).
 */
import { cpSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { engineChecked } from '@/lib/tools/engine-check';
import { blenderSupport } from '@/lib/tools/adapters/blender/version';
import { BRIDGE_FOLDER, bridgeHashOf, contractHashOf, readRecords, recordStateFor, type EngineRecord, type RecordFacts, type RecordSystem } from '@/lib/tools/records';
import type { CommandId } from '@/lib/tools/contract';

const ROOT = process.cwd();
const LINUX: RecordSystem = { system: 'LINUX', arch: 'X64' };
const records = readRecords(ROOT).flatMap((r) => (r.record ? [r.record] : []));
type ToolRecord = Exclude<EngineRecord, { tool: 'desktop' }>;
/** The landed Linux record of 5.2.6; a record of another system that lands later stands beside it and changes nothing here. */
const blender = records.filter((r): r is ToolRecord => r.tool === 'BLENDER' && r.version === '5.2.6' && r.os.system === 'LINUX' && r.os.arch === 'X64');
const passed = (r: ToolRecord): CommandId[] => (Object.entries(r.commands) as [CommandId, { result: string }][]).filter(([, l]) => l.result === 'PASS').map(([id]) => id);

/** The records and the contract as they are, and the runner of another place. */
const factsOver = (root: string): RecordFacts => ({ records, bridgeSha256: () => bridgeHashOf(root, 'BLENDER'), contractSha256: (c) => contractHashOf(ROOT, c) });
const states = (facts: RecordFacts, version = '5.2.6'): string[] => passed(blender[0]!).map((command) => recordStateFor({ tool: 'BLENDER', version, os: LINUX, command }, facts));
const writes = (facts: RecordFacts, version = '5.2.6'): boolean[] => passed(blender[0]!).map((command) => engineChecked({ fake: false, tool: 'BLENDER', toolVersion: version, system: LINUX }, command, facts, {}));

describe('the runner as shipped, and with one byte changed', () => {
    let copy: string;
    const glbPy = () => path.join(copy, BRIDGE_FOLDER.BLENDER, 'runner', 'ink', 'glb.py');
    beforeEach(() => {
        copy = mkdtempSync(path.join(os.tmpdir(), 'bridge-drift-'));
        cpSync(path.join(ROOT, BRIDGE_FOLDER.BLENDER), path.join(copy, BRIDGE_FOLDER.BLENDER), { recursive: true });
    });
    afterEach(() => rmSync(copy, { recursive: true, force: true }));

    it('the landed Linux record of 5.2.6 holds for the folder as it is', () => {
        expect(blender).toHaveLength(1);
        expect(passed(blender[0]!).length).toBeGreaterThan(0);
        expect(bridgeHashOf(copy, 'BLENDER')).toBe(blender[0]!.bridgeSha256);
        expect(states(factsOver(copy)).every((s) => s === 'CURRENT')).toBe(true);
        expect(writes(factsOver(copy)).every(Boolean)).toBe(true);
    });

    it('one byte changed closes every write, and the byte put back opens them again', () => {
        const before = readFileSync(glbPy());
        const changed = Buffer.from(before);
        changed[changed.length - 2] = changed[changed.length - 2]! ^ 0x01;
        writeFileSync(glbPy(), changed);
        expect(states(factsOver(copy)).every((s) => s === 'STALE')).toBe(true);
        expect(writes(factsOver(copy)).some(Boolean)).toBe(false);
        writeFileSync(glbPy(), before);
        expect(writes(factsOver(copy)).every(Boolean)).toBe(true);
    });

    it('a file more, a Windows line end, a link and a cache left by a program', () => {
        writeFileSync(path.join(copy, BRIDGE_FOLDER.BLENDER, 'runner', 'ink', 'extra.py'), '');
        expect(writes(factsOver(copy)).some(Boolean)).toBe(false);
        rmSync(path.join(copy, BRIDGE_FOLDER.BLENDER, 'runner', 'ink', 'extra.py'));
        // a checkout that wrote CRLF is the same folder; what a program leaves beside its files is no part of it
        writeFileSync(glbPy(), readFileSync(glbPy(), 'utf8').split('\n').join('\r\n'));
        writeFileSync(path.join(copy, BRIDGE_FOLDER.BLENDER, '.DS_Store'), 'x');
        expect(writes(factsOver(copy)).every(Boolean)).toBe(true);
        // what a link leads to is not hashed, so a folder holding one has no hash at all
        symlinkSync('/etc/hostname', path.join(copy, BRIDGE_FOLDER.BLENDER, 'runner', 'ink', 'link.py'));
        expect(bridgeHashOf(copy, 'BLENDER')).toBeNull();
        expect(writes(factsOver(copy)).some(Boolean)).toBe(false);
    });

    it('no record lets a 5.1 or a 5.3 write; 5.1 is refused by name and 5.3 only reads', () => {
        expect([blenderSupport('5.1.4'), blenderSupport('5.3.0')]).toEqual(['NO', 'UNTESTED']);
        for (const version of ['5.1.4', '5.3.0', '5.2.7']) expect(writes(factsOver(ROOT), version).some(Boolean)).toBe(false);
    });
});

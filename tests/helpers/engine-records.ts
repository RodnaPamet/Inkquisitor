/** Engine records made up for tests (Phase 13.1). */
import type { CommandId, Tool } from '@/lib/tools/contract';
import { systemHere, type EngineRecord, type RecordFacts, type ToolRecord } from '@/lib/tools/records';
import { sha256Of } from '@/lib/tools/command';

export const BRIDGE_NOW = sha256Of('the bridge as it is');
export const contractNow = (command: string) => sha256Of(`the contract of ${command}`);

export const factsOf = (records: readonly EngineRecord[]): RecordFacts => ({ records, bridgeSha256: () => BRIDGE_NOW, contractSha256: contractNow });

/** A record of Unreal 5.9.1 on Windows, true to `factsOf`. */
export function aRecord(over: Partial<ToolRecord> = {}): ToolRecord {
    return {
        formatVersion: 1,
        tool: 'UNREAL',
        version: '5.9.1',
        os: { system: 'WINDOWS', arch: 'X64', release: '10.0.26100' },
        date: '2027-02-01',
        role: 'TESTER',
        bridgeSha256: BRIDGE_NOW,
        pictures: [{ name: 'views.capture-1.png', sha256: sha256Of('a picture') }],
        commands: { 'project.check': { result: 'PASS', contractSha256: contractNow('project.check') }, 'views.capture': { result: 'NOT_RUN', contractSha256: contractNow('views.capture') } },
        ...over,
    };
}

/**
 * WHAT A TEST OF THE TOOL HOST HANDS IT AS ITS RECORDS (`ToolHostDeps.records`, `getTools`' `records`), so that "nobody has
 * checked this", "another version was checked" and "this very version was checked" are each said by the test, and hold
 * whatever `docs/engine-records` holds on the day. Only `tests/guards/engine-records-current.test.ts` reads that folder.
 */
export const NO_RECORDS: RecordFacts = factsOf([]);

/** A record of these commands, seen to work with this version of the tool on this computer, true to `factsOf`. */
export function seenToWork(tool: Tool, version: string, commands: readonly CommandId[], over: Partial<ToolRecord> = {}): ToolRecord {
    const here = systemHere();
    if (!here) throw new Error('no tool of ours is built for this computer, so no record can be of it');
    return aRecord({
        tool,
        version,
        os: { ...here, release: '1.0' },
        pictures: [],
        commands: Object.fromEntries(commands.map((id) => [id, { result: 'PASS' as const, contractSha256: contractNow(id) }])),
        ...over,
    });
}

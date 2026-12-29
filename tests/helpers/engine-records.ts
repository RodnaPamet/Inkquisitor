/** Engine records made up for tests (Phase 13.1). */
import type { EngineRecord, RecordFacts, ToolRecord } from '@/lib/tools/records';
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

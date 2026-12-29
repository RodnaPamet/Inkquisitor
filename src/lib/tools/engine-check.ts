/**
 * WHETHER A COMMAND WAS SEEN TO WORK HERE (Phase 13.2, Q24). A change is sent only to a version somebody drove by hand
 * (`docs/engine-records/`, 13.1), with the add-on and the contract as they are now. A look is allowed anywhere, and said
 * to be unchecked. The fake tool counts as checked: it is ours, and only a test server has it.
 *
 * Node: it reads the records.
 */
import { isTestServer, type EditionEnvRecord } from '@/lib/edition';
import type { CommandId, Tool } from './contract';
import { recordStateFor, systemHere, type RecordFacts, type RecordSystem } from './records';

export type EngineFacts = { fake: true } | { fake: false; tool: Tool; toolVersion: string; /** This computer (`systemHere`). */ system?: RecordSystem | null };

export function engineChecked(engine: EngineFacts, command: string, facts?: RecordFacts, e: EditionEnvRecord = process.env): boolean {
    if (engine.fake) return isTestServer(e);
    const os = engine.system === undefined ? systemHere() : engine.system;
    return os !== null && recordStateFor({ tool: engine.tool, version: engine.toolVersion, os, command: command as CommandId }, facts) === 'CURRENT';
}

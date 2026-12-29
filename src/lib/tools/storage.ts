/**
 * WHAT A RUN STORES, MADE FIT TO STORE (Phase 13.2). Node: it hashes.
 *
 *   toolPathForStorage   a path. Checked, never cleaned as prose: cleaning would make it another path
 *   enginePathForStorage where a thing is inside an engine. Checked in the same way
 *   toolJsonForStorage   arguments, a plan, an answer: JSON, canonical and bounded. A tool's words stay as they came,
 *                        inside the JSON; they are escaped where they are drawn and fenced before a model reads them
 *   documentBodyForStorage   a spec or a layout, byte for byte
 *   sanitiseGoalForStorage   what the author asked for: their prose, through the prose sanitiser
 *   projectRootKey       a folder as a keyed hash under the workspace's subkey: comparable, and not a path
 *
 * Every column these fill is encrypted (`src/lib/security/encrypted-fields.ts`).
 */
import { createHmac } from 'node:crypto';
import { canonicalJsonStringify } from '@/lib/audit/canonical-hash';
import { plainBlock } from '@/lib/bible/text';
import { workspaceSubkey } from '@/lib/security/encryption';
import { cleanRootPath, rootKeyText } from './root-path';
import { ROOT_PATH_MAX_CHARS, RUN_GOAL_MAX, TOOL_JSON_MAX_CHARS } from './run-vocabulary';

const ROOT_KEY_INFO = 'inkquisitor-engine-project-root/1';

/** A folder's or a program's full path. A caller that took it from a person asked `cleanRootPath` first, for the reason. */
export function toolPathForStorage(path: string): string {
    const clean = cleanRootPath(path);
    if (!clean.ok) throw new Error(`not a path to store: ${clean.problem}`);
    return clean.path;
}

const ENGINE_PATH_MAX_CHARS = 1_024;
/** Where a thing stands in an engine, as that engine writes it: a receipt that named another place would be a false one. */
export function enginePathForStorage(path: string): string {
    if (path === '' || path.length > ENGINE_PATH_MAX_CHARS || [...path].some((c) => c < ' ' || c === '\u007F')) throw new Error('not an engine path to store');
    return path;
}

/** Too large to store whole, so not stored at all: half an answer would read as a whole one. */
export class ToolJsonTooLargeError extends Error {
    constructor() {
        super(`a tool's JSON is past ${TOOL_JSON_MAX_CHARS} characters`);
        this.name = 'ToolJsonTooLargeError';
    }
}

export function toolJsonForStorage(value: unknown): string {
    const text = canonicalJsonStringify(value);
    if (text.length > TOOL_JSON_MAX_CHARS) throw new ToolJsonTooLargeError();
    return text;
}

/** An exported document, byte for byte. It has to be JSON, which is what every one of them is. */
export function documentBodyForStorage(body: string): string {
    if (body.length > TOOL_JSON_MAX_CHARS) throw new ToolJsonTooLargeError();
    try {
        JSON.parse(body);
    } catch {
        // The parser's own message quotes the text, which is the author's (rule 4).
        throw new Error('a document to store is not JSON');
    }
    return body;
}

/** Null for an empty one. Longer than `RUN_GOAL_MAX` is the caller's to refuse (`goalTooLong`). */
export function sanitiseGoalForStorage(goal: string | null | undefined): string | null {
    const text = goal ? plainBlock(goal) : '';
    return text === '' ? null : text;
}
export const goalTooLong = (goal: string | null): boolean => (goal?.length ?? 0) > RUN_GOAL_MAX;

export function projectRootKey(workspaceId: string, path: string): string {
    if (path.length > ROOT_PATH_MAX_CHARS * 2) throw new Error('not a path to key');
    return createHmac('sha256', workspaceSubkey(ROOT_KEY_INFO, workspaceId)).update(rootKeyText(path), 'utf8').digest('hex');
}

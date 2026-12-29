/**
 * ENGINE RECORDS (Phase 13.1; THE BY-HAND RECORD in `docs/game/ROADMAP.md`). Continuous integration cannot run Unreal,
 * Unity or Maya, so a person with the tool runs one script (`npm run engine:record -- --tool <tool>`), and what happened
 * lands in `docs/engine-records/` by a reviewed pull request. A command whose record is not CURRENT for the author's
 * exact version and system is refused when it writes, and marked "not checked on this version" when it reads (13.2).
 *
 * WHAT MAKES A RECORD CURRENT, for one command: the same tool, the very same version (5.2.6 says nothing about 5.2.7),
 * the same system and processor, a PASS, and two hashes that are still true:
 *   - the bridge folder's (`bridges/<tool>`), so an edit to the add-on makes the record STALE;
 *   - the contract's, which is `contract.ts`, `effects.ts` and that command's own entry in the catalogue. A change to
 *     another command leaves it alone.
 * A FAIL on the same hashes counts as no record. The newest record speaks, and on one day a FAIL speaks over a PASS.
 *
 * The tool `desktop` is our own application (11.8, 11.H): no bridge, no contract, and its checks have names of their own.
 * The fake tool has no record: 13.2 counts it as checked, on a test server alone.
 *
 * The hashes are worked out from the files themselves, under the folder the process runs in, once a process. A packaged
 * application must carry `docs/engine-records`, `bridges` and the three source files, or nothing reads CURRENT: a missing
 * file closes writes, and never opens them. Node only.
 */
import { readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { z } from 'zod';
import { canonicalJsonStringify } from '@/lib/audit/canonical-hash';
import { COMMANDS, type CatalogueEntry, type CommandId } from './catalogue';
import { sha256Of } from './command';
import { sha256Schema, TOOLS, type Sha256, type Tool } from './contract';
import { readListedFile } from './paths';

export const RECORDS_FOLDER = 'docs/engine-records';
export const RECORD_FORMAT_VERSION = 1;

/** The folder of each tool's add-on (D80). */
export const BRIDGE_FOLDER: Readonly<Record<Tool, string>> = { BLENDER: 'bridges/blender', MAYA: 'bridges/maya', UNITY: 'bridges/unity', UNREAL: 'bridges/unreal' };

export const RECORD_RESULTS = ['PASS', 'FAIL', 'NOT_RUN'] as const;
export type RecordResult = (typeof RECORD_RESULTS)[number];

/** Who ran it: a role, never a name or an address. NIGHTLY_JOB is the one that is no person (14.2). */
export const RECORD_ROLES = ['OWNER', 'DEVELOPER', 'TESTER', 'NIGHTLY_JOB'] as const;
export type RecordRole = (typeof RECORD_ROLES)[number];

export interface RecordSystem {
    system: 'WINDOWS' | 'MACOS' | 'LINUX';
    arch: 'X64' | 'ARM64';
}

/** A version as the tool says it, and as it stands in a file's name. */
export const recordVersionSchema = z.string().regex(/^[0-9A-Za-z][0-9A-Za-z.+_-]{0,63}$/);

const resultSchema = z.enum(RECORD_RESULTS);
const common = {
    formatVersion: z.literal(RECORD_FORMAT_VERSION),
    version: recordVersionSchema,
    /** `release` is the system's own version: kept, and not compared. */
    os: z.strictObject({ system: z.enum(['WINDOWS', 'MACOS', 'LINUX']), arch: z.enum(['X64', 'ARM64']), release: z.string().regex(/^[0-9A-Za-z][0-9A-Za-z .+_-]{0,63}$/) }),
    date: z.iso.date(),
    role: z.enum(RECORD_ROLES),
    /** The pictures a person looked at, by name and hash. They are not kept here. */
    pictures: z.array(z.strictObject({ name: z.string().regex(/^[0-9A-Za-z][0-9A-Za-z._-]{0,99}$/), sha256: sha256Schema })).max(200),
};

const commandIds = Object.keys(COMMANDS) as [CommandId, ...CommandId[]];
const toolRecordSchema = z
    .strictObject({
        ...common,
        tool: z.enum(TOOLS),
        bridgeSha256: sha256Schema,
        commands: z.partialRecord(z.enum(commandIds), z.strictObject({ result: resultSchema, contractSha256: sha256Schema })),
    })
    .refine((r) => Object.keys(r.commands).length > 0, { message: 'a record of no command' });
const desktopRecordSchema = z
    .strictObject({
        ...common,
        tool: z.literal('desktop'),
        bridgeSha256: z.null(),
        commands: z.record(z.string().regex(/^[a-z][a-z0-9.-]{0,79}$/), z.strictObject({ result: resultSchema, contractSha256: z.null() })),
    })
    .refine((r) => Object.keys(r.commands).length > 0, { message: 'a record of no check' });

export const engineRecordSchema = z.discriminatedUnion('tool', [toolRecordSchema, desktopRecordSchema]);
export type EngineRecord = z.infer<typeof engineRecordSchema>;
export type ToolRecord = z.infer<typeof toolRecordSchema>;

/** A record's file name. A second one of the same tool, version and day gets `-2`, and so on. */
export const recordFileName = (r: Pick<EngineRecord, 'tool' | 'version' | 'date'>, nth = 1): string => `${r.tool.toLowerCase()}-${r.version}-${r.date}${nth > 1 ? `-${nth}` : ''}.json`;
export const isRecordFileName = (name: string, r: EngineRecord): boolean => {
    const stem = recordFileName(r).slice(0, -'.json'.length);
    return name.startsWith(stem) && /^(?:-(?:[2-9]|[1-9][0-9]))?\.json$/.test(name.slice(stem.length));
};

// --- The two hashes ---

export interface HashedFile {
    readonly path: string;
    readonly bytes: Uint8Array;
}

/** Text is compared without the line ends a Windows checkout adds; a file with a zero byte is compared as it is. */
const comparable = (bytes: Uint8Array): Uint8Array => (bytes.includes(0) ? bytes : Buffer.from(Buffer.from(bytes).toString('latin1').replace(/\r\n/g, '\n'), 'latin1'));

/** One hash over a folder's files: each path and content, in one order. Null for an empty folder. */
export function filesHash(files: readonly HashedFile[]): Sha256 | null {
    if (files.length === 0) return null;
    const lines = files.map((f) => `${sha256Of(comparable(f.bytes))}  ${f.path}`).sort();
    return sha256Of(`${lines.join('\n')}\n`);
}

/** What programs leave in a folder they ran from. No part of an add-on. */
const LEFTOVERS = new Set(['__pycache__', '.DS_Store', 'Thumbs.db']);

/** Every file under a folder, by its path from there. A link in it is refused: what it leads to is not hashed. */
export function readFolder(folder: string): HashedFile[] {
    const files: HashedFile[] = [];
    const walk = (at: string, from: string): void => {
        for (const there of readdirSync(at, { withFileTypes: true })) {
            const { name } = there;
            if (LEFTOVERS.has(name)) continue;
            const full = path.join(at, name);
            const relative = from ? `${from}/${name}` : name;
            if (there.isDirectory()) walk(full, relative);
            else if (there.isFile()) files.push({ path: relative, bytes: readListedFile(full) });
            else throw new Error('a bridge folder holds something that is no file and no folder');
        }
    };
    walk(folder, '');
    return files;
}

export function bridgeHashOf(root: string, tool: Tool): Sha256 | null {
    try {
        return filesHash(readFolder(path.join(root, BRIDGE_FOLDER[tool])));
    } catch {
        return null;
    }
}

/** The source text of one command's entry in `catalogue.ts`. */
export function entrySource(catalogueSource: string, command: string): string | null {
    const lines = catalogueSource.replace(/\r\n/g, '\n').split('\n');
    const from = lines.indexOf(`    '${command}': {`);
    const to = lines.indexOf('    },', from);
    return from < 0 || to < 0 ? null : lines.slice(from, to + 1).join('\n');
}

export interface ContractSources {
    contract: string;
    effects: string;
    catalogue: string;
}

/**
 * The contract's hash for one command: the two files, the entry's own source, and what that source comes to (the schema of
 * its arguments, its limits, its endings), since an entry may name a list or a bound that stands elsewhere in the catalogue.
 */
export function contractHashFrom(sources: ContractSources, command: string, entry: CatalogueEntry): Sha256 | null {
    const source = entrySource(sources.catalogue, command);
    if (source === null) return null;
    const args = entry.args === 'LATER' ? 'LATER' : z.toJSONSchema(entry.args, { unrepresentable: 'any' });
    const text = (s: string) => sha256Of(s.replace(/\r\n/g, '\n'));
    return sha256Of(canonicalJsonStringify({ contract: text(sources.contract), effects: text(sources.effects), entry: text(source), args, limits: [entry.timeLimitMs, entry.answerMaxBytes], writes: [...entry.writes] }));
}

export function contractHashOf(root: string, command: CommandId): Sha256 | null {
    try {
        const read = (name: string) => readFileSync(path.join(root, 'src/lib/tools', name), 'utf8');
        return contractHashFrom({ contract: read('contract.ts'), effects: read('effects.ts'), catalogue: read('catalogue.ts') }, command, COMMANDS[command]);
    } catch {
        return null;
    }
}

// --- The records and the question ---

export type ReadRecord = { name: string; record: EngineRecord } | { name: string; record: null };

/** Every `.json` in the records' folder; one that is no record, or whose name is not its own, has `record: null`. */
export function readRecords(root: string): ReadRecord[] {
    let names: string[];
    try {
        names = readdirSync(path.join(root, RECORDS_FOLDER)).filter((n) => n.endsWith('.json')).sort();
    } catch {
        return [];
    }
    return names.map((name) => readRecord(name, readFileSync(path.join(root, RECORDS_FOLDER, name), 'utf8')));
}

export function readRecord(name: string, text: string): ReadRecord {
    try {
        const parsed = engineRecordSchema.safeParse(JSON.parse(text));
        return { name, record: parsed.success && isRecordFileName(name, parsed.data) ? parsed.data : null };
    } catch {
        return { name, record: null };
    }
}

/** What stands now: the records, and the two hashes they are held to. */
export interface RecordFacts {
    readonly records: readonly EngineRecord[];
    bridgeSha256(tool: Tool): Sha256 | null;
    contractSha256(command: CommandId): Sha256 | null;
}

export function recordFactsAt(root: string): RecordFacts {
    const records = readRecords(root).flatMap((r) => (r.record ? [r.record] : []));
    const bridges = new Map<Tool, Sha256 | null>();
    const contracts = new Map<CommandId, Sha256 | null>();
    const kept = <K, V>(map: Map<K, V>, key: K, make: () => V): V => {
        if (!map.has(key)) map.set(key, make());
        return map.get(key) as V;
    };
    return {
        records,
        bridgeSha256: (tool) => kept(bridges, tool, () => bridgeHashOf(root, tool)),
        contractSha256: (command) => kept(contracts, command, () => contractHashOf(root, command)),
    };
}

let here: RecordFacts | null = null;
const factsHere = (): RecordFacts => (here ??= recordFactsAt(process.cwd()));

export type RecordState = 'CURRENT' | 'STALE' | 'NONE';

export interface RecordQuery {
    tool: Tool;
    version: string;
    os: RecordSystem;
    command: CommandId;
}

/** Whether this command was seen to work on this very version and system, with the add-on and the contract as they are now. */
export function recordStateFor(q: RecordQuery, facts: RecordFacts = factsHere()): RecordState {
    const lines = facts.records.flatMap((r) => {
        if (r.tool === 'desktop' || r.tool !== q.tool || r.version !== q.version || r.os.system !== q.os.system || r.os.arch !== q.os.arch) return [];
        const line = r.commands[q.command];
        return line && line.result !== 'NOT_RUN' ? [{ date: r.date, bridge: r.bridgeSha256, ...line }] : [];
    });
    const [bridge, contract] = [facts.bridgeSha256(q.tool), facts.contractSha256(q.command)];
    const current = lines.filter((l) => l.bridge === bridge && l.contractSha256 === contract);
    if (current.length > 0) {
        const newest = current.reduce((latest, l) => (l.date > latest ? l.date : latest), '');
        return current.some((l) => l.date === newest && l.result === 'FAIL') ? 'NONE' : 'CURRENT';
    }
    return lines.some((l) => l.result === 'PASS') ? 'STALE' : 'NONE';
}

/** The lines of a record that no longer say anything about the files as they are. None for `desktop`, which pins no file. */
export function staleLines(r: EngineRecord, facts: Pick<RecordFacts, 'bridgeSha256' | 'contractSha256'>): string[] {
    if (r.tool === 'desktop') return [];
    const bridgeMoved = facts.bridgeSha256(r.tool) !== r.bridgeSha256;
    return (Object.entries(r.commands) as [CommandId, { result: RecordResult; contractSha256: Sha256 }][]).filter(([id, l]) => l.result !== 'NOT_RUN' && (bridgeMoved || l.contractSha256 !== facts.contractSha256(id))).map(([id]) => id);
}

/** This computer, in a record's words, or null for a system no tool of ours is built for. */
export function systemHere(platform: string = process.platform, arch: string = process.arch): RecordSystem | null {
    const system = platform === 'win32' ? 'WINDOWS' : platform === 'darwin' ? 'MACOS' : platform === 'linux' ? 'LINUX' : null;
    const cpu = arch === 'x64' ? 'X64' : arch === 'arm64' ? 'ARM64' : null;
    return system && cpu ? { system, arch: cpu } : null;
}

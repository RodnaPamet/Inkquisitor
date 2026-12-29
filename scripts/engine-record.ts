/**
 * `npm run engine:record -- --tool <blender|maya|unity|unreal> --role <OWNER|DEVELOPER|TESTER|NIGHTLY_JOB> [--version <v>]`
 *
 * THE BY-HAND RECORD (Phase 13.1; `docs/engine-records/README.md`). Run on a computer that has the tool. It makes a
 * throwaway project in the system's temporary folder, drives our adapter through every command it has there, and writes
 * `docs/engine-records/<tool>-<version>-<date>.json`, which lands by a reviewed pull request. It takes no project: it
 * cannot be pointed at one of the author's. The pictures stay in a temporary folder for the person to look at.
 *
 * Exits 1 when no record was written, and when a command failed (its record is written, and says FAIL).
 */
import { existsSync, mkdirSync, writeFileSync } from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import type { Installation } from '../src/lib/tools/contract';
import { readRecordArgs, RECORDER_COMES_WITH, RECORDERS, recordOf, runRecorder } from '../src/lib/tools/record-run';
import { recordFactsAt, recordFileName, RECORDS_FOLDER, systemHere } from '../src/lib/tools/records';

const ROOT = path.resolve(__dirname, '..');
const CALL_LIMIT_MS = 30 * 60_000;
const out = (line: string): void => void process.stdout.write(`${line}\n`);

async function main(): Promise<number> {
    const args = readRecordArgs(process.argv.slice(2));
    if (!args.ok) {
        out(args.why);
        return 1;
    }
    const make = args.tool === 'desktop' ? undefined : RECORDERS[args.tool];
    if (!make) {
        out(`There is no recorder for ${args.tool.toLowerCase()} yet: it comes with ${RECORDER_COMES_WITH[args.tool]}. Nothing was run and nothing was written.`);
        return 1;
    }
    const system = systemHere();
    if (!system) {
        out('No tool of ours runs on this system.');
        return 1;
    }
    const pick = (found: readonly Installation[]): Installation | null => {
        const fitting = found.filter((i) => args.version === null || i.toolVersion === args.version);
        if (fitting.length !== 1) out(`Found ${found.length === 0 ? 'none' : found.map((i) => i.toolVersion).join(', ')}. Name one with --version.`);
        return fitting.length === 1 ? fitting[0] : null;
    };
    const stop = new AbortController();
    process.once('SIGINT', () => stop.abort());
    const run = await runRecorder(await make(), pick, { signal: stop.signal, deadlineMs: CALL_LIMIT_MS });
    if (!run) {
        if (stop.signal.aborted) out('Stopped. Nothing was written.');
        return 1;
    }

    const date = new Date().toISOString().slice(0, 10);
    const record = recordOf(run, { os: system, release: os.release(), date, role: args.role }, recordFactsAt(ROOT));
    if (!record) {
        out('The run ended, and no record could be made of it: the bridge folder or a command of the catalogue is missing here.');
        return 1;
    }
    const folder = path.join(ROOT, RECORDS_FOLDER);
    mkdirSync(folder, { recursive: true });
    let nth = 1;
    while (existsSync(path.join(folder, recordFileName(record, nth)))) nth++;
    const name = recordFileName(record, nth);
    writeFileSync(path.join(folder, name), `${JSON.stringify(record, null, 4)}\n`, { flag: 'wx' });

    for (const [id, result] of run.results) out(`${result.padEnd(8)} ${id}`);
    out(`Written: ${RECORDS_FOLDER}/${name}`);
    if (run.pictures.length > 0) out(`Look at the pictures before you open the pull request: ${run.jobsRoot}`);
    return [...run.results.values()].includes('FAIL') ? 1 : 0;
}

main().then(
    (code) => process.exit(code),
    (err: unknown) => {
        process.stderr.write(`engine:record: failed (${err instanceof Error ? err.name : 'Error'})\n`);
        process.exit(2);
    },
);

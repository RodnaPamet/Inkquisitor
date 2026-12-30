/**
 * `npm run engine:record -- --tool <blender|maya|unity|unreal> --role <OWNER|DEVELOPER|TESTER|NIGHTLY_JOB> [--version <v>] [--pictures <folder>]`
 *
 * THE BY-HAND RECORD (Phase 13.1; `docs/engine-records/README.md`). Run on a computer that has the tool. It makes a
 * throwaway project in the system's temporary folder, drives our adapter through every command it has there, and writes
 * `docs/engine-records/<tool>-<version>-<date>.json`, which lands by a reviewed pull request. It takes no project: it
 * cannot be pointed at one of the author's. The pictures stay in a temporary folder for the person to look at, and with
 * `--pictures` each is also copied into that folder (new or empty, under the working directory) under the name the record
 * gives it, and the copy held to the record's hash. Of a picture only that name and that hash are ever printed.
 *
 * Exits 1 when no record was written, when a command failed (its record is written, and says FAIL), and when a picture
 * could not be kept as the record has it (the record is written all the same).
 */
import { existsSync, mkdirSync, writeFileSync } from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import type { Installation } from '../src/lib/tools/contract';
import { keepPictures, makePicturesFolder, readRecordArgs, RECORDER_COMES_WITH, RECORDERS, recordOf, runRecorder } from '../src/lib/tools/record-run';
import { recordFactsAt, recordFileName, RECORDS_FOLDER, systemHere } from '../src/lib/tools/records';

const ROOT = path.resolve(__dirname, '..');
const CALL_LIMIT_MS = 30 * 60_000;
const out = (line: string): void => void process.stdout.write(`${line}\n`);

async function main(): Promise<number> {
    const places = { cwd: process.cwd(), recordsFolder: path.join(ROOT, RECORDS_FOLDER) };
    const args = readRecordArgs(process.argv.slice(2), places);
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
    const picturesFolder = args.pictures === null ? null : await makePicturesFolder(args.pictures, places);
    if (args.pictures !== null && picturesFolder === null) {
        out(`--pictures is a new or empty folder under the working directory, and not in ${RECORDS_FOLDER}. Nothing was run and nothing was written.`);
        return 1;
    }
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
    let allKept = true;
    if (picturesFolder !== null) {
        for (const p of await keepPictures(run, record, picturesFolder)) {
            allKept &&= p.kept === 'KEPT';
            out(`${p.kept.padEnd(8)} ${p.name} ${p.sha256}`);
        }
        if (!allKept) out('A picture could not be kept as the record has it. The record stays as written; do not land it without its pictures.');
    }
    return allKept && ![...run.results.values()].includes('FAIL') ? 0 : 1;
}

main().then(
    (code) => process.exit(code),
    (err: unknown) => {
        process.stderr.write(`engine:record: failed (${err instanceof Error ? err.name : 'Error'})\n`);
        process.exit(2);
    },
);

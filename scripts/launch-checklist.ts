/**
 * `npm run launch:check -- --env-file <path>` — the launch checklist (src/lib/launch/checklist.ts): every gate a
 * public launch waits on, printed PASS / FAIL (with its reason) / NOT RECORDED / NOT CHECKED, grouped by kind.
 *
 *   --env-file <path>   the PRODUCTION environment to judge the CONFIG gates against. Read and parsed here (never
 *                       loaded into this process's environment), in Docker Compose's env-file format, the format
 *                       production reads (`env-file.ts`, 7.4); no value from it is ever printed. Refused when its real path lies
 *                       inside this repository where git tracks it or does not ignore it. Without it, every CONFIG
 *                       gate is NOT CHECKED and the run fails.
 *   --no-config         judge the REPO and RECORD gates alone, reading no env file: every CONFIG gate is NOT CHECKED,
 *                       and the report never says ready for launch. Refused beside --env-file. The dispatch-only
 *                       "Launch check" workflow runs this (D45).
 *   --write-doc         write docs/launch-reviews/launch-checklist.md from the checklist, and do nothing else.
 *
 * The launch record and the trademark brief are read AS COMMITTED at HEAD (`repo-facts.ts`), never the working copy.
 * The packs and the D11 records are judged by production's own functions, which read the working tree, so the
 * real-model-records gate fails while the working tree differs from HEAD where they live (`RECORD_GATE_INPUT_PATHS`).
 *
 * The npm script ends `tsx scripts/launch-checklist.ts --`: Node scans every argument after the script for
 * `--env-file` (a flag of its own, which it checks for existence before this file runs), and a `--` stops that scan,
 * so the argument reaches this script and only this script reads the file. A leading `--` is skipped here.
 *
 * Exit codes: 0 every gate passes (ready for public launch), or with --no-config every REPO and RECORD gate this run
 * can judge passes; 1 a gate does not pass; 2 the run could not start (arguments, an env file refused, unreadable or
 * malformed). NOT a required CI check: it fails until launch, by design.
 */
import { readFileSync, writeFileSync } from 'node:fs';
import * as path from 'node:path';
import { GATE_REPORTS } from '../src/lib/evals/record-gate-reports';
import { getPacks } from '../src/lib/interview/packs';
import { packMounts } from '../src/lib/interview/pack-mount';
import { repoAndRecordStanding, runChecklist } from '../src/lib/launch/checklist';
import { utcToday } from '../src/lib/launch/dates';
import { ENV_FORMAT_TEXT, EnvFileFormatError, envPathRefusal, parseEnvText } from '../src/lib/launch/env-file';
import { ComposeEnvError, COMPOSE_FILE, containerEnvironment } from '../src/lib/launch/compose-env';
import { parseLaunchRecord, type ParsedLaunchRecord } from '../src/lib/launch/record';
import { CHECKLIST_DOC, renderChecklistDoc, reportLines } from '../src/lib/launch/render';
import { differsFromHead, gatherRepoFacts, LAUNCH_RECORD_PATH, readAtHead, repoPathCommittedAt } from '../src/lib/launch/repo-facts';
import type { EnvRecord } from '../src/lib/startup-checks';

const REPO_ROOT = path.resolve(__dirname, '..');

function out(line: string): void {
    process.stdout.write(line + '\n');
}

function fail(message: string): never {
    process.stderr.write(`launch:check: ${message}\n`);
    process.exit(2);
}

function parseArgs(raw: readonly string[]): { envFile: string | null; noConfig: boolean; writeDoc: boolean } {
    const argv = raw[0] === '--' ? raw.slice(1) : raw;
    let envFile: string | null = null;
    let noConfig = false;
    let writeDoc = false;
    for (let i = 0; i < argv.length; i++) {
        const a = argv[i];
        if (a === '--env-file') {
            const v = argv[++i];
            if (!v || v.startsWith('--')) fail('--env-file needs a path');
            envFile = v;
        } else if (a === '--write-doc') writeDoc = true;
        else if (a === '--no-config') noConfig = true;
        else fail(`unknown argument ${JSON.stringify(a)} (options: --env-file <path>, --no-config, --write-doc)`);
    }
    if (noConfig && envFile !== null) fail('--no-config reads no env file; pass one or the other.');
    return { envFile, noConfig, writeDoc };
}

function readEnv(file: string): EnvRecord {
    const refusal = envPathRefusal(file, REPO_ROOT);
    if (refusal === 'TRACKED_BY_GIT') fail('the env file is tracked by git in this repository; keep a production env file outside it.');
    if (refusal === 'NOT_IGNORED_BY_GIT') fail('the env file is inside this repository and git does not ignore it; keep a production env file outside it.');
    if (refusal === 'NOT_A_FILE') fail('the env file is not a regular file.');
    let text: string;
    try {
        text = readFileSync(file, 'utf8');
    } catch (err) {
        fail(`the env file cannot be read (${(err as NodeJS.ErrnoException).code ?? 'error'}).`);
    }
    try {
        return parseEnvText(text);
    } catch (err) {
        if (err instanceof EnvFileFormatError) {
            const lines = err.problems.map((p) => `  line ${p.line}${p.key ? ` (${p.key})` : ''}: ${ENV_FORMAT_TEXT[p.code]}`);
            fail(`the env file is not in the format the checklist reads (Compose's env-file format, only lines with one reading):\n${lines.join('\n')}`);
        }
        fail('the env file cannot be parsed.');
    }
}

function containerEnv(envFile: EnvRecord): EnvRecord {
    const text = readAtHead(REPO_ROOT, COMPOSE_FILE);
    if (text === null) fail(`${COMPOSE_FILE} is not committed at HEAD.`);
    try {
        return containerEnvironment(envFile, text).env;
    } catch (err) {
        fail(`${COMPOSE_FILE} cannot be read as Compose would (${err instanceof ComposeEnvError ? err.code : 'error'}).`);
    }
}

function readRecord(today: string): { parsed: ParsedLaunchRecord; recorded: number } {
    const text = readAtHead(REPO_ROOT, LAUNCH_RECORD_PATH);
    let raw: unknown;
    try {
        if (text === null) throw new Error('absent');
        raw = JSON.parse(text);
    } catch (err) {
        const why = text === null ? 'is not committed at HEAD' : err instanceof SyntaxError ? 'is not valid JSON' : 'cannot be read';
        const parsed = parseLaunchRecord(null, today);
        return { parsed: { ...parsed, fileProblems: [`the launch record ${why}`] }, recorded: 0 };
    }
    const parsed = parseLaunchRecord(raw, today);
    return { parsed, recorded: Object.values(parsed.entries).filter((e) => e.status !== 'ABSENT').length };
}

async function main(): Promise<void> {
    const args = parseArgs(process.argv.slice(2));
    if (args.writeDoc) {
        writeFileSync(path.join(REPO_ROOT, CHECKLIST_DOC), renderChecklistDoc());
        out(`wrote ${CHECKLIST_DOC}`);
        return;
    }
    const today = utcToday();
    const envFile = args.envFile ? readEnv(args.envFile) : null;
    // CONFIG gates judge what the web container sees: the env file under the compose file's own environment (7.4).
    const env = envFile ? containerEnv(envFile) : null;
    const { parsed, recorded } = readRecord(today);
    const repo = await gatherRepoFacts({
        repoRoot: REPO_ROOT,
        gateReports: GATE_REPORTS,
        packVerdicts: async (mode) => [...(await packMounts(getPacks(), mode)).entries()].map(([name, v]) => (v.ok ? { name, ok: true } : { name, ok: false, reason: v.reason })),
    });
    const { results, ready } = runChecklist({ today, env, repo, record: parsed, repoPathCommitted: repoPathCommittedAt(REPO_ROOT) });
    const lines = reportLines(
        results,
        {
            today,
            scope: args.noConfig ? 'REPO_AND_RECORD' : 'ALL',
            envFileGiven: env !== null,
            envVariableCount: envFile ? Object.keys(envFile).length : 0,
            recordedCount: recorded,
            recordDirty: differsFromHead(REPO_ROOT, LAUNCH_RECORD_PATH),
        },
        env,
    );
    for (const line of lines) out(line);
    // --no-config: the REPO and RECORD gates alone decide the exit; it is never a launch verdict (the report says so).
    process.exitCode = (args.noConfig ? repoAndRecordStanding(results).ok : ready) ? 0 : 1;
}

main().catch((err: unknown) => {
    process.stderr.write(`launch:check: failed (${err instanceof Error ? err.name : 'Error'})\n`);
    process.exit(2);
});

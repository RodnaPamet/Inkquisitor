/**
 * `npm run launch:check -- --env-file <path>` — the launch checklist (src/lib/launch/checklist.ts): every gate a
 * public launch waits on, printed PASS / FAIL (with its reason) / NOT RECORDED / NOT CHECKED, grouped by kind.
 *
 *   --env-file <path>   the PRODUCTION environment to judge the CONFIG gates against. Read and parsed here (never
 *                       loaded into this process's environment); no value from it is ever printed. Refused when it
 *                       lives inside this repository where git tracks it or does not ignore it. Without it, every
 *                       CONFIG gate is NOT CHECKED and the run fails.
 *   --record <path>     the launch record (default docs/launch-reviews/launch-record.json).
 *   --write-doc         write docs/launch-reviews/launch-checklist.md from the checklist, and do nothing else.
 *
 * Exit codes: 0 every gate passes (ready for public launch); 1 a gate does not pass; 2 the run could not start
 * (arguments, an env file refused or unreadable). NOT a CI check: it fails until launch, by design.
 */
import { readFileSync, writeFileSync } from 'node:fs';
import * as path from 'node:path';
import { GATE_REPORTS } from '../src/lib/evals/record-gate-reports';
import { getPacks } from '../src/lib/interview/packs';
import { packMounts } from '../src/lib/interview/pack-mount';
import { runChecklist } from '../src/lib/launch/checklist';
import { utcToday } from '../src/lib/launch/dates';
import { envPathRefusal, parseEnvText } from '../src/lib/launch/env-file';
import { parseLaunchRecord, type ParsedLaunchRecord } from '../src/lib/launch/record';
import { CHECKLIST_DOC, renderChecklistDoc, reportLines } from '../src/lib/launch/render';
import { gatherRepoFacts, repoPathExistsUnder } from '../src/lib/launch/repo-facts';
import type { EnvRecord } from '../src/lib/startup-checks';

const REPO_ROOT = path.resolve(__dirname, '..');
const DEFAULT_RECORD = 'docs/launch-reviews/launch-record.json';

function out(line: string): void {
    process.stdout.write(line + '\n');
}

function fail(message: string): never {
    process.stderr.write(`launch:check: ${message}\n`);
    process.exit(2);
}

function parseArgs(argv: readonly string[]): { envFile: string | null; record: string; writeDoc: boolean } {
    let envFile: string | null = null;
    let record = DEFAULT_RECORD;
    let writeDoc = false;
    for (let i = 0; i < argv.length; i++) {
        const a = argv[i];
        if (a === '--env-file' || a === '--record') {
            const v = argv[++i];
            if (!v || v.startsWith('--')) fail(`${a} needs a path`);
            if (a === '--env-file') envFile = v;
            else record = v;
        } else if (a === '--write-doc') writeDoc = true;
        else fail(`unknown argument ${JSON.stringify(a)} (options: --env-file <path>, --record <path>, --write-doc)`);
    }
    return { envFile, record, writeDoc };
}

function readEnv(file: string): EnvRecord {
    const refusal = envPathRefusal(file, REPO_ROOT);
    if (refusal === 'TRACKED_BY_GIT') fail('the env file is tracked by git in this repository; keep a production env file outside it.');
    if (refusal === 'NOT_IGNORED_BY_GIT') fail('the env file is inside this repository and git does not ignore it; keep a production env file outside it.');
    let text: string;
    try {
        text = readFileSync(file, 'utf8');
    } catch (err) {
        fail(`the env file cannot be read (${(err as NodeJS.ErrnoException).code ?? 'error'}).`);
    }
    try {
        return parseEnvText(text);
    } catch {
        fail('the env file cannot be parsed.');
    }
}

function readRecord(file: string, today: string): { parsed: ParsedLaunchRecord; recorded: number } {
    let raw: unknown;
    try {
        raw = JSON.parse(readFileSync(path.resolve(REPO_ROOT, file), 'utf8'));
    } catch (err) {
        const why = err instanceof SyntaxError ? 'is not valid JSON' : 'cannot be read';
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
    const env = args.envFile ? readEnv(args.envFile) : null;
    const { parsed, recorded } = readRecord(args.record, today);
    const repo = await gatherRepoFacts({
        repoRoot: REPO_ROOT,
        gateReports: GATE_REPORTS,
        packVerdicts: async (mode) => [...(await packMounts(getPacks(), mode)).entries()].map(([name, v]) => (v.ok ? { name, ok: true } : { name, ok: false, reason: v.reason })),
    });
    const { results, ready } = runChecklist({ today, env, repo, record: parsed, repoPathExists: repoPathExistsUnder(REPO_ROOT) });
    const lines = reportLines(
        results,
        { today, envFileGiven: env !== null, envVariableCount: env ? Object.keys(env).length : 0, recordPath: args.record, recordedCount: recorded },
        env,
    );
    for (const line of lines) out(line);
    process.exitCode = ready ? 0 : 1;
}

main().catch((err: unknown) => {
    process.stderr.write(`launch:check: failed (${err instanceof Error ? err.name : 'Error'})\n`);
    process.exit(2);
});

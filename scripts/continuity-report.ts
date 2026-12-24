/**
 * The nightly deep check's pilot report (reasoning roadmap I5.1): counts only, read-only.
 *
 *   npm run continuity:report -- --all                 every live workspace's books
 *   npm run continuity:report -- --workspace <id>      one workspace's
 *   … --json                                           the same report as JSON
 *   node dist/continuity-report.mjs --all              the same, in a web container
 *
 * Per book (an ordinal) and pass, and per size band: nights to finish, cost, what the author decided about the deep
 * check's proposals, explanations dismissed, and how often something was cut. Prints no id, name or author text.
 * DATABASE_URL says which database. Reading real authors' figures needs the owner's permission first.
 */
import { readPilotReport } from '../src/app-layer/usecases/continuity-report';
import { pilotReportLines } from '../src/lib/continuity/pilot-report';
import { prisma } from '../src/lib/db';

function out(line: string): void {
    process.stdout.write(`${line}\n`);
}

async function main(argv: string[]): Promise<number> {
    const at = argv.indexOf('--workspace');
    const workspaceId = at >= 0 ? argv[at + 1] : null;
    if (argv.includes('--all') === (at >= 0) || (at >= 0 && (!workspaceId || workspaceId.startsWith('--')))) {
        out('usage: continuity-report --all | --workspace <id> [--json]');
        return 2;
    }
    const report = await readPilotReport({ workspaceId });
    if (argv.includes('--json')) out(JSON.stringify(report, null, 2));
    else for (const line of pilotReportLines(report)) out(line);
    return 0;
}

main(process.argv.slice(2)).then(
    async (code) => {
        await prisma.$disconnect();
        process.exit(code);
    },
    (err: unknown) => {
        out(`continuity-report: failed (${err instanceof Error ? err.name : 'Error'})`);
        process.exit(1);
    },
);

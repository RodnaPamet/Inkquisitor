/**
 * The launch checklist in words: the script's report (`reportLines`) and the owner's document
 * (`renderChecklistDoc`, written to `docs/launch-reviews/launch-checklist.md` and held in sync by a test).
 *
 * THE REPORT NEVER CARRIES A CONFIGURED VALUE. No judge puts one in a reason (they name variables and rules), and as
 * a second line `scrubValues` replaces, in every line printed, any value of the env file long enough to mean
 * something, except the enumerated values the checklist itself names (`zdr`, `standard-beta`, `production`, …).
 */
import { GATE_KINDS, LAUNCH_GATES, REASON_TEXT, STAGES, type GateResult, type GateStatus, type LaunchGate } from './checklist';
import { LAUNCH_RECORD_FORMAT } from './record';
import type { EnvRecord } from '@/lib/startup-checks';

/** Where the generated document lives, relative to the repository. */
export const CHECKLIST_DOC = 'docs/launch-reviews/launch-checklist.md';

const STATUS_LABEL: Record<GateStatus, string> = {
    PASS: 'PASS',
    FAIL: 'FAIL',
    NOT_RECORDED: 'NOT RECORDED',
    NOT_CHECKED: 'NOT CHECKED',
};

/** Variables whose values are an enumeration the checklist reasons about, not a secret. */
const ENUMERATED_VARIABLES: ReadonlySet<string> = new Set([
    'NODE_ENV',
    'AI_RETENTION_MODE',
    'ANTHROPIC_ZDR_CONFIRMED',
    'AI_DISABLED',
    'AI_MODEL_STUB',
    'AUTH_TEST_SIGN_IN',
    'EXPORT_SANDBOX',
    'PROSE_REVIEW',
    'EMBEDDING_PROVIDER',
    'STORAGE_PROVIDER',
    'AV_SCAN_MODE',
    'LOG_LEVEL',
]);

/** The shortest value that is scrubbed: shorter ones (`1`, `on`) would erase ordinary words. */
export const SCRUB_MIN_LENGTH = 6;

/** Replace every configured value (but the enumerated ones) found in `text` with `[value withheld]`. */
export function scrubValues(text: string, env: EnvRecord | null): string {
    if (!env) return text;
    const values = Object.entries(env)
        .filter(([k, v]) => !ENUMERATED_VARIABLES.has(k) && typeof v === 'string' && v.trim().length >= SCRUB_MIN_LENGTH)
        .flatMap(([, v]) => [v!, v!.trim()])
        .sort((a, b) => b.length - a.length);
    let out = text;
    for (const v of values) if (out.includes(v)) out = out.split(v).join('[value withheld]');
    return out;
}

export interface ReportContext {
    today: string;
    envFileGiven: boolean;
    envVariableCount: number;
    recordPath: string;
    recordedCount: number;
}

/** The report, grouped by kind, every line scrubbed. */
export function reportLines(results: readonly GateResult[], ctx: ReportContext, env: EnvRecord | null): string[] {
    const byId = new Map(LAUNCH_GATES.map((g) => [g.id, g]));
    const lines: string[] = [];
    lines.push(`Launch checklist, ${ctx.today}`);
    lines.push(
        ctx.envFileGiven
            ? `  env file: read, ${ctx.envVariableCount} variables (values are never printed)`
            : '  env file: none given (--env-file <path>): every CONFIG gate is NOT CHECKED, and the run fails',
    );
    lines.push(`  launch record: ${ctx.recordPath} (${ctx.recordedCount} of ${LAUNCH_GATES.filter((g) => g.kind === 'RECORD').length} gates recorded)`);
    const heading: Record<(typeof GATE_KINDS)[number], string> = {
        CONFIG: 'CONFIG — judged against the env file',
        REPO: 'REPO — judged from the repository',
        RECORD: 'RECORD — read from the launch record',
    };
    const width = Math.max(...LAUNCH_GATES.map((g) => g.id.length));
    for (const kind of GATE_KINDS) {
        lines.push('', heading[kind]);
        for (const r of results.filter((x) => x.kind === kind)) {
            const g = byId.get(r.id)!;
            lines.push(`  ${STATUS_LABEL[r.status].padEnd(12)} ${r.id.padEnd(width)}  ${g.title}`);
            if (r.status === 'PASS') {
                if (r.note) lines.push(`${' '.repeat(16)}${r.note}`);
                continue;
            }
            if (r.status === 'NOT_RECORDED' || r.status === 'NOT_CHECKED') continue;
            const seen = new Set<string>();
            for (const reason of r.reasons) {
                if (!seen.has(reason.code)) {
                    seen.add(reason.code);
                    lines.push(`${' '.repeat(16)}${REASON_TEXT[reason.code]}`);
                }
                if (reason.detail) lines.push(`${' '.repeat(18)}- ${reason.detail}`);
            }
        }
    }
    const count = (s: GateStatus) => results.filter((r) => r.status === s).length;
    const ready = results.length > 0 && count('PASS') === results.length;
    lines.push(
        '',
        `${count('PASS')} PASS, ${count('FAIL')} FAIL, ${count('NOT_RECORDED')} NOT RECORDED, ${count('NOT_CHECKED')} NOT CHECKED of ${results.length} gates.`,
        ready ? 'Every gate passes: ready for public launch.' : 'NOT READY for public launch.',
    );
    return lines.map((l) => scrubValues(l, env));
}

function gateSection(g: LaunchGate, n: number): string[] {
    const out = [`### ${n}. ${g.title}`, '', `\`${g.id}\` · ${g.kind} · ${g.source}`, '', `**What you do.** ${g.whatYouDo}`, '', `**Evidence.** ${g.evidence}`];
    if (g.kind === 'RECORD') {
        out.push('', `**Record** (\`gates.${g.id}\`): \`recordedAt\`, \`recordedBy\`, \`evidence\`, optional \`notes\`, and ${g.fields}.`);
    }
    return out;
}

/** The owner's document, generated from `LAUNCH_GATES`. */
export function renderChecklistDoc(): string {
    const lines: string[] = [
        '# Launch checklist',
        '',
        '<!-- Generated from src/lib/launch/checklist.ts by `npm run launch:check -- --write-doc`. Do not edit by hand:',
        '     tests/unit/launch/checklist-doc.test.ts fails when this file and the checklist differ. -->',
        '',
        'Every gate a public launch waits on, in the order you do them. Internal: never on the help site.',
        '',
        'Run it with `npm run launch:check -- --env-file <path to the production env file>`. It prints every gate as',
        'PASS, FAIL (with the reason), NOT RECORDED or NOT CHECKED, and exits 1 until every gate passes. It is not a CI',
        'check: it fails until launch, by design. It reads the env file itself, never prints a value from it, and',
        'refuses a file inside this repository that git tracks or does not ignore.',
        '',
        'Three kinds of gate:',
        '',
        '- **CONFIG** is judged against the production env file you pass: whether a variable is set and, for a few,',
        '  which of its named values it holds. Without `--env-file` every CONFIG gate is NOT CHECKED.',
        '- **REPO** is judged from this repository: the evaluation records (with the function production itself calls)',
        '  and the tables of `output-review.md` and `trademark-review.md`.',
        `- **RECORD** is a human act you record in \`docs/launch-reviews/launch-record.json\` (format \`${LAUNCH_RECORD_FORMAT}\`),`,
        '  by a reviewed pull request. Every record carries `recordedAt` (a past date, `YYYY-MM-DD`), `recordedBy` (a',
        '  name, never an email address), `evidence` (an https URL or a path in this repository, which must exist) and',
        '  optional `notes`, plus the fields its gate lists. An unknown gate id or field is refused by name. A record',
        '  must describe the act the gate asks for (a beta of 50 authors, not 30); a truthful record of an act that went',
        '  badly (a missed retention target, findings still open) is accepted and FAILS its gate with the reason.',
        '',
    ];
    let n = 0;
    for (const stage of STAGES) {
        const gates = LAUNCH_GATES.filter((g) => g.stage === stage.id);
        if (gates.length === 0) continue;
        lines.push(`## ${stage.title}`, '');
        for (const g of gates) {
            lines.push(...gateSection(g, ++n), '');
        }
    }
    return lines.join('\n').replace(/\n+$/, '\n');
}

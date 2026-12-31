/**
 * The launch checklist in words: the script's report (`reportLines`) and the owner's document
 * (`renderChecklistDoc`, written to `docs/launch-reviews/launch-checklist.md` and held in sync by a test).
 *
 * THE REPORT NEVER CARRIES A CONFIGURED VALUE. No judge puts one in a reason (they name variables and rules), and as
 * a second line every FREE-TEXT detail or note that holds a value of the env file long enough to mean something
 * (except the enumerated values the checklist itself names: `zdr`, `standard-beta`, `production`, …) is withheld
 * WHOLE (`freeText`), never edited in place: replacing a value inside a line would garble the fixed wording when a
 * weak value is one of its words, and would show where it matched.
 */
import { GATE_KINDS, LAUNCH_GATES, REASON_TEXT, repoAndRecordStanding, STAGES, type GateResult, type GateStatus, type LaunchGate } from './checklist';
import { LAUNCH_RECORD_PATH } from './repo-facts';
import { LAUNCH_RECORD_FORMAT } from './record';
import { EDITION_VARIABLE_NAMES } from '@/lib/edition';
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
    ...EDITION_VARIABLE_NAMES,
    'NODE_ENV',
    'AI_RETENTION_MODE',
    'ANTHROPIC_ZDR_CONFIRMED',
    'AI_DISABLED',
    'AI_MODEL_STUB',
    'AUTH_TEST_SIGN_IN',
    'EXPORT_SANDBOX',
    'PROSE_REVIEW',
    'PATTERN_CATALOGUE_REVIEW',
    'GAME',
    'EMBEDDING_PROVIDER',
    'STORAGE_PROVIDER',
    'AV_SCAN_MODE',
    'LOG_LEVEL',
]);

/** The shortest value that is looked for: shorter ones (`1`, `on`) would withhold ordinary details. */
export const SCRUB_MIN_LENGTH = 6;

export const DETAIL_WITHHELD = '[detail withheld: it would quote a configured value]';

/**
 * Whether `text` holds a configured value (but the enumerated ones). Only the report's FREE text — a reason's detail,
 * a pass's note — is ever asked: the fixed wording (titles, ids, reasons) is the checklist's own and is printed as it
 * is, so a weak value that happens to be a word of it neither garbles the report nor shows where it matched.
 */
export function holdsConfiguredValue(text: string, env: EnvRecord | null): boolean {
    if (!env) return false;
    return Object.entries(env).some(([k, v]) => !ENUMERATED_VARIABLES.has(k) && typeof v === 'string' && v.trim().length >= SCRUB_MIN_LENGTH && text.includes(v.trim()));
}

/** A free-text line as the report prints it: itself, or wholly withheld when it holds a configured value. */
export function freeText(text: string, env: EnvRecord | null): string {
    return holdsConfiguredValue(text, env) ? DETAIL_WITHHELD : text;
}

/**
 * What a run judges. ALL is the launch question (every gate, the env file read); REPO_AND_RECORD is `--no-config`,
 * the dispatch-only "Launch check" workflow's run: no env file, the CONFIG gates NOT CHECKED, and a verdict about the
 * REPO and RECORD gates alone that never says the product is ready for launch.
 */
export type ReportScope = 'ALL' | 'REPO_AND_RECORD';

export interface ReportContext {
    today: string;
    scope: ReportScope;
    envFileGiven: boolean;
    envVariableCount: number;
    recordedCount: number;
    /** The working copy of the launch record differs from HEAD's (only HEAD's is read). */
    recordDirty: boolean;
}

/** The report, grouped by kind; free text withheld whole when it holds a configured value. */
export function reportLines(results: readonly GateResult[], ctx: ReportContext, env: EnvRecord | null): string[] {
    const byId = new Map(LAUNCH_GATES.map((g) => [g.id, g]));
    const lines: string[] = [];
    lines.push(`Launch checklist, ${ctx.today}`);
    lines.push(
        ctx.scope === 'REPO_AND_RECORD'
            ? '  --no-config: no env file is read; every CONFIG gate is NOT CHECKED, and this run judges REPO and RECORD only'
            : ctx.envFileGiven
              ? `  env file: read, ${ctx.envVariableCount} variables (values are never printed)`
              : '  env file: none given (--env-file <path>): every CONFIG gate is NOT CHECKED, and the run fails',
    );
    lines.push(`  launch record: ${LAUNCH_RECORD_PATH} as committed at HEAD (${ctx.recordedCount} of ${LAUNCH_GATES.filter((g) => g.kind === 'RECORD').length} gates recorded)`);
    if (ctx.recordDirty) lines.push('  (the working copy of the launch record differs from HEAD; only what is committed is read)');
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
                if (r.note) lines.push(`${' '.repeat(16)}${freeText(r.note, env)}`);
                continue;
            }
            if (r.status === 'NOT_RECORDED' || (r.status === 'NOT_CHECKED' && r.kind === 'CONFIG')) continue;
            const seen = new Set<string>();
            for (const reason of r.reasons) {
                if (!seen.has(reason.code)) {
                    seen.add(reason.code);
                    lines.push(`${' '.repeat(16)}${REASON_TEXT[reason.code]}`);
                }
                if (reason.detail) lines.push(`${' '.repeat(18)}- ${freeText(reason.detail, env)}`);
            }
        }
    }
    const count = (s: GateStatus) => results.filter((r) => r.status === s).length;
    lines.push('', `${count('PASS')} PASS, ${count('FAIL')} FAIL, ${count('NOT_RECORDED')} NOT RECORDED, ${count('NOT_CHECKED')} NOT CHECKED of ${results.length} gates.`);
    if (ctx.scope === 'REPO_AND_RECORD') {
        const s = repoAndRecordStanding(results);
        const envOnly = s.envOnly ? ` (${s.envOnly} more need the env file and are NOT CHECKED)` : '';
        lines.push(
            s.ok ? `REPO and RECORD: every gate this run can judge passes, ${s.passed} of ${s.total}${envOnly}.` : `REPO and RECORD: ${s.passed} of ${s.total} gates pass${envOnly}; NOT READY.`,
            'CONFIG was not checked: this run does not answer whether the product is ready for launch. Run it with --env-file <path>.',
        );
    } else {
        const ready = results.length > 0 && count('PASS') === results.length;
        lines.push(ready ? 'Every gate passes: ready for public launch.' : 'NOT READY for public launch.');
    }
    return lines;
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
        '     tests/unit/launch/report-and-script.test.ts fails when this file and the checklist differ. -->',
        '',
        'Every gate a public launch waits on, in the order you do them. Internal: never on the help site.',
        '',
        'Run it with `npm run launch:check -- --env-file <path to the production env file>`. It prints every gate as',
        'PASS, FAIL (with the reason), NOT RECORDED or NOT CHECKED, and exits 1 until every gate passes. It is not a CI',
        'check: it fails until launch, by design. It reads the env file itself, never prints a value from it, and',
        'refuses a file inside this repository that git tracks or does not ignore (judged by its real path, links',
        'resolved). The env file is Docker Compose\'s env-file format, the one production reads (`deploy/apply.sh` hands',
        'it to Compose as `--env-file` and as each app service\'s `env_file:`): `KEY=value` unquoted, or `KEY=\'value\'`',
        'single-quoted and literal. What Compose would read differently from the text (a double-quoted value, whitespace',
        'around the value, a `$` or a ` #` in an unquoted value, `export `, a name with no `=`, a variable set twice) is',
        'refused by line and name, never guessed at. CONFIG gates are judged on the env file with the compose file\'s own',
        '`environment:` for the web service laid over it, as the container sees them (docs/deployment.md).',
        '',
        'The launch record and the trademark brief are read AS COMMITTED at HEAD, never the working copy, and repository',
        'evidence counts only as a regular file committed at HEAD: a record is judged as it was reviewed and merged.',
        '',
        'Three kinds of gate:',
        '',
        '- **CONFIG** is judged against the production env file you pass: whether a variable is set and, for a few,',
        '  which of its named values it holds. Without `--env-file` every CONFIG gate is NOT CHECKED.',
        '- **REPO** is judged from this repository: the evaluation records (with the function production itself calls)',
        "  and counsel's Sign-off table in `trademark-review.md`, whose commit must be in HEAD's history with nothing",
        '  counsel reviewed changed since.',
        `- **RECORD** is a human act you record in \`docs/launch-reviews/launch-record.json\` (format \`${LAUNCH_RECORD_FORMAT}\`),`,
        '  by a reviewed pull request. Every record carries `recordedAt` (a past date, `YYYY-MM-DD`), `recordedBy` (a',
        '  name, never an email address), `evidence` (an https URL or a path to a file committed in this repository) and',
        '  optional `notes`, plus the fields its gate lists. An unknown gate id or field is refused by name. Only the',
        '  owner signs a record (D45): `recordedBy` must be the name in `src/lib/launch/owner.ts`, and any other name is',
        '  refused. A truthful record of an act that went badly (pen-test findings still open, a red-team run that',
        '  failed) is accepted and FAILS its gate with the reason.',
        '',
        '`npm run launch:check -- --no-config` judges the REPO and RECORD gates alone, with no env file: every CONFIG',
        'gate is NOT CHECKED, and the run says so and never says the product is ready for launch. It exits 0 when every',
        'REPO and RECORD gate passes. The dispatch-only **Launch check** workflow (`.github/workflows/launch-check.yml`)',
        'runs exactly that; it is not a required check and holds no secret.',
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

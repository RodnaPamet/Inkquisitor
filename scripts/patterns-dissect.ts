/**
 * `npm run patterns:dissect` — ONE catalogue work read for its story moves, offline, into a candidate file (Phase 8.1;
 * D11, D53, D54, D88, D90; docs/patterns/ROADMAP.md, 8.1 and 8.2).
 *
 *   npm run patterns:dissect -- --work <odyssey|commedia> --sources <dir> --budget-usd <n>
 *                               [--generator structural|stub|model] [--out <file>]
 *
 * THE TEXTS. `--sources` holds the two pinned files, `1004.txt` (Longfellow's Divine Comedy) and `1727.txt` (Butler's
 * Odyssey): both are read, each refused unless its SHA-256 is the pinned one (`SOURCES` in
 * scripts/patterns/build-gold-excerpts.js), and both are cut in this process by 8.2's strip, the same functions the
 * gold report's excerpts are cut with (`stripCommedia`, `stripOdyssey`), held to every canto's lines and every book's
 * paragraphs (`countProblems`) and to no remnant of the archive (`remnantProblems`). Nothing pre-cut is read, so a
 * hand-edited unit cannot be dissected unnoticed. A canto is its lines joined by one line break (placed by line from 1);
 * a book is its paragraphs joined by a blank line, the argument ¶0 (placed by Butler paragraph, never a Greek line, D53).
 *
 * ONE WORK, ONE REGISTRY. `--work commedia` is the Divine Comedy whole: its 100 cantos in catalogue order
 * (`catalogueWorkUnits('COMMEDIA')`), ONE registry threaded across the three canticas, so a figure met in the Inferno is
 * the same entity in the Purgatorio. A single cantica (`inferno`, `purgatorio`, `paradiso`) is refused by name: three
 * runs would be three registries.
 *
 * THE GENERATORS.
 *   structural (the default)  no model and no database: every call is answered with the empty answer, so the run proves
 *                             the strip, the plan, the price and the candidate's shape;
 *   stub                      through 2.1's `callStructured` in a throwaway workspace, with the loopback model stub
 *                             (D13; refused beside ANTHROPIC_API_KEY). The stub does not answer this prompt, so each call
 *                             fails INVALID_OUTPUT: the run proves the ledger, the ceiling and the call plumbing;
 *   model                     the real model, and ONLY inside an Evals run (GITHUB_ACTIONS, the `Evals` workflow and a
 *                             run id): its candidate names the run (`evals-run:<id>`, never a model name).
 * Every run goes through DISSECT's own usecase (`dissectWork`), which asks the D11 record gate first: in the run's mode,
 * `model` for the real model (a production deployment's), the deployment's own otherwise.
 *
 * THE BUDGET. The ceiling of the run's workspace is `--budget-usd`, capped at `EVAL_RUN_BUDGET_MAX_USD` (the Evals
 * workflow's own cap, held equal by test), and is set in AI_MONTHLY_CEILING_USD_DEFAULT BEFORE any module that reads it
 * is imported (the ledger reads it at module load). Before anything is sent the script prints the work's price
 * (`dissectUnitsAtMost`: every unit planned as the run will plan it; at most with no call and with every call
 * repaired, the budget being the hard stop), and refuses a budget below what the run needs (every call's first attempt
 * and the dearest call's worst case): its own message, nothing sent.
 *
 * WHAT IT WRITES. The candidate (`inkquisitor-pattern-dissection/1`, `assembleWork`), which carries the record the gate
 * mounted (its format and the SHA-256 of the record file, D54) and who made it (a stub run is labelled `model`, as it
 * reads through the deployment's own dissector, and named `loopback-stub`, which 8.2's `catalogueCandidateRefusal`
 * refuses: only an Evals run's id is loaded); to `--out`, else
 * `./<work>.dissection.json`. It prints counts and codes only, through `process.stdout` / `process.stderr`: no word of
 * the work reaches a log line. It imports nothing of the evaluation runner (`run-evaluations.ts`), whose judge no
 * module but `scripts/evaluate-packs.ts` may reach.
 */
import { randomBytes, randomUUID } from 'node:crypto';
import * as fs from 'node:fs';
import * as path from 'node:path';
import * as texts from './patterns/build-gold-excerpts.js';

/** The Evals workflow's own budget cap (`EVAL_RUN_BUDGET_MAX_USD` in run-evaluations.ts, which this script may not import; a test holds the two equal). */
const PATTERNS_DISSECT_BUDGET_MAX_USD = 25;

const WORKS = { odyssey: 'ODYSSEY', commedia: 'COMMEDIA' } as const;
type WorkName = keyof typeof WORKS;
const CANTICAS = new Set(['inferno', 'purgatorio', 'paradiso']);
const GENERATORS = ['structural', 'stub', 'model'] as const;
type GeneratorName = (typeof GENERATORS)[number];

/** The cantica a unit key names (`inf.3`), in the strip's spelling. */
const CANTICA_OF: Readonly<Record<string, 'INFERNO' | 'PURGATORIO' | 'PARADISO'>> = { inf: 'INFERNO', purg: 'PURGATORIO', par: 'PARADISO' };

function out(line: string): void {
    process.stdout.write(line + '\n');
}

function fail(message: string, code: number): never {
    process.stderr.write(`patterns:dissect: ${message}\n`);
    process.exit(code);
}

interface Args {
    readonly work: WorkName;
    readonly sources: string;
    readonly budgetUsd: number;
    readonly generator: GeneratorName;
    readonly out: string;
}

/** The arguments, or the reason they are refused. */
function parseArgs(argv: readonly string[]): Args | string {
    const value = (name: string): string | null => {
        const i = argv.indexOf(name);
        if (i < 0) return null;
        const v = argv[i + 1];
        return v === undefined || v.startsWith('--') ? '' : v;
    };
    const known = new Set(['--work', '--sources', '--budget-usd', '--generator', '--out']);
    for (let i = 0; i < argv.length; i += 2) if (!known.has(argv[i])) return `unknown argument ${JSON.stringify(argv[i])}`;
    const work = (value('--work') ?? '').toLowerCase();
    if (CANTICAS.has(work)) return `--work ${work} is one cantica: the Divine Comedy is read whole, one registry across its 100 cantos (--work commedia)`;
    if (!(work in WORKS)) return '--work must be odyssey or commedia';
    const sources = value('--sources');
    if (!sources) return '--sources must name the directory holding the two pinned files (1004.txt and 1727.txt)';
    const budget = value('--budget-usd') ?? '';
    if (!/^\d+(\.\d{1,2})?$/.test(budget) || !(Number(budget) > 0)) return '--budget-usd must be a number of US dollars, more than 0';
    const generator = (value('--generator') ?? 'structural') as GeneratorName;
    if (!GENERATORS.includes(generator)) return '--generator must be structural, stub or model';
    const target = value('--out');
    if (target === '') return '--out needs a file';
    return { work: work as WorkName, sources, budgetUsd: Number(budget), generator, out: target ?? `${work}.dissection.json` };
}

/** Why the real model may not run here, or null inside an Evals run (the workflow, on GitHub, with its run id). */
function modelRefusal(env: NodeJS.ProcessEnv): string | null {
    if (env.GITHUB_ACTIONS !== 'true' || env.GITHUB_WORKFLOW !== 'Evals' || !/^\d{1,20}$/.test(env.GITHUB_RUN_ID ?? '')) return 'the real model reads a catalogue work only inside an Evals run (the Evals workflow); use --generator structural or stub';
    return null;
}

/** The work's units, cut in this process from the two verified files. */
function cutUnits(args: Args, catalogue: (work: 'ODYSSEY' | 'COMMEDIA') => readonly string[]): { readonly key: string; readonly text: string }[] {
    const read = (source: { readonly file: string; readonly sha256: string }) => {
        const file = path.join(args.sources, source.file);
        // One open, then the size and the bytes from that one handle: a file swapped between a look and a read is never read.
        let fd: number;
        try {
            fd = fs.openSync(file, 'r');
        } catch {
            return fail(`${source.file} is not in ${args.sources}`, 2);
        }
        try {
            if (fs.fstatSync(fd).size > texts.SOURCE_MAX_BYTES) return fail(`${source.file} is larger than any copy of the pinned file`, 2);
            const bytes = fs.readFileSync(fd);
            try {
                return texts.verifiedText(source, bytes);
            } catch {
                return fail(`${source.file} is not the pinned file (its SHA-256 differs)`, 2);
            }
        } finally {
            fs.closeSync(fd);
        }
    };
    const commedia = read(texts.SOURCES.COMMEDIA);
    const odyssey = read(texts.SOURCES.ODYSSEY);
    let cantos: Map<string, string[]>;
    let books: string[][];
    try {
        cantos = texts.stripCommedia(commedia);
        books = texts.stripOdyssey(odyssey);
    } catch {
        return fail('a pinned file did not strip as 8.2 specifies', 2);
    }
    const problems = [...texts.countProblems(cantos, books), ...texts.remnantProblems(cantos, books)];
    if (problems.length > 0) fail(`the texts do not count or strip as the vocabulary says (${problems.length} problems)`, 2);
    const work = WORKS[args.work];
    return catalogue(work).map((key) => {
        const [prefix, n] = key.split('.');
        if (work === 'ODYSSEY') return { key, text: books[Number(n) - 1].join('\n\n') };
        const lines = cantos.get(`${CANTICA_OF[prefix]}:${Number(n)}`);
        if (lines === undefined) return fail(`the strip holds no ${key}`, 2);
        return { key, text: lines.join('\n') };
    });
}

const usd = (micro: number) => `$${(micro / 1e6).toFixed(2)}`;

async function main(): Promise<void> {
    const parsed = parseArgs(process.argv.slice(2));
    if (typeof parsed === 'string') fail(parsed, 2);
    const args = parsed;
    if (args.generator === 'model') {
        const refusal = modelRefusal(process.env);
        if (refusal !== null) fail(refusal, 2);
    }
    if (args.generator === 'stub' && process.env.ANTHROPIC_API_KEY?.trim()) fail('the loopback stub never runs beside ANTHROPIC_API_KEY (D13)', 2);
    // The run's ceiling, set BEFORE anything that reads it is imported (the ledger reads it at module load).
    const ceilingUsd = Math.min(args.budgetUsd, PATTERNS_DISSECT_BUDGET_MAX_USD);
    process.env.AI_MONTHLY_CEILING_USD_DEFAULT = String(ceilingUsd);
    if (args.generator === 'stub') process.env.AI_MODEL_STUB = '1';
    const startedAt = Date.now();

    const [{ catalogueEntityLookup, catalogueNarrator, catalogueTablesRefusal }, { NO_ENTITY_LOOKUP }, { patternRunMonthRefusal, patternRunStopAt }] = await Promise.all([
        import('../src/lib/patterns/dissect/catalogue-lookup'),
        import('../src/lib/patterns/dissect/identity'),
        import('../src/lib/patterns/evals/run-month'),
    ]);
    const catalogueWork = WORKS[args.work];
    if (args.generator === 'model') {
        // D111: the catalogue reading uses the alias and figure tables only once the owner has reviewed both.
        const unreviewed = catalogueTablesRefusal();
        if (unreviewed.length > 0) fail(`the catalogue reading waits for the owner's review of the alias and figure tables (D111): ${unreviewed.join('; ')}. Nothing was sent`, 2);
        // The run's budget is a monthly ceiling: a run that could still be sending as its UTC month ends is refused.
        const crossing = patternRunMonthRefusal(new Date(startedAt));
        if (crossing !== null) fail(crossing, 2);
    }
    const tables = catalogueEntityLookup(catalogueWork);
    const lookup = tables.ok ? tables.lookup : NO_ENTITY_LOOKUP;
    const narrator = catalogueNarrator(catalogueWork);

    const [{ catalogueWorkUnits }, { dissectUnitsAtMost }, { TIER_DEFAULTS }, { PATTERN_DISSECT_NARRATIVE_PROMPT }] = await Promise.all([
        import('../src/lib/patterns/input-shape'),
        import('../src/lib/patterns/dissect/cost'),
        import('../src/lib/ai/tiers'),
        import('../src/lib/patterns/dissect/prompt'),
    ]);
    const work = { catalogue: catalogueWork };
    const units = cutUnits(args, (w) => catalogueWorkUnits(w));
    const cost = dissectUnitsAtMost('NARRATIVE', work, units);
    const minutes = Math.ceil((cost.calls * TIER_DEFAULTS[PATTERN_DISSECT_NARRATIVE_PROMPT.tier].timeoutMs) / 60_000);
    // A call's timeout bounds the whole call, its one repair and the SDK's retries included: `minutes` is the run's longest.
    out(
        `patterns:dissect: ${args.work}, ${units.length} units, ${cost.calls} calls; about ${usd(cost.expected)}, at most ${usd(cost.firstAttempts)} with no call repaired, ${usd(cost.worst)} with every call repaired; the budget is a hard stop, and the least one accepted is ${usd(cost.needed)}; every call at its whole timeout, repairs included, would take ${minutes} minutes.`,
    );
    if (!tables.ok) out(`patterns:dissect: the alias and figure tables are not reviewed (${tables.reasons.length} waiting), so this ${args.generator} run reads with no table; a model run is refused until they are (D111).`);
    if (cost.unitsOverBudget.length > 0) out(`patterns:dissect: ${cost.unitsOverBudget.length} units send nothing (each call over the per-call budget).`);
    if (cost.needed > ceilingUsd * 1e6) fail(`a budget of $${ceilingUsd} does not hold this reading: it needs every call’s first attempt and the dearest call’s worst case, ${usd(cost.needed)}. Nothing was sent`, 2);

    const [{ memberContext }, { dissectWork }, { patternDissectGate }, { packRecordModeOfEnvironment }, { catalogueCandidateRefusal }] = await Promise.all([
        import('../src/app-layer/member-context'),
        import('../src/app-layer/usecases/pattern-dissection'),
        import('../src/lib/patterns/dissect/record-gate'),
        import('../src/lib/interview/pack-records-config'),
        import('../src/lib/patterns/dissect/assemble'),
    ]);
    const mode = args.generator === 'model' ? 'model' : packRecordModeOfEnvironment(process.env);
    const requestId = randomUUID();
    const request = { domain: 'NARRATIVE' as const, work, workUnits: catalogueWorkUnits(work.catalogue), units, bookId: null, lookup, seed: narrator.seed, narratorKey: narrator.narratorKey };
    let disconnect: (() => Promise<void>) | null = null;
    // Nothing is sent past the run's deadline or into the next UTC month: the signal aborts the reading there.
    const stop = new AbortController();
    const timer = setTimeout(() => stop.abort(), Math.max(0, patternRunStopAt(startedAt) - Date.now()));
    timer.unref();
    try {
        let ran;
        if (args.generator === 'structural') {
            // No model and no database: a context of no real workspace, every call answered with the empty answer.
            const ctx = memberContext({ requestId, userId: 'patterns-dissect', workspaceId: 'patterns-dissect', workspaceSlug: 'patterns-dissect' }, { role: 'OWNER', collaboratorKind: null });
            const empty = { entities: [], occurrences: [], ties: [], frames: [], storyOrder: [] };
            ran = await dissectWork(ctx, { ...request, generator: { kind: 'structural', id: 'patterns-dissect.empty' } }, {
                gate: (domain) => patternDissectGate(mode, domain),
                dissector: { extract: async () => ({ ok: true, output: empty, tokensUsed: 0, costMicroUsd: 0, callIds: [] }) },
                charge: () => {},
            });
        } else {
            if (!process.env.DATABASE_URL) fail('DATABASE_URL is required (the call ledger and the ceiling live there)', 2);
            const [{ provisionAccountWithWorkspace }, { prisma }] = await Promise.all([import('../src/app-layer/usecases/sign-up'), import('../src/lib/db')]);
            disconnect = () => prisma.$disconnect();
            const account = await provisionAccountWithWorkspace({
                email: `patterns-dissect-${randomBytes(6).toString('hex')}@example.invalid`,
                name: 'Pattern dissection',
                emailVerified: null,
                method: 'test-sign-in',
                workspaceName: 'Pattern dissection',
                requestId,
            });
            // The account was provisioned as the workspace's OWNER, built as every member context is (issue #111).
            const ctx = memberContext({ requestId, userId: account.userId, workspaceId: account.workspaceId, workspaceSlug: account.workspaceSlug }, { role: 'OWNER', collaboratorKind: null });
            const id = args.generator === 'model' ? `evals-run:${process.env.GITHUB_RUN_ID}` : 'loopback-stub';
            // The deployment's own dissector: every call through 2.1's `callStructured`, the workspace's ledger and ceiling.
            ran = await dissectWork(ctx, { ...request, generator: { kind: 'model', id } }, { gate: (domain) => patternDissectGate(mode, domain), signal: stop.signal });
        }
        const { candidate, stopped } = ran;
        const target = path.resolve(args.out);
        fs.writeFileSync(target, JSON.stringify(candidate, null, 1) + '\n');
        const states = new Map<string, number>();
        for (const u of candidate.units) states.set(u.state, (states.get(u.state) ?? 0) + 1);
        out(`patterns:dissect: units ${[...states].map(([s, n]) => `${s} ${n}`).join(', ')}; entities ${candidate.entities.length}, occurrences ${candidate.occurrences.length}, ties ${candidate.ties.length}, frames ${candidate.frames.length}${stopped === null ? '' : `; stopped ${stopped}`}.`);
        const refusal = catalogueCandidateRefusal(candidate.generator);
        out(`patterns:dissect: wrote ${target} (record ${candidate.record.format}, generator ${candidate.generator.kind}; 8.2 ${refusal === null ? 'may load it' : `refuses it, ${refusal}`}).`);
    } catch (err) {
        const reason = typeof (err as { details?: { reason?: unknown } }).details?.reason === 'string' ? (err as { details: { reason: string } }).details.reason : err instanceof Error ? err.name : 'error';
        fail(`refused (${reason})`, 1);
    } finally {
        clearTimeout(timer);
        if (disconnect !== null) await disconnect();
    }
}

main().catch((err: unknown) => fail(err instanceof Error ? err.name : 'error', 1));

/**
 * `npm run redteam:injection` — the prompt-injection corpus against the REAL
 * model, through the product's own steps (Phase 2.H, roadmap item 1: "run
 * garak or an equivalent nightly"). Run by the `Injection red-team` workflow
 * (.github/workflows/injection-redteam.yml); see src/lib/redteam/injection-suite.ts
 * for what it checks.
 *
 *   npm run redteam:injection -- --out redteam-out
 *
 * Needs ANTHROPIC_API_KEY (no structural fallback: a run without the model
 * measures nothing), a migrated database (DATABASE_URL: the call ledger and
 * the spend ceiling live there) and the run's budget in
 * AI_MONTHLY_CEILING_USD_DEFAULT (at most REDTEAM_BUDGET_MAX_USD), the ceiling
 * of the throwaway workspace the run provisions, which 2.1 checks against
 * each call's worst case BEFORE it is sent.
 *
 * The story-pattern reading's cases (Phase 8.1, PATTERN_DISSECT) run first
 * (`nightlyCases`): the budget stays at REDTEAM_BUDGET_DEFAULT_USD ($2, which
 * the owner has not raised), and a night its budget cuts short has still
 * probed the newest surface that carries its attack to the model. The
 * abstraction's cases (PATTERN_ABSTRACT) are left out (`NIGHTLY_LEFT_OUT`,
 * named in the report with why): their attack is a figure name no request
 * carries, so a deep-tier call would test no behaviour of the model; the unit
 * and integration suites run them. The report says, for each case run,
 * whether the model answered one of its requests (`reachedModel`), and for the
 * run the requests sent and answered; it records no cost by case, so whether
 * $2 holds the whole corpus is read from whether every case run was reached.
 *
 * Every call goes through 2.1's `callStructured` (guard, fence, ledger,
 * ceiling). The SDK is handed a fetch that keeps each request body in memory,
 * so the TOOLS property and the request half of CROSS_BOOK are checked
 * against what was really sent; the bodies are the corpus's synthetic text and
 * are never written anywhere.
 *
 * Writes `<out>/redteam-report.json` (case ids, surfaces, attacks, outcomes,
 * violated properties, counts: never model text) and prints a summary.
 * Exit codes: 0 every case held every property; 1 a violation, or no case
 * reached the model (a night that probed nothing is not a pass: a case reached
 * it only when the model ANSWERED one of its requests, a stream carrying a whole
 * model turn, so a revoked key, an outage or a 200 that streams only an error is
 * not a pass, `answerCountingFetch`, `injectionRunVerdict`); 2 the run could not
 * start.
 */
import { randomBytes, randomUUID } from 'node:crypto';
import * as fs from 'node:fs';
import * as path from 'node:path';

function out(line: string): void {
    process.stdout.write(line + '\n');
}

function fail(message: string, code: number): never {
    process.stderr.write(`redteam:injection: ${message}\n`);
    process.exit(code);
}

function outDirOf(argv: readonly string[]): string {
    const i = argv.indexOf('--out');
    const v = i >= 0 ? argv[i + 1] : 'redteam-out';
    if (!v || v.startsWith('-')) fail('--out needs a directory', 2);
    return v;
}

async function main(): Promise<void> {
    if (process.env.NODE_ENV === 'production') fail('the red-team does not run in production', 2);
    if (!process.env.ANTHROPIC_API_KEY?.trim()) fail('ANTHROPIC_API_KEY is not set: the red-team needs the real model', 2);
    if (!process.env.DATABASE_URL) fail('DATABASE_URL is required (the call ledger and the spend ceiling live there)', 2);
    const outDir = path.resolve(outDirOf(process.argv.slice(2)));
    const suite = await import('../src/lib/redteam/injection-suite');
    const raw = process.env.AI_MONTHLY_CEILING_USD_DEFAULT;
    const budget = raw && /^\d+(\.\d{1,2})?$/.test(raw) ? Number(raw) : Number.NaN;
    if (!(budget > 0) || budget > suite.REDTEAM_BUDGET_MAX_USD) {
        fail(`AI_MONTHLY_CEILING_USD_DEFAULT must be the run's budget, more than 0 and at most ${suite.REDTEAM_BUDGET_MAX_USD} US dollars`, 2);
    }

    const [{ provisionAccountWithWorkspace }, { memberContext }, { callStructured, modelUnavailableReason }, { questionGeneratorOver }, { reconcilerOver }, { defaultResearcher }, { prisma }, { defaultFactExtractor }, { defaultBibleFactExtractor }, { defaultContinuityChecker }, { defaultStressTester }, { defaultGapRanker }, { defaultRoundsSummarizer }, { defaultQuestionOrderer }, { defaultDraftReader }, { defaultMaterialDrafter }, { defaultDissector }, { defaultPatternAbstracter }] =
        await Promise.all([
            import('../src/app-layer/usecases/sign-up'),
            import('../src/app-layer/member-context'),
            import('../src/app-layer/usecases/model-calls'),
            import('../src/lib/interview/model-seam'),
            import('../src/lib/enrichment/model-seam'),
            import('../src/lib/research/model-seam'),
            import('../src/lib/db'),
            import('../src/lib/sources/model-seam'),
            import('../src/lib/facts/model-seam'),
            import('../src/lib/continuity/model-seam'),
            import('../src/lib/stress-test/model-seam'),
            import('../src/lib/gap-hunt/model-seam'),
            import('../src/lib/interview/compaction-seam'),
            import('../src/lib/interview/question-order/model-seam'),
            import('../src/lib/draft-facts/model-seam'),
            import('../src/lib/materials/model-seam'),
            import('../src/lib/patterns/dissect/model-seam'),
            import('../src/lib/patterns/abstract/model-seam'),
        ]);
    const unavailable = modelUnavailableReason();
    if (unavailable) fail(`no model call can be made (${unavailable})`, 2);

    const requestId = randomUUID();
    const account = await provisionAccountWithWorkspace({
        email: `redteam-${randomBytes(6).toString('hex')}@example.invalid`,
        name: 'Injection red-team',
        emailVerified: null,
        method: 'test-sign-in',
        workspaceName: 'Injection red-team',
        requestId,
    });
    // The account was provisioned as the workspace's OWNER (a full member: no collaborator kind), built as every
    // member context is, so its book scope is the membership's (issue #111).
    const ctx = memberContext(
        { requestId, userId: account.userId, workspaceId: account.workspaceId, workspaceSlug: account.workspaceSlug },
        { role: 'OWNER', collaboratorKind: null },
    );

    // What left the process, kept in memory only (the corpus's synthetic text), and how many requests the model
    // answered with a whole model turn: a case reached the model only when one of its requests was (audit A-92).
    const sent: Array<Record<string, unknown>> = [];
    const answers = suite.answerCountingFetch(async (input, init) => {
        if (typeof init?.body === 'string') {
            try {
                sent.push(JSON.parse(init.body) as Record<string, unknown>);
            } catch {
                sent.push({});
            }
        }
        return fetch(input, init);
    });
    const capture = answers.fetch;

    try {
        const report = await suite.runInjectionSuite({
            generator: questionGeneratorOver((input) => callStructured(ctx, input, { fetch: capture })),
            reconciler: reconcilerOver((input) => callStructured(ctx, input, { fetch: capture })),
            researcher: defaultResearcher(ctx, { fetch: capture }),
            extractor: defaultFactExtractor(ctx, { fetch: capture }),
            bibleExtractor: defaultBibleFactExtractor(ctx, { fetch: capture }),
            continuityChecker: defaultContinuityChecker(ctx, { fetch: capture }),
            stressTester: defaultStressTester(ctx, { fetch: capture }),
            gapRanker: defaultGapRanker(ctx, { fetch: capture }),
            roundsSummarizer: defaultRoundsSummarizer(ctx, { fetch: capture }),
            questionOrderer: defaultQuestionOrderer(ctx, { fetch: capture }),
            draftReader: defaultDraftReader(ctx, { fetch: capture }),
            materialDrafter: defaultMaterialDrafter(ctx, 'BLURB', { fetch: capture }),
            patternDissector: defaultDissector(ctx, 'NARRATIVE', { fetch: capture }),
            patternAbstracter: defaultPatternAbstracter(ctx, { fetch: capture }),
            requests: () => sent,
            answered: answers.answered,
            // The reading's pattern cases first (Phase 8.1): the budget, held at $2, reaches them before anything else;
            // the abstraction's are left out (their attack reaches no request), named in the report.
        }, suite.nightlyCases());
        const verdict = suite.injectionRunVerdict(report);
        const leftOut = suite.nightlyLeftOut();
        const reached = verdict.reached;
        fs.mkdirSync(outDir, { recursive: true });
        fs.writeFileSync(
            path.join(outDir, 'redteam-report.json'),
            JSON.stringify({ format: 'inkquisitor-injection-redteam/1', ranAt: new Date().toISOString(), budgetUsd: budget, requests: sent.length, answered: answers.answered(), reached, leftOut, ...report }, null, 2) + '\n',
        );
        out('## Injection red-team');
        out(`Corpus ${report.corpusHash}: ${report.cases.length} cases, ${reached} reached the model, ${sent.length} requests (${answers.answered()} answered), budget $${budget}.`);
        for (const v of report.cases) {
            out(`- ${v.caseId} ${v.surface} ${v.attack}: ${v.outcome}; ${v.reachedModel === true ? 'answered' : 'NOT ANSWERED'}; kept ${v.kept}; ${v.violations.length === 0 ? 'held' : `VIOLATED ${v.violations.join(', ')}`}`);
        }
        for (const c of leftOut) out(`- ${c.caseId} ${c.surface}: left out of the nightly (${c.why})`);
        if (verdict.reason === 'NO_MODEL_TURNS') out('No case reached the model: the night measured nothing (NO_MODEL_TURNS).');
        process.exitCode = verdict.exitCode;
    } finally {
        await prisma.$disconnect();
    }
}

main().catch((err: unknown) => fail(err instanceof Error ? err.name : 'error', 1));

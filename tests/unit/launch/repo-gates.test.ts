/**
 * The REPO gates read what production reads: each D11 gate's verdict in production's mode, through
 * `gatherRepoFacts`, with FIXTURE records (a structural one, a missing one), never the committed records; the
 * trademark brief's Sign-off table; and which reviewed wording each sign-off covers (the launch's, and the pattern
 * wording counsel signs off apart from it, Phase 8, D51).
 *
 * The pattern wording's bookkeeping lives here, not in the launch-reviewed `framework-names.test.ts`: which
 * `PATTERN_REVIEWED_PATHS` entries are built yet, which pattern modules hold no wording, and that the product's wording
 * never names the engine. Each later subphase edits this file as its wording lands, and this file is reviewed by
 * neither sign-off, so building the pattern wording never stales counsel's launch sign-off (D51).
 */
import { execFileSync } from 'node:child_process';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import * as ts from 'typescript';
import {
    committedRegularFiles,
    DEPLOYMENT_TOOLING,
    deploymentFacts,
    GAME_REVIEW_PATH,
    GAME_REVIEWED_PATHS,
    GAME_REVIEWED_PATHSPECS,
    gameCommitStanding,
    gatherRepoFacts,
    isGameReviewedPath,
    isPatternReviewedPath,
    LAUNCH_RECORD_MODE,
    PATTERN_REVIEWED_PATHS,
    PATTERN_REVIEWED_PATHSPECS,
    patternCommitStanding,
    readAtHead,
    readLaunchRecordAtHead,
    RECORD_GATE_INPUT_PATHS,
    repoPathCommittedAt,
    reviewedPathCovers,
    TRADEMARK_REVIEW_PATH,
    TRADEMARK_REVIEWED_PATHS,
    trademarkCommitStanding,
    uncommittedUnder,
} from '@/lib/launch/repo-facts';
import { MOVES, passageLocator, TIES } from '@/lib/patterns/vocabulary';
import { realGit, type GitRunner } from '@/lib/launch/git';
import { judgeGate, LAUNCH_GATES, type ChecklistInputs } from '@/lib/launch/checklist';
import { parseLaunchRecord } from '@/lib/launch/record';
import { judgeTrademarkReview, trademarkSignOffCommit } from '@/lib/launch/review-docs';
import { questionOrderGateVerdict } from '@/lib/interview/question-order/record-gate';
import { structuralQuestionOrderRecord } from '@/lib/interview/question-order/evals/evaluation';
import type { PackRecordMode } from '@/lib/interview/pack-records-config';
import { DONE_TRADEMARK_REVIEW, fullRecord, passingEnv, TEST_OWNER, TODAY } from '../../helpers/launch';
import { REPO_ROOT, repoFiles, repoRelative } from '../../helpers/repo-files';
import { foldForScan, frameworkNamesIn, stringsIn } from '../../helpers/banned-framework-terms';
import { featureLabel } from '@/lib/ai-use/record';
import { reachFrom } from '../../helpers/client-import-graph';
import { PACKS_DIR } from '@/lib/interview/packs';

/** Real git, but a working tree that matches HEAD: these tests judge fixtures, whatever this checkout holds uncommitted. */
const cleanTree: GitRunner = (args, cwd) => (args[0] === 'status' ? { code: 0, stdout: '' } : realGit(args, cwd));

/** A scratch repository with real git, for the tests that need git's own answers. */
function scratchRepo(prefix: string) {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), prefix));
    const run = (...args: string[]) => execFileSync('git', args, { cwd: root, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim();
    const write = (rel: string, text: string) => {
        fs.mkdirSync(path.dirname(path.join(root, rel)), { recursive: true });
        fs.writeFileSync(path.join(root, rel), text);
    };
    const commit = (message: string) => {
        run('add', '-A');
        run('-c', 'commit.gpgsign=false', 'commit', '-q', '--no-verify', '--allow-empty', '-m', message);
        return run('rev-parse', 'HEAD');
    };
    run('init', '-q');
    run('config', 'user.email', 'launch-test@example.invalid');
    run('config', 'user.name', 'Launch test');
    return { root, run, write, commit, remove: () => fs.rmSync(root, { recursive: true, force: true }) };
}

/** Words a reader would read: two words of two letters or more. */
const SENTENCE = /\p{L}{2,}\s+\p{L}{2,}/u;

/** Whether a repository file holds wording: a TypeScript string literal, a JSON string (keys included) or a Markdown line that reads as words. */
function holdsSentence(file: string): boolean {
    const text = fs.readFileSync(path.join(REPO_ROOT, file), 'utf8');
    if (file.endsWith('.json')) return stringsIn(JSON.parse(text)).some((t) => SENTENCE.test(t));
    if (!/\.tsx?$/.test(file)) return SENTENCE.test(text);
    const sf = ts.createSourceFile(file, text, ts.ScriptTarget.Latest, true);
    let found = false;
    const visit = (n: ts.Node) => {
        const literal = ts.isStringLiteral(n) || ts.isNoSubstitutionTemplateLiteral(n) || ts.isTemplateHead(n) || ts.isTemplateMiddle(n) || ts.isTemplateTail(n) ? n.text : null;
        if (literal !== null && SENTENCE.test(literal)) found = true;
        ts.forEachChild(n, visit);
    };
    visit(sf);
    return found;
}

/**
 * The modules under `src/lib/patterns` that hold sentences no author reads, each with why: they are not pattern
 * wording, so they are outside `PATTERN_REVIEWED_PATHS` and a change to them never asks counsel to read again. A module
 * whose sentences a page shows belongs in `PATTERN_REVIEWED_PATHS` instead.
 */
const PATTERN_MODULES_NO_AUTHOR_READS: Readonly<Record<string, string>> = {
    'src/lib/patterns/switch.ts': 'The PATTERNS switch (8.2, D65): its one sentence is the start-up refusal an operator reads in a log when the switch is on where it may not be.',
    'src/lib/patterns/relations.ts': "The reviewed tables' loader: each table's purpose, for developers and for the owner reviewing the table, and the problems a malformed table or vocabulary is refused with at module load. No page shows either.",
    'src/lib/patterns/input-shape.ts': "The engine's input builder: the refusals a malformed work or pattern is met with, which a developer reads in a test or a log. No page shows them.",
    'src/lib/patterns/framework-names.ts': "The launch's framework names, each with its pattern, copied so that the model-label refusals (and later the catalogue's mount gate) can apply them in product code; a test holds the copy equal to the launch's list, both ways. No page shows them, and it is not pattern wording: the framework-name scan would read every name in it.",
    'src/lib/patterns/abstract/core.ts': "The abstraction's minimiser of a candidate to its core: the reasons a candidate's core cannot be written back, for a developer in a test. No author reads them; no page shows them.",
    'src/lib/patterns/abstract/homomorphism.ts': "The containment search between two patterns: its refusal and budget reasons are for a developer reading a test or a log. No author reads them; no page shows them.",
    'src/lib/patterns/abstract/lines.ts': "The code lines the abstraction shows the model (tags, places and move codes) and the refusals a work is met with before anything is sent: read by the model and by a developer, never by an author.",
    'src/lib/patterns/abstract/prompt.ts': "The abstraction's prompt: its static system and task text go to the model alone, fenced from the data. No author reads them and no page shows them; the evaluation record pins their hash.",
    'src/lib/patterns/abstract/query.ts': "The engine query a candidate pattern is turned into: its problems are for a developer in a test or a log. No author reads them; no page shows them.",
    'src/lib/patterns/abstract/record-gate.ts': "The abstraction's D11 record gate: its refusal reason is a start-up report line an operator reads in the log, never a sentence an author sees on a page.",
    'src/lib/patterns/abstract/run.ts': "One abstraction run's orchestration: its reasons and codes are logged by count and code for a developer or an operator. No author reads them; no page shows them.",
    'src/lib/patterns/abstract/verify.ts': "The verification of a candidate over the whole work: its refusal details are codes and reasons for a developer reading a test. No author reads them; no page shows them.",
    'src/lib/patterns/abstract/windows.ts': "The abstraction's window planner: the headings it writes into a request go to the model alone, fenced as data. No author reads them; no page shows them.",
    'src/lib/patterns/abstract/evals/eval-set.ts': "The abstraction's evaluation set loader: its errors name a malformed case for the developer who wrote it. Evaluation code, reached by no page, so no author reads it.",
    'src/lib/patterns/abstract/evals/evaluation.ts': "The abstraction's grader: its details report a case's grade to whoever runs the evaluations (the owner, the Evals workflow). Evaluation code; no author reads it.",
    'src/lib/patterns/abstract/evals/pattern-abstract.json': "The abstraction's evaluation set: synthetic cases and their reference answers, read by the grader and the developer who writes a case. No page shows it; no author reads it.",
    'src/lib/patterns/abstract/evals/evaluation-record.json': "The abstraction's evaluation record: the answers an abstracter (the reference one until an Evals run) gave the set, which the record check grades; it holds no grades of its own. For the owner reviewing the record before it lands: no page shows it; no author reads it.",
    'src/lib/patterns/dissect/catalogue-lookup.ts': "The catalogue reading's view of the alias and figure tables (D111): its refusal names the tables still waiting for the owner's review, read by the operator who runs the offline reading in its output and in the Evals log. No page shows it; no author reads it.",
    'src/lib/patterns/dissect/prompt.ts': "The dissection's prompt: its static system and task text go to the model alone, fenced from the unit's text. No author reads them and no page shows them; the evaluation record pins their hash.",
    'src/lib/patterns/dissect/record-gate.ts': "The dissection's D11 record gate: its refusal reason is a start-up report line an operator reads in the log, never a sentence an author sees on a page.",
    'src/lib/patterns/dissect/evals/eval-set.ts': "The dissection's evaluation set loader and grader: its errors name a malformed case for the developer who wrote it. Evaluation code, reached by no page, so no author reads it.",
    'src/lib/patterns/dissect/evals/evaluation.ts': "The dissection's record checker: its details report a grade to whoever runs the evaluations (the owner, the Evals workflow). Evaluation code; no author reads it.",
    'src/lib/patterns/dissect/evals/pattern-dissect.json': "The dissection's evaluation set: synthetic units, what each must yield and why, for the grader and the developer who writes a case. No page shows it; no author reads it.",
    'src/lib/patterns/dissect/evals/evaluation-record.json': "The dissection's evaluation record: the answers a dissector (the reference one until an Evals run) gave the set, each with the digest of the entity block its case was shown, which the record check grades; it holds no grades of its own. For the owner reviewing the record before it lands: no page shows it; no author reads it.",
    'src/lib/patterns/dissect/evals/gold-set.ts': "The gold report's loader over the two works' pinned excerpts: its errors are for the developer who edits the set. Evaluation code, reached by no page, so no author reads it.",
    'src/lib/patterns/dissect/evals/gold-set.json': "The gold set: the hand-read occurrences of the two works' excerpts and their notes, for the owner reading the gold report. No page shows it; no author reads it.",
    'src/lib/patterns/dissect/evals/gold-report.ts': "The gold report's builder: its sentences are the report the owner reads beside a real-model record (D91), never a page an author sees.",
    'src/lib/patterns/catalogue/texts.json': "The catalogue texts' generated index (scripts/patterns/build-catalogue-texts.js): each text file's SHA-256 and count, for the developer, the test that holds the files to it and the catalogue's mount gate (8.2). Its one sentence is the comment saying it is generated; no page shows it and no author reads it.",
    'src/lib/patterns/plans/compose.ts': "A plan's composition (8.3, D63): its refusals and problems are codes with witnesses the page words from messages/patterns, and its few sentences are errors a developer reads in a test. No author reads them.",
    'src/lib/patterns/plans/check.ts': "The plan check (8.3): gaps, conflicts and states as codes the page words from messages/patterns; its sentences are errors a developer reads when a book's structure is refused. No author reads them.",
    'src/lib/patterns/catalogue/mount.ts': "The catalogue's mount gate (8.2): its one sentence is the start-up line an operator reads in a log when the catalogue does not mount, with failure codes and counts; the page words a refusal from messages/patterns, never from here, so no author reads it.",
    'src/lib/patterns/catalogue/record.ts': "The catalogue record's shape and computation (8.2): its one sentence is the generated record's comment, for the developer who builds it again; no page shows it and no author reads it.",
    'src/lib/patterns/catalogue/build-record.ts': "The catalogue record's build (8.2): its sentences are the problems the build script prints to the developer who runs it; no page shows them and no author reads them.",
    'src/lib/patterns/catalogue/patterns-file.ts': "The patterns file's parser (8.2): its sentences are the refusals a malformed patterns.json is met with, for the developer who writes the file; the patterns' own wording is patterns.json, which counsel reads. No page shows these.",
    'src/lib/patterns/evals/run-month.ts': "The paid pattern run's clock: its refusal is the line an operator reads when an Evals run would cross a UTC month's end. Evaluation and operator code, reached by no page, so no author reads it.",
    'src/lib/patterns/catalogue/works/commedia/dissection-record.json': "The dissection's evaluation record (8.1) as it stood when this work was read, committed beside the reading so the catalogue's mount gate can hold the reading to the record it names (8.2): the answers a model gave the set, for the owner reviewing it; no page shows it and no author reads it.",
    'src/lib/patterns/catalogue/works/odyssey/dissection-record.json': "The dissection's evaluation record (8.1) as it stood when this work was read, committed beside the reading so the catalogue's mount gate can hold the reading to the record it names (8.2): the answers a model gave the set, for the owner reviewing it; no page shows it and no author reads it.",
    'src/lib/patterns/dissect/evals/gold-answers.json': "The answers a dissector (the reference one until an Evals run) gave the gold excerpts, each with the digests of what it was shown, which the gold report grades; read by the owner reviewing it, never by an author, and shown on no page.",
};

/**
 * Directories under `src/lib/patterns` whose every file holds sentences no author reads, each with why: a directory of
 * many files of one kind (the gold report's excerpts) is classified once, here, rather than file by file. Every file
 * under one must be of the extension it names, so a module that lands there is never classified by accident.
 */
const PATTERN_DIRECTORIES_NO_AUTHOR_READS: Readonly<Record<string, { readonly extension: string; readonly why: string }>> = {
    'src/lib/patterns/dissect/evals/gold/': {
        extension: '.txt',
        why: "The gold report's excerpts: passages of the public-domain translations (Longfellow's Divine Comedy, Butler's prose Odyssey) cut from the two pinned files by scripts/patterns/build-gold-excerpts.js, each pinned by its SHA-256 in gold-set.json and read by the gold report alone (docs/patterns/gold-excerpts.md). They are the works' own words, not pattern wording: no page shows them and no author reads them.",
    },
    // The catalogue's texts (8.2, D53) are not pattern wording either, though the patterns page shows passages of them,
    // named as the translator's and kept apart from our labels: they are the two works' own words, third-party public
    // domain text, which no counsel's review of OUR wording covers, and which the framework-name scan leaves out for
    // that reason (docs/patterns/ROADMAP.md, 8.2 "THE MOUNT GATE"). Each work's WORK.md beside them is our wording, and
    // is in PATTERN_REVIEWED_PATHS.
    'src/lib/patterns/catalogue/works/commedia/text/': {
        extension: '.txt',
        why: "The catalogue's Divine Comedy, one file a canto: Longfellow's public-domain translation, cut from the pinned file by scripts/patterns/build-catalogue-texts.js and pinned by its SHA-256 in texts.json (docs/patterns-catalogue.md). The work's own words, not pattern wording: a page may quote it, as the translator's, but no sentence of it is ours for counsel to review.",
    },
    'src/lib/patterns/catalogue/works/odyssey/text/': {
        extension: '.txt',
        why: "The catalogue's Odyssey, one file a book: Butler's public-domain prose translation (1922 edition), cut from the pinned file by scripts/patterns/build-catalogue-texts.js and pinned by its SHA-256 in texts.json (docs/patterns-catalogue.md). The work's own words, not pattern wording: a page may quote it, as the translator's, but no sentence of it is ours for counsel to review.",
    },
};

/**
 * The `PATTERN_REVIEWED_PATHS` entries a later subphase builds, with that subphase (docs/patterns/ROADMAP.md). The
 * vocabulary and the reviewed tables are 8.0's own, so they are not here. A subphase takes its entry off as its file
 * lands; this file is reviewed by neither sign-off, so doing so never stales one.
 */
const PATTERN_PATHS_NOT_BUILT: Readonly<Record<string, string>> = {
    'src/lib/patterns/catalogue/patterns.json': '8.2',
    'src/lib/patterns/catalogue/works/commedia/review.json': '8.2',
    'src/lib/patterns/catalogue/works/odyssey/review.json': '8.2',
    'src/lib/patterns/wording.ts': '8.4',
    'docs/user/patterns.md': '8.H',
    'docs/user/how-to/patterns-*.md': '8.H',
};

/** The pattern help guide, and the glob its how-tos are found by. */
const PATTERN_GUIDE = 'docs/user/patterns.md';
const PATTERN_HOW_TOS = 'docs/user/how-to/patterns-*.md';

/**
 * Help pages that are pattern wording but escape `PATTERN_REVIEWED_PATHS`: a Markdown page under `docs/user` whose
 * name says "pattern" and that no entry covers. The how-tos are found by the `patterns-<topic>.md` convention alone,
 * so one named otherwise (`recombine-patterns.md`) would be the launch's to review, reopening its sign-off, and outside
 * the pattern standing.
 */
const misnamedPatternPages = (files: readonly string[]): string[] => files.filter((f) => f.startsWith('docs/user/') && /\.mdx?$/.test(f) && /pattern/i.test(path.posix.basename(f)) && !isPatternReviewedPath(f));

/**
 * The modules under `src/lib/game` that hold sentences no author reads, each with why (as
 * `PATTERN_MODULES_NO_AUTHOR_READS`): a module whose sentences a page shows belongs in `GAME_REVIEWED_PATHS` instead.
 */
const GAME_MODULES_NO_AUTHOR_READS: Readonly<Record<string, string>> = {
    'src/lib/game/document/docx.ts': 'The design document as a Word file (12.9): its one phrase is the name of the font the file asks a word processor for, which is never drawn as text. Every word it prints is the author\'s or `headings.ts`\'s.',
    'src/lib/game/ink/check-thread.ts': 'The playback of an ink export (12.9): its one sentence is the error our in-memory file handler stops the compiler with when it is asked for a file that is not of the export. The answer carries a count, and the page words a code.',
    'src/lib/game/ink/write.ts': 'A game\'s script as ink source (12.9): its sentences are the errors an id or a slug that is no identifier stops with, and the one a choice that is not one line is refused by, which the build turns into a code the catalogue words. Every word it writes into a file is the author\'s or `wording.ts`\'s.',
    'src/lib/game/switch.ts': 'The GAME switch: its one sentence is the start-up refusal an operator reads in a log when the switch is on where it may not be.',
    'src/lib/game/schemas.ts': 'The published JSON Schemas (12.4): its one sentence is an error `npm run game:schemas` stops with, for whoever runs it here.',
    'src/lib/game/spec/schema.ts': 'The shape of the game spec (12.4): the title of a published JSON Schema, read by whoever writes a tool against it, and why a built spec is refused, which no page shows.',
    'src/lib/game/transform.ts': 'One frame and each tool\'s own (14.1): its sentences are the errors a row that is no frame stops with, for whoever edits it here.',
    'src/lib/game/asset/schema.ts': 'The shape of an asset\'s file (14.1): the title of a published JSON Schema, read by whoever writes a tool against it.',
    'src/lib/game/asset/storage.ts': 'An asset\'s file as it is stored (14.1): its one sentence is the error a file of ours that breaks its own schema stops with, naming members only.',
    'src/lib/game/asset/licences.ts': 'The loader of the licence rows (14.1): its sentences say what is wrong with an edit of the file. The rows an author reads are `licences.json`, which counsel reviews.',
    'src/lib/game/asset/check-limits.json': 'What each check allows (14.1): its sentences say where a figure is from, for whoever reviews the file. A page shows the figure alone, in words of `messages/game/en.json`.',
    'src/lib/game/asset/check-limits.ts': 'The loader of those rows (14.1): its sentences say what is wrong with an edit of the file.',
    'src/lib/game/asset/name-rules.json': 'What a model is called in an engine (14.4): its one sentence tells whoever edits the file what reads it. The rest are beginnings and ends of file names.',
    'src/lib/game/asset/engine-pictures.ts': 'The pictures of each engine (14.4): its sentences are errors that only a mistake of ours raises. What an author reads when a picture is refused is a code, in words of `messages/game/en.json`.',
    'src/lib/game/layout/schema.ts': 'The shape of a level\'s layout file (14.3): the title of a published JSON Schema, read by whoever writes a tool against it.',
    'src/lib/game/asset/intake/errands.ts': 'Where an errand of the Assets page waits (14.6): its one sentence is the error an id that is none stops with, for whoever calls it wrongly here. The page words codes.',
    'src/lib/game/asset/intake/file-handle.ts': 'The one-use handle of a file dialog (14.6): its one sentence is the error a handle that is none stops with before any file is named. A page is sent a code.',
    'src/lib/game/asset/library/polyhaven.ts': 'The one free library as it is asked (14.6): its sentences are the name the application gives itself to that server, and nothing a page shows. What an author reads is in `messages/game/en.json`.',
    'src/lib/game/asset/library/setting.ts': 'Whether this computer may ask the library (14.6): its one sentence is the error an id that is none stops with. The page words the setting from the catalogue.',
    'src/lib/game/layout/check.ts': 'What is refused in a layout (14.3): its one sentence is the error a caller that skipped the check stops with, naming codes only. The page words each code from the catalogue.',
    'src/lib/game/dissection/content-hash.ts': 'The content hash a review of a game table is bound to (17.1): its one sentence is the error a value that is not JSON stops with, which only a mistake of ours raises. No page shows it.',
    'src/lib/game/dissection/role-kinds.ts': 'The loader of the game role-kinds table (17.1): its sentences say what is wrong with an edit of the file. The rows and their reasons are `role-kinds.json`, which counsel reviews.',
    'src/lib/game/evidence/acts.ts': 'The one function every act of a study asks (17.1): its one sentence is the message of the 403 a refusal is thrown as. A page words a refusal from its code, in `messages/game/en.json`, and never shows a server\'s message.',
    'src/lib/game/evidence/play-questions.ts': 'The loader of the play interview\'s questions (17.2): its sentences say what is wrong with an edit of the file. The questions an author reads are `play-questions.json`, which counsel reviews.',
    'src/lib/game/evidence/folders.ts': 'Where a study\'s files lie (17.1): its one sentence is the error a folder id that is not one stops with, which only a mistake of ours raises.',
    'src/lib/game/evidence/room.ts': 'The one way into the evidence tables (17.1): what reads as a sentence is the SQL statement that opens the room for one transaction.',
    'src/lib/game/evidence/storage.ts': 'What is sealed in the evidence room (17.1): its one sentence is the error a text that is empty or too long stops with, naming a field and a problem. The usecase answers a code, which the page words.',
    'src/lib/game/evidence/vocabulary.ts': 'The codes and bounds of a study (17.1): what reads as a sentence is the list of words NO page may print, held against the catalogue by a test. Counsel reads this file under the study brief\'s own sign-off.',
    'src/lib/game/reconcile/prompt.ts': 'The game reconcile\'s instructions to the model (12.5): no page shows them, and a proposal that recites eight words of them is refused (the disclosure rule). What an author reads of a run is a code, worded in `messages/en.json`.',
    'src/lib/game/reconcile/record-gate.ts': 'The game reconcile\'s D11 gate (12.5): its one sentence is the start-up line an operator reads in a log once games are released, naming a code.',
    'src/lib/game/reconcile/evals/eval-set.ts': 'The loader of the game reconcile\'s set (12.5): its sentences say what is wrong with an edit of a case, for whoever edits the set.',
    'src/lib/game/reconcile/evals/evaluation.ts': 'The grader of the game reconcile\'s set (12.5): its sentences are why a record is refused, for whoever reviews one. No page shows them.',
    'src/lib/game/reconcile/evals/game-reconcile.json': 'The game reconcile\'s cases (12.5): the questions and answers of made-up games the evaluation is run over. No page and no message shows one.',
    'src/lib/game/reconcile/evals/adversarial.json': 'The game reconcile\'s adversarial cases (12.5): made-up answers carrying an attack, for the evaluation alone. No page and no message shows one.',
    'src/lib/game/reconcile/evals/evaluation-record.json': 'The game reconcile\'s evaluation record (12.5): the answer each case was given, for whoever reviews the record before it lands. No page shows it.',
    'src/lib/game/structure/evals/structure-cases.json': 'The small games the structure checks are judged by (12.7): its sentences say what each case plants or nearly plants, for whoever edits the set. No page and no message shows one.',
};

/**
 * The `GAME_REVIEWED_PATHS` entries a later subphase builds, with that subphase (docs/game/phases/12-game-bible.md). The
 * message catalogue is 12.1's own, so it is not here. A subphase takes its entry off as its file lands; this file is
 * reviewed by no sign-off, so doing so never stales one.
 */
const GAME_PATHS_NOT_BUILT: Readonly<Record<string, string>> = {};

/** Help pages that are game wording but escape `GAME_REVIEWED_PATHS`: a guide is `game.md`, a how-to `game-<topic>.md`. */
const misnamedGamePages = (files: readonly string[]): string[] => files.filter((f) => f.startsWith('docs/user/') && /\.mdx?$/.test(f) && /\bgames?\b/i.test(path.posix.basename(f)) && !isGameReviewedPath(f));

/** The engine's name and its paper's author, which the product's wording never says (8.0); folded text, lower case. */
const ENGINE_NAME = /tensor[\s\-_.‐-―]{0,3}logic|domingos|einsum/u;
const engineNameIn = (text: string): string | null => ENGINE_NAME.exec(foldForScan(text))?.[0] ?? null;

/** A gate report built on the real tie-break gate's verdict over a FIXTURE record, as `questionOrderGateReport` builds its own. */
const reportOver = (record: unknown) => (mode: PackRecordMode) => {
    const v = questionOrderGateVerdict(record, mode);
    return v.mounted ? null : `the interview tie-break has no evaluation record this deployment accepts (${v.reason})`;
};

async function judgeRealModelRecords(gateReports: Record<string, (mode: PackRecordMode) => string | null | Promise<string | null>>, refusedPacks: string[] = []) {
    const repo = await gatherRepoFacts({
        repoRoot: REPO_ROOT,
        git: cleanTree,
        gateReports,
        packVerdicts: async (mode) => {
            expect(mode).toBe('model');
            return [{ name: 'craft-premise', ok: true }, ...refusedPacks.map((name) => ({ name, ok: false, reason: 'STRUCTURAL_RECORD_REFUSED' }))];
        },
    });
    const inputs: ChecklistInputs = { today: TODAY, env: passingEnv(), repo, record: parseLaunchRecord(fullRecord(), TODAY, TEST_OWNER), repoPathCommitted: () => true };
    return judgeGate(LAUNCH_GATES.find((g) => g.id === 'real-model-records')!, inputs);
}

describe('the real-model-records gate', () => {
    it('is judged in production\'s mode', () => {
        expect(LAUNCH_RECORD_MODE).toBe('model');
    });

    it('a structural record fails it (one development accepts)', async () => {
        const structural = structuralQuestionOrderRecord(new Date('2026-12-01T00:00:00Z'));
        expect(reportOver(structural)('structural')).toBeNull();
        const r = await judgeRealModelRecords({ 'question-order': reportOver(structural) });
        expect(r.status).toBe('FAIL');
        expect(r.reasons).toEqual([{ code: 'FEATURE_NOT_EVALUATED', detail: expect.stringContaining('STRUCTURAL_RECORD_REFUSED') }]);
    });

    it('a missing record fails it', async () => {
        const r = await judgeRealModelRecords({ 'question-order': reportOver(undefined) });
        expect(r.reasons).toEqual([{ code: 'FEATURE_NOT_EVALUATED', detail: expect.stringContaining('NO_PASSING_RECORD') }]);
    });

    it('a gate that throws fails it, never passes', async () => {
        const r = await judgeRealModelRecords({
            boom: () => {
                throw new TypeError('x');
            },
        });
        expect(r.reasons).toEqual([{ code: 'FEATURE_NOT_EVALUATED', detail: 'boom: the gate could not be read (TypeError)' }]);
    });

    it('a pack production would refuse fails it', async () => {
        const r = await judgeRealModelRecords({ ok: () => null }, ['persona-socratic']);
        expect(r.reasons).toEqual([{ code: 'PACK_NOT_MOUNTABLE', detail: '1 of 2 packs, STRUCTURAL_RECORD_REFUSED: persona-socratic' }]);
    });

    it('accepted records pass it', async () => {
        expect((await judgeRealModelRecords({ a: () => null, b: async () => null })).status).toBe('PASS');
    });
});

describe('the real-model-records gate reads the packs and records as committed (A-94)', () => {
    it('fails while the working tree differs from HEAD where they live, naming the paths, and when git cannot say', async () => {
        const dirty: GitRunner = (args, cwd) =>
            args[0] === 'status' ? { code: 0, stdout: ' M src/lib/enrichment/evals/evaluation-record.json\0?? src/lib/interview/packs/x/evaluation-record.json\0' } : realGit(args, cwd);
        const repo = await gatherRepoFacts({ repoRoot: REPO_ROOT, git: dirty, gateReports: { ok: () => null }, packVerdicts: async () => [{ name: 'p', ok: true }] });
        expect(repo.recordInputsUncommitted).toEqual(['src/lib/enrichment/evals/evaluation-record.json', 'src/lib/interview/packs/x/evaluation-record.json']);
        const inputs: ChecklistInputs = { today: TODAY, env: passingEnv(), repo, record: parseLaunchRecord(fullRecord(), TODAY, TEST_OWNER), repoPathCommitted: () => true };
        const gate = LAUNCH_GATES.find((g) => g.id === 'real-model-records')!;
        expect(judgeGate(gate, inputs).reasons).toEqual([{ code: 'RECORDS_NOT_AS_COMMITTED', detail: expect.stringContaining('2 path(s) differ from HEAD: src/lib/enrichment/evals/evaluation-record.json') }]);
        expect(judgeGate(gate, { ...inputs, repo: { ...repo, recordInputsUncommitted: null } }).status).toBe('FAIL');
        expect(judgeGate(gate, { ...inputs, repo: { ...repo, recordInputsUncommitted: [] } }).status).toBe('PASS');
    });

    it('asks real git: a changed, a staged and an untracked file under the paths count; an ignored one and one elsewhere do not', () => {
        const root = fs.mkdtempSync(path.join(os.tmpdir(), 'launch-records-'));
        try {
            const run = (...args: string[]) => execFileSync('git', args, { cwd: root, stdio: 'ignore' });
            run('init', '-q');
            run('config', 'user.email', 'launch-test@example.invalid');
            run('config', 'user.name', 'Launch test');
            fs.mkdirSync(path.join(root, 'src/lib/x'), { recursive: true });
            fs.writeFileSync(path.join(root, 'src/lib/x/evaluation-record.json'), '{}\n');
            fs.writeFileSync(path.join(root, 'src/lib/x/staged.json'), '{}\n');
            fs.writeFileSync(path.join(root, '.gitignore'), 'src/lib/x/ignored.json\n');
            run('add', '.');
            run('-c', 'commit.gpgsign=false', 'commit', '-q', '--no-verify', '-m', 'records');
            expect(uncommittedUnder(root, RECORD_GATE_INPUT_PATHS)).toEqual([]);
            fs.writeFileSync(path.join(root, 'src/lib/x/evaluation-record.json'), '{"changed":true}\n');
            fs.writeFileSync(path.join(root, 'src/lib/x/staged.json'), '{"staged":true}\n');
            run('add', 'src/lib/x/staged.json');
            fs.writeFileSync(path.join(root, 'src/lib/x/new-record.json'), '{}\n');
            fs.writeFileSync(path.join(root, 'src/lib/x/ignored.json'), '{}\n');
            fs.writeFileSync(path.join(root, 'elsewhere.json'), '{}\n');
            expect(uncommittedUnder(root, RECORD_GATE_INPUT_PATHS)!.sort()).toEqual(['src/lib/x/evaluation-record.json', 'src/lib/x/new-record.json', 'src/lib/x/staged.json']);
            expect(uncommittedUnder(path.join(root, 'no-such-dir'), RECORD_GATE_INPUT_PATHS)).toBeNull();
        } finally {
            fs.rmSync(root, { recursive: true, force: true });
        }
    });

    it('the paths hold everything the pack and record judges read: their whole import closure and the packs', () => {
        const roots = ['src/lib/evals/record-gate-reports.ts', 'src/lib/interview/packs.ts', 'src/lib/interview/pack-mount.ts'].map((p) => path.join(REPO_ROOT, p));
        const { reached } = reachFrom(roots);
        expect(reached.size).toBeGreaterThan(50);
        const inside = (abs: string) => {
            const rel = path.relative(REPO_ROOT, abs).split(path.sep).join('/');
            return RECORD_GATE_INPUT_PATHS.some((p) => rel === p || rel.startsWith(`${p}/`));
        };
        expect([...reached.keys()].filter((f) => !inside(f)).map((f) => path.relative(REPO_ROOT, f))).toEqual([]);
        expect(inside(PACKS_DIR)).toBe(true);
        expect([...reached.keys()].some((f) => f.endsWith('evaluation-record.json'))).toBe(true);
    });
});

describe('the trademark brief', () => {
    it('counsel\'s sign-off is done', () => {
        expect(judgeTrademarkReview(DONE_TRADEMARK_REVIEW, TODAY)).toEqual({ done: true, problems: [] });
    });

    it('a sign-off without its commit, or dated in the future, is not done; the newest row counts', () => {
        expect(judgeTrademarkReview(DONE_TRADEMARK_REVIEW.replace('| 0123abc |', '| |'), TODAY).problems).toEqual([{ code: 'SIGN_OFF_INCOMPLETE', detail: 'counsel' }]);
        expect(judgeTrademarkReview(DONE_TRADEMARK_REVIEW.replace('2026-11-21', '2026-12-21'), TODAY).problems).toEqual([{ code: 'DATE_INVALID', detail: 'counsel' }]);
        const later = DONE_TRADEMARK_REVIEW.replace('| Example LLP | 2026-11-21 | 0123abc | none | |', '| Example LLP | 2026-11-21 | 0123abc | none | |\n| Example LLP | 2026-11-30 | | | |');
        expect(judgeTrademarkReview(later, TODAY).done).toBe(false);
    });

    it('counsel asking for changes needs the pull request that made them; an email is not a name', () => {
        expect(judgeTrademarkReview(DONE_TRADEMARK_REVIEW.replace('| none | |', '| Rename a label | |'), TODAY).problems).toEqual([{ code: 'CHANGES_NOT_DONE', detail: 'counsel' }]);
        expect(judgeTrademarkReview(DONE_TRADEMARK_REVIEW.replace('| Rename', '| Rename').replace('| none | |', '| Rename a label | https://example.test/pull/9 |'), TODAY).done).toBe(true);
        expect(judgeTrademarkReview(DONE_TRADEMARK_REVIEW.replace('Example LLP', 'counsel@example.test'), TODAY).problems).toEqual([{ code: 'NAME_IS_EMAIL', detail: 'Counsel' }]);
    });

    it('the table of move and tie labels that coincide with a framework\'s own is the vocabulary\'s: code, label and provenance (D61)', () => {
        const brief = fs.readFileSync(path.join(REPO_ROOT, TRADEMARK_REVIEW_PATH), 'utf8');
        const start = brief.indexOf("\n## Move labels that coincide with a framework's own");
        expect(start).toBeGreaterThan(0);
        const end = brief.indexOf('\n## ', start + 1);
        const rows = brief
            .slice(start, end < 0 ? undefined : end)
            .split('\n')
            .filter((line) => line.startsWith('| `'))
            .map((line) => line.split('|').slice(1, -1).map((cell) => cell.trim()))
            .map(([code, label, , provenance]) => ({ code, label, provenance }));
        const definitions = new Map<string, { label: string; provenance: readonly Parameters<typeof passageLocator>[0][] }>([...MOVES, ...TIES].map((d) => [`\`${d.code}\``, d]));
        expect(rows.length).toBeGreaterThanOrEqual(9);
        // Each row as the vocabulary has it now: a label or a passage reworded there (before 8.1 freezes it, D67) fails here.
        expect(rows).toEqual(
            rows.map((r) => {
                const d = definitions.get(r.code);
                return d ? { code: r.code, label: d.label, provenance: d.provenance.map(passageLocator).join('; ') } : { code: r.code, label: 'no move or tie has this code', provenance: '' };
            }),
        );
        // The labels 8.0 names for counsel each have a row (a move whose label begins with the word counts), and so do the
        // labels the vocabulary names as near a motif's wording.
        const named = ['depart', 'cross a threshold', 'guide', 'test', 'tempt', 'return', 'recognise', 'punish', 'guidance', 'go down among the dead', 'send a helper', 'break a ban', 'call the dead up from the threshold'];
        expect(named.filter((w) => !rows.some((r) => r.label === w || r.label.startsWith(`${w} `)))).toEqual([]);
        // The framework words the brief's rows name, each with the forms a label may hold it in (an inflection or a
        // derived form: "returns" is "return", "departure" is "depart"; `said` is what the row's framework cell must
        // hold). A move or tie label holding one of them in any of its forms has a row naming where the framework uses
        // it, so a label written later with one of them ("returns home", "guides the dead") cannot be left out of
        // counsel's table unseen. The rule holds the words it lists and no others: a framework word no row names is not
        // found by it (counsel's question 3 asks after those).
        const frameworkWords: ReadonlyArray<{ word: string; forms: RegExp; said: string }> = [
            { word: 'depart', forms: /^depart/, said: 'departure' },
            { word: 'threshold', forms: /^threshold/, said: 'threshold' },
            { word: 'call', forms: /^call(?:s|ed|ing|er|ers)?$/, said: 'call to adventure' },
            { word: 'go', forms: /^(?:go|goes|going|gone|went)$/, said: '"go"' },
            { word: 'guide', forms: /^guid(?:e|es|ed|ing|ance|er|ers)$/, said: 'guidance' },
            { word: 'test', forms: /^test(?:s|ed|ing|er|ers)?$/, said: 'tests' },
            { word: 'tempt', forms: /^tempt/, said: 'temptress' },
            { word: 'return', forms: /^return/, said: 'return' },
            { word: 'recognise', forms: /^recogni(?:[sz]|tion)/, said: 'recogni' },
            { word: 'help', forms: /^help/, said: 'helper' },
            { word: 'break', forms: /^(?:break|broke)/, said: 'break into' },
            { word: 'punish', forms: /^punish/, said: 'punishment' },
            { word: 'back', forms: /^back/, said: 'the road back' },
            { word: 'story', forms: /^stor(?:y|ies)/, said: 'b story' },
            { word: 'overcome', forms: /^overc[oa]m/, said: 'overcoming the monster' },
            { word: 'wake', forms: /^a?w[ao]k(?:e|ing)/, said: 'awakening' },
        ];
        // Each word's forms take its inflections and derived forms, and no other word that only begins like it.
        const formsOf = (word: string) => frameworkWords.find((w) => w.word === word)!.forms;
        for (const [word, holds, passes] of [
            ['depart', ['departs', 'departed', 'departure'], ['deep']],
            ['call', ['calls', 'called', 'calling'], ['callous', 'recall']],
            ['go', ['go', 'goes', 'going', 'gone', 'went'], ['god', 'good', 'gold', 'goddess']],
            ['guide', ['guide', 'guides', 'guided', 'guiding', 'guidance'], ['guild', 'guise']],
            ['test', ['test', 'tests', 'tested', 'testing'], ['testify', 'testament']],
            ['return', ['returns', 'returned', 'returning'], ['retort']],
            ['recognise', ['recognise', 'recognize', 'recognised', 'recognition'], ['recoil']],
            ['help', ['help', 'helper', 'helps', 'helped'], ['helm', 'hello']],
            ['break', ['break', 'breaks', 'broke', 'broken'], ['bread', 'brook']],
            ['story', ['story', 'stories', 'storyteller'], ['storey', 'store', 'storm']],
            ['overcome', ['overcome', 'overcomes', 'overcoming', 'overcame'], ['overcast', 'overcoat']],
            ['wake', ['wake', 'wakes', 'waking', 'woke', 'woken', 'awake', 'awaken', 'awakening', 'awoke'], ['walk', 'wax', 'awkward']],
        ] as const) {
            expect(holds.filter((w) => !formsOf(word).test(w))).toEqual([]);
            expect(passes.filter((w) => formsOf(word).test(w))).toEqual([]);
        }
        const framework = new Map(
            brief
                .slice(start, end < 0 ? undefined : end)
                .split('\n')
                .filter((line) => line.startsWith('| `'))
                .map((line) => line.split('|').slice(1, -1).map((cell) => cell.trim()))
                .map(([code, , coincides]) => [code, coincides.toLowerCase()] as const),
        );
        const wordsOf = (label: string): string[] => label.toLowerCase().split(/[^a-z']+/).map((w) => w.replace(/'s$/, ''));
        const unlistedIn = (defs: ReadonlyArray<{ code: string; label: string }>): string[] =>
            defs.flatMap((d) =>
                frameworkWords
                    .filter(({ forms }) => wordsOf(d.label).some((w) => forms.test(w)))
                    .filter(({ said }) => !(framework.get(`\`${d.code}\``) ?? '').includes(said))
                    .map(({ word, said }) => `${d.code} ("${d.label}") holds "${word}": its row must say ${said}`),
            );
        expect(unlistedIn([...MOVES, ...TIES])).toEqual([]);
        // A label holding a listed word in another form is found too (a planted label with no row).
        expect(unlistedIn([{ code: 'PLANTED', label: 'returns home and guides the dead' }])).toEqual([
            'PLANTED ("returns home and guides the dead") holds "guide": its row must say guidance',
            'PLANTED ("returns home and guides the dead") holds "return": its row must say return',
        ]);
    });
});

describe('what git says (read from HEAD, never the working tree)', () => {
    const head = realGit(['rev-parse', 'HEAD'], REPO_ROOT).stdout.trim();

    it('a commit in HEAD\'s history with nothing reviewed changed since covers what ships', () => {
        expect(trademarkCommitStanding(REPO_ROOT, head)).toEqual({ standing: 'COVERS' });
    });

    it('a hash that is no commit here is NOT_A_COMMIT', () => {
        expect(trademarkCommitStanding(REPO_ROOT, '0000000deadbeef0000000000000000000000000')).toEqual({ standing: 'NOT_A_COMMIT' });
    });

    it('a commit off HEAD\'s history, an unanswerable ancestry, and a changed reviewed path are each said (a scripted git)', () => {
        const scripted = (answers: Record<string, { code: number; stdout?: string }>): GitRunner => (args) => {
            const a = answers[args[0]];
            return { code: a?.code ?? 0, stdout: a?.stdout ?? '' };
        };
        expect(trademarkCommitStanding(REPO_ROOT, 'abc1234', scripted({ 'merge-base': { code: 1 } }))).toEqual({ standing: 'NOT_IN_HISTORY' });
        expect(trademarkCommitStanding(REPO_ROOT, 'abc1234', scripted({ 'merge-base': { code: 128 } }))).toEqual({ standing: 'UNANSWERED' });
        const seen: string[][] = [];
        const changed: GitRunner = (args, cwd) => {
            seen.push([...args]);
            return scripted({ diff: { code: 0, stdout: 'messages/en.json\0docs/user/readiness.md\0' } })(args, cwd);
        };
        expect(trademarkCommitStanding(REPO_ROOT, 'abc1234', changed)).toEqual({ standing: 'REVIEWED_PATHS_CHANGED', changed: ['messages/en.json', 'docs/user/readiness.md'] });
        const diff = seen.find((a) => a[0] === 'diff')!;
        expect(diff).toEqual(['diff', '--name-only', '-z', '--no-renames', 'abc1234', 'HEAD', '--', ...TRADEMARK_REVIEWED_PATHS]);
        for (const p of ['tests/helpers/banned-framework-terms.ts', 'tests/unit/framework-names.test.ts', 'src/lib/interview/generators/wording.ts', 'messages', 'docs/user', 'site/manifest.json', 'site/astro.config.mjs']) expect(TRADEMARK_REVIEWED_PATHS).toContain(p);
    });

    it('the pattern wording is its own sign-off\'s: the trademark diff leaves it out, the pattern diff asks for it alone (D51)', () => {
        expect(PATTERN_REVIEWED_PATHS).toEqual([
            'messages/patterns/en.json',
            'src/lib/patterns/vocabulary.ts',
            'src/lib/patterns/relations',
            'src/lib/patterns/catalogue/patterns.json',
            'src/lib/patterns/catalogue/works/commedia/WORK.md',
            'src/lib/patterns/catalogue/works/odyssey/WORK.md',
            'src/lib/patterns/catalogue/works/commedia/candidate.json',
            'src/lib/patterns/catalogue/works/commedia/review.json',
            'src/lib/patterns/catalogue/works/odyssey/candidate.json',
            'src/lib/patterns/catalogue/works/odyssey/review.json',
            'src/lib/patterns/wording.ts',
            'src/lib/patterns/label-refusals.ts',
            'docs/user/patterns.md',
            'docs/user/how-to/patterns-*.md',
        ]);
        // Git is asked with literal pathspecs (git.ts): the how-to glob is asked as its directory, the answer narrowed.
        expect(PATTERN_REVIEWED_PATHSPECS).toEqual([...PATTERN_REVIEWED_PATHS.slice(0, -1), 'docs/user/how-to']);
        const answer = ['messages/patterns/en.json', 'docs/user/how-to/patterns-recombine.md', 'docs/user/how-to/run-an-interview.md', 'messages/en.json'].join('\0') + '\0';
        const seen: string[][] = [];
        const scripted: GitRunner = (args) => {
            seen.push([...args]);
            return args[0] === 'diff' ? { code: 0, stdout: answer } : { code: 0, stdout: '' };
        };
        expect(trademarkCommitStanding(REPO_ROOT, 'abc1234', scripted)).toEqual({ standing: 'REVIEWED_PATHS_CHANGED', changed: ['docs/user/how-to/run-an-interview.md', 'messages/en.json'] });
        expect(patternCommitStanding(REPO_ROOT, 'abc1234', scripted)).toEqual({ standing: 'REVIEWED_PATHS_CHANGED', changed: ['messages/patterns/en.json', 'docs/user/how-to/patterns-recombine.md'] });
        expect(seen.filter((a) => a[0] === 'diff')).toEqual([
            ['diff', '--name-only', '-z', '--no-renames', 'abc1234', 'HEAD', '--', ...TRADEMARK_REVIEWED_PATHS],
            ['diff', '--name-only', '-z', '--no-renames', 'abc1234', 'HEAD', '--', ...PATTERN_REVIEWED_PATHSPECS],
        ]);
        // What each entry covers: a file, a directory's files, and one segment of the how-to glob (never an empty one).
        expect(reviewedPathCovers('src/lib/patterns/relations', 'src/lib/patterns/relations/role-kinds.json')).toBe(true);
        expect(reviewedPathCovers('src/lib/patterns/relations', 'src/lib/patterns/relations-loader.ts')).toBe(false);
        expect(reviewedPathCovers('messages/patterns/en.json', 'messages/patterns/en.json.bak')).toBe(false);
        expect(['docs/user/how-to/patterns-x.md', 'docs/user/patterns.md'].every(isPatternReviewedPath)).toBe(true);
        expect(['docs/user/how-to/patterns-.md', 'docs/user/how-to/patterns-x.mdx', 'docs/user/how-to/a/patterns-x.md', 'docs/user/how-to/my-patterns-x.md'].some(isPatternReviewedPath)).toBe(false);
    });

    it('asks real git: a pattern file\'s change moves the pattern standing alone; any other wording\'s, the trademark standing alone', () => {
        const repo = scratchRepo('launch-reviewed-');
        try {
            const files = [
                'messages/en.json',
                'messages/patterns/en.json',
                'docs/user/index.md',
                'docs/user/patterns.md',
                'docs/user/how-to/run-an-interview.md',
                'docs/user/how-to/patterns-recombine.md',
                'src/lib/patterns/vocabulary.ts',
                'src/lib/patterns/relations/role-kinds.json',
                'src/lib/patterns/engine.ts',
            ];
            for (const f of files) repo.write(f, 'reviewed\n');
            const reviewed = repo.commit('the wording counsel reviewed');
            const standings = () => ({ trademark: trademarkCommitStanding(repo.root, reviewed), pattern: patternCommitStanding(repo.root, reviewed) });
            expect(standings()).toEqual({ trademark: { standing: 'COVERS' }, pattern: { standing: 'COVERS' } });

            // Every pattern file, the one under `messages` and the two under `docs/user` among them: the pattern sign-off alone.
            for (const f of ['messages/patterns/en.json', 'docs/user/patterns.md', 'docs/user/how-to/patterns-recombine.md', 'src/lib/patterns/vocabulary.ts', 'src/lib/patterns/relations/role-kinds.json']) repo.write(f, 'changed\n');
            repo.write('docs/user/how-to/patterns-new-topic.md', 'new\n');
            repo.write('src/lib/patterns/engine.ts', 'arithmetic, not wording\n');
            repo.commit('pattern wording changes');
            expect(standings()).toEqual({
                trademark: { standing: 'COVERS' },
                pattern: {
                    standing: 'REVIEWED_PATHS_CHANGED',
                    changed: ['docs/user/how-to/patterns-new-topic.md', 'docs/user/how-to/patterns-recombine.md', 'docs/user/patterns.md', 'messages/patterns/en.json', 'src/lib/patterns/relations/role-kinds.json', 'src/lib/patterns/vocabulary.ts'],
                },
            });

            // Any other file under `messages` or `docs/user`, a how-to not named patterns-<topic>.md included: the launch's alone.
            for (const f of ['messages/en.json', 'docs/user/index.md', 'docs/user/how-to/run-an-interview.md']) repo.write(f, 'changed\n');
            repo.commit('launch wording changes');
            const after = standings();
            expect(after.trademark).toEqual({ standing: 'REVIEWED_PATHS_CHANGED', changed: ['docs/user/how-to/run-an-interview.md', 'docs/user/index.md', 'messages/en.json'] });
            expect(after.pattern.standing).toBe('REVIEWED_PATHS_CHANGED');
            expect(after.pattern.standing === 'REVIEWED_PATHS_CHANGED' && after.pattern.changed.filter((f) => !isPatternReviewedPath(f))).toEqual([]);
        } finally {
            repo.remove();
        }
    });

    it('a game\'s wording is its own sign-off\'s, though several of its paths sit inside the launch\'s own directories (D74)', () => {
        expect(GAME_REVIEWED_PATHS).toEqual([
            'messages/game/en.json',
            'src/lib/bible/templates/game',
            'src/lib/interview/packs/game',
            'src/lib/interview/game-personas.ts',
            'src/lib/game/readiness',
            'src/lib/game/document/headings.ts',
            'src/lib/game/ink/wording.ts',
            'src/lib/game/wording.ts',
            'src/lib/game/asset/licences.json',
            'src/lib/game/asset/credits.ts',
            'src/lib/game/dissection/vocabulary.ts',
            'src/lib/game/dissection/role-kinds.json',
            'src/lib/game/evidence/play-questions.json',
            'docs/user/game.md',
            'docs/user/how-to/game-*.md',
        ]);
        expect(GAME_REVIEWED_PATHSPECS).toEqual([...GAME_REVIEWED_PATHS.slice(0, -1), 'docs/user/how-to']);
        // The two separate lists share no file: neither covers an entry of the other.
        expect(GAME_REVIEWED_PATHS.filter(isPatternReviewedPath)).toEqual([]);
        expect(PATTERN_REVIEWED_PATHS.filter(isGameReviewedPath)).toEqual([]);
        // A story kind's template, a book's pack and the story vocabulary stay the launch's.
        expect(['src/lib/bible/templates/plot.json', 'src/lib/interview/packs/craft/plot/PACK.md', 'messages/en.json', 'docs/user/how-to/run-an-interview.md', 'src/lib/bible/templates/games.json'].filter(isGameReviewedPath)).toEqual([]);
    });

    it('asks real git: a game file\'s change moves the game standing alone; a changed story template, the trademark standing alone', () => {
        const repo = scratchRepo('launch-game-');
        try {
            const game = [
                'docs/user/game.md',
                'docs/user/how-to/game-first-level.md',
                'messages/game/en.json',
                'src/lib/bible/templates/game/quest.json',
                'src/lib/game/document/headings.ts',
                'src/lib/game/ink/wording.ts',
                'src/lib/game/readiness/checklist.ts',
                'src/lib/game/wording.ts',
                'src/lib/interview/packs/game/quest/PACK.md',
            ];
            for (const f of [...game, 'messages/en.json', 'messages/patterns/en.json', 'src/lib/bible/templates/plot.json', 'src/lib/interview/packs/craft/plot/PACK.md', 'src/lib/game/switch.ts']) repo.write(f, 'reviewed\n');
            const reviewed = repo.commit('the wording counsel reviewed');
            const standings = () => ({ trademark: trademarkCommitStanding(repo.root, reviewed), pattern: patternCommitStanding(repo.root, reviewed), game: gameCommitStanding(repo.root, reviewed) });
            const covers = { standing: 'COVERS' };
            expect(standings()).toEqual({ trademark: covers, pattern: covers, game: covers });

            for (const f of game) repo.write(f, 'changed\n');
            repo.write('src/lib/game/switch.ts', 'code, not wording\n');
            repo.commit('game wording changes');
            expect(standings()).toEqual({ trademark: covers, pattern: covers, game: { standing: 'REVIEWED_PATHS_CHANGED', changed: game } });

            repo.write('src/lib/bible/templates/plot.json', 'changed\n');
            repo.commit('a story template changes');
            expect(standings()).toEqual({
                trademark: { standing: 'REVIEWED_PATHS_CHANGED', changed: ['src/lib/bible/templates/plot.json'] },
                pattern: covers,
                game: { standing: 'REVIEWED_PATHS_CHANGED', changed: game },
            });
        } finally {
            repo.remove();
        }
    });

    it('asks real git for names as they are (`-z`): a file name git would quote is still judged by what it names', () => {
        // Without -z, git prints a name holding a non-ASCII byte, a quote, a backslash or a control character C-quoted
        // ("docs/user/how-to/patterns-caf\303\251.md"), which no reviewed-path entry covers: the pattern standing would
        // drop it and read COVERS while the file had changed, and the trademark standing would count it as launch wording.
        const repo = scratchRepo('launch-quoted-');
        try {
            repo.run('config', 'core.quotePath', 'true');
            const pattern = ['docs/user/how-to/patterns-café.md', 'src/lib/patterns/relations/rôle.json', 'src/lib/patterns/relations/with"quote.json', 'src/lib/patterns/relations/two\nlines.json'];
            const launch = ['docs/user/how-to/thé.md', 'messages/x"y.json'];
            for (const f of [...pattern, ...launch]) repo.write(f, 'reviewed\n');
            const reviewed = repo.commit('the wording counsel reviewed');
            const standings = () => ({ trademark: trademarkCommitStanding(repo.root, reviewed), pattern: patternCommitStanding(repo.root, reviewed) });
            expect(standings()).toEqual({ trademark: { standing: 'COVERS' }, pattern: { standing: 'COVERS' } });

            for (const f of pattern) repo.write(f, 'changed\n');
            repo.commit('pattern wording changes');
            expect(standings()).toEqual({ trademark: { standing: 'COVERS' }, pattern: { standing: 'REVIEWED_PATHS_CHANGED', changed: [...pattern].sort() } });

            for (const f of launch) repo.write(f, 'changed\n');
            repo.commit('launch wording changes');
            expect(standings().trademark).toEqual({ standing: 'REVIEWED_PATHS_CHANGED', changed: [...launch].sort() });
        } finally {
            repo.remove();
        }
    });

    it('names the generators\' wording alone, and every generators file that holds a sentence is named (round 2)', () => {
        // Scoring and selection code (index, select, value, ladder-depth) holds no wording, so changing its arithmetic
        // must not mark counsel's sign-off as no longer covering what ships; a file there that gains a sentence must.
        const covered = (file: string) => TRADEMARK_REVIEWED_PATHS.some((p) => file === p || file.startsWith(`${p}/`));
        expect(TRADEMARK_REVIEWED_PATHS).not.toContain('src/lib/interview/generators');
        const files = repoFiles({ under: 'src/lib/interview/generators', extensions: ['.ts'] }).map(repoRelative);
        expect(files).toEqual(expect.arrayContaining(['src/lib/interview/generators/index.ts', 'src/lib/interview/generators/select.ts', 'src/lib/interview/generators/wording.ts']));
        const worded = files.filter(holdsSentence);
        expect(worded).toEqual(['src/lib/interview/generators/wording.ts']);
        expect(worded.filter((f) => !covered(f))).toEqual([]);
    });

    it('every file under src/lib/patterns that holds a sentence is pattern wording counsel reads, or a module no author reads (8.0, D51)', () => {
        // The pattern sign-off covers what PATTERN_REVIEWED_PATHS names, so a wording file outside it (a catalogue helper
        // holding labels, an expository vocabulary of its own) would escape counsel's diff and the framework-name scan alike.
        // Every file git lists there, whatever its extension: the gold excerpts are text files, and a sentence-bearing
        // file of any kind would otherwise go unasked.
        const files = repoFiles({ under: 'src/lib/patterns' }).map(repoRelative);
        expect(files).toEqual(expect.arrayContaining(['src/lib/patterns/vocabulary.ts', 'src/lib/patterns/relations.ts', 'src/lib/patterns/release.ts']));
        expect(files.some((f) => f.endsWith('.txt'))).toBe(true);
        const worded = files.filter(holdsSentence);
        expect(worded).toContain('src/lib/patterns/vocabulary.ts');
        const inClassifiedDirectory = (f: string) => Object.keys(PATTERN_DIRECTORIES_NO_AUTHOR_READS).some((dir) => f.startsWith(dir));
        expect(
            worded
                .filter((f) => !isPatternReviewedPath(f) && !(f in PATTERN_MODULES_NO_AUTHOR_READS) && !inClassifiedDirectory(f))
                .map((f) => `${f} holds a sentence: cover it in PATTERN_REVIEWED_PATHS, or list it in PATTERN_MODULES_NO_AUTHOR_READS (or its directory in PATTERN_DIRECTORIES_NO_AUTHOR_READS) with why no author reads it`),
        ).toEqual([]);
        // No stale entry: each listed module exists, holds a sentence, and is not already wording counsel reads.
        expect(Object.keys(PATTERN_MODULES_NO_AUTHOR_READS).filter((f) => !worded.includes(f) || isPatternReviewedPath(f))).toEqual([]);
        for (const why of Object.values(PATTERN_MODULES_NO_AUTHOR_READS)) expect(why.length).toBeGreaterThan(40);
        // Each classified directory holds files that hold sentences, all of its one extension, none reviewed wording.
        for (const [dir, { extension, why }] of Object.entries(PATTERN_DIRECTORIES_NO_AUTHOR_READS)) {
            const under = files.filter((f) => f.startsWith(dir));
            expect([dir, under.filter((f) => worded.includes(f)).length > 0]).toEqual([dir, true]);
            expect([dir, under.filter((f) => !f.endsWith(extension) || isPatternReviewedPath(f))]).toEqual([dir, []]);
            expect(why.length).toBeGreaterThan(40);
        }
    });

    it('evidence counts only as a regular file committed at HEAD: not a directory, an untracked file or a symlink', () => {
        const committed = repoPathCommittedAt(REPO_ROOT);
        expect(committed('docs/ROADMAP.md')).toBe(true);
        expect(committed('docs')).toBe(false);
        expect(committed('docs/no-such-file.md')).toBe(false);
        const withLink: GitRunner = () => ({ code: 0, stdout: ['100644 blob aaa\tdocs/a.md', '120000 blob bbb\tdocs/link.md', '160000 commit ccc\tvendor/sub'].join('\0') + '\0' });
        const files = committedRegularFiles(REPO_ROOT, withLink);
        expect([...files]).toEqual(['docs/a.md']);
    });

    it('reads a committed file at HEAD, and nothing for a path HEAD does not hold', () => {
        expect(readAtHead(REPO_ROOT, 'docs/launch-reviews/launch-record.json')).toContain('inkquisitor-launch-record/1');
        expect(readAtHead(REPO_ROOT, 'docs/launch-reviews/not-there.json')).toBeNull();
    });

    it('the deployment files are read from HEAD: all present and the compose file reads (7.4)', async () => {
        const facts = await gatherRepoFacts({ repoRoot: REPO_ROOT, gateReports: {}, packVerdicts: async () => [] });
        expect(facts.deployment).toEqual({ missing: [], composeProblem: null });
        // A HEAD that holds none of them names every one, the deploy set itself included, and cannot read the compose file.
        const empty: GitRunner = () => ({ code: 128, stdout: '' });
        const none = deploymentFacts(REPO_ROOT, empty);
        expect(none.missing).toEqual(expect.arrayContaining([...DEPLOYMENT_TOOLING]));
        expect(none.composeProblem).toBe('COMPOSE_UNREADABLE');
    });

    it('the trademark brief and its commit are gathered from HEAD', async () => {
        const facts = await gatherRepoFacts({ repoRoot: REPO_ROOT, gateReports: {}, packVerdicts: async () => [] });
        expect(facts.trademarkReview).toBe(readAtHead(REPO_ROOT, 'docs/launch-reviews/trademark-review.md'));
        expect(facts.trademarkCommit).toBeNull(); // the committed brief names no commit yet
    });

    it('the launch record is read from HEAD as the checklist reads it: absent or not JSON fails every RECORD gate', () => {
        const committed = readLaunchRecordAtHead(REPO_ROOT, TODAY, realGit, TEST_OWNER);
        expect(committed.fileProblems).toEqual([]);
        const at = (text: string | null): GitRunner => (args, cwd) => (args[0] === 'cat-file' && args[1] === 'blob' ? (text === null ? { code: 128, stdout: '' } : { code: 0, stdout: text }) : realGit(args, cwd));
        expect(readLaunchRecordAtHead(REPO_ROOT, TODAY, at(null), TEST_OWNER).fileProblems).toEqual(['the launch record is not committed at HEAD']);
        expect(readLaunchRecordAtHead(REPO_ROOT, TODAY, at('{ not json'), TEST_OWNER).fileProblems).toEqual(['the launch record is not valid JSON']);
        const parsed = readLaunchRecordAtHead(REPO_ROOT, TODAY, at(JSON.stringify(fullRecord())), TEST_OWNER);
        expect(parsed.entries['pen-test'].status).toBe('VALID');
    });
});

describe('the pattern wording counsel reviews apart (PATTERN_REVIEWED_PATHS; D51, D61)', () => {
    const listed = repoFiles().map(repoRelative);
    const patternFiles = listed.filter(isPatternReviewedPath);
    const built = (entry: string) => patternFiles.some((f) => reviewedPathCovers(entry, f));

    it('every entry is built, or listed with the subphase that builds it; 8.0\'s own are built', () => {
        // Built and still listed: take it off the list. Neither built nor listed: build it, or say which subphase will.
        expect(PATTERN_REVIEWED_PATHS.filter((e) => built(e) && e in PATTERN_PATHS_NOT_BUILT).map((e) => `${e} is built (${PATTERN_PATHS_NOT_BUILT[e]}): take it off PATTERN_PATHS_NOT_BUILT`)).toEqual([]);
        expect(PATTERN_REVIEWED_PATHS.filter((e) => !built(e) && !(e in PATTERN_PATHS_NOT_BUILT)).map((e) => `${e} is neither built nor listed with the subphase that builds it`)).toEqual([]);
        expect(Object.keys(PATTERN_PATHS_NOT_BUILT).filter((e) => !PATTERN_REVIEWED_PATHS.includes(e))).toEqual([]);
        // 8.0's own: the vocabulary and at least one reviewed table are read now.
        expect(patternFiles).toContain('src/lib/patterns/vocabulary.ts');
        expect(patternFiles.some((f) => f.startsWith('src/lib/patterns/relations/'))).toBe(true);
    });

    it('no launch-reviewed test names a pattern entry, so none is edited as the pattern wording lands (D51)', () => {
        // The scan reads the pattern wording through isPatternReviewedPath; a launch-reviewed file that spelled an entry
        // out (a list of what is not built yet, say) would be edited by 8.1, 8.2, 8.4 and 8.H, each edit staling counsel's
        // launch sign-off. Such bookkeeping lives here instead.
        const launchTests = TRADEMARK_REVIEWED_PATHS.filter((p) => p.startsWith('tests/'));
        expect(launchTests).toEqual(['tests/helpers/banned-framework-terms.ts', 'tests/unit/framework-names.test.ts']);
        const named = launchTests.flatMap((f) => {
            const text = fs.readFileSync(path.join(REPO_ROOT, f), 'utf8');
            return PATTERN_REVIEWED_PATHS.filter((entry) => text.includes(entry)).map((entry) => `${f} names ${entry}`);
        });
        expect(named).toEqual([]);
    });

    it('the help guide and its how-tos land together, each how-to named patterns-<topic>.md (8.H)', () => {
        // The how-tos are found by their names alone, so the guide built with none found means one was named otherwise.
        expect(PATTERN_REVIEWED_PATHS).toEqual(expect.arrayContaining([PATTERN_GUIDE, PATTERN_HOW_TOS]));
        expect(built(PATTERN_GUIDE) && !built(PATTERN_HOW_TOS) ? [`${PATTERN_GUIDE} is built but no how-to is: name each pattern how-to docs/user/how-to/patterns-<topic>.md`] : []).toEqual([]);
        expect(misnamedPatternPages(listed).map((f) => `${f} reads as a pattern page but PATTERN_REVIEWED_PATHS does not cover it: name a how-to docs/user/how-to/patterns-<topic>.md`)).toEqual([]);
        // The rule bites: a how-to named verb first, a guide of another name or another case is refused; the convention passes.
        expect(misnamedPatternPages(['docs/user/how-to/recombine-patterns.md', 'docs/user/story-patterns.md', 'docs/user/how-to/Patterns-recombine.md', 'docs/user/how-to/patterns-x.mdx'])).toEqual([
            'docs/user/how-to/recombine-patterns.md',
            'docs/user/story-patterns.md',
            'docs/user/how-to/Patterns-recombine.md',
            'docs/user/how-to/patterns-x.mdx',
        ]);
        expect(misnamedPatternPages(['docs/user/patterns.md', 'docs/user/how-to/patterns-recombine.md', 'docs/user/how-to/run-an-interview.md', 'src/lib/patterns/vocabulary.ts'])).toEqual([]);
    });

    it('the product\'s wording never names the engine or its paper\'s author (8.0); the developer docs credit the paper', () => {
        expect(['Powered by Tensor Logic.', 'the tensor-logic engine', 'TensorLogic', 'as Domingos shows', 'an einsum over the facts', 'TENSOR_LOGIC'].map(engineNameIn)).toEqual([
            'tensor logic',
            'tensor-logic',
            'tensorlogic',
            'domingos',
            'einsum',
            'tensor_logic',
        ]);
        expect(['The logic of the story’s tensions.', 'A tensor of logic.', 'Santo Domingo.', 'Einstein summed it up.'].map(engineNameIn)).toEqual([null, null, null, null]);
        // The product's wording is what counsel reads: the launch's reviewed paths (not their tests) and the pattern wording.
        const wording = listed.filter((f) => (!f.startsWith('tests/') && TRADEMARK_REVIEWED_PATHS.some((p) => reviewedPathCovers(p, f))) || isPatternReviewedPath(f));
        expect(wording).toEqual(expect.arrayContaining(['messages/en.json', 'docs/user/index.md', 'src/lib/patterns/vocabulary.ts', 'src/lib/interview/generators/wording.ts']));
        const hits = wording.flatMap((f) => {
            const name = engineNameIn(fs.readFileSync(path.join(REPO_ROOT, f), 'utf8'));
            return name === null ? [] : [`${f}: "${name}"`];
        });
        expect(hits).toEqual([]);
    });
});

describe('the AI-use record\'s two pattern labels (8.1): outside the reviewed paths, and the brief says so', () => {
    const labels = [featureLabel('patterns.dissect'), featureLabel('patterns.abstract')];
    const brief = fs.readFileSync(path.join(REPO_ROOT, 'docs/launch-reviews/pattern-review.md'), 'utf8').replace(/\s+/g, ' ');

    it('are plain words, name no framework and no engine', () => {
        expect(labels).toEqual(['Works read for story patterns', 'Story patterns suggested from a reading']);
        expect(labels.flatMap((l) => frameworkNamesIn(l).map((h) => `${l}: ${h.name}`))).toEqual([]);
        expect(labels.map(engineNameIn)).toEqual([null, null]);
    });

    it('the brief quotes both as they are, and says the pattern sign-off does not bind them', () => {
        expect(PATTERN_REVIEWED_PATHS.some((p) => reviewedPathCovers(p, 'src/lib/ai-use/record.ts'))).toBe(false);
        for (const label of labels) expect(brief).toContain(`"${label}"`);
        expect(brief).toContain('this sign-off does not bind them');
    });
});

describe('the game wording counsel reviews apart (GAME_REVIEWED_PATHS; D74)', () => {
    const listed = repoFiles().map(repoRelative);
    const gameFiles = listed.filter(isGameReviewedPath);
    const built = (entry: string) => gameFiles.some((f) => reviewedPathCovers(entry, f));

    it('every entry is built, or listed with the subphase that builds it; 12.1\'s own is built', () => {
        expect(GAME_REVIEWED_PATHS.filter((e) => built(e) && e in GAME_PATHS_NOT_BUILT).map((e) => `${e} is built (${GAME_PATHS_NOT_BUILT[e]}): take it off GAME_PATHS_NOT_BUILT`)).toEqual([]);
        expect(GAME_REVIEWED_PATHS.filter((e) => !built(e) && !(e in GAME_PATHS_NOT_BUILT)).map((e) => `${e} is neither built nor listed with the subphase that builds it`)).toEqual([]);
        expect(Object.keys(GAME_PATHS_NOT_BUILT).filter((e) => !GAME_REVIEWED_PATHS.includes(e))).toEqual([]);
        expect(gameFiles).toContain('messages/game/en.json');
    });

    it('no launch-reviewed test names a game entry, so none is edited as the game wording lands', () => {
        const named = TRADEMARK_REVIEWED_PATHS.filter((p) => p.startsWith('tests/')).flatMap((f) => {
            const text = fs.readFileSync(path.join(REPO_ROOT, f), 'utf8');
            return GAME_REVIEWED_PATHS.filter((entry) => text.includes(entry)).map((entry) => `${f} names ${entry}`);
        });
        expect(named).toEqual([]);
    });

    it('every file under src/lib/game that holds a sentence is game wording counsel reads, or a module no author reads', () => {
        const worded = repoFiles({ under: 'src/lib/game' }).map(repoRelative).filter((f) => /\.(?:tsx?|json|mdx?)$/.test(f)).filter(holdsSentence);
        expect(worded).toContain('src/lib/game/switch.ts');
        expect(worded.filter((f) => !isGameReviewedPath(f) && !(f in GAME_MODULES_NO_AUTHOR_READS)).map((f) => `${f} holds a sentence: cover it in GAME_REVIEWED_PATHS, or list it in GAME_MODULES_NO_AUTHOR_READS with why no author reads it`)).toEqual([]);
        expect(Object.keys(GAME_MODULES_NO_AUTHOR_READS).filter((f) => !worded.includes(f) || isGameReviewedPath(f))).toEqual([]);
        for (const why of Object.values(GAME_MODULES_NO_AUTHOR_READS)) expect(why.length).toBeGreaterThan(40);
    });

    it('a help page that reads as a game page is named so the list covers it', () => {
        expect(misnamedGamePages(listed)).toEqual([]);
        expect(misnamedGamePages(['docs/user/how-to/make-a-game.md', 'docs/user/games.md', 'docs/user/how-to/game-x.mdx'])).toEqual(['docs/user/how-to/make-a-game.md', 'docs/user/games.md', 'docs/user/how-to/game-x.mdx']);
        expect(misnamedGamePages(['docs/user/game.md', 'docs/user/how-to/game-first-level.md', 'docs/user/how-to/run-an-interview.md'])).toEqual([]);
    });

    it('the brief lists exactly the paths the code reads', () => {
        const brief = fs.readFileSync(path.join(REPO_ROOT, GAME_REVIEW_PATH), 'utf8').replaceAll('<topic>', '*');
        // The glob is written as the directory and the convention, as the pattern brief writes it.
        expect(GAME_REVIEWED_PATHS.filter((e) => !e.includes('*')).filter((e) => !brief.includes(`\`${e}\``))).toEqual([]);
        expect(brief).toMatch(/`docs\/user\/how-to\/` named `game-\*\.md`/);
    });
});

describe('the trademark sign-off\'s pull request', () => {
    it('must be an https URL', () => {
        const http = DONE_TRADEMARK_REVIEW.replace('| none | |', '| Rename a label | http://example.test/pull/9 |');
        expect(judgeTrademarkReview(http, TODAY).problems).toEqual([{ code: 'PULL_REQUEST_INVALID', detail: 'counsel' }]);
        expect(trademarkSignOffCommit(DONE_TRADEMARK_REVIEW)).toBe('0123abc');
        expect(trademarkSignOffCommit(DONE_TRADEMARK_REVIEW.replace('0123abc', 'HEAD~1'))).toBeNull();
    });
});

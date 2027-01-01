/**
 * BOOKS DID NOT CHANGE (12.1, D74). What a book's features send, write and offer was recorded on the commit BEFORE
 * `Book.medium` existed (the commit that adds this file and its fixtures, on code that knows no medium), and is compared
 * here with what the code does now:
 *
 *   - every product prompt's `promptContentHash`, one by one, with the output schema its calls send: a game kind that
 *     reached a book's schema would make a real-model record stale and turn the feature off in production;
 *   - the bundle of a bible that uses every kind, field and relation type, byte for byte, and its PDF's text;
 *   - the packs a whole-book session pins, by name and content hash, each mounting under production's own mode;
 *   - the relation field keys the relations pack covers, and what the board and the relation picker offer.
 *
 * NEVER REWRITE THE FIXTURES TO MAKE THIS PASS. A change to a book that is meant (a template edited, a prompt re-run
 * with its evaluation) is recorded with `BOOK_BASELINE_WRITE=1 npx jest --selectProjects unit <this file>`, and its
 * diff is the statement of what changed for books.
 */
import { createHash } from 'node:crypto';
import * as fs from 'node:fs';
import * as path from 'node:path';
import type { z } from 'zod';
import { promptContentHash } from '@/lib/ai/prompt-hash';
import type { PromptTemplate } from '@/lib/ai/prompt';
import { writeZip } from '@/lib/archive/zip';
import { renderBiblePdf } from '@/lib/bible/bible-pdf';
import { bundleFiles } from '@/lib/bible/bundle-format';
import { BOOK_KINDS } from '@/lib/bible/kinds';
import { relationFieldKeysFor, relationTypesInto } from '@/lib/bible/templates';
import { kindSummaries, relationOptionsFor } from '@/lib/bible/ui-model';
import { CONTINUITY_PROMPT } from '@/lib/continuity/prompt';
import { ContinuityOutputSchema } from '@/lib/continuity/schema';
import { DRAFT_READ_PROMPT } from '@/lib/draft-facts/prompt';
import { DraftReadOutputSchema } from '@/lib/draft-facts/schema';
import { RECONCILE_PROMPT } from '@/lib/enrichment/prompt';
import { ReconcileOutputSchema } from '@/lib/enrichment/schema';
import { BIBLE_FACTS_PROMPT } from '@/lib/facts/prompt';
import { BibleFactsOutputSchema } from '@/lib/facts/schema';
import { GAP_RANK_PROMPT } from '@/lib/gap-hunt/prompt';
import { GapRankOutputSchema } from '@/lib/gap-hunt/schema';
import { COMPACTION_PROMPT, RoundsSummaryOutputSchema } from '@/lib/interview/compaction-prompt';
import { packMounts, packNamesFor } from '@/lib/interview/pack-mount';
import { questionPromptHash } from '@/lib/interview/pack-evaluation';
import { getPacks } from '@/lib/interview/packs';
import { GeneratedQuestionsSchema } from '@/lib/interview/candidates';
import { QUESTION_PROMPT } from '@/lib/interview/prompt';
import { QUESTION_ORDER_PROMPT } from '@/lib/interview/question-order/prompt';
import { QuestionOrderOutputSchema } from '@/lib/interview/question-order/schema';
import { REPHRASE_PROMPT } from '@/lib/interview/rephrase';
import { MATERIAL_PROMPTS } from '@/lib/materials/prompt';
import { MaterialOutputSchema } from '@/lib/materials/schema';
import { FINDINGS_PROMPT, FIT_PROMPT, GATHER_PROMPT } from '@/lib/research/prompt';
import { FindingsOutputSchema, FitOutputSchema } from '@/lib/research/schema';
import { EXTRACT_PROMPT } from '@/lib/sources/prompt';
import { FactsOutputSchema } from '@/lib/sources/schema';
import { STRESS_TEST_PROMPT } from '@/lib/stress-test/prompt';
import { StressTestOutputSchema } from '@/lib/stress-test/schema';
import { everyKindBible, STORY_KINDS_BEFORE_12_1 } from '../../helpers/every-kind-bible';
import { pdfText } from '../../helpers/pdf-text';

const DIR = path.join(process.cwd(), 'tests/fixtures/book-medium');
const BASELINE = path.join(DIR, 'baseline.json');
const BUNDLE = path.join(DIR, 'golden-bundle.zip');
const PDF_TEXT = path.join(DIR, 'golden-bible-pdf.txt');
const WRITE = process.env.BOOK_BASELINE_WRITE === '1';

const PROMPTS: ReadonlyArray<readonly [string, Readonly<PromptTemplate>, z.ZodType | null]> = [
    ['QUESTION_PROMPT', QUESTION_PROMPT, GeneratedQuestionsSchema],
    ['REPHRASE_PROMPT', REPHRASE_PROMPT, GeneratedQuestionsSchema],
    ['RECONCILE_PROMPT', RECONCILE_PROMPT, ReconcileOutputSchema],
    ['GATHER_PROMPT', GATHER_PROMPT, null],
    ['FINDINGS_PROMPT', FINDINGS_PROMPT, FindingsOutputSchema],
    ['FIT_PROMPT', FIT_PROMPT, FitOutputSchema],
    ['EXTRACT_PROMPT', EXTRACT_PROMPT, FactsOutputSchema],
    ['BIBLE_FACTS_PROMPT', BIBLE_FACTS_PROMPT, BibleFactsOutputSchema],
    ['CONTINUITY_PROMPT', CONTINUITY_PROMPT, ContinuityOutputSchema],
    ['STRESS_TEST_PROMPT', STRESS_TEST_PROMPT, StressTestOutputSchema],
    ['GAP_RANK_PROMPT', GAP_RANK_PROMPT, GapRankOutputSchema],
    ['COMPACTION_PROMPT', COMPACTION_PROMPT, RoundsSummaryOutputSchema],
    ['QUESTION_ORDER_PROMPT', QUESTION_ORDER_PROMPT, QuestionOrderOutputSchema],
    ['DRAFT_READ_PROMPT', DRAFT_READ_PROMPT, DraftReadOutputSchema],
    ...Object.entries(MATERIAL_PROMPTS).map(([kind, template]) => [`MATERIAL_${kind}_PROMPT`, template, MaterialOutputSchema] as const),
];

const sha = (value: unknown) => createHash('sha256').update(typeof value === 'string' ? value : JSON.stringify(value)).digest('hex');

interface Baseline {
    prompts: Record<string, string>;
    /** The question prompt with its rounds' guidance, as every pack record pins it. */
    questionPromptHash: string;
    kinds: string[];
    relationFieldKeys: { keys: string[]; required: string[] };
    /** What the board and the relation picker offer, and the relations that may end at each kind. */
    kindSummaries: string;
    relationOptions: Record<string, string>;
    relationsInto: Record<string, string>;
    /** Every pack a whole-book session with the relations generator pins, by name, with its content hash. */
    wholeBookPins: Record<string, string>;
}

function now(): Baseline {
    const files = getPacks().files;
    return {
        prompts: Object.fromEntries(PROMPTS.map(([name, template, schema]) => [name, promptContentHash(template, schema)])),
        questionPromptHash: questionPromptHash(),
        kinds: [...BOOK_KINDS],
        relationFieldKeys: relationFieldKeysFor('BOOK'),
        kindSummaries: sha(kindSummaries('BOOK')),
        relationOptions: Object.fromEntries(STORY_KINDS_BEFORE_12_1.map((k) => [k, sha(relationOptionsFor(k, 'BOOK'))])),
        relationsInto: Object.fromEntries(STORY_KINDS_BEFORE_12_1.map((k) => [k, sha(relationTypesInto(k))])),
        wholeBookPins: Object.fromEntries(packNamesFor([...BOOK_KINDS], [], { relations: true }).map((name) => [name, files[name].contentHash])),
    };
}

const bundleBytes = () => Buffer.from(writeZip(bundleFiles(everyKindBible())));
const biblePdfText = async () => pdfText(await renderBiblePdf(everyKindBible(), { workspaceName: 'Orrin', byline: 'A. Keeper', generatedAt: '2026-12-28T00:00:00.000Z' }));

const baseline = () => JSON.parse(fs.readFileSync(BASELINE, 'utf8')) as Baseline;

if (WRITE) {
    it('writes the baseline', async () => {
        fs.mkdirSync(DIR, { recursive: true });
        fs.writeFileSync(BASELINE, `${JSON.stringify(now(), null, 2)}\n`);
        fs.writeFileSync(BUNDLE, bundleBytes());
        fs.writeFileSync(PDF_TEXT, `${await biblePdfText()}\n`);
    });
} else {
    describe('a book is what it was before a project had a medium', () => {
        it.each(PROMPTS.map(([name]) => name))('%s and its output schema hash as before', (name) => {
            expect(now().prompts[name]).toBe(baseline().prompts[name]);
        });

        it('names every prompt the baseline holds, and no other', () => {
            expect(PROMPTS.map(([name]) => name).sort()).toEqual(Object.keys(baseline().prompts).sort());
        });

        it('the kinds, the relation field keys, the board, the relation picker and the question prompt’s guidance are as before', () => {
            const { prompts: _was, wholeBookPins: _pins, ...before } = baseline();
            const { prompts: _is, wholeBookPins: _now, ...after } = now();
            void [_was, _pins, _is, _now];
            expect(after).toEqual(before);
        });

        it('a whole-book session pins the same packs, by name and hash, and each mounts in production’s mode', async () => {
            expect(now().wholeBookPins).toEqual(baseline().wholeBookPins);
            const mounts = await packMounts(getPacks(), 'model', Object.keys(baseline().wholeBookPins));
            expect([...mounts].filter(([, v]) => !v.ok)).toEqual([]);
            expect(mounts.size).toBe(Object.keys(baseline().wholeBookPins).length);
        });

        it('every committed pack record of a book mounts in production’s mode; a game’s structural ones do not (12.5a)', async () => {
            const registry = getPacks();
            const mounts = await packMounts(registry, 'model');
            const ofGame = (name: string) => registry.files[name].dir.startsWith(`game${path.sep}`);
            const book = [...mounts].filter(([name]) => !ofGame(name));
            expect(book.length).toBeGreaterThanOrEqual(27);
            expect(book.filter(([, v]) => !v.ok)).toEqual([]);
            // Until the owner's round lands a model's record, production answers PACKS_NOT_MOUNTABLE for each of them.
            const game = [...mounts].filter(([name]) => ofGame(name));
            expect(game).toHaveLength(16);
            expect(game.filter(([, v]) => v.ok || v.reason !== 'STRUCTURAL_RECORD_REFUSED')).toEqual([]);
        });

        it('the golden bundle is byte-identical', () => {
            expect(bundleBytes().equals(fs.readFileSync(BUNDLE))).toBe(true);
        });

        it('the golden bible’s PDF says the same words in the same order', async () => {
            expect(`${await biblePdfText()}\n`).toBe(fs.readFileSync(PDF_TEXT, 'utf8'));
        });
    });
}

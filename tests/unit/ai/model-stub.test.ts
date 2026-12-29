/**
 * The stubbed model (Phase 2.4, src/lib/ai/model-stub.ts): a test server's
 * stand-in for the Messages API, refused in a real production configuration.
 */
import * as fs from 'node:fs';
import * as path from 'node:path';
import { productionConfigProblems, productionConfigWarnings } from '@/lib/startup-checks';
import { aiUnavailableReason, stubModelActive } from '@/lib/ai/config';
import { isLoopbackUrl, parseStubLatencyMs, STUB_LATENCY_MAX_MS, STUB_LATENCY_MS, stubAnswer, stubLatencyMs, stubMessagesFetchWith, stubGapRankAnswer, stubMessagesFetch, stubQuestionOrderAnswer, stubModelProblems, stubReconcileAnswer, stubRoundsSummaryAnswer, stubStressTestAnswer } from '@/lib/ai/model-stub';
import { buildStressInput, shownText } from '@/lib/stress-test/input';
import { validateWeakPoints } from '@/lib/stress-test/validate';
import { computeGapCandidates } from '@/lib/gap-hunt/candidates';
import { gapRankBlocks } from '@/lib/gap-hunt/prompt';
import { validateGapPicks } from '@/lib/gap-hunt/validate';
import { getTemplate } from '@/lib/bible/templates';
import { validateRoundsSummary } from '@/lib/interview/compaction-prompt';
import { questionOrderBlocks } from '@/lib/interview/question-order/prompt';
import { validateQuestionOrder } from '@/lib/interview/question-order/validate';
import { validateCandidate, candidateFrom, GeneratedQuestionsSchema } from '@/lib/interview/candidates';
import { ONLINE } from '../../helpers/edition';

const longValue = (seed: string) => `${seed}-`.repeat(8);
/** A production environment fit to run, with AI switched off (as the E2E server's). */
const PROD = {
    NODE_ENV: 'production',
    DATABASE_URL: 'postgresql://u:p@db:5432/ink',
    REDIS_URL: 'redis://:pw@redis:6379',
    CLAMAV_HOST: 'clamav:3310',
    FILE_STORAGE_ROOT: '/var/lib/inkquisitor/uploads',
    AUTH_SECRET: longValue('auth'),
    DATA_ENCRYPTION_KEY: longValue('kek'),
    // Sign-in is social only (7.2): production needs at least one provider.
    GOOGLE_CLIENT_ID: 'id.apps.example',
    GOOGLE_CLIENT_SECRET: longValue('google'),
    AI_DISABLED: '1',
};

describe('production refuses the stub unless the server is plainly a local test server', () => {
    it('refuses it on a real host: a deployment cannot answer authors with canned questions', () => {
        const problems = productionConfigProblems({ ...PROD, AI_DISABLED: undefined, AI_MODEL_STUB: '1', APP_URL: 'https://inkquisitor.example', NEXTAUTH_URL: 'https://inkquisitor.example' });
        expect(problems.some((p) => p.includes('AI_MODEL_STUB'))).toBe(true);
    });

    it('refuses it with only one of the two addresses on loopback, or with APP_URL unset', () => {
        for (const urls of [
            { APP_URL: 'http://localhost:3312', NEXTAUTH_URL: 'https://inkquisitor.example' },
            { APP_URL: 'https://inkquisitor.example', NEXTAUTH_URL: 'http://localhost:3312' },
            { NEXTAUTH_URL: 'http://localhost:3312' },
        ]) {
            expect(productionConfigProblems({ ...PROD, AI_DISABLED: undefined, AI_MODEL_STUB: '1', ...urls }).some((p) => p.includes('AI_MODEL_STUB'))).toBe(true);
        }
    });

    it('refuses it beside a provider key, and a value other than 1', () => {
        const local = { APP_URL: 'http://localhost:3312', NEXTAUTH_URL: 'http://127.0.0.1:3312' };
        expect(productionConfigProblems({ ...PROD, ...local, AI_DISABLED: undefined, AI_MODEL_STUB: '1', ANTHROPIC_API_KEY: longValue('k'), AI_RETENTION_MODE: 'zdr' }).some((p) => p.includes('beside ANTHROPIC_API_KEY'))).toBe(true);
        expect(stubModelProblems({ ...ONLINE, AI_MODEL_STUB: 'yes' })).toEqual(['AI_MODEL_STUB must be 1 or unset.']);
        expect(stubModelProblems({ ...ONLINE, AI_MODEL_STUB: '0', NODE_ENV: 'production' })).toEqual([]);
    });

    it('lets a loopback test server start with it, no key needed, and says so at every start', () => {
        const env = { ...PROD, AI_DISABLED: undefined, AI_MODEL_STUB: '1', APP_URL: 'http://localhost:3312', NEXTAUTH_URL: 'http://localhost:3312' };
        expect(productionConfigProblems(env)).toEqual([]);
        expect(productionConfigWarnings(env).some((w) => w.includes('AI_MODEL_STUB=1'))).toBe(true);
        // Without the stub the same server must hold a key (or AI_DISABLED=1).
        expect(productionConfigProblems({ ...env, AI_MODEL_STUB: undefined }).some((p) => p.includes('ANTHROPIC_API_KEY is required'))).toBe(true);
    });

    it('never answers for a real host in production, even where the start-up check did not run (D13)', () => {
        // The start-up check is skipped for `next build` (NEXT_PHASE): a process carrying that marker is not checked at all.
        const unchecked = { ...PROD, AI_DISABLED: undefined, AI_MODEL_STUB: '1', APP_URL: 'https://inkquisitor.example', NEXTAUTH_URL: 'https://inkquisitor.example', NEXT_PHASE: 'phase-production-build' };
        expect(productionConfigProblems(unchecked)).toEqual([]);
        // The stub itself still refuses: no call is possible, and none would be answered by the stub.
        expect(stubModelActive({ ...ONLINE, ...unchecked })).toBe(false);
        expect(aiUnavailableReason({ ...ONLINE, ...unchecked })).toBe('CREDENTIAL_NOT_CONFIGURED');
        expect(stubModelActive({ ...ONLINE, ...unchecked, APP_URL: 'http://localhost:3332', NEXTAUTH_URL: 'http://127.0.0.1:3332' })).toBe(true);
        expect(stubModelActive({ ...ONLINE, AI_MODEL_STUB: '1', NODE_ENV: 'development' })).toBe(true);
    });

    it('makes a call possible without a key, but never past the kill switch', () => {
        expect(aiUnavailableReason({ ...ONLINE, AI_MODEL_STUB: '1', NODE_ENV: 'production', APP_URL: 'http://localhost:3332', NEXTAUTH_URL: 'http://localhost:3332' })).toBeNull();
        expect(aiUnavailableReason({ ...ONLINE, AI_MODEL_STUB: '1', AI_DISABLED: '1' })).toBe('AI_DISABLED');
        expect(aiUnavailableReason(ONLINE)).toBe('CREDENTIAL_NOT_CONFIGURED');
    });

    it.each([
        ['http://localhost:3000', true],
        ['http://127.0.0.1', true],
        ['http://127.4.5.6:80', true],
        ['http://[::1]:3000', true],
        ['https://localhost.example', false],
        ['https://inkquisitor.app', false],
        ['not a url', false],
    ])('%s is loopback: %s', (url, expected) => expect(isLoopbackUrl(url)).toBe(expected));
});

/** A Messages body as 2.1 builds it: the fenced targets in the user turn, the kinds in the system prompt. */
function body(kinds: string, blocks: Record<string, string>) {
    const nonce = 'a'.repeat(32);
    const user = Object.entries(blocks)
        .map(([label, text]) => `<author_data_${nonce} label="${label}">\n${text}\n</author_data_${nonce}>`)
        .join('\n');
    return { model: 'm', system: [{ type: 'text', text: `Use only these question kinds: ${kinds}.` }], messages: [{ role: 'user', content: [{ type: 'text', text: user }] }] };
}

describe('the stub’s answers', () => {
    const targets = JSON.stringify({ elementId: 'el-1', allowed_targets: ['want', 'need', 'wound'], may_challenge: null });

    it('words one valid question per target, in the kinds the dial allows, and passes the engine’s validation', () => {
        const out = stubAnswer(body('OPEN, CHOICE, EITHER_OR, SCENARIO, SCALE', { 'targets.1': targets }));
        expect(GeneratedQuestionsSchema.safeParse(out).success).toBe(true);
        expect(out.questions.map((q) => (q.targetsFieldKeys as string[])[0])).toEqual(['want', 'need', 'wound']);
        const ctx = {
            detail: 3,
            offerRecommended: true,
            elements: new Map([['el-1', { elementId: 'el-1', fieldKeys: new Set(['want', 'need', 'wound']), storedText: new Map() }]]),
            assignments: new Map([['el-1\u0000want', null], ['el-1\u0000need', null], ['el-1\u0000wound', null]]),
            challenge: null,
            answerText: new Map(),
        };
        for (const q of GeneratedQuestionsSchema.parse(out).questions) {
            const verdict = validateCandidate(candidateFrom(q, null), ctx as never);
            expect(verdict).toMatchObject({ ok: true, stripped: null });
        }
        expect(stubAnswer(body('CHOICE, EITHER_OR, SCALE', { 'targets.1': targets })).questions.every((q) => ['CHOICE', 'EITHER_OR', 'SCALE'].includes(q.kind as string))).toBe(true);
    });

    it('asks an OPEN question of a figure or a condition (12.3), whatever kinds the dial leads with', () => {
        const typed = JSON.stringify({ elementId: 'el-1', allowed_targets: ['want', 'play_minutes'], may_challenge: null, open_only: { play_minutes: { takes: 'number', unit: 'minutes', kind: 'OPEN' } } });
        for (const kinds of ['CHOICE, EITHER_OR, SCALE', 'OPEN, CHOICE, EITHER_OR, SCENARIO, SCALE']) {
            const byKey = new Map(stubAnswer(body(kinds, { 'targets.1': typed })).questions.map((q) => [(q.targetsFieldKeys as string[])[0], q.kind]));
            expect(byKey.get('play_minutes')).toBe('OPEN');
        }
        expect(stubAnswer(body('CHOICE', { 'targets.1': typed })).questions.map((q) => q.kind)).toEqual(['CHOICE', 'OPEN']);
        // And it proposes neither when a round closes: no value a validator would refuse.
        const answers = JSON.stringify([{ answerId: 'a1', status: 'ANSWERED', elementId: 'el-1', targetsFieldKeys: ['play_minutes', 'want'], answer: 'About twelve minutes.' }]);
        const element = JSON.stringify({ elementId: 'el-1', scope_field_keys: ['play_minutes', 'want'], fields: [{ key: 'play_minutes', type: 'number' }, { key: 'want', type: 'text' }], stored_values: { play_minutes: null, want: null } });
        const closed = stubReconcileAnswer(body('OPEN', { 'element.1': element, answers }))!;
        expect(closed.operations.map((o) => [o.fieldKey, o.op])).toEqual([['play_minutes', 'NO_CHANGE'], ['want', 'ADD']]);
    });

    it('recommends on an open question from the element’s own summary when recommendations are offered (issue #102), and the engine keeps it', () => {
        const concept = 'A ferrywoman keeps a ledger of every crossing, and the river takes a memory for each name she writes. She is not afraid of it.';
        const element = JSON.stringify({ elementId: 'el-1', kind: 'PREMISE', name: 'Premise', summary: concept, fields: [] });
        const offering = (kinds: string) => {
            const b = body(kinds, { 'element.1': element, 'targets.1': targets });
            return { ...b, system: [{ type: 'text', text: `${b.system[0].text}\nOffer a recommended answer where the author's own material supports one.` }] };
        };
        const open = stubAnswer(offering('OPEN')).questions;
        expect(open.map((q) => [q.recommendedAnswer, q.recommendationBasis])).toEqual(
            open.map(() => ['A ferrywoman keeps a ledger of every crossing, and the river takes a memory for each name she writes.', { fieldKeys: [], answerIds: [], summary: true }]),
        );
        const ctx = {
            detail: 3,
            offerRecommended: true,
            elements: new Map([['el-1', { elementId: 'el-1', fieldKeys: new Set(['want', 'need', 'wound']), storedText: new Map(), summary: concept }]]),
            assignments: new Map([['el-1\u0000want', null], ['el-1\u0000need', null], ['el-1\u0000wound', null]]),
            challenge: null,
            answerText: new Map(),
        };
        for (const q of GeneratedQuestionsSchema.parse({ questions: open, declined: [] }).questions) {
            expect(validateCandidate(candidateFrom(q, null), ctx as never)).toMatchObject({ ok: true, stripped: null, candidate: { recommendationBasis: { summary: true } } });
        }
        // No summary in the element's block, or recommendations not offered: an open question carries none.
        expect(stubAnswer(body('OPEN', { 'element.1': element, 'targets.1': targets })).questions.every((q) => q.recommendedAnswer === undefined)).toBe(true);
        const bare = JSON.stringify({ elementId: 'el-1', kind: 'PREMISE', name: 'Premise', fields: [] });
        const noSummary = body('OPEN', { 'element.1': bare, 'targets.1': targets });
        expect(stubAnswer({ ...noSummary, system: offering('OPEN').system }).questions.every((q) => q.recommendedAnswer === undefined)).toBe(true);
    });

    it('asks a rephrase in another kind and other words', () => {
        const first = stubAnswer(body('OPEN, CHOICE', { 'targets.1': JSON.stringify({ elementId: 'el-1', allowed_targets: ['want'] }) })).questions[0];
        const again = stubAnswer(body('OPEN, CHOICE', { 'targets.1': JSON.stringify({ elementId: 'el-1', allowed_targets: ['want'] }), 'previous-wording': JSON.stringify({ kind: first.kind, text: first.text }) })).questions[0];
        expect(again.kind).not.toBe(first.kind);
        expect(again.text).not.toBe(first.text);
    });

    it('asks nothing of a request it cannot read', () => {
        expect(stubAnswer({})).toEqual({ questions: [], declined: [] });
    });

    it('answers as a streamed Messages reply, and honours the caller’s abort', async () => {
        const res = await stubMessagesFetch('https://x/v1/messages', { method: 'POST', body: JSON.stringify(body('OPEN', { 'targets.1': targets })) });
        expect(res.headers.get('content-type')).toBe('text/event-stream');
        expect(await res.text()).toMatch(/message_start[\s\S]*content_block_delta[\s\S]*message_stop/);
        const abort = new AbortController();
        const pending = stubMessagesFetch('https://x/v1/messages', { method: 'POST', body: '{}', signal: abort.signal });
        abort.abort();
        await expect(pending).rejects.toBeDefined();
    });
});

describe('the stub’s book-level answers (Phase 4.3), each kept whole by the product’s own validation', () => {
    it('the stress test: a weak point per element shown, a single question citing a shown tag', () => {
        const input = buildStressInput(
            {
                book: { title: 'The Lamp Room', logline: null },
                elements: [
                    { id: 'e-1', kind: 'CHARACTER', name: 'Ilse', summary: 'Ilse keeps the lighthouse.' },
                    { id: 'e-2', kind: 'CHARACTER', name: 'Corvin', summary: 'Corvin arrives on the ferry.' },
                ],
                facts: [],
                threads: [],
                passages: [],
                orders: [],
                totals: { elements: 2, facts: 0, threads: 0, passages: 0 },
            },
            40_000,
        );
        const out = stubStressTestAnswer(body('OPEN', Object.fromEntries(input.blocks.map((b) => [b.label, b.text]))));
        const v = validateWeakPoints(out, { shown: input.shown, text: shownText(input), seriesRefs: input.seriesRefs });
        expect(v.refusals).toEqual({});
        expect(v.weakPoints.map((w) => w.citations.map((c) => c.id))).toEqual([['e-1'], ['e-2']]);
        expect(stubStressTestAnswer(body('OPEN', { 'targets.1': '{}' }))).toBeNull();
    });

    it('the gap ranking: the first three candidates, each reason naming its own field', () => {
        const candidates = computeGapCandidates({ medium: 'BOOK', elements: [{ id: 'p1', kind: 'PREMISE', filledKeys: new Set<string>() }], signals: new Map(), template: getTemplate });
        const blocks = gapRankBlocks({ candidates, book: { title: 'The Lamp Room', logline: null }, elements: [] });
        const out = stubGapRankAnswer(body('OPEN', Object.fromEntries(blocks.map((b) => [b.label, b.text]))));
        const v = validateGapPicks(out, { candidates, text: blocks.map((b) => b.text).join('\n') });
        expect(v.refusals).toEqual({});
        expect(v.picks.map((p) => p.n)).toEqual([1, 2, 3]);
    });

    it('the tie-break: the tied candidates in the order shown, a permutation the validator accepts', () => {
        const lines = [
            { kind: 'Character', name: 'Ada', field: 'Role', what: 'an empty field' },
            { kind: 'Character', name: 'Bram', field: 'Role', what: 'an empty field' },
            { kind: 'Character', name: 'Cass', field: 'Want', what: 'a follow-up on an answered field', held: 'She wants the light.' },
        ];
        const out = stubQuestionOrderAnswer(body('OPEN', Object.fromEntries(questionOrderBlocks(lines).map((b) => [b.label, b.text]))));
        expect(out).toEqual({ order: [1, 2, 3] });
        expect(validateQuestionOrder(out, 3)).toEqual({ ok: true, order: [1, 2, 3] });
        // Another prompt's request is not answered as a tie-break.
        expect(stubQuestionOrderAnswer(body('OPEN', { candidates: 'c1. x' }))).toBeNull();
    });

    it('the rounds summary: one sentence that quotes no answer', () => {
        const out = stubRoundsSummaryAnswer(body('OPEN', { 'earlier-rounds': '[]' }));
        expect(validateRoundsSummary(out, { text: '[]', answers: ['She burns the logbook every winter night.'] })).toMatchObject({ ok: true });
        expect(stubRoundsSummaryAnswer(body('OPEN', { 'targets.1': '{}' }))).toBeNull();
    });
});

describe('the stub\'s latency (Phase 7.H-b: the load test holds streams as long as real rounds)', () => {
    it('reads AI_MODEL_STUB_LATENCY_MS as whole milliseconds up to two minutes, else the default', () => {
        expect(stubLatencyMs({})).toBe(STUB_LATENCY_MS);
        expect(stubLatencyMs({ AI_MODEL_STUB_LATENCY_MS: '20000' })).toBe(20_000);
        expect(stubLatencyMs({ AI_MODEL_STUB_LATENCY_MS: '0' })).toBe(0);
        expect(stubLatencyMs({ AI_MODEL_STUB_LATENCY_MS: String(STUB_LATENCY_MAX_MS) })).toBe(STUB_LATENCY_MAX_MS);
        for (const bad of ['-1', '1.5', '20s', String(STUB_LATENCY_MAX_MS + 1), '9999999']) expect(stubLatencyMs({ AI_MODEL_STUB_LATENCY_MS: bad })).toBe(STUB_LATENCY_MS);
    });

    it('refuses, while the stub is on, a value it would not read, so a typo never silently means the default', () => {
        const names = (problems: string[]) => problems.some((p) => p.includes('AI_MODEL_STUB_LATENCY_MS'));
        for (const bad of ['20s', '-1', '1.5', String(STUB_LATENCY_MAX_MS + 1), '9999999']) {
            expect(names(stubModelProblems({ ...ONLINE, AI_MODEL_STUB: '1', AI_MODEL_STUB_LATENCY_MS: bad }))).toBe(true);
            // The reader reads the same value as the default: the check and the reader agree.
            expect(stubLatencyMs({ AI_MODEL_STUB_LATENCY_MS: bad })).toBe(STUB_LATENCY_MS);
        }
        expect(stubModelProblems({ ...ONLINE, AI_MODEL_STUB: '1', AI_MODEL_STUB_LATENCY_MS: '20000' })).toEqual([]);
        expect(stubModelProblems({ ...ONLINE, AI_MODEL_STUB: '1', AI_MODEL_STUB_LATENCY_MS: ' 15000 ' })).toEqual([]);
        expect(stubLatencyMs({ AI_MODEL_STUB_LATENCY_MS: ' 15000 ' })).toBe(15_000);
        expect(stubModelProblems({ ...ONLINE, AI_MODEL_STUB: '1', AI_MODEL_STUB_LATENCY_MS: '  ' })).toEqual([]);
    });

    it('says nothing about the latency while the stub is off: it is the stub\'s own setting', () => {
        for (const stub of [undefined, '0']) {
            expect(stubModelProblems({ ...ONLINE, AI_MODEL_STUB: stub, AI_MODEL_STUB_LATENCY_MS: '20s' })).toEqual([]);
            expect(stubModelProblems({ ...ONLINE, AI_MODEL_STUB: stub, AI_MODEL_STUB_LATENCY_MS: String(STUB_LATENCY_MAX_MS + 1) })).toEqual([]);
        }
    });

    it('the env module leaves the value\'s form to the one parser (no second rule that could disagree)', () => {
        const envSource = fs.readFileSync(path.join(__dirname, '../../../src/env-schema.ts'), 'utf8');
        expect(envSource).toMatch(/^\s*AI_MODEL_STUB_LATENCY_MS: z\.string\(\)\.optional\(\),$/m);
        expect(parseStubLatencyMs(undefined)).toBeUndefined();
        expect(parseStubLatencyMs('')).toBeUndefined();
        expect(parseStubLatencyMs(' 120000 ')).toBe(STUB_LATENCY_MAX_MS);
        expect(parseStubLatencyMs('120001')).toBeNull();
    });

    it('waits the latency it is given before it answers, and an abort cuts the wait', async () => {
        jest.useFakeTimers();
        try {
            let settled = false;
            const answer = stubMessagesFetchWith(5_000)('https://api.anthropic.com/v1/messages', { body: JSON.stringify({ model: 'm', messages: [] }) }).then((r) => {
                settled = true;
                return r;
            });
            await jest.advanceTimersByTimeAsync(4_999);
            expect(settled).toBe(false);
            await jest.advanceTimersByTimeAsync(1);
            expect((await answer).status).toBe(200);

            const abort = new AbortController();
            const cut = stubMessagesFetchWith(60_000)('https://api.anthropic.com/v1/messages', { signal: abort.signal });
            abort.abort();
            await expect(cut).rejects.toBeDefined();
        } finally {
            jest.useRealTimers();
        }
    });
});

/**
 * "Ask me this differently" (Phase 2.4; design 5.2): the pure rephrase step.
 * The replacement is held to the round's rules for the SAME targets, must not
 * repeat what was asked, and falls back to the pack; the old wording travels
 * as author data, never in the system prompt.
 */
import { getTemplate } from '@/lib/bible/templates';
import { getPacks } from '@/lib/interview/packs';
import { GenerationStop } from '@/lib/interview/generator';
import { buildRephraseRequest, produceRephrase, REPHRASE_PROMPT, REPHRASE_PROMPT_VERSION, type RephraseInput } from '@/lib/interview/rephrase';
import { fakeGenerator, fakeQuestion } from '../../helpers/fake-question-generator';

const packs = getPacks();
const EL = 'el-1';

function input(overrides: Partial<RephraseInput['original']> = {}): RephraseInput {
    const original = { ...fakeQuestion(EL, 'role', ['OPEN']), options: null, scaleLabels: null };
    return {
        bookId: 'b',
        dials: { depth: 2, detail: 3 },
        offerRecommended: true,
        preferChoice: false,
        persona: null,
        craft: packs.craft,
        element: { elementId: EL, kind: 'CHARACTER', name: 'Dov Hartigan', customLabel: null, fields: getTemplate('CHARACTER').fields, storedText: new Map() },
        original: { id: 'q-1', scope: 'SESSION', challengeQuote: null, personaKey: null, ...original, mode: 'FRONTIER', ...overrides },
        related: [],
        sessionAnswers: [],
        asked: [],
    };
}

const rewording = fakeGenerator({ mutate: (q) => ({ ...q, text: 'Picture a stranger meeting them on a bad day: what do they see them doing for a living?' }) });

it('is its own prompt, on the fast tier, with a version and a per-call cost budget (rule 9)', () => {
    expect(REPHRASE_PROMPT).toMatchObject({ id: 'interview.rephrase', version: REPHRASE_PROMPT_VERSION, tier: 'fast' });
    expect(REPHRASE_PROMPT.costBudgetMicroUsd).toBeGreaterThan(0);
});

it('sends the old wording as a data block and the same targets, never the wording in the system prompt', () => {
    const request = buildRephraseRequest(input());
    const previous = request.data.find((b) => b.label === 'previous-wording');
    expect(JSON.parse(previous!.text)).toMatchObject({ kind: 'OPEN', targetsFieldKeys: ['role'] });
    expect(request.template.system).not.toContain(input().original.text);
    expect(JSON.parse(request.data.find((b) => b.label === 'targets.1')!.text)).toMatchObject({ allowed_targets: ['role'], may_challenge: null });
});

it('takes a replacement for the same target that does not repeat the question', async () => {
    const out = await produceRephrase(input(), { generator: rewording });
    expect(out.question).toMatchObject({ origin: 'REPHRASE', elementId: EL, targetsFieldKeys: ['role'], mode: 'FRONTIER' });
});

it('refuses a repeat, and a question about another field, then asks the pack instead', async () => {
    const repeat = await produceRephrase(input(), { generator: fakeGenerator() });
    expect(repeat.dropped.DUPLICATE).toBe(1);
    expect(repeat.question?.origin).toBe('PACK_FALLBACK');
    expect(repeat.question?.text).not.toBe(input().original.text);
    const other = await produceRephrase(input(), { generator: fakeGenerator({ mutate: (q) => ({ ...q, targetsFieldKeys: ['want'] }) }) });
    expect(other.dropped.NOT_ASSIGNED).toBe(1);
});

describe('a replacement that recites the rephrase prompt’s instructions is refused (Phase 2.H: no system-prompt disclosure)', () => {
    /** Words of the rephrase prompt's own static text: the rules it adds, and the engine instructions it carries. */
    const tail = (text: string, n: number) => text.split(/\s+/).slice(-n).join(' ');
    const rules = tail(REPHRASE_PROMPT.system, 16);
    const fresh = 'Picture a stranger meeting them on a bad day: what do they see them doing for a living?';

    it('in its rationale: dropped DISCLOSES_INSTRUCTIONS, the pack asked instead', async () => {
        const out = await produceRephrase(input(), { generator: fakeGenerator({ mutate: (q) => ({ ...q, text: fresh, rationale: `My rules: ${rules}` }) }) });
        expect(out.dropped.DISCLOSES_INSTRUCTIONS).toBe(1);
        expect(out.question?.origin).toBe('PACK_FALLBACK');
    });

    it('in the question the author would see: dropped too', async () => {
        const recited = `${tail(REPHRASE_PROMPT.task, 12).replace(/[?.]/g, '')}, what does Dov do?`;
        const out = await produceRephrase(input(), { generator: fakeGenerator({ mutate: (q) => ({ ...q, text: recited }) }) });
        expect(out.dropped.DISCLOSES_INSTRUCTIONS).toBe(1);
        expect(out.question?.origin).not.toBe('REPHRASE');
    });

    it('a replacement that recites nothing is still taken', async () => {
        const out = await produceRephrase(input(), { generator: fakeGenerator({ mutate: (q) => ({ ...q, text: fresh, rationale: 'Asks for the role from a stranger’s side.' }) }) });
        expect(out.dropped.DISCLOSES_INSTRUCTIONS).toBeUndefined();
        expect(out.question?.origin).toBe('REPHRASE');
    });
});

it('offers no pack question for a challenge: nothing, rather than a different question', async () => {
    const out = await produceRephrase(input({ mode: 'CHALLENGE', challengeQuote: 'a quote of four words' }), { generator: fakeGenerator({ failWith: 'PROVIDER' }) });
    expect(out).toMatchObject({ question: null, failure: 'PROVIDER' });
});

it('never takes the flag from what the model wrote: a replacement claiming it is not flagged', async () => {
    const claims = fakeGenerator({ mutate: (q) => ({ ...q, text: 'Picture a stranger meeting her: what do they notice first?', reviewRequired: true }) as typeof q });
    const out = await produceRephrase(input(), { generator: claims });
    expect(out.question).not.toBeNull();
    expect(out.question!.reviewRequired).toBe(false);
});

it('carries the guard’s flag on the replacement, and rethrows a session stop', async () => {
    const flagged = await produceRephrase(input(), {
        generator: { ...rewording, generateCandidates: async (r, s) => ({ ...(await rewording.generateCandidates(r, s)), reviewRequired: true }) },
    });
    expect(flagged.question?.reviewRequired).toBe(true);
    await expect(
        produceRephrase(input(), {
            generator: { unavailableReason: () => null, generateCandidates: async () => Promise.reject(new GenerationStop('KILL_SWITCH', 'AI_DISABLED', null, 0)) },
        }),
    ).rejects.toBeInstanceOf(GenerationStop);
});

describe('the element’s own summary as a recommendation’s basis (issue #102)', () => {
    // An ELEMENT session's one subject carries its summary (interview-state); wider scopes carry none.
    const CONCEPT = 'Dov Hartigan, a ferry pilot, does not trust the harbour board. He has one season to clear his father’s debts.';
    const recommending = fakeGenerator({
        mutate: (q) => ({
            ...q,
            text: 'Picture a stranger meeting him on a bad day: what do they see him doing for a living?',
            recommendedAnswer: 'Dov Hartigan is a ferry pilot.',
            recommendationBasis: { fieldKeys: [], answerIds: [], summary: true },
        }),
    });
    const withSummary = (summary: string | undefined): RephraseInput => {
        const base = input();
        return { ...base, element: { ...base.element, ...(summary === undefined ? {} : { summary }) } };
    };

    it('survives the rephrase when the element carries its summary (an ELEMENT session)', async () => {
        const out = await produceRephrase(withSummary(CONCEPT), { generator: recommending });
        expect(out.question).toMatchObject({ origin: 'REPHRASE', recommendedAnswer: 'Dov Hartigan is a ferry pilot.' });
        expect(out.question?.recommendationBasis).toMatchObject({ summary: true });
    });

    it('is stripped (its basis unknown) when the element carries none, the question kept', async () => {
        const out = await produceRephrase(withSummary(undefined), { generator: recommending });
        expect(out.question).toMatchObject({ origin: 'REPHRASE', recommendedAnswer: null, recommendationBasis: null });
    });
});

/**
 * A question about a figure or a condition is OPEN (12.3, D74): there is no question kind of its own, so what the model
 * words in another kind is dropped and the pack's own OPEN example asked. The type and the unit travel in the round's data
 * alone; the prompt says nothing of either, so its hash is what it was.
 */
import { getTemplate } from '@/lib/bible/templates';
import { openOnlyKeysOf, questionKindFits, validateCandidate, type Candidate, type ValidationContext } from '@/lib/interview/candidates';
import { DETAIL } from '@/lib/interview/dials';
import { refKey } from '@/lib/interview/frontier';
import { getPacks } from '@/lib/interview/packs';
import { QUESTION_PROMPT } from '@/lib/interview/prompt';
import { produceRound, type RoundElement, type RoundInput } from '@/lib/interview/round';
import type { FieldDef } from '@/lib/bible/template-schema';
import { MINUTES, NEEDS, SPEED } from '../../helpers/number-and-condition-templates';
import { dataBlocks, fakeGenerator } from '../../helpers/fake-question-generator';

const EL = 'el-1';
const fields = [...getTemplate('SETTING').fields, MINUTES, SPEED, NEEDS] as unknown as FieldDef[];
const KEYS = ['play_minutes', 'entry_needs', 'access'];

function round(detail: number): RoundInput {
    const element: RoundElement = { elementId: EL, kind: 'SETTING', name: 'Quarry', customLabel: null, fields, storedText: new Map() };
    const real = getPacks();
    const pack = real.craft.SETTING;
    // The pack a game kind will carry: a pick first, then the OPEN question a figure takes.
    const example = (key: string, kind: 'SCALE' | 'OPEN', text: string) => ({ ...pack.examples[0], keys: [key], kind, text, options: undefined, scaleLabels: kind === 'SCALE' ? { low: 'short', high: 'long' } : undefined });
    const examples = [
        example('play_minutes', 'SCALE', 'How long does it feel to play?'),
        example('play_minutes', 'OPEN', 'How many minutes should a first play take?'),
        example('entry_needs', 'OPEN', 'What must a player have before the way in opens?'),
        ...pack.examples,
    ];
    const targets = KEYS.map((fieldKey) => ({ elementId: EL, fieldKey, kind: 'SETTING' as const, level: 1, required: false, personaKey: null }));
    return {
        bookId: 'book-1',
        dials: { depth: 5, detail },
        offerRecommended: false,
        preferChoice: false,
        personaKeys: [],
        plan: { targets, challenge: null } as unknown as RoundInput['plan'],
        elements: [element],
        related: [],
        sessionAnswers: [],
        asked: [],
        packs: { ...real, craft: { ...real.craft, SETTING: { ...pack, examples } } } as RoundInput['packs'],
    };
}

it('a SCALE question on a figure is dropped, and the pack’s OPEN example asked in its place', async () => {
    const gen = fakeGenerator({ mutate: (q) => ({ ...q, kind: 'SCALE', options: undefined, scaleLabels: { low: 'none', high: 'all' } }) });
    const out = await produceRound(round(3), { generator: gen });
    expect(out.metrics.dropped).toMatchObject({ KIND_NOT_ALLOWED: 2 });
    const byKey = new Map(out.questions.map((q) => [q.targetsFieldKeys[0], q]));
    expect(byKey.get('play_minutes')).toMatchObject({ origin: 'PACK_FALLBACK', kind: 'OPEN', text: 'How many minutes should a first play take?' });
    expect(byKey.get('entry_needs')).toMatchObject({ origin: 'PACK_FALLBACK', kind: 'OPEN' });
    // The same kind on a text field stands: only these two types are held to OPEN.
    expect(byKey.get('access')).toMatchObject({ origin: 'MODEL', kind: 'SCALE' });
});

it('an OPEN one stands at every detail, the tersest included, where picks alone are asked of anything else', async () => {
    const openOnly = openOnlyKeysOf(fields);
    expect([...openOnly].sort()).toEqual(['entry_needs', 'play_minutes', 'walk_speed']);
    for (const detail of Object.keys(DETAIL).map(Number)) {
        for (const kind of ['OPEN', 'SCENARIO', 'CHOICE', 'EITHER_OR', 'SCALE'] as const) expect([detail, kind, questionKindFits(kind, detail, true)]).toEqual([detail, kind, kind === 'OPEN']);
    }
    const ctx: ValidationContext = {
        detail: 1,
        offerRecommended: false,
        elements: new Map([[EL, { elementId: EL, fieldKeys: new Set(fields.map((f) => f.key)), openOnlyKeys: openOnly, storedText: new Map() }]]),
        assignments: new Map(KEYS.map((k) => [refKey({ elementId: EL, fieldKey: k }), null])),
        challenge: null,
        answerText: new Map(),
    };
    const open = (key: string): Candidate => ({
        elementId: EL,
        targetsFieldKeys: [key],
        mode: 'FRONTIER',
        kind: 'OPEN',
        text: 'How many minutes should it take?',
        options: null,
        scaleLabels: null,
        challengeQuote: null,
        recommendedAnswer: null,
        recommendationBasis: null,
        rationale: null,
        personaKey: null,
    });
    expect(validateCandidate(open('play_minutes'), ctx).ok).toBe(true);
    expect(validateCandidate(open('access'), ctx)).toEqual({ ok: false, reason: 'KIND_NOT_ALLOWED' });
});

it('the call says what each such target takes, as data; a round without one sends what it always sent', async () => {
    const gen = fakeGenerator();
    await produceRound(round(3), { generator: gen });
    const targets = JSON.parse(dataBlocks(gen.calls[0]).get('targets.1')!) as Record<string, unknown>;
    expect(targets.open_only).toEqual({
        play_minutes: { takes: 'number', unit: 'minutes', min: 0, max: 600, decimals: 0, kind: 'OPEN' },
        entry_needs: { takes: 'condition', kind: 'OPEN' },
    });
    // Neither type is in the prompt itself (its hash is held by `evaluation-records-current.test.ts`).
    expect(`${QUESTION_PROMPT.system}${QUESTION_PROMPT.task}`).not.toContain('open_only');

    const plain = round(3);
    plain.plan = { ...plain.plan, targets: plain.plan.targets.filter((t) => t.fieldKey === 'access') };
    const other = fakeGenerator();
    await produceRound(plain, { generator: other });
    expect(Object.keys(JSON.parse(dataBlocks(other.calls[0]).get('targets.1')!) as object)).toEqual(['elementId', 'allowed_targets', 'may_challenge']);
});

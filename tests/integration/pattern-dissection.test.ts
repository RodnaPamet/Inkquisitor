/**
 * READING A WORK FOR ITS STORY PATTERNS, end to end against a real PostgreSQL (Phase 8.1; rules 3, 4 and 9, D11,
 * D54, D70). The usecase with the deployment's OWN dissector (`deps.dissector` left out), so every call goes through
 * 2.1's `callStructured(ctx, …)` bound to the workspace's ledger, over the fake Messages API (no network):
 *
 *   a unit is dissected, its call recorded in `AiCallLog` under the dissection's purpose, and no word of the unit
 *   reaches the row (rule 4); what code kept is the unit's own slice (rule 2)
 *   a month that cannot take the call stops the run WORKSPACE_CEILING, nothing sent and nothing kept
 *   the kill switch refuses AI_UNAVAILABLE before the gate is asked or anything is sent
 *   a gate that does not mount refuses PATTERN_DISSECT_NOT_EVALUATED with no call made (D11)
 */
import { prisma } from '@/lib/db';
import { dissectWork, type DissectWorkRequest, type PatternDissectionDeps } from '@/app-layer/usecases/pattern-dissection';
import { patternDissectPurpose } from '@/lib/patterns/dissect/prompt';
import { fakeAnthropic, setFakeApiKey, type FakeAnthropic } from '../helpers/fake-anthropic';
import { createAccount, workspaceCtx } from '../helpers/workspaces';

afterAll(() => prisma.$disconnect());

let restoreKey: () => void;
beforeEach(() => {
    restoreKey = setFakeApiKey();
});
afterEach(() => {
    restoreKey();
    delete process.env.AI_DISABLED;
    delete process.env.AI_MONTHLY_CEILING_USD_DEFAULT;
});

/** A word planted in the unit's text and in an entity's name: it must reach no row of the ledger. */
const MARK = 'Quillonmarsh';
const TEXT = `In the hall of ${MARK} Odysseus fell at the knees of Arete and begged her for a ship to carry him home.`;
const QUOTE = 'Odysseus fell at the knees of Arete and begged her for a ship';
const ANSWER = {
    entities: [{ tag: 'N1', name: `the hall of ${MARK}`, kind: 'SETTING', quote: `In the hall of ${MARK} Odysseus fell` }],
    occurrences: [
        {
            tag: 'O1',
            move: 'PLEAD_AT_THE_KNEES',
            slots: [
                { slot: 'suppliant', entity: 'E1' },
                { slot: 'asked', entity: 'E2' },
            ],
            quote: QUOTE,
            gloss: 'Odysseus fell at the knees of Arete and begged her for a ship.',
        },
    ],
    ties: [],
    frames: [],
    storyOrder: [],
};

const request = (): DissectWorkRequest => ({
    domain: 'NARRATIVE',
    work: { own: true },
    workUnits: ['ch1'],
    units: [{ key: 'ch1', text: TEXT }],
    seed: [
        { key: 'odysseus', kind: 'CHARACTER', name: 'Odysseus' },
        { key: 'arete', kind: 'CHARACTER', name: 'Arete' },
    ],
    bookId: null,
    generator: { kind: 'model', id: 'evals-run:integration' },
});

const MOUNTED = () => ({ mounted: true as const, record: { format: 'inkquisitor-pattern-dissect-record/1', hash: 'pinned' } });
/** The deployment's dissector over the fake Messages API, the minute and its sleep left to the product. */
const deps = (api: FakeAnthropic, over: Partial<PatternDissectionDeps> = {}): PatternDissectionDeps => ({ gate: MOUNTED, call: { fetch: api.fetch }, ...over });

const reasonOf = async (p: Promise<unknown>) => {
    try {
        await p;
    } catch (err) {
        return (err as { details?: { reason?: string } }).details?.reason ?? (err as Error).message;
    }
    return 'NO_ERROR';
};

it('a unit is dissected through 2.1, its call recorded under the dissection’s purpose with no word of the unit', async () => {
    const owner = await createAccount();
    const ctx = workspaceCtx(owner);
    const api = fakeAnthropic([{ kind: 'text', text: JSON.stringify(ANSWER), usage: { input_tokens: 4_000, output_tokens: 400 } }]);

    const { candidate, stopped } = await dissectWork(ctx, request(), deps(api));

    expect(stopped).toBeNull();
    expect(api.requests).toHaveLength(1);
    expect(candidate.dissection.units).toEqual([{ key: 'ch1', state: 'READ' }]);
    expect(candidate.dissection.occurrences.map((o) => [o.move, o.args])).toEqual([['PLEAD_AT_THE_KNEES', { suppliant: 'odysseus', asked: 'arete' }]]);
    expect(candidate.occurrences.map((o) => o.quote)).toEqual([QUOTE]);
    expect(TEXT.slice(candidate.occurrences[0].start, candidate.occurrences[0].end)).toBe(QUOTE);
    expect(candidate.entities.map((e) => [e.name, e.origin])).toContainEqual([`the hall of ${MARK}`, 'DECLARED']);
    expect(candidate.record).toEqual(MOUNTED().record);

    const rows = await prisma.aiCallLog.findMany({ where: { workspaceId: owner.workspaceId } });
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ requestedById: owner.userId, purpose: patternDissectPurpose('NARRATIVE'), promptId: patternDissectPurpose('NARRATIVE'), tier: 'BALANCED', outcome: 'OK', inputTokens: 4_000, outputTokens: 400 });
    const stored = JSON.stringify(rows, (_k, v: unknown) => (typeof v === 'bigint' ? v.toString() : v));
    for (const word of [MARK, 'Odysseus', 'Arete', 'knees']) expect(stored).not.toContain(word);
    // The reservation is released at settlement; the month carries the spend.
    expect(await prisma.aiSpendReservation.count({ where: { workspaceId: owner.workspaceId } })).toBe(0);
});

it('a month that cannot take the call stops the run WORKSPACE_CEILING: nothing sent, nothing kept, the unit cut', async () => {
    const owner = await createAccount();
    const ctx = workspaceCtx(owner);
    const api = fakeAnthropic([{ kind: 'text', text: JSON.stringify(ANSWER) }]);
    process.env.AI_MONTHLY_CEILING_USD_DEFAULT = '0';

    const { candidate, stopped } = await dissectWork(ctx, request(), deps(api));

    expect(stopped).toBe('WORKSPACE_CEILING');
    expect(candidate.stopped).toEqual({ reason: 'WORKSPACE_CEILING', unit: 'ch1' });
    expect(api.requests).toHaveLength(0);
    expect(candidate.dissection.occurrences).toEqual([]);
    expect(candidate.dissection.units).toEqual([{ key: 'ch1', state: 'CUT' }]);
    const rows = await prisma.aiCallLog.findMany({ where: { workspaceId: owner.workspaceId } });
    expect(rows.map((r) => [r.purpose, r.outcome])).toEqual([[patternDissectPurpose('NARRATIVE'), 'CEILING']]);
});

it('the kill switch refuses AI_UNAVAILABLE before the gate is asked or anything is sent', async () => {
    const owner = await createAccount();
    const ctx = workspaceCtx(owner);
    const api = fakeAnthropic([{ kind: 'text', text: JSON.stringify(ANSWER) }]);
    const gate = jest.fn(MOUNTED);
    process.env.AI_DISABLED = '1';

    expect(await reasonOf(dissectWork(ctx, request(), deps(api, { gate })))).toBe('AI_UNAVAILABLE');
    expect([gate.mock.calls.length, api.requests.length]).toEqual([0, 0]);
    expect(await prisma.aiCallLog.count({ where: { workspaceId: owner.workspaceId } })).toBe(0);
});

it('a gate that does not mount refuses PATTERN_DISSECT_NOT_EVALUATED with no call made (D11)', async () => {
    const owner = await createAccount();
    const ctx = workspaceCtx(owner);
    const api = fakeAnthropic([{ kind: 'text', text: JSON.stringify(ANSWER) }]);
    const gate = () => ({ mounted: false as const, reason: 'RECORD_MISSING', detail: 'no record' });

    const err = await dissectWork(ctx, request(), deps(api, { gate })).catch((e: unknown) => e as { details: Record<string, string> });
    expect(err).toMatchObject({ details: { reason: 'PATTERN_DISSECT_NOT_EVALUATED', gate: 'RECORD_MISSING' } });
    expect(api.requests).toHaveLength(0);
    expect(await prisma.aiCallLog.count({ where: { workspaceId: owner.workspaceId } })).toBe(0);
});

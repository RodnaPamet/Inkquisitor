/**
 * WHAT A RECORD VOUCHES FOR (subphase 10.4, D76). Every committed evaluation record names its provider and the model
 * of every tier its feature uses; a gate mounts a model's record only for the provider and models the feature's tiers
 * resolve to NOW, refusing another (an `AI_MODEL_*` override included) `RECORD_FOR_ANOTHER_MODEL`, and refuses a model
 * record that names no provider the same way. A structural record names none and is judged as before.
 */
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import * as path from 'node:path';
import { MODEL_TIERS, type ModelTier } from '@/lib/ai/tiers';
import { RecordGeneratorSchema, recordForAnotherModel, stampedRecord, vouchedFromCalls, vouchedModelsNow, vouchKey, withVouch } from '@/lib/evals/record-generator';
import { CONTINUITY_PROMPT } from '@/lib/continuity/prompt';
import { DRAFT_READ_PROMPT } from '@/lib/draft-facts/prompt';
import { RECONCILE_PROMPT } from '@/lib/enrichment/prompt';
import { GAME_RECONCILE_PROMPT } from '@/lib/game/reconcile/prompt';
import { BIBLE_FACTS_PROMPT } from '@/lib/facts/prompt';
import { GAP_RANK_PROMPT } from '@/lib/gap-hunt/prompt';
import { COMPACTION_PROMPT } from '@/lib/interview/compaction-prompt';
import { QUESTION_PROMPT } from '@/lib/interview/prompt';
import { QUESTION_ORDER_PROMPT } from '@/lib/interview/question-order/prompt';
import { REPHRASE_PROMPT } from '@/lib/interview/rephrase';
import { MATERIAL_PROMPTS } from '@/lib/materials/prompt';
import { PATTERN_ABSTRACT_PROMPT } from '@/lib/patterns/abstract/prompt';
import { PATTERN_DISSECT_PROMPTS } from '@/lib/patterns/dissect/prompt';
import { FINDINGS_PROMPT, FIT_PROMPT, GATHER_PROMPT } from '@/lib/research/prompt';
import { EXTRACT_PROMPT } from '@/lib/sources/prompt';
import { STRESS_TEST_PROMPT } from '@/lib/stress-test/prompt';
import { stressTestGate, stressTestGateReport } from '@/lib/stress-test/record-gate';
import { continuityGate } from '@/lib/continuity/record-gate';
import { extractionGate } from '@/lib/sources/record-gate';
import { bibleFactGate } from '@/lib/facts/record-gate';
import { draftReadGate } from '@/lib/draft-facts/record-gate';
import { compactionGate } from '@/lib/interview/compaction-gate';
import { questionOrderGate } from '@/lib/interview/question-order/record-gate';
import { materialGate } from '@/lib/materials/record-gate';
import { patternAbstractGate } from '@/lib/patterns/abstract/record-gate';
import { patternDissectGate } from '@/lib/patterns/dissect/record-gate';
import { reconcileGate } from '@/lib/enrichment/record-gate';
import { researchGate } from '@/lib/research/record-gate';
import { gapRankGate } from '@/lib/gap-hunt/record-gate';
import { getPacks } from '@/lib/interview/packs';
import { judgedPackNames, packMounts } from '@/lib/interview/pack-mount';

const ROOT = path.join(__dirname, '../../..');

/** Each committed record, by the feature whose tiers it must name. A record file not listed here fails the last test. */
const RECORD_TIERS: ReadonlyArray<{ readonly pattern: RegExp; readonly tiers: readonly ModelTier[] }> = [
    { pattern: /^src\/lib\/interview\/packs\/.+\/evaluation-record\.json$/, tiers: [QUESTION_PROMPT.tier] },
    { pattern: /^src\/lib\/interview\/evals\/rephrase-evaluation-record\.json$/, tiers: [REPHRASE_PROMPT.tier] },
    { pattern: /^src\/lib\/interview\/evals\/compaction-evaluation-record\.json$/, tiers: [COMPACTION_PROMPT.tier] },
    { pattern: /^src\/lib\/interview\/question-order\/evals\/evaluation-record\.json$/, tiers: [QUESTION_ORDER_PROMPT.tier] },
    { pattern: /^src\/lib\/enrichment\/evals\/evaluation-record\.json$/, tiers: [RECONCILE_PROMPT.tier] },
    { pattern: /^src\/lib\/research\/evals\/evaluation-record\.json$/, tiers: [GATHER_PROMPT.tier, FINDINGS_PROMPT.tier, FIT_PROMPT.tier] },
    { pattern: /^src\/lib\/sources\/evals\/evaluation-record\.json$/, tiers: [EXTRACT_PROMPT.tier] },
    { pattern: /^src\/lib\/facts\/evals\/evaluation-record\.json$/, tiers: [BIBLE_FACTS_PROMPT.tier] },
    { pattern: /^src\/lib\/continuity\/evals\/evaluation-record\.json$/, tiers: [CONTINUITY_PROMPT.tier] },
    { pattern: /^src\/lib\/stress-test\/evals\/evaluation-record\.json$/, tiers: [STRESS_TEST_PROMPT.tier] },
    { pattern: /^src\/lib\/gap-hunt\/evals\/evaluation-record\.json$/, tiers: [GAP_RANK_PROMPT.tier] },
    { pattern: /^src\/lib\/draft-facts\/evals\/evaluation-record\.json$/, tiers: [DRAFT_READ_PROMPT.tier] },
    { pattern: /^src\/lib\/materials\/evals\/evaluation-record\.json$/, tiers: Object.values(MATERIAL_PROMPTS).map((p) => p.tier) },
    { pattern: /^src\/lib\/patterns\/abstract\/evals\/evaluation-record\.json$/, tiers: [PATTERN_ABSTRACT_PROMPT.tier] },
    { pattern: /^src\/lib\/patterns\/dissect\/evals\/evaluation-record\.json$/, tiers: [PATTERN_DISSECT_PROMPTS.NARRATIVE.tier] },
    { pattern: /^src\/lib\/game\/reconcile\/evals\/evaluation-record\.json$/, tiers: [GAME_RECONCILE_PROMPT.tier] },
];

const recordFiles = execFileSync('git', ['ls-files', '-z', '--', '*evaluation-record.json'], { cwd: ROOT, encoding: 'utf8' })
    .split('\0')
    .filter((f) => f.length > 0)
    .sort();

const tiersOf = (file: string) => RECORD_TIERS.find((r) => r.pattern.test(file))?.tiers ?? null;

/**
 * 12.5a: a game's sixteen pack records are STRUCTURAL until the owner's paid round lands a model's (Q21), so production
 * mounts none of them. Each one is owed: structural, or a model's record held to the rules below once it lands.
 */
const OWED_GAME_PACK_RECORD = /^src\/lib\/interview\/packs\/game\/.+\/evaluation-record\.json$/;
/** 12.5b: the game's reconcile's record is owed the same way, its paid round the owner's to approve (Q21). */
const OWED_GAME_RECONCILE_RECORD = /^src\/lib\/game\/reconcile\/evals\/evaluation-record\.json$/;
const owed = (f: string) => OWED_GAME_PACK_RECORD.test(f) || OWED_GAME_RECONCILE_RECORD.test(f);

describe('every committed record names what it vouches for', () => {
    it('the population is real: every record file of every feature', () => {
        expect(recordFiles.filter((f) => !owed(f))).toHaveLength(41);
        expect(recordFiles.filter((f) => OWED_GAME_PACK_RECORD.test(f))).toHaveLength(16);
        expect(recordFiles.filter((f) => OWED_GAME_RECONCILE_RECORD.test(f))).toHaveLength(1);
        expect(recordFiles.filter((f) => tiersOf(f) === null)).toEqual([]);
    });

    it.each(recordFiles)('%s names a provider and the model of every tier its feature uses', (file) => {
        const record = JSON.parse(readFileSync(path.join(ROOT, file), 'utf8')) as { generator: unknown };
        const generator = RecordGeneratorSchema.parse(record.generator);
        if (owed(file) && generator.kind === 'structural') {
            // Owed: it names no provider and no model, and vouches for none.
            expect([generator.provider, generator.models]).toEqual([undefined, undefined]);
            return;
        }
        expect(generator.kind).toBe('model');
        expect(generator.provider).toBe('anthropic');
        const tiers = [...new Set(tiersOf(file)!)].sort();
        expect(Object.keys(generator.models ?? {}).sort()).toEqual(tiers);
        // …and they are what the tiers resolve to today, so every gate mounts them as before.
        expect(recordForAnotherModel(generator, vouchedModelsNow(tiers))).toBeNull();
    });
});

describe('the generator’s shape', () => {
    it('a structural record names no provider and no model', () => {
        expect(RecordGeneratorSchema.safeParse({ kind: 'structural', id: 'reference' }).success).toBe(true);
        expect(RecordGeneratorSchema.safeParse({ kind: 'structural', id: 'reference', provider: 'anthropic' }).success).toBe(false);
        expect(RecordGeneratorSchema.safeParse({ kind: 'structural', id: 'reference', models: { fast: 'claude-haiku-5-5' } }).success).toBe(false);
    });

    it('a model id and a provider id are held to their shapes, and no other member is let in', () => {
        expect(RecordGeneratorSchema.safeParse({ kind: 'model', id: 'evals-run:1', provider: 'anthropic', models: { deep: 'claude-opus-5-5' } }).success).toBe(true);
        expect(RecordGeneratorSchema.safeParse({ kind: 'model', id: 'evals-run:1', provider: 'Anthropic', models: {} }).success).toBe(false);
        expect(RecordGeneratorSchema.safeParse({ kind: 'model', id: 'evals-run:1', provider: 'anthropic', models: { deep: 'Claude Opus' } }).success).toBe(false);
        expect(RecordGeneratorSchema.safeParse({ kind: 'model', id: 'evals-run:1', provider: 'anthropic', models: { huge: 'x' } }).success).toBe(false);
        expect(RecordGeneratorSchema.safeParse({ kind: 'model', id: 'evals-run:1', note: 'x' }).success).toBe(false);
    });
});

describe('recordForAnotherModel', () => {
    const now = { provider: 'anthropic', models: { deep: 'claude-opus-5-5' } };
    it('refuses a model record naming no provider, another provider, no model for a tier or another model', () => {
        expect(recordForAnotherModel({ kind: 'model', id: 'x' }, now)).toMatch(/names no provider/);
        expect(recordForAnotherModel({ kind: 'model', id: 'x', provider: 'local', models: { deep: 'claude-opus-5-5' } }, now)).toMatch(/provider local/);
        expect(recordForAnotherModel({ kind: 'model', id: 'x', provider: 'anthropic', models: { fast: 'claude-haiku-5-5' } }, now)).toMatch(/no model for the deep tier/);
        expect(recordForAnotherModel({ kind: 'model', id: 'x', provider: 'anthropic', models: { deep: 'claude-opus-5-6' } }, now)).toMatch(/claude-opus-5-6 for the deep tier/);
        expect(recordForAnotherModel({ kind: 'model', id: 'x', provider: 'anthropic', models: { deep: 'claude-opus-5-5', fast: 'other' } }, now)).toBeNull();
    });
    it('never judges a structural record by its models', () => {
        expect(recordForAnotherModel({ kind: 'structural', id: 'x' }, now)).toBeNull();
    });
});

describe('what a run writes: from the calls it made, never a setting', () => {
    it('the call log’s rows become the record’s provider and models', () => {
        expect(vouchedFromCalls([{ tier: 'DEEP', provider: 'anthropic', model: 'claude-opus-5-5' }, { tier: 'BALANCED', provider: 'anthropic', model: 'claude-sonnet-5-5' }])).toEqual({ provider: 'anthropic', models: { deep: 'claude-opus-5-5', balanced: 'claude-sonnet-5-5' } });
        expect(vouchedFromCalls([])).toEqual({ provider: '', models: {} });
    });
    it('a tier whose calls went to two models, or calls of two providers, is no record of one', () => {
        expect(() => vouchedFromCalls([{ tier: 'FAST', provider: 'anthropic', model: 'a' }, { tier: 'FAST', provider: 'anthropic', model: 'b' }])).toThrow(/more than one model/);
        expect(() => vouchedFromCalls([{ tier: 'FAST', provider: 'anthropic', model: 'a' }, { tier: 'DEEP', provider: 'other', model: 'b' }])).toThrow(/more than one provider/);
    });
    it('a model record is stamped, a structural one left as it is, a run of no calls names nothing', async () => {
        const model = { generator: { kind: 'model' as const, id: 'evals-run:7' }, answers: [] };
        const asked: string[][] = [];
        const calls = async (ids: readonly string[]) => {
            asked.push([...ids]);
            return { provider: 'anthropic', models: { fast: 'claude-haiku-5-5' } };
        };
        expect((await stampedRecord(model, calls, ['interview.rephrase'])).generator).toEqual({ kind: 'model', id: 'evals-run:7', provider: 'anthropic', models: { fast: 'claude-haiku-5-5' } });
        expect(asked).toEqual([['interview.rephrase']]);
        const structural = { generator: { kind: 'structural' as const, id: 'reference' } };
        expect(await stampedRecord(structural, calls, ['x'])).toBe(structural);
        expect(await stampedRecord(model, null, ['x'])).toBe(model);
        expect(withVouch(model, { provider: '', models: {} }).generator).toEqual({ kind: 'model', id: 'evals-run:7' });
    });
});

describe('an AI_MODEL_* override to another model (D76)', () => {
    const saved = process.env.AI_MODEL_DEEP;
    afterEach(() => {
        if (saved === undefined) delete process.env.AI_MODEL_DEEP;
        else process.env.AI_MODEL_DEEP = saved;
    });

    it('refuses the deep features RECORD_FOR_ANOTHER_MODEL, with a start-up line naming the feature; the fast ones still mount', () => {
        expect(stressTestGate('model')).toEqual({ mounted: true, recordKind: 'model' });
        process.env.AI_MODEL_DEEP = 'claude-opus-5-6';
        expect(vouchedModelsNow(['deep']).models.deep).toBe('claude-opus-5-6');
        // The cached verdict is kept under the tiers as they resolve, so it does not outlive the setting.
        const refused = stressTestGate('model');
        expect(refused).toEqual({ mounted: false, reason: 'RECORD_FOR_ANOTHER_MODEL', detail: expect.stringMatching(/claude-opus-5-5 for the deep tier, which now resolves to claude-opus-5-6/) });
        expect(stressTestGateReport('model')).toMatch(/^the stress test .*RECORD_FOR_ANOTHER_MODEL/);
        expect(continuityGate('model').mounted).toBe(false);
        expect(patternAbstractGate('model').mounted).toBe(false);
        expect(materialGate('SYNOPSIS', 'model').mounted).toBe(false);
        // Every feature whose tiers are not deep is untouched.
        expect(materialGate('LOGLINE', 'model')).toEqual({ mounted: true, recordKind: 'model' });
        for (const v of [extractionGate('model'), bibleFactGate('model'), draftReadGate('model'), compactionGate('model'), questionOrderGate('model')]) expect(v).toEqual({ mounted: true, recordKind: 'model' });
        delete process.env.AI_MODEL_DEEP;
        expect(stressTestGate('model')).toEqual({ mounted: true, recordKind: 'model' });
    });

    it('the key a verdict is kept under moves with the resolved model', () => {
        const before = vouchKey(vouchedModelsNow(MODEL_TIERS));
        process.env.AI_MODEL_DEEP = 'claude-opus-5-6';
        expect(vouchKey(vouchedModelsNow(MODEL_TIERS))).not.toBe(before);
    });
});

describe('an override of the balanced or the fast tier (D76): every gate on that tier refuses, and only those', () => {
    const saved = { b: process.env.AI_MODEL_BALANCED, f: process.env.AI_MODEL_FAST };
    afterEach(() => {
        for (const [name, value] of [['AI_MODEL_BALANCED', saved.b], ['AI_MODEL_FAST', saved.f]] as const) {
            if (value === undefined) delete process.env[name];
            else process.env[name] = value;
        }
    });
    const packs = getPacks();
    // A book's packs (12.5a): a game's carry structural records until the owner's paid round, so they mount on no model.
    const packNames = judgedPackNames(packs, false);

    it('the balanced tier: the packs, reconcile, research, the gap ranking, a material and the reading of a work', async () => {
        const mountedBefore = await packMounts(packs, 'model', packNames);
        expect([...mountedBefore.values()].every((v) => v.ok)).toBe(true);
        process.env.AI_MODEL_BALANCED = 'claude-sonnet-5-6';
        const mounts = await packMounts(packs, 'model', packNames);
        expect(packNames.length).toBeGreaterThan(0);
        for (const name of packNames) expect(mounts.get(name)).toMatchObject({ ok: false, reason: 'RECORD_FOR_ANOTHER_MODEL' });
        for (const v of [await reconcileGate('model'), await researchGate('model'), gapRankGate('model'), materialGate('LOGLINE', 'model'), patternDissectGate('model')]) {
            expect(v).toMatchObject({ mounted: false, reason: 'RECORD_FOR_ANOTHER_MODEL' });
        }
        // The fast and deep features are untouched.
        for (const v of [extractionGate('model'), compactionGate('model'), stressTestGate('model'), continuityGate('model'), materialGate('SYNOPSIS', 'model')]) {
            expect(v).toEqual({ mounted: true, recordKind: 'model' });
        }
        delete process.env.AI_MODEL_BALANCED;
        expect([...(await packMounts(packs, 'model', packNames)).values()].every((v) => v.ok)).toBe(true);
    });

    it('the fast tier: source facts, bible facts, the draft reading, the rounds summary and the tie-break', async () => {
        process.env.AI_MODEL_FAST = 'claude-haiku-4-5';
        for (const v of [extractionGate('model'), bibleFactGate('model'), draftReadGate('model'), compactionGate('model'), questionOrderGate('model')]) {
            expect(v).toMatchObject({ mounted: false, reason: 'RECORD_FOR_ANOTHER_MODEL' });
        }
        expect(await reconcileGate('model')).toEqual({ mounted: true, recordKind: 'model' });
        expect(stressTestGate('model')).toEqual({ mounted: true, recordKind: 'model' });
    });
});

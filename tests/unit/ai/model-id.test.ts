/**
 * THE MODEL ID (subphase 10.4): one shape, read by the env schema (`AI_MODEL_FAST`, `_BALANCED`, `_DEEP`), the tiers,
 * the call record's last line (`safeCallRecord`) and the `AiCallLog_model_shape` CHECK, which the migration spells
 * from the same pattern. Widened for a provider whose models are `org/name` or `name:tag`; still lower case, still no
 * space, quote or empty part, at most `MODEL_ID_MAX_LENGTH` characters, and read in linear time.
 */
import { readFileSync } from 'node:fs';
import * as path from 'node:path';
import { isModelId, MODEL_ID_MAX_LENGTH, MODEL_ID_PATTERN, MODEL_ID_PATTERN_SOURCE } from '@/lib/ai/model-id';
import { countWork } from '../../helpers/counted-work';

const ROOT = path.join(__dirname, '../../..');

describe('isModelId', () => {
    it.each(['claude-sonnet-5-5', 'claude-haiku-5-5', 'claude-opus-5-6', 'qwen3:8b', 'meta/llama-4.1', 'org/name:tag', 'a', 'gpt-5.1_mini'])('takes %s', (id) => {
        expect(isModelId(id)).toBe(true);
    });

    it.each([
        ['empty', ''],
        ['a space', 'claude sonnet'],
        ['a quote', "claude'sonnet"],
        ['a double quote', 'claude"x'],
        ['an empty part', 'claude..sonnet'],
        ['a leading separator', '-claude'],
        ['a trailing separator', 'claude-'],
        ['upper case', 'Claude-Sonnet'],
        ['two prefixes', 'a/b/c'],
        ['two tags', 'a:b:c'],
        ['an empty tag', 'name:'],
        ['an empty prefix', '/name'],
        ['a line break', 'claude\nsonnet'],
        ['101 characters', 'a'.repeat(MODEL_ID_MAX_LENGTH + 1)],
    ])('refuses %s', (_why, id) => {
        expect(isModelId(id)).toBe(false);
    });

    it('takes exactly MODEL_ID_MAX_LENGTH characters', () => {
        expect(MODEL_ID_MAX_LENGTH).toBe(100);
        expect(isModelId('a'.repeat(100))).toBe(true);
        expect(isModelId(`org/${'b'.repeat(90)}:t1`)).toBe(true);
    });

    it('refuses what is not a string', () => {
        expect(isModelId(42 as unknown as string)).toBe(false);
        expect(isModelId(null as unknown as string)).toBe(false);
    });
});

describe('the database holds the same shape', () => {
    it('the migration’s CHECK spells MODEL_ID_PATTERN and its length, and the provider CHECK the provider pattern', () => {
        const sql = readFileSync(path.join(ROOT, 'prisma/migrations/20261231180000_ai_call_log_provider/migration.sql'), 'utf8');
        expect(sql).toContain(`CHECK ("model" ~ '${MODEL_ID_PATTERN_SOURCE}' AND char_length("model") <= ${MODEL_ID_MAX_LENGTH}) NOT VALID`);
        expect(sql).toContain(`CHECK ("provider" ~ '^[a-z][a-z0-9-]{1,39}$') NOT VALID`);
        expect(new RegExp(MODEL_ID_PATTERN_SOURCE).source).toBe(MODEL_ID_PATTERN.source);
    });
});

describe('the pattern reads in linear time (counted work, never a clock)', () => {
    const FACTOR = 16;
    // Strings past the length cap are refused before the pattern is asked, so the pattern itself is judged here.
    const shapes: Record<string, (n: number) => string> = {
        'a run of letters': (n) => 'a'.repeat(n),
        'a run of letters ending badly': (n) => `${'a'.repeat(n)}-`,
        'parts that never end in a prefix': (n) => `${'a-'.repeat(n)}a!`,
        'colons': (n) => `${'a:'.repeat(n)}a`,
        'slashes': (n) => `${'a/'.repeat(n)}a`,
    };
    it.each(Object.keys(shapes))('%s', (name) => {
        const make = shapes[name];
        const short = make(200);
        const long = make(FACTOR * 200);
        const shortWork = countWork(() => {
            for (let i = 0; i < FACTOR; i += 1) void MODEL_ID_PATTERN.test(short);
        });
        const longWork = countWork(() => void MODEL_ID_PATTERN.test(long));
        expect(longWork / shortWork).toBeLessThan(2);
    });
});

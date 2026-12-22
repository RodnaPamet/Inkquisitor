/**
 * The request frame every model call carries is pinned (audit A-16; owner decision 2026-12-22).
 *
 * `promptContentHash` pins what a template sends, and every evaluation record pins that hash. It leaves out what no
 * template holds and every request carries: the trust-boundary paragraph, the user turn's fence line and layout, the
 * single-tool path's instruction and tool, the repair turn, and each tier's effort and output budget. Edited, they
 * changed every feature's request while every record stayed "current". The owner decided not to fold them into the
 * content hash (that invalidates every record at once): they have a hash of their own, `promptFrameHash`, pinned
 * here.
 */
import { promptFrame, promptFrameHash, FRAME_PLACEHOLDER_NONCE } from '@/lib/ai/prompt-frame';
import { fencePreamble, OUTPUT_TOOL_NAME, repairInstruction, TRUST_BOUNDARY } from '@/lib/ai/prompt';
import { MODEL_TIERS, TIER_DEFAULTS } from '@/lib/ai/tiers';

/**
 * The frame the committed evaluation records graded. Move it only after EVERY evaluation record has been made again
 * against the new frame: `npm run packs:evaluate` with each of its flags, and the Evals workflow for every real-model
 * record, landed by a reviewed pull request.
 */
const RECORDED_FRAME_HASH = 'sha256:4d50eef2f5a5877c33af897afa6e5f041fa2c630a23debbaf3c2197648613c47';

it('the request frame is the one every evaluation record graded', () => {
    const now = promptFrameHash();
    if (now !== RECORDED_FRAME_HASH) {
        throw new Error(
            [
                `The request frame every model call carries has changed (${now}, recorded ${RECORDED_FRAME_HASH}):`,
                'the trust-boundary paragraph, the user turn\u2019s fence or tool lines, the repair turn, or a tier\u2019s effort or',
                'output budget. Every committed evaluation record graded the old frame, and none of their content hashes',
                'sees the change. Re-evaluate EVERY evaluation record (npm run packs:evaluate with each flag, and the Evals',
                'workflow for the real-model records) before moving RECORDED_FRAME_HASH in this file.',
            ].join(' '),
        );
    }
});

describe('what the frame holds', () => {
    const frame = JSON.stringify(promptFrame());

    it('the trust boundary, the fence line over the placeholder nonce, the single-tool instruction and the repair turn', () => {
        expect(frame).toContain(JSON.stringify(TRUST_BOUNDARY).slice(1, -1));
        expect(frame).toContain(JSON.stringify(fencePreamble(FRAME_PLACEHOLDER_NONCE)).slice(1, -1));
        expect(frame).toContain(`Give your answer by calling the \`${OUTPUT_TOOL_NAME}\` tool exactly once.`);
        expect(frame).toContain(JSON.stringify(repairInstruction([{ path: 'field', code: 'invalid_type', message: 'MESSAGE' }])).slice(1, -1));
    });

    it('every tier\u2019s effort and output budget, and never a model', () => {
        const value = promptFrame() as { tiers: Array<{ tier: string; effort: string; maxOutputTokens: number }>; requests: Array<{ request: Record<string, unknown> }> };
        expect(value.tiers).toEqual(MODEL_TIERS.map((tier) => ({ tier, effort: TIER_DEFAULTS[tier].effort, maxOutputTokens: TIER_DEFAULTS[tier].maxOutputTokens })));
        for (const { request } of value.requests) expect(request).not.toHaveProperty('model');
        for (const tier of MODEL_TIERS) expect(frame).not.toContain(TIER_DEFAULTS[tier].model);
    });
});

describe('the hash moves with the frame and only with it', () => {
    const hashWithTiers = (edit: (tiers: Record<string, Record<string, unknown>>) => void): string => {
        let hash = '';
        jest.isolateModules(() => {
            jest.doMock('@/lib/ai/tiers', () => {
                const actual = jest.requireActual<typeof import('@/lib/ai/tiers')>('@/lib/ai/tiers');
                const tiers = JSON.parse(JSON.stringify(actual.TIER_DEFAULTS)) as Record<string, Record<string, unknown>>;
                edit(tiers);
                return { ...actual, TIER_DEFAULTS: tiers };
            });
            hash = (jest.requireActual('@/lib/ai/prompt-frame') as typeof import('@/lib/ai/prompt-frame')).promptFrameHash();
        });
        jest.dontMock('@/lib/ai/tiers');
        return hash;
    };

    it('a tier\u2019s effort or output budget moves it', () => {
        expect(hashWithTiers((t) => { t.balanced.effort = 'high'; })).not.toBe(promptFrameHash());
        expect(hashWithTiers((t) => { t.fast.maxOutputTokens = 2_048; })).not.toBe(promptFrameHash());
    });

    it('a tier\u2019s model and timeout do not (a deployment chooses the model; no record names one)', () => {
        expect(hashWithTiers((t) => { t.deep.model = 'frame-test-model'; })).toBe(promptFrameHash());
        expect(hashWithTiers((t) => { t.deep.timeoutMs = 1; })).toBe(promptFrameHash());
    });
});

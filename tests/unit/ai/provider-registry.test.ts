/**
 * THE PROVIDER REGISTRY (subphase 10.4, D76): `providerForRun` hands out the providers of this release and nothing
 * else, and the one provider there is answers the interface with the hosted provider's own tables.
 */
import { anthropicProvider } from '@/lib/ai/providers/anthropic';
import { PROVIDER_SEAMS, providerForRun, UnknownProviderError } from '@/lib/ai/providers/registry';
import { isProviderId, PROVIDER_ID_PATTERN, PROVIDER_IDS } from '@/lib/ai/providers/types';
import { modelCapabilitiesFor, zdrEligible } from '@/lib/ai/model-capabilities';
import { priceFor } from '@/lib/ai/pricing';
import { PROVIDER_TIER_DEFAULTS, providerForTier, resolvedTier, TIER_DEFAULTS } from '@/lib/ai/tiers';

describe('providerForRun', () => {
    it('hands out the hosted provider by its id', async () => {
        await expect(providerForRun({ provider: 'anthropic' })).resolves.toBe(anthropicProvider);
    });

    it.each(['openai', 'Anthropic', '', 'anthropic ', '__proto__', 'constructor'])('refuses %j, naming no value', async (id) => {
        const refused = providerForRun({ provider: id as 'anthropic' });
        await expect(refused).rejects.toBeInstanceOf(UnknownProviderError);
        await expect(refused).rejects.toThrow('not a model provider of this release');
    });
});

describe('the list', () => {
    it('one provider today, its seam named, its id of the shape the call log holds', () => {
        expect(PROVIDER_IDS).toEqual(['anthropic']);
        expect(Object.keys(PROVIDER_SEAMS)).toEqual([...PROVIDER_IDS]);
        for (const id of PROVIDER_IDS) {
            expect(PROVIDER_ID_PATTERN.test(id)).toBe(true);
            expect(PROVIDER_SEAMS[id].file).toBe(`src/lib/ai/providers/${id}.ts`);
        }
        expect(isProviderId('anthropic')).toBe(true);
        expect(isProviderId('toString')).toBe(false);
    });

    it('every tier names a provider of the list, and the hosted tiers are the ones the records were made under', () => {
        for (const tier of ['fast', 'balanced', 'deep'] as const) {
            expect(PROVIDER_IDS).toContain(providerForTier(tier));
            expect(resolvedTier(tier).provider).toBe(providerForTier(tier));
        }
        expect(TIER_DEFAULTS).toBe(PROVIDER_TIER_DEFAULTS.anthropic);
        expect([TIER_DEFAULTS.fast.model, TIER_DEFAULTS.balanced.model, TIER_DEFAULTS.deep.model]).toEqual(['claude-haiku-5-5', 'claude-sonnet-5-5', 'claude-opus-5-5']);
    });
});

describe('the hosted provider answers the interface from its own tables', () => {
    it('capabilities, price and retention are the tables’ answers', () => {
        for (const model of ['claude-haiku-5-5', 'claude-sonnet-5-5', 'claude-opus-5-5']) {
            expect(anthropicProvider.capabilities(model)).toEqual(modelCapabilitiesFor(model));
            expect(anthropicProvider.price(model)).toEqual(priceFor(model));
            expect(anthropicProvider.retention.zdrEligible(model)).toBe(zdrEligible(model));
        }
    });

    it('its server tools are exactly the reviewed two', () => {
        expect([...anthropicProvider.serverTools]).toEqual(['web_search_20260209', 'web_fetch_20260209']);
    });

    it('it is frozen: no caller can swap a method', () => {
        expect(Object.isFrozen(anthropicProvider)).toBe(true);
    });
});

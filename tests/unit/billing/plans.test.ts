/**
 * THE PLAN TABLE (Phase 7.1, D43): the owner's numbers, the features each plan unlocks, the plan a refusal names, the
 * export kinds every plan may build, the refusal's wire format and the billing configuration's rules.
 */
import { billingConfigProblems, billingMode, planOfPriceId, planWithoutAccount, priceIdFor } from '@/lib/billing/billing-config';
import { planFeatureDetails, planLimitDetails, planRefusalOf } from '@/lib/billing/plan-refusal';
import { exportKindFeature, FREE_EXPORT_KINDS, planAllowing, planAllows, planCeilingMicroUsd, planLimit, planUnlocking, PLAN_FEATURES, PLANS } from '@/lib/billing/plans';
import { SHIPPED_EXPORT_KINDS } from '@/lib/export/options';
import { TEST_BILLING_ENV, TEST_PRICE_AUTHOR, TEST_PRICE_PRO } from '../../helpers/fake-stripe';

describe('the plan table (D43 item 1, item 2)', () => {
    it('holds the owner’s numbers: books, generated questions a month and the AI cap', () => {
        expect(PLANS.map((p) => [p, planLimit(p, 'BOOKS'), planLimit(p, 'QUESTIONS_PER_MONTH'), planCeilingMicroUsd(p)])).toEqual([
            ['FREE', 1, 150, 2_000_000],
            ['AUTHOR', 5, 2_000, 25_000_000],
            ['PRO', null, null, 100_000_000],
        ]);
    });

    it('unlocks features as decided: Free none, Author every export, the deep tier and share links (D46), Pro everything', () => {
        expect(PLAN_FEATURES.filter((f) => planAllows('FREE', f))).toEqual([]);
        expect(PLAN_FEATURES.filter((f) => planAllows('AUTHOR', f))).toEqual(['EXPORTS_ALL', 'DEEP_TIER', 'SHARE_LINKS', 'PATTERN_PLANS']);
        expect(PLAN_FEATURES.filter((f) => planAllows('PRO', f))).toEqual([...PLAN_FEATURES]);
    });

    it('a refusal names the lowest plan that unlocks the feature or takes the request', () => {
        expect(planUnlocking('EXPORTS_ALL')).toBe('AUTHOR');
        expect(planUnlocking('DEEP_TIER')).toBe('AUTHOR');
        expect(planUnlocking('STRESS_TEST')).toBe('PRO');
        expect(planUnlocking('PANEL')).toBe('PRO');
        expect(planUnlocking('COLLABORATORS')).toBe('PRO');
        expect(planUnlocking('SHARE_LINKS')).toBe('AUTHOR');
        expect(planUnlocking('PATTERN_PLANS')).toBe('AUTHOR');
        expect(planAllowing('BOOKS', 2)).toBe('AUTHOR');
        expect(planAllowing('BOOKS', 6)).toBe('PRO');
        expect(planAllowing('QUESTIONS_PER_MONTH', 151)).toBe('AUTHOR');
        expect(planAllowing('QUESTIONS_PER_MONTH', 2_001)).toBe('PRO');
    });

    it('every plan exports the Markdown manuscript, the bible’s Markdown bundle and a game’s Markdown design document; every other kind needs EXPORTS_ALL', () => {
        // The design document's Markdown form is free as a novel's Markdown is (owner, 2026-12-30); its Word and PDF
        // forms, and the game spec, stay behind EXPORTS_ALL.
        expect([...FREE_EXPORT_KINDS].sort()).toEqual(['BIBLE_MARKDOWN', 'GDD_MARKDOWN', 'MANUSCRIPT_MARKDOWN']);
        for (const kind of ['GDD_DOCX', 'GDD_PDF', 'GAME_SPEC_JSON', 'GAME_SPEC_MARKDOWN'] as const) expect(exportKindFeature(kind)).toBe('EXPORTS_ALL');
        for (const kind of SHIPPED_EXPORT_KINDS) expect(exportKindFeature(kind)).toBe(FREE_EXPORT_KINDS.includes(kind) ? null : 'EXPORTS_ALL');
    });
});

it('every plan that lets collaborators in has no book limit (issue #111: `bookWritability` counts the workspace’s books in the caller’s book scope)', () => {
    // A collaborator's transaction sees only its granted books, so the plan-wide counts `bookWritability` makes would
    // be wrong under it. They are never made: a collaborator acts only on a plan with COLLABORATORS, and such a plan
    // has no book limit, so the read stops before counting. A plan that gave collaborators a book limit breaks that.
    for (const plan of PLANS) if (planAllows(plan, 'COLLABORATORS')) expect(planLimit(plan, 'BOOKS')).toBeNull();
    expect(PLANS.some((plan) => planAllows(plan, 'COLLABORATORS'))).toBe(true);
});

describe('the refusal’s wire format', () => {
    it('round-trips both kinds and refuses anything else', () => {
        const limit = planLimitDetails({ limit: 'BOOKS', plan: 'FREE', allows: 1, current: 1, unlockedBy: 'AUTHOR' });
        const feature = planFeatureDetails({ feature: 'STRESS_TEST', plan: 'AUTHOR', unlockedBy: 'PRO' });
        expect(planRefusalOf(JSON.parse(JSON.stringify(limit)))).toEqual(limit);
        expect(planRefusalOf(JSON.parse(JSON.stringify(feature)))).toEqual(feature);
        expect(planRefusalOf({ reason: 'PLAN_LIMIT_EXCEEDED', limit: 'BOOKS', plan: 'FREE', allows: 1, current: 1, unlockedBy: 'GOLD' })).toBeNull();
        expect(planRefusalOf({ reason: 'PLAN_FEATURE_REQUIRED', feature: 'TELEPORT', plan: 'FREE', unlockedBy: 'PRO' })).toBeNull();
        expect(planRefusalOf({ reason: 'VERSION_CONFLICT' })).toBeNull();
        expect(planRefusalOf(null)).toBeNull();
    });
});

describe('the billing configuration', () => {
    it('is SaaS only with a secret key; self-hosted reads every workspace as the top plan', () => {
        expect(billingMode({})).toBe('SELFHOSTED');
        expect(billingMode({ STRIPE_SECRET_KEY: '  ' })).toBe('SELFHOSTED');
        expect(billingMode(TEST_BILLING_ENV)).toBe('SAAS');
        expect(planWithoutAccount('SELFHOSTED')).toBe('PRO');
        expect(planWithoutAccount('SAAS')).toBe('FREE');
    });

    it('reads a plan back from its configured price, and nothing from any other', () => {
        expect(priceIdFor(TEST_BILLING_ENV, 'AUTHOR')).toBe(TEST_PRICE_AUTHOR);
        expect(planOfPriceId(TEST_BILLING_ENV, TEST_PRICE_PRO)).toBe('PRO');
        expect(planOfPriceId(TEST_BILLING_ENV, TEST_PRICE_AUTHOR)).toBe('AUTHOR');
        expect(planOfPriceId(TEST_BILLING_ENV, 'price_someoneelse')).toBeNull();
        expect(planOfPriceId({}, TEST_PRICE_PRO)).toBeNull();
    });

    it('production with a key needs the webhook secret and both prices; a publishable key is refused anywhere', () => {
        expect(billingConfigProblems({})).toEqual([]);
        expect(billingConfigProblems({ NODE_ENV: 'production' })).toEqual([]);
        expect(billingConfigProblems({ ...TEST_BILLING_ENV, NODE_ENV: 'production' })).toEqual([]);
        expect(billingConfigProblems({ STRIPE_SECRET_KEY: 'pk_test_abcdefghijkl' }).join(' ')).toMatch(/publishable/);
        const missing = billingConfigProblems({ STRIPE_SECRET_KEY: TEST_BILLING_ENV.STRIPE_SECRET_KEY, NODE_ENV: 'production' });
        expect(missing.map((m) => m.split(' ')[0])).toEqual(['STRIPE_WEBHOOK_SECRET', 'STRIPE_PRICE_AUTHOR', 'STRIPE_PRICE_PRO']);
        expect(billingConfigProblems({ ...TEST_BILLING_ENV, STRIPE_PRICE_PRO: TEST_PRICE_AUTHOR, NODE_ENV: 'production' }).join(' ')).toMatch(/different prices/);
    });
});

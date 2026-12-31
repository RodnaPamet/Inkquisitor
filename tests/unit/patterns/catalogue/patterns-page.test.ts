/**
 * THE PATTERNS PAGE'S USECASE (Phase 8.2; `src/app-layer/usecases/patterns-page.ts`), over the synthetic catalogue
 * (`tests/helpers/pattern-catalogue.ts`). It asks `patterns.view` first; it is a 404 while PATTERNS is off; a
 * catalogue that does not mount is 503 CATALOGUE_NOT_MOUNTABLE naming each failure; no catalogue reads NOT_PRESENT;
 * and a mounted one is the patterns in our words beside the translators' passages, with each work's coverage and
 * an absence read NOT_FOUND over a fully covered work and NOT_FOUND_IN_REVIEWED over the covered units of a partly
 * covered one (D112).
 */
jest.mock('@/app-layer/policies/permission.policy', () => ({ assertPermission: jest.fn(async () => undefined) }));

import type { WorkspaceRequestContext } from '@/app-layer/types';
import { assertPermission } from '@/app-layer/policies/permission.policy';
import { getPatternsPage } from '@/app-layer/usecases/patterns-page';
import { NotFoundError, ServiceUnavailableError } from '@/lib/errors/types';
import { judgeCatalogue } from '@/lib/patterns/catalogue/mount';
import { makeFixtureCatalogue, reviewedTables } from '../../../helpers/pattern-catalogue';

const ctx = { workspaceId: 'ws1', requestId: 'r1', userId: 'u1' } as unknown as WorkspaceRequestContext;
const saved = process.env.PATTERNS;
afterEach(() => {
    if (saved === undefined) delete process.env.PATTERNS;
    else process.env.PATTERNS = saved;
});

const catalogue = makeFixtureCatalogue();
afterAll(() => catalogue.remove());
const mounted = () => judgeCatalogue({ root: catalogue.root, mode: 'model', tables: reviewedTables() });

describe('the patterns page', () => {
    it('asks patterns.view before anything else', async () => {
        await getPatternsPage(ctx, { mount: mounted });
        expect(assertPermission).toHaveBeenCalledWith(ctx, 'patterns.view');
    });

    it('is a 404 while PATTERNS is off', async () => {
        process.env.PATTERNS = 'off';
        await expect(getPatternsPage(ctx, { mount: mounted })).rejects.toBeInstanceOf(NotFoundError);
    });

    it('says no catalogue is mounted yet when none is committed', async () => {
        await expect(getPatternsPage(ctx, { mount: () => ({ state: 'NOT_PRESENT' }) })).resolves.toEqual({ state: 'NOT_PRESENT' });
    });

    it('answers 503 CATALOGUE_NOT_MOUNTABLE with each failure\'s code and where, for a catalogue that does not mount', async () => {
        const refusal = getPatternsPage(ctx, { mount: () => judgeCatalogue({ root: catalogue.root, mode: 'structural', tables: { ...reviewedTables(), aliases: { ...reviewedTables().aliases, reviewedAt: null, reviewedBy: null, reviewedHash: null } } }) });
        await expect(refusal).rejects.toBeInstanceOf(ServiceUnavailableError);
        await expect(refusal).rejects.toMatchObject({ status: 503, details: { reason: 'CATALOGUE_NOT_MOUNTABLE', failures: expect.arrayContaining([{ code: 'UNREVIEWED_TABLE', where: 'aliases' }]) } });
    });

    it('a mounted catalogue: our words, the translators\' passages with their citations, the shared patterns and the coverage', async () => {
        const view = await getPatternsPage(ctx, { mount: mounted });
        if (view.state !== 'MOUNTED') throw new Error(view.state);
        expect(view.works).toEqual([
            { work: 'commedia', translator: 'Longfellow', units: 100, covered: 2, partial: true },
            { work: 'odyssey', translator: 'Butler', units: 24, covered: 24, partial: false },
        ]);
        expect(view.shared).toEqual(['FixtureLeading']);
        const descent = view.patterns.find((p) => p.name === 'FixtureDescentWithAGuide')!;
        expect(descent.constraints).toEqual([
            { kind: 'BEFORE', a: 'the offer to lead', b: 'the descent', order: 'TELLING' },
            { kind: 'DISTINCT', a: 'the traveller', b: 'the one who leads' },
        ]);
        const inCommedia = descent.works.find((w) => w.work === 'commedia')!;
        expect(inCommedia.witnessCount).toBe(1);
        const [offer, down] = inCommedia.witnesses[0].passages;
        expect(offer).toMatchObject({ step: 'the offer to lead', citation: 'Inf. 1.113', quote: 'Thou follow me, and I will be thy guide', gloss: 'Virgil offers to lead Dante.' });
        expect(offer.before.length + offer.after.length).toBeGreaterThan(0);
        expect(offer.before.length).toBeLessThanOrEqual(300);
        expect(down.citation).toBe('Inf. 3.3');
        // The Odyssey is covered whole: the absence reads NOT_FOUND. The Commedia is not, and the escort is not found in
        // its two covered units: NOT_FOUND_IN_REVIEWED, beside the work's own count of what is covered (hazard 12, D112).
        expect(descent.works.find((w) => w.work === 'odyssey')).toMatchObject({ witnessCount: 0, absent: 'NOT_FOUND' });
        const escort = view.patterns.find((p) => p.name === 'FixtureEscortOfTheDead')!;
        expect(escort.works.find((w) => w.work === 'commedia')).toMatchObject({ witnessCount: 0, absent: 'NOT_FOUND_IN_REVIEWED' });
        expect(escort.works.find((w) => w.work === 'odyssey')!.witnesses[0].passages[0].citation).toMatch(/^Butler XXIV ¶/);
    });
});

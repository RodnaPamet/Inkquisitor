/**
 * Every export imports back (Phase 1.3), whatever relations one element holds (audit A-116). The export writes every
 * relation an element stores in that element's file, and nothing caps how many one element holds, so the import may
 * not cap a file more narrowly than the export caps a book: a protagonist related to 201 others exported a bundle the
 * import refused whole. The import's bound is the export's, counted across the bundle (`TOO_MANY_RELATIONS`).
 */
jest.mock('@/app-layer/schemas/bible-transfer', () => ({ ...jest.requireActual('@/app-layer/schemas/bible-transfer') }));

import { bibleBundleZip } from '@/app-layer/usecases/bible-export';
import { parseBuiltInBundle } from '@/app-layer/usecases/bible-import';
import type { BibleBundle, BundleElement } from '@/lib/bible/bundle-format';
import { AppError } from '@/lib/errors/types';

type Transfer = typeof import('@/app-layer/schemas/bible-transfer');
const transfer = jest.requireMock<Transfer>('@/app-layer/schemas/bible-transfer');
const realMax = transfer.BUNDLE_MAX_RELATIONS;
afterEach(() => Object.assign(transfer, { BUNDLE_MAX_RELATIONS: realMax }));

// The verdicts are counts and refusals; the timeout only has to outlast a loaded machine doing the work.
jest.setTimeout(120_000);

const character = (slug: string, relations: BundleElement['relations'] = []): BundleElement => ({
    kind: 'CHARACTER',
    name: slug,
    slug,
    status: 'DRAFT',
    customLabel: null,
    orderRank: null,
    summary: null,
    fields: new Map(),
    relations,
});

/** One hub related to `n` others, from the hub's own file (as the export writes a relation, from the end storing it). */
function hubBundle(n: number): BibleBundle {
    const others = Array.from({ length: n }, (_, i) => character(`other-${i}`));
    const hub = character('hub', others.map((o) => ({ type: 'related_to', to: o.slug, note: null })));
    return { book: { title: 'Hub', logline: null, genre: null, audience: null, targetLength: null, stage: 'CONCEPT' }, elements: [hub, ...others] };
}

async function refusalOf(bytes: Uint8Array): Promise<unknown> {
    try {
        await parseBuiltInBundle(bytes);
        return 'parsed';
    } catch (err) {
        if (err instanceof AppError) return err.details;
        throw err;
    }
}

it('imports back the bundle of an element holding more than 200 relations', async () => {
    expect(await refusalOf(bibleBundleZip(hubBundle(201)))).toBe('parsed');
});

it('refuses a bundle declaring more relations than a book’s export may hold, counted across its files', async () => {
    Object.assign(transfer, { BUNDLE_MAX_RELATIONS: 150 });
    // 100 from each of two hubs: no file passes the bound, the bundle does.
    const a = hubBundle(100);
    const b = character('hub-b', a.elements.slice(1).map((o) => ({ type: 'related_to', to: o.slug, note: null })));
    const bundle: BibleBundle = { ...a, elements: [...a.elements, b] };
    expect(await refusalOf(bibleBundleZip(bundle))).toMatchObject({
        reason: 'BUNDLE_REFUSED',
        problems: expect.arrayContaining([expect.objectContaining({ reason: 'TOO_MANY_RELATIONS' })]),
    });
});

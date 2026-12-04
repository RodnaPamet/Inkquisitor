/**
 * Materials test helpers (Phase 6.3): a fake model that drafts as the stub does (each answer's first sentence, cited),
 * and one row of each materials table for a book and its workspace, carrying a caller's marker. Through the product's
 * own usecases; nothing reaches a network.
 */
import type { WorkspaceRequestContext } from '@/app-layer/types';
import { createQueryVariant, draftAuthorBio, draftMaterial, getAuthorBio, getMaterialsPage, saveAuthorBioAnswers, saveMaterialAnswers, type MaterialsDeps } from '@/app-layer/usecases/materials';
import { stubMaterialAnswer } from '@/lib/ai/model-stub';
import { defaultMaterialDrafter } from '@/lib/materials/model-seam';
import { fakeAnthropic, setFakeApiKey, type FakeAnthropic } from './fake-anthropic';

/** A model that answers as the stub does, plus whatever `extra` adds to each answer. */
export function materialModel(extra: (body: Record<string, unknown>) => Array<Record<string, unknown>> = () => []): FakeAnthropic {
    return fakeAnthropic([
        {
            kind: 'repeat',
            turn: {
                kind: 'respond',
                answer: (body) => ({ kind: 'text', text: JSON.stringify({ items: [...(stubMaterialAnswer(body)?.items ?? []), ...extra(body)] }), usage: { input_tokens: 800, output_tokens: 120 } }),
            },
        },
    ]);
}

/** Drafting deps over a fake model: the record gate mounted, the minute uncharged. */
export function materialDeps(api: FakeAnthropic, more: Partial<MaterialsDeps> = {}): MaterialsDeps {
    return { drafter: (c, k) => defaultMaterialDrafter(c, k, { fetch: api.fetch }), gate: () => ({ mounted: true, recordKind: 'structural' }), charge: () => undefined, ...more };
}

/**
 * A query letter (answers, a drafted version), one agent's variant, and the workspace's author bio (answers and a
 * drafted version), each carrying `mark`.
 */
export async function seedMaterials(ctx: WorkspaceRequestContext, bookId: string, mark: string): Promise<{ variantId: string }> {
    const undo = setFakeApiKey();
    try {
        const deps = materialDeps(materialModel());
        await saveMaterialAnswers(ctx, bookId, 'QUERY_LETTER', {
            answers: [
                { key: 'hook', text: `Wren ${mark} must choose between her village and her brother.` },
                { key: 'stakes', text: `If she chooses wrong, the ${mark} village drowns.` },
            ],
        });
        const card = (await getMaterialsPage(ctx, bookId, deps)).materials.find((m) => m.kind === 'QUERY_LETTER');
        if (!card?.draft.available) throw new Error('the materials fixture cannot draft its query letter');
        await draftMaterial(ctx, bookId, 'QUERY_LETTER', { confirmWorstCaseMicroUsd: card.draft.worstMicroUsd }, deps);
        const variant = await createQueryVariant(ctx, bookId, { agentName: `Agent ${mark}`, personalLine: `I heard your talk on ${mark} rivers.` });
        await saveAuthorBioAnswers(ctx, { answers: [{ key: 'credentials', text: `Maren ${mark} worked for twenty years as a river engineer.` }] });
        const bio = await getAuthorBio(ctx, deps);
        if (!bio.draft.available) throw new Error('the materials fixture cannot draft the author bio');
        await draftAuthorBio(ctx, { confirmWorstCaseMicroUsd: bio.draft.worstMicroUsd }, deps);
        return { variantId: variant.id };
    } finally {
        undo();
    }
}

/**
 * POST …/books/:bookId/materials/query-letters — a named query letter for one agent `{ agentName, personalLine }`
 *     (Phase 6.3, D40; `bible.edit`), a variant of the query letter's newest version. 400 AGENT_NAME_REQUIRED; 409
 *     NO_QUERY_LETTER, VARIANTS_FULL. The variants are listed on the Materials page.
 */
import { NextResponse } from 'next/server';
import { withApiErrorHandling } from '@/lib/errors/api';
import { readJsonBody } from '@/lib/http/json-body';
import { requirePermission } from '@/lib/security/permission-middleware';
import { QueryVariantCreateInput } from '@/app-layer/schemas/materials';
import { createQueryVariant } from '@/app-layer/usecases/materials';

type Params = { workspaceSlug: string; bookId: string };

export const POST = withApiErrorHandling(
    requirePermission<Params>('bible.edit', async (req, { params }, ctx) => NextResponse.json({ variant: await createQueryVariant(ctx, params.bookId, QueryVariantCreateInput.parse(await readJsonBody(req))) })),
);

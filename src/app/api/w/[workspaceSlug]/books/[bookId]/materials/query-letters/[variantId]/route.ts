/**
 * PATCH  …/books/:bookId/materials/query-letters/:variantId — edit a per-agent query letter `{ expectedVersion,
 *        agentName, personalLine, rebase? }` (Phase 6.3, D40; `bible.edit`). 409 VERSION_CONFLICT.
 * DELETE …/books/:bookId/materials/query-letters/:variantId — delete it (`bible.edit`).
 */
import { NextResponse } from 'next/server';
import { withApiErrorHandling } from '@/lib/errors/api';
import { readJsonBody } from '@/lib/http/json-body';
import { requirePermission } from '@/lib/security/permission-middleware';
import { QueryVariantUpdateInput } from '@/app-layer/schemas/materials';
import { deleteQueryVariant, updateQueryVariant } from '@/app-layer/usecases/materials';

type Params = { workspaceSlug: string; bookId: string; variantId: string };

export const PATCH = withApiErrorHandling(
    requirePermission<Params>('bible.edit', async (req, { params }, ctx) =>
        NextResponse.json({ variant: await updateQueryVariant(ctx, params.bookId, params.variantId, QueryVariantUpdateInput.parse(await readJsonBody(req))) }),
    ),
);

export const DELETE = withApiErrorHandling(requirePermission<Params>('bible.edit', async (_req, { params }, ctx) => NextResponse.json(await deleteQueryVariant(ctx, params.bookId, params.variantId))));

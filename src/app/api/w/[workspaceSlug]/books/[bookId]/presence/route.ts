/**
 * POST /api/w/:ws/books/:bookId/presence { subject } — "I have this open"; answers who else does (`bible.view`; Phase
 * 7.3, D46). A POST so its body names the subject, never a URL; a heartbeat every 20 seconds, ids only in the store.
 */
import { NextResponse } from 'next/server';
import { withApiErrorHandling } from '@/lib/errors/api';
import { readJsonBody } from '@/lib/http/json-body';
import { requirePermission } from '@/lib/security/permission-middleware';
import { PresenceInput } from '@/app-layer/schemas/collaboration';
import { recordPresence } from '@/app-layer/usecases/presence';

type Params = { workspaceSlug: string; bookId: string };

export const POST = withApiErrorHandling(
    requirePermission<Params>('bible.view', async (req, { params }, ctx) => NextResponse.json(await recordPresence(ctx, params.bookId, PresenceInput.parse(await readJsonBody(req)).subject))),
);

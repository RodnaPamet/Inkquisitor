/**
 * GET …/assets/versions/:versionId/preview/:file (Phase 14.5; `bible.view`): one file of a preview, by its name on the
 * list. Its name is the hash of its bytes, which was asked of them just now, so a browser may keep it for good, for the
 * person who read it alone. The type is one of three and never the file's own word.
 */
import { NextResponse } from 'next/server';
import { withApiErrorHandling } from '@/lib/errors/api';
import { requirePermission } from '@/lib/security/permission-middleware';
import { readAssetPreviewFile } from '@/app-layer/usecases/asset-previews';

type Params = { workspaceSlug: string; bookId: string; versionId: string; file: string };

export const GET = withApiErrorHandling(
    requirePermission<Params>('bible.view', async (_req, { params }, ctx) => {
        const { bytes, contentType } = await readAssetPreviewFile(ctx, params.bookId, params.versionId, params.file);
        return new NextResponse(new Uint8Array(bytes), { headers: { 'Content-Type': contentType, 'Content-Length': String(bytes.length), 'X-Content-Type-Options': 'nosniff', 'Cache-Control': 'private, max-age=31536000, immutable' } });
    }),
);

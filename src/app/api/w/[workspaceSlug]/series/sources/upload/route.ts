/**
 * POST …/series/sources/upload — upload a source into the workspace's series library (Phase 4.0, D26, `bible.edit`), as
 * a book's upload: the body is the file, bounded (413), its name in the `x-source-filename` header. 201 with the source
 * and its cost estimate.
 *
 * Its own path, apart from the library's GET (`…/series/sources`), because the proxy does not run for it (owner
 * decision 10, src/proxy.ts): Next never copies its body before this handler runs, so the upload is admitted
 * (`withSourceUpload`) before its first byte is read. A path the proxy skips holds no read handler.
 */
import { NextResponse } from 'next/server';
import { withApiErrorHandling } from '@/lib/errors/api';
import { requirePermission } from '@/lib/security/permission-middleware';
import { withSourceUpload } from '@/lib/sources/upload-admission';
import { filenameFromHeader, SOURCE_FILENAME_HEADER } from '@/app-layer/schemas/sources';
import { uploadSource } from '@/app-layer/usecases/source-library';

type Params = { workspaceSlug: string };

export const POST = withApiErrorHandling(
    requirePermission<Params>('bible.edit', async (req, _route, ctx) => {
        const source = await withSourceUpload(req, ctx.workspaceId, (bytes) => uploadSource(ctx, { kind: 'series' }, { bytes, filename: filenameFromHeader(req.headers.get(SOURCE_FILENAME_HEADER)) }));
        return NextResponse.json({ source }, { status: 201 });
    }),
);

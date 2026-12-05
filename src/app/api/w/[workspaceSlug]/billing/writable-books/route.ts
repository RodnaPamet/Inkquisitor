/**
 * PUT /api/w/:workspaceSlug/billing/writable-books — choose which books stay writable while the workspace holds more
 * than its plan allows (`workspace.billing`, OWNER; the 7.1 review, #97). Body: `{ bookIds: string[] }`, 1 to the plan's
 * book limit. Answers the books with whether each is writable now. 409 WITHIN_PLAN when every book is writable; 400
 * NO_BOOKS_NAMED / TOO_MANY_BOOKS; 404 for a book the workspace does not hold.
 */
import { NextResponse } from 'next/server';
import { z } from 'zod';
import { withApiErrorHandling } from '@/lib/errors/api';
import { readJsonBody } from '@/lib/http/json-body';
import { requirePermission } from '@/lib/security/permission-middleware';
import { setWritableBooks } from '@/app-layer/usecases/billing';

const Body = z.object({ bookIds: z.array(z.string().min(1).max(64)).max(200) }).strict();

export const PUT = withApiErrorHandling(
    requirePermission('workspace.billing', async (req, _args, ctx) => {
        const { bookIds } = Body.parse(await readJsonBody(req));
        return NextResponse.json({ writableBooks: await setWritableBooks(ctx, { bookIds }) });
    }),
);

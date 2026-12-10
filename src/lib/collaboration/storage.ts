/**
 * Collaboration's author text, sanitised for storage (Phase 7.3, D46): a comment's body is plain paragraphs
 * (`plainBlock`), an editor question one line (`plainLine`, in its usecase). Bounded after sanitising (the stored
 * value, not the raw input). Encrypted at rest by the manifest (`encrypted-fields.ts`), never logged, never sent to a
 * model.
 */
import { plainBlock } from '@/lib/bible/text';
import { COMMENT_BODY_MAX } from './vocabulary';

/** A comment's body as stored, or '' when nothing is left (the caller refuses an empty one). */
export function sanitiseCommentBody(body: string): string {
    return plainBlock(body);
}

export function commentBodyTooLong(stored: string): boolean {
    return stored.length > COMMENT_BODY_MAX;
}

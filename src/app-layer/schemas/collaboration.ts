/**
 * Phase 7.3 (D46): the collaboration API's request shapes (Zod, strict). Bounds are the vocabulary's; the usecases ask
 * them again.
 */
import { z } from 'zod';
import {
    COLLABORATOR_KINDS,
    COMMENT_BODY_MAX,
    COMMENT_SUBJECT_TYPES,
    EDITOR_QUESTION_TEXT_MAX,
    INVITE_BOOKS_MAX,
    INVITE_TTL_DAYS_MAX,
    SHARE_LINK_TTL_DAYS_MAX,
    SHARE_SUBJECTS,
} from '@/lib/collaboration/vocabulary';

const RAW = 4;
const Id = z.string().min(1).max(64);

export const CreateInviteInput = z
    .object({
        email: z.string().min(3).max(320),
        kind: z.enum(COLLABORATOR_KINDS),
        bookIds: z.array(Id).min(1).max(INVITE_BOOKS_MAX),
        days: z.number().int().min(1).max(INVITE_TTL_DAYS_MAX).optional(),
    })
    .strict();

export const CollaboratorBooksInput = z.object({ bookIds: z.array(Id).min(1).max(INVITE_BOOKS_MAX) }).strict();

export const RedeemInviteInput = z.object({ token: z.string().min(1).max(64) }).strict();

export const CommentSubjectInput = z.object({ type: z.enum(COMMENT_SUBJECT_TYPES), id: Id }).strict();

export const CreateThreadInput = z.object({ subject: CommentSubjectInput, body: z.string().min(1).max(COMMENT_BODY_MAX * RAW) }).strict();

export const CommentBodyInput = z.object({ body: z.string().min(1).max(COMMENT_BODY_MAX * RAW) }).strict();

export const ThreadStateInput = z.object({ resolved: z.boolean() }).strict();

export const QueueEditorQuestionInput = z
    .object({ elementId: Id, fieldKey: z.string().regex(/^[a-z][a-z0-9_]{0,63}$/), text: z.string().min(1).max(EDITOR_QUESTION_TEXT_MAX * RAW) })
    .strict();

export const CreateShareLinkInput = z
    .object({
        subject: z.enum(SHARE_SUBJECTS),
        mapKind: z.string().min(1).max(32).optional(),
        days: z.number().int().min(1).max(SHARE_LINK_TTL_DAYS_MAX).optional(),
        includeRelationNotes: z.boolean().optional(),
        includeStickyNotes: z.boolean().optional(),
    })
    .strict();

export const OpenShareInput = z.object({ token: z.string().min(1).max(64) }).strict();

export const PresenceInput = z.object({ subject: z.string().min(1).max(80) }).strict();

/**
 * The engine routes' request shapes (Phase 13.2). Strict: an unknown member is a 400. Lengths are bounded before
 * anything is read further; what a path may be is `cleanRootPath`'s to say, so that its refusal names a reason.
 */
import { z } from 'zod';
import { TOOLS } from '@/lib/tools/contract';
import { APPROVAL_DECISIONS, FILES_NAMED_MAX, ROOT_PATH_MAX_CHARS } from '@/lib/tools/run-vocabulary';

export const GameProjectLinkInput = z.strictObject({
    tool: z.enum(TOOLS),
    /** The engine project's folder, as a full path. */
    rootPath: z.string().max(ROOT_PATH_MAX_CHARS * 4),
});

const sha256 = z.string().regex(/^[0-9a-f]{64}$/);

export const ToolCallDecisionInput = z.strictObject({
    decision: z.enum(APPROVAL_DECISIONS),
    /** What the page showed. Another command, or another state, is PLAN_CHANGED. */
    commandSha256: sha256,
    stateSha256: sha256,
    /** What the page said a copy of the project would hold, where the call needs one: the yes is to that size too. */
    checkpointBytes: z.int().min(0).optional(),
    /** Only for a call that is exactly BUILD: a yes for the rest of this run. */
    forRun: z.boolean().optional(),
});

export const RunListQuery = z.strictObject({ project: z.string().min(1).max(64).optional() });

export const AgentRunStartInput = z.strictObject({ projectLinkId: z.string().min(1).max(64) });

/** What may stand in the project's own folder (the bible comes after the first yes), and whether its files are trusted (13.6; left out, that stays as it is). */
export const ProjectFolderInput = z.strictObject({ filesAllowed: z.boolean(), bibleAllowed: z.boolean(), filesTrusted: z.boolean().optional() });

/** Where copies of the project go; null: the app's own data. */
export const CheckpointFolderInput = z.strictObject({ folder: z.string().max(ROOT_PATH_MAX_CHARS * 4).nullable() });

const ROLLBACK_CHOICES = ['KEEP_MINE', 'PUT_BACK'] as const;
export const RunRollbackInput = z.discriminatedUnion('do', [
    /** What would going back do? With no id: the newest batch of the run that changed anything. */
    z.strictObject({ do: z.literal('LOOK'), checkpointId: z.string().min(1).max(64).optional() }),
    /** Go back, as it was shown. */
    z.strictObject({
        do: z.literal('GO_BACK'),
        checkpointId: z.string().min(1).max(64),
        /** What the page showed. Anything else is PLAN_CHANGED. */
        previewSha256: sha256,
        /** What the copy of now would hold, as shown. */
        bytes: z.int().min(0),
        /** An answer for each file that is not as the batch left it. */
        files: z.record(z.string().min(1).max(4_096), z.enum(ROLLBACK_CHOICES)).refine((f) => Object.keys(f).length <= FILES_NAMED_MAX),
        /** And one for those the page could not list. */
        others: z.enum(ROLLBACK_CHOICES).nullable(),
    }),
]);

/** "Choose it myself" (Phase 13.4): a program's full path. */
export const ToolChoiceInput = z.strictObject({ tool: z.enum(TOOLS), path: z.string().max(ROOT_PATH_MAX_CHARS * 4) });

/** "Turn off", and its way back. */
export const ToolUseInput = z.strictObject({ use: z.boolean() });

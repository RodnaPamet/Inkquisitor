/**
 * The engine routes' request shapes (Phase 13.2). Strict: an unknown member is a 400. Lengths are bounded before
 * anything is read further; what a path may be is `cleanRootPath`'s to say, so that its refusal names a reason.
 */
import { z } from 'zod';
import { TOOLS } from '@/lib/tools/contract';
import { APPROVAL_DECISIONS, ROOT_PATH_MAX_CHARS } from '@/lib/tools/run-vocabulary';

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
    /** Only for a call that is exactly BUILD: a yes for the rest of this run. */
    forRun: z.boolean().optional(),
});

export const RunListQuery = z.strictObject({ project: z.string().min(1).max(64).optional() });

export const AgentRunStartInput = z.strictObject({ projectLinkId: z.string().min(1).max(64) });

/** What may stand in the project's own folder. The bible comes after the first yes. */
export const ProjectFolderInput = z.strictObject({ filesAllowed: z.boolean(), bibleAllowed: z.boolean() });

/** "Choose it myself" (Phase 13.4): a program's full path. */
export const ToolChoiceInput = z.strictObject({ tool: z.enum(TOOLS), path: z.string().max(ROOT_PATH_MAX_CHARS * 4) });

/** "Turn off", and its way back. */
export const ToolUseInput = z.strictObject({ use: z.boolean() });

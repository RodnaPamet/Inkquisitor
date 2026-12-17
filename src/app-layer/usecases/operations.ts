/**
 * THE OPERATOR'S SWITCH FOR THE NIGHTLY INJECTION RED-TEAM (owner decisions, 2026-12-17).
 *
 * `.github/workflows/injection-redteam.yml` runs on its schedule only while the repository variable
 * `INJECTION_REDTEAM_ENABLED` is `true` (each night spends model credit: $2 a run by default). The owner chose to
 * flip it from inside the app, and chose who may: the OWNERs of ONE named workspace, `OPERATOR_WORKSPACE_ID`.
 *
 *   THE GATE (`assertOperator`): `workspace.manage` (only a full OWNER holds it: an EDITOR, a READER and every
 *   collaborator kind do not, `src/lib/permissions.ts`), asked with `assertPermission` so a refusal is audited, and
 *   then the workspace must BE the operator's. Any other workspace — or every workspace, while the variable is unset —
 *   is answered 404 exactly as a missing page is, never a 403 that says the feature exists.
 *
 *   read   the variable's state and the workflow's newest runs (`GET …/operations/injection-redteam`)
 *   set    `{ enabled }`: read first; unchanged, nothing is written or audited; changed, the variable is set and
 *          then OPERATIONS_INJECTION_REDTEAM_SET is audited with `{ enabled }` alone
 *
 * GitHub is reached only through `src/lib/operations/github-variables.ts` (the repository and host are constants
 * there). A failure is a 503 naming its code (`TOKEN_NOT_CONFIGURED`, `GITHUB_UNAUTHORIZED`, `GITHUB_FORBIDDEN`,
 * `GITHUB_UNAVAILABLE`); the token is never logged, audited, returned or quoted.
 */
import { z } from 'zod';
import { env } from '@/env';
import type { WorkspaceRequestContext } from '@/app-layer/types';
import { logEvent } from '@/app-layer/events/audit';
import { assertPermission } from '@/app-layer/policies/permission.policy';
import { NotFoundError, ServiceUnavailableError } from '@/lib/errors/types';
import { createGithubOperations, GithubOperationsError, type GithubOperations } from '@/lib/operations/github-variables';
import { isOperationsFailure, type InjectionRedteamView, type OperationsFailure } from '@/lib/operations/view';

export interface OperationsDeps {
    /** The GitHub seam; the tests hand a fake. Default: the real client over `GITHUB_OPERATIONS_TOKEN`. */
    github?: GithubOperations;
}

/**
 * Is this context the operator's: a full OWNER (`workspace.manage`, never a collaborator) of `OPERATOR_WORKSPACE_ID`?
 * Pure (no audit row): the pages and the settings link ask it; every usecase asks `assertOperator`.
 */
export function isOperatorContext(ctx: WorkspaceRequestContext): boolean {
    const operator = env.OPERATOR_WORKSPACE_ID?.trim();
    if (!operator) return false;
    return ctx.permissions.workspace.manage && !ctx.collaboratorKind && ctx.workspaceId === operator;
}

async function assertOperator(ctx: WorkspaceRequestContext): Promise<void> {
    await assertPermission(ctx, 'workspace.manage');
    if (!isOperatorContext(ctx)) throw new NotFoundError('Not found.');
}

function githubOf(deps: OperationsDeps): GithubOperations {
    return deps.github ?? createGithubOperations(env.GITHUB_OPERATIONS_TOKEN?.trim() || undefined);
}

function unavailable(code: OperationsFailure): ServiceUnavailableError {
    return new ServiceUnavailableError('The injection red-team switch cannot be reached just now.', { reason: code });
}

/** GitHub's failures as the 503 the page words; anything else is rethrown as it is. */
async function viaGithub<T>(work: () => Promise<T>): Promise<T> {
    try {
        return await work();
    } catch (err) {
        if (err instanceof GithubOperationsError) throw unavailable(err.code);
        throw err;
    }
}

/** The code of a 503 this module threw, for a page that renders it rather than failing; null for anything else. */
export function operationsFailureOf(err: unknown): OperationsFailure | null {
    if (!(err instanceof ServiceUnavailableError)) return null;
    const reason = (err.details as { reason?: unknown } | undefined)?.reason;
    return isOperationsFailure(reason) ? reason : null;
}

export async function getInjectionRedteam(ctx: WorkspaceRequestContext, deps: OperationsDeps = {}): Promise<InjectionRedteamView> {
    await assertOperator(ctx);
    const github = githubOf(deps);
    return viaGithub(async () => {
        const [variable, runs] = await Promise.all([github.readVariable(), github.listRuns()]);
        return { enabled: variable.enabled, runs };
    });
}

const SetInput = z.object({ enabled: z.boolean() }).strict();

export async function setInjectionRedteam(ctx: WorkspaceRequestContext, input: unknown, deps: OperationsDeps = {}): Promise<InjectionRedteamView> {
    await assertOperator(ctx);
    const { enabled } = SetInput.parse(input);
    const github = githubOf(deps);
    return viaGithub(async () => {
        const current = await github.readVariable();
        // Unchanged (an absent variable already reads as off): nothing is written and nothing is audited.
        if (current.enabled !== enabled) {
            await github.writeVariable(enabled, current.exists);
            // After the write succeeded: the switch's new value and nothing else (no token, no URL, no person).
            await logEvent(ctx, { action: 'OPERATIONS_INJECTION_REDTEAM_SET', entityType: 'Operations', entityId: null, details: { enabled } });
        }
        const runs = await github.listRuns();
        return { enabled, runs };
    });
}

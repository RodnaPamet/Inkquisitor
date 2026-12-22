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
 *   is answered 404 exactly as a missing page is, never a 403 that says the feature exists. The PUT route asks it
 *   BEFORE it reads the body, so another workspace's OWNER is a 404 whatever it sends.
 *
 *   read   the variable's state and the workflow's newest runs (`GET …/operations/injection-redteam`)
 *   set    `{ enabled }`, UNDER THE SWITCH'S LOCK (`src/lib/operations/switch-lock.ts`, one fixed key): read;
 *          unchanged, nothing is written or audited; changed, the variable is set and then
 *          OPERATIONS_INJECTION_REDTEAM_SET is audited with `{ enabled }` alone; then the variable is READ AGAIN and
 *          that is the answer, never the value asked for. An audit row that cannot be written after GitHub accepted
 *          the change is logged (`OPERATIONS_AUDIT_FAILED`, ids and the value) and counted, and the re-read still
 *          answers: a change that was made is never reported as one that was not. A change waiting past the lock's
 *          wait is 409 SWITCH_BUSY; a lock store that fails is 503 LOCK_UNAVAILABLE (fail closed).
 *
 * The runs are listed after the variable, outside the lock, and a failure there never fails the answer: the view
 * carries `runs: []` and `runsFailure` naming the code (a write that succeeded is never reported as a 503).
 *
 * GitHub is reached only through `src/lib/operations/github-variables.ts` (the repository and host are constants
 * there). A failure is a 503 naming its code (`TOKEN_NOT_CONFIGURED`, `GITHUB_UNAUTHORIZED`, `GITHUB_FORBIDDEN`,
 * `GITHUB_UNAVAILABLE`); the token is never logged, audited, returned or quoted.
 */
import { metrics, type Counter } from '@opentelemetry/api';
import { z } from 'zod';
import { env } from '@/env';
import type { WorkspaceRequestContext } from '@/app-layer/types';
import { logEvent } from '@/app-layer/events/audit';
import { assertPermission } from '@/app-layer/policies/permission.policy';
import { ConflictError, NotFoundError, ServiceUnavailableError } from '@/lib/errors/types';
import { logger } from '@/lib/observability/logger';
import { createGithubOperations, GithubOperationsError, type GithubOperations } from '@/lib/operations/github-variables';
import { SwitchBusyError, SwitchLockUnavailableError, withSwitchLock, type SwitchLockOptions } from '@/lib/operations/switch-lock';
import { isOperationsFailure, type InjectionRedteamView, type OperationsFailure } from '@/lib/operations/view';

export interface OperationsDeps {
    /** The GitHub seam; the tests hand a fake. Default: the real client over `GITHUB_OPERATIONS_TOKEN`. */
    github?: GithubOperations;
    /** The switch's lock; the tests hand a store and a clock. Default: the process's store (Redis in production). */
    lock?: SwitchLockOptions;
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

/** The gate every verb asks first; the PUT route asks it before reading the body. */
export async function assertOperator(ctx: WorkspaceRequestContext): Promise<void> {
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

/** The workflow's runs, or none and why: a runs failure never fails the variable's answer. */
async function runsOf(github: GithubOperations): Promise<Pick<InjectionRedteamView, 'runs' | 'runsFailure'>> {
    try {
        return { runs: await github.listRuns(), runsFailure: null };
    } catch (err) {
        if (err instanceof GithubOperationsError) return { runs: [], runsFailure: err.code };
        throw err;
    }
}

export async function getInjectionRedteam(ctx: WorkspaceRequestContext, deps: OperationsDeps = {}): Promise<InjectionRedteamView> {
    await assertOperator(ctx);
    const github = githubOf(deps);
    const [variable, runs] = await Promise.all([viaGithub(() => github.readVariable()), runsOf(github)]);
    return { enabled: variable.enabled, ...runs };
}

const SetInput = z.object({ enabled: z.boolean() }).strict();

/** The code of an audit row that could not be written after GitHub accepted the change (log line and counter). */
export const OPERATIONS_AUDIT_FAILED = 'OPERATIONS_AUDIT_FAILED';
let auditFailures: Counter | null = null;

/**
 * The change's audit row. GitHub has already accepted the change when this runs, so a failure here (a database blip,
 * the chain's append) must not answer "could not be changed" for a change that was made: it is logged with ids and a
 * code (who, where, the new value: what the row would have said), counted, and the set goes on to its re-read.
 */
async function auditTheChange(ctx: WorkspaceRequestContext, enabled: boolean): Promise<void> {
    try {
        await logEvent(ctx, { action: 'OPERATIONS_INJECTION_REDTEAM_SET', entityType: 'Operations', entityId: null, details: { enabled } });
    } catch (err) {
        auditFailures ??= metrics.getMeter('inkquisitor').createCounter('operations.injection_redteam.audit_failed', {
            description: 'Red-team switch changes GitHub accepted whose audit row could not be written',
            unit: '1',
        });
        auditFailures.add(1);
        logger.error('operations.injection_redteam_audit_failed', {
            component: 'operations',
            code: OPERATIONS_AUDIT_FAILED,
            workspaceId: ctx.workspaceId,
            userId: ctx.userId,
            enabled,
            errorName: err instanceof Error ? err.name : 'unknown',
        });
    }
}

export async function setInjectionRedteam(ctx: WorkspaceRequestContext, input: unknown, deps: OperationsDeps = {}): Promise<InjectionRedteamView> {
    await assertOperator(ctx);
    const { enabled } = SetInput.parse(input);
    const github = githubOf(deps);
    let state: boolean;
    try {
        state = await withSwitchLock(async () => {
            const current = await viaGithub(() => github.readVariable());
            // Unchanged (an absent variable already reads as off): nothing is written and nothing is audited.
            if (current.enabled === enabled) return current.enabled;
            await viaGithub(() => github.writeVariable(enabled, current.exists));
            // After the write succeeded: the switch's new value and nothing else (no token, no URL, no person).
            await auditTheChange(ctx, enabled);
            // The answer is what GitHub holds now. A re-read that fails after a write GitHub accepted answers the
            // written value rather than a 503 for a change that was made (a reload shows the truth).
            try {
                return (await github.readVariable()).enabled;
            } catch (err) {
                if (err instanceof GithubOperationsError) return enabled;
                throw err;
            }
        }, deps.lock);
    } catch (err) {
        if (err instanceof SwitchBusyError) throw new ConflictError('Another change of the switch is in progress.', { reason: 'SWITCH_BUSY' });
        if (err instanceof SwitchLockUnavailableError) throw unavailable('LOCK_UNAVAILABLE');
        throw err;
    }
    return { enabled: state, ...(await runsOf(github)) };
}

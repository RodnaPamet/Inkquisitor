/**
 * The RLS tripwire and the list of workspace-scoped models.
 *
 * A leaf module (no import of the client) so `src/lib/db.ts` can compose the
 * tripwire onto the client it builds while `./rls-middleware.ts` imports
 * that client. See `./rls-middleware.ts` for the whole RLS story.
 *
 * Lifted from inflect-compliance's `src/lib/db/rls-middleware.ts` (the
 * tripwire half; see docs/carve-manifest.md).
 */
import { Prisma } from '@prisma/client';
import { logger } from '@/lib/observability/logger';
import { getDbContext } from './db-context';

// ─── Workspace-scoped models ────────────────────────────────────────

/**
 * Every model with a `workspaceId` column, read from Prisma's datamodel so it
 * cannot drift from the schema, plus `Workspace` itself (scoped on its id).
 * This is the denominator of the tripwire and of both RLS coverage tests.
 */
export function workspaceScopedModelNames(): string[] {
    const direct = Prisma.dmmf.datamodel.models
        .filter((m) => m.fields.some((f) => f.name === 'workspaceId'))
        .map((m) => m.name);
    return ['Workspace', ...direct];
}

export const WORKSPACE_SCOPED_MODELS: ReadonlySet<string> = new Set(workspaceScopedModelNames());

/**
 * The models that are deliberately NOT workspace-scoped, each with the reason.
 * Every model is one or the other: the RLS coverage tests
 * (tests/guards/rls-migration-coverage.test.ts,
 * tests/integration/rls-coverage.test.ts) fail for a model that has no
 * `workspaceId` and is not listed here, so a new table cannot dodge row-level
 * security by simply leaving the column out. Adding an entry is a review
 * decision: it says no workspace's data can ever live in that table.
 */
export const GLOBAL_MODELS: Readonly<Record<string, string>> = Object.freeze({
    User: 'A person exists before and across workspaces; app_user may SELECT only id, name and email (member lists), and write nothing.',
    Account: 'An OAuth identity of a person; read on the plain client by sign-in only (app_user holds no grant).',
    VerificationToken: 'An email-verification token keyed by address, before any workspace is known (app_user holds no grant).',
    PasswordResetToken: 'A password reset link\'s SHA-256 (Phase 7.2, D44): the person asking is signed out, so no workspace is known; read and written only through runWithoutRls (reason auth-identity) by the reset flow (app_user holds no grant).',
    EmailPreference: 'A person\'s choice about one lifecycle email category (Phase 7.2, D44): theirs across every workspace, and changed from an unsubscribe link with no session; a category code and a boolean, read and written only through runWithoutRls (reason email-preferences) (app_user holds no grant).',
    UserSession: 'A signed-in browser of a person, who may reach several workspaces (app_user holds no grant).',
    PurgedWorkspace: 'The platform\'s record that a workspace was purged (Phase 5.H-a addendum A): a workspace id and a date, never its name or data; written only by the workspace purge as the owning role, append-only, and app_user holds no grant.',
    StripeEvent: 'A Stripe webhook event already applied (Phase 7.1, D43): its id and type code, never its payload; an event names a customer before its workspace is known, so it is written only through runWithoutRls (reason billing) by the webhook, in the transaction that applies it (app_user holds no grant).',
    StripeCustomerCleanup: 'A Stripe customer still to be deleted at Stripe after its workspace was purged (7.1 review, #98): the customer id, an attempt count and an error code, never a person or an amount; the workspace is gone, so it is written and read only through runWithoutRls (reason billing) by the workspace purge (app_user holds no grant).',
    JobCursor: 'Where a multi-workspace job\'s discovery stopped last tick (Phase 4.H-b): a job name and a workspace id, never a workspace\'s data; read and written only through runWithoutRls by the job\'s discovery (app_user holds no grant).',
});

const WRITE_OPERATIONS = new Set(['create', 'createMany', 'createManyAndReturn', 'update', 'updateMany', 'delete', 'deleteMany', 'upsert']);

/** Wire the observation-only tripwire onto a client (outermost extension). */
export function withRlsTripwire<T extends object>(client: T): T {
    return (client as { $extends: (cfg: unknown) => unknown }).$extends({
        name: 'rls-tripwire',
        query: {
            $allModels: {
                async $allOperations({
                    model,
                    operation,
                    args,
                    query,
                }: {
                    model: string;
                    operation: string;
                    args: unknown;
                    query: (a: unknown) => Promise<unknown>;
                }) {
                    if (WORKSPACE_SCOPED_MODELS.has(model)) {
                        const source = getDbContext()?.source;
                        if (!source) {
                            const fields = { component: 'rls-middleware', model, operation };
                            if (WRITE_OPERATIONS.has(operation)) {
                                logger.warn('rls-middleware.missing_workspace_context', fields);
                            } else {
                                logger.debug('rls-middleware.missing_workspace_context', fields);
                            }
                        }
                    }
                    return query(args);
                },
            },
        },
    }) as T;
}

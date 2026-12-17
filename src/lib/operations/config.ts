/**
 * The operations page's two settings (owner decisions, 2026-12-17), read as a pure function of the environment.
 *
 *   OPERATOR_WORKSPACE_ID    the ONE workspace whose OWNERs are the operator; unset, nobody is (every operations
 *                            route and page answers 404)
 *   GITHUB_OPERATIONS_TOKEN  a fine-grained GitHub token: this repository only, Variables read and write, Actions read
 *
 * Neither is required. A MALFORMED value — an id that is not a cuid (the slug pasted instead of the id is the likely
 * mistake), a token that is not a fine-grained `github_pat_…` — REFUSES TO START every process: `src/env.ts` checks
 * both against the patterns below, and every process (web, worker, exporter) loads it at start. Only the HALF-SET case
 * is softer: setting one without the other is a WARN at every start of a production process
 * (`productionConfigWarnings`), never a refusal, because the page is an owner's convenience and the workflow runs
 * without it.
 */

/** The environment as a plain record (declared here, not imported: `src/env.ts` imports this module, and must reach nothing else). */
type EnvRecord = Readonly<Record<string, string | undefined>>;

/** A workspace id: a cuid (`c` and 24 lowercase letters or digits). */
export const OPERATOR_WORKSPACE_ID_PATTERN = /^c[a-z0-9]{24}$/;

/** A fine-grained personal access token's shape. */
export const GITHUB_OPERATIONS_TOKEN_PATTERN = /^github_pat_[A-Za-z0-9_]{20,255}$/;

const present = (v: string | undefined): boolean => typeof v === 'string' && v.trim() !== '';

/** Fixed sentences naming settings, never a value. */
export function operationsConfigWarnings(e: EnvRecord): string[] {
    const id = present(e.OPERATOR_WORKSPACE_ID);
    const token = present(e.GITHUB_OPERATIONS_TOKEN);
    if (token && !id) return ['GITHUB_OPERATIONS_TOKEN is set without OPERATOR_WORKSPACE_ID: no workspace is the operator, so the operations page is a 404 for everyone and the token is never used.'];
    if (id && !token) return ['OPERATOR_WORKSPACE_ID is set without GITHUB_OPERATIONS_TOKEN: the operations page opens for that workspace\'s OWNERs but cannot read or change the injection red-team switch.'];
    return [];
}

/**
 * Every upload route (owner decision 10): the routes that read a large body, which the proxy does not run for, so that
 * Next never copies their bodies before they run. A template per route; tests/unit/platform/proxy-matcher.test.ts holds
 * this list equal to the routes it finds by what they call, so the E2E specs that ask each of them stay complete.
 */
export const UPLOAD_ROUTE_TEMPLATES = [
    '/api/w/[workspaceSlug]/books/[bookId]/exports/cover',
    '/api/w/[workspaceSlug]/books/[bookId]/import/bundle',
    '/api/w/[workspaceSlug]/books/[bookId]/import/concept-note',
    '/api/w/[workspaceSlug]/books/[bookId]/manuscript/import',
    '/api/w/[workspaceSlug]/books/[bookId]/manuscript/import/preview',
    '/api/w/[workspaceSlug]/books/[bookId]/research/briefs/[briefId]/sources',
    '/api/w/[workspaceSlug]/books/[bookId]/sources/upload',
    '/api/w/[workspaceSlug]/series/sources/upload',
] as const;

/** `template` with its segments filled: a workspace slug and record ids of the right shape. */
export function uploadPathOf(template: string, values: { workspaceSlug: string; bookId?: string; briefId?: string }): string {
    return template.replace('[workspaceSlug]', values.workspaceSlug).replace('[bookId]', values.bookId ?? 'cm4zq0k3t0000x8y2v7w1abcd').replace('[briefId]', values.briefId ?? 'cm4zq0k3t0000x8y2v7w1abce');
}

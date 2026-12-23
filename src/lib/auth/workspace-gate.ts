/**
 * The edge's workspace access gate: which workspace a request names, and
 * whether the session's JWT claims a membership in it.
 *
 * `/w/<slug>/…` (pages) and `/api/w/<slug>/…` (API) require `<slug>` to be in
 * the JWT's `memberships[]` — a membership's own slug, or the alias a workspace
 * provisioned before A-118 still answers to (`previousSlug`, collab-1;
 * src/lib/workspace/slug-alias.ts). A mismatch sends a page to `/no-workspace` and
 * answers an API request 403; no session at all sends a page to `/login` and
 * answers 401 (`src/proxy.ts`). The claim list is capped at
 * `MAX_JWT_MEMBERSHIPS`; when it was capped (`membershipsTruncated`), a slug
 * missing from it is deferred to the DB-backed server gate (`getWorkspaceCtx`,
 * the workspace layout) instead of denied.
 *
 * THE EDGE ONLY PRE-FILTERS. Every workspace route still resolves the
 * membership from the database before it touches data, and that check is the
 * authority. The edge decodes the cookie without running the `jwt` callback,
 * so a revoked session passes here and is refused there.
 *
 * ── WHICH SLUG ──────────────────────────────────────────────────────
 *
 * The same care as `src/lib/rate-limit/edge-tier.ts`: Next routes a dynamic
 * segment from the RAW path split on raw `/`, each param decoded on its own,
 * and runs the proxy when the raw or the decoded path matches. So the
 * gate collects the slug from EVERY spelling a route could read — the
 * per-segment decoded view, the fully decoded view (an encoded `%2F` becomes a
 * separator, `\` reads as `/`), and that view with `.`/`..` resolved — and
 * admits the request only when EVERY candidate is a slug the session holds.
 * `/w/mine/x%2F..%2F..%2Fw%2Ftheirs%2Fbooks` names `theirs` in one spelling,
 * so it is refused. The prefix match is case-insensitive (`/W/…`, `/%77/…`);
 * the slug match is exact, because slugs are stored lower-case and a route
 * looking up `Mine` finds nothing.
 *
 * Edge-safe and pure: no Next import, no Node import. Adapted from
 * inflect-compliance's `checkTenantAccess` in `src/lib/auth/guard.ts` (see
 * docs/carve-manifest.md).
 */
import type { WorkspaceRole } from '@/app-layer/types';

/** The JWT carries at most this many memberships, so the cookie stays bounded. */
export const MAX_JWT_MEMBERSHIPS = 50;

/** One workspace the session belongs to, as the JWT carries it. */
export interface MembershipClaim {
    slug: string;
    /**
     * collab-1 (audit A-118): the name-derived slug the workspace had before it was given a neutral one, which still
     * reaches it (`WorkspaceSlugAlias`, src/lib/workspace/slug-alias.ts). Absent for every workspace provisioned since.
     * The gate admits it as it admits `slug`; the server resolves it to the workspace and the layout moves the page on.
     */
    previousSlug?: string;
    workspaceId: string;
    role: WorkspaceRole;
}

export interface WorkspaceGateTarget {
    /** `api` when any spelling is under `/api/w/`, so a refusal is JSON rather than a redirect. */
    kind: 'page' | 'api';
    /** Every slug a spelling of the path names (deduplicated). `''` when a spelling names `/w/` with no slug. */
    slugs: string[];
}

export type WorkspaceGateResult = 'allow' | 'no_workspace_access' | 'cross_workspace';

function decodeSegment(segment: string): string {
    try {
        return decodeURIComponent(segment);
    } catch {
        return segment;
    }
}

function resolveDotSegments(segments: readonly string[]): string[] {
    const out: string[] = [];
    for (const segment of segments) {
        if (segment === '.') continue;
        if (segment === '..') {
            out.pop();
            continue;
        }
        out.push(segment);
    }
    return out;
}

/** The segment lists a route could be matched by, original case. */
export function workspacePathSpellings(rawPathname: string): string[][] {
    const params = rawPathname.split('/').filter((s) => s !== '').map(decodeSegment);
    const decoded = params.join('/').replace(/\\/g, '/').split('/').filter((s) => s !== '');
    return [params, decoded, resolveDotSegments(decoded)];
}

/** The workspace a path names, or null when no spelling is a workspace path. */
export function workspaceGateTarget(rawPathname: string): WorkspaceGateTarget | null {
    let kind: WorkspaceGateTarget['kind'] | null = null;
    const slugs = new Set<string>();
    for (const segments of workspacePathSpellings(rawPathname)) {
        const [first, second, third] = segments;
        if (first?.toLowerCase() === 'w') {
            kind ??= 'page';
            slugs.add(second ?? '');
        } else if (first?.toLowerCase() === 'api' && second?.toLowerCase() === 'w') {
            kind = 'api';
            slugs.add(third ?? '');
        }
    }
    return kind ? { kind, slugs: [...slugs] } : null;
}

/** The slugs one claim answers to: the workspace's own, and its alias from before A-118 while it has one. */
export function claimedSlugs(claim: Pick<MembershipClaim, 'slug' | 'previousSlug'>): string[] {
    return typeof claim.previousSlug === 'string' && claim.previousSlug !== '' ? [claim.slug, claim.previousSlug] : [claim.slug];
}

/** Whether the claims admit every slug the path names. */
export function checkWorkspaceAccess(
    slugs: readonly string[],
    memberships: readonly Pick<MembershipClaim, 'slug' | 'previousSlug'>[] | null | undefined,
    membershipsTruncated = false,
): WorkspaceGateResult {
    // A truncated list is never empty, so an empty one means no membership at all.
    if (!memberships || memberships.length === 0) return 'no_workspace_access';
    const held = new Set(memberships.flatMap(claimedSlugs));
    if (slugs.every((slug) => slug !== '' && held.has(slug))) return 'allow';
    // Not in a capped list: defer to the server gate rather than refuse a member.
    // An empty slug is never deferred: no workspace can be called that.
    if (membershipsTruncated && slugs.every((slug) => slug !== '')) return 'allow';
    return 'cross_workspace';
}

/**
 * One membership as the proxy reads it from a decoded cookie: the slugs the gate admits, and the workspace's id, which
 * keys its read budget (`src/proxy.ts`). The id is optional here because a cookie is data the edge did not write:
 * every claim the `jwt` callback has ever written carries it (`readMembershipClaims`), and one that does not keys no
 * budget of its own.
 */
export type GateMembershipClaim = Pick<MembershipClaim, 'slug' | 'previousSlug'> & Partial<Pick<MembershipClaim, 'workspaceId'>>;

/** A session's membership claims as the gate reads them from its cookie (`src/proxy.ts`). */
export interface GateClaims {
    readonly memberships: readonly GateMembershipClaim[] | null | undefined;
    readonly truncated: boolean;
}

/** The claims a decoded session token carries, read exactly as the proxy reads them for the gate. */
export function gateClaimsOf(token: { memberships?: readonly GateMembershipClaim[] | null; membershipsTruncated?: boolean | null }): GateClaims {
    return { memberships: Array.isArray(token.memberships) ? token.memberships : null, truncated: token.membershipsTruncated === true };
}

/**
 * collab-1 (audit A-118): the slug to address a workspace at so that THIS session's gate admits the address — its own
 * slug when the claims admit it; else its alias when they admit that (a cookie minted before the rename claims only
 * the old slug, and the workspace layout, reached there, reads the claims again and moves the page to the new slug);
 * else its own slug, which the gate then refuses as it would have anyway. Claims that could not be read (null)
 * address its own slug. The entry redirects ask it (src/app-layer/usecases/entry-redirect.ts), so a session from before
 * the rename is never sent to an address its own gate refuses.
 */
export function gateAdmittedSlug(slug: string, alias: string | null, claims: GateClaims | null): string {
    if (!claims || alias === null || alias === '' || alias === slug) return slug;
    if (checkWorkspaceAccess([slug], claims.memberships, claims.truncated) === 'allow') return slug;
    return checkWorkspaceAccess([alias], claims.memberships, claims.truncated) === 'allow' ? alias : slug;
}

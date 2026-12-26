/**
 * The edge workspace gate's pure half: which slugs a path names (in every
 * spelling a route could read) and whether the claims admit them.
 */
import { MAX_JWT_MEMBERSHIPS, checkWorkspaceAccess, claimedSlugs, gateAdmittedSlug, gateClaimsOf, workspaceGateTarget } from '@/lib/auth/workspace-gate';

describe('workspaceGateTarget', () => {
    it.each([
        ['/w/ada/books', 'page', ['ada']],
        ['/w/ada', 'page', ['ada']],
        ['/api/w/ada/members', 'api', ['ada']],
        ['/W/ada/books', 'page', ['ada']],
        ['/%77/ada/books', 'page', ['ada']],
        ['/api/%77/ada/members', 'api', ['ada']],
        ['//w//ada/books', 'page', ['ada']],
        ['/w/%61da/books', 'page', ['ada']],
    ] as const)('%s → %s %j', (path, kind, slugs) => {
        expect(workspaceGateTarget(path)).toEqual({ kind, slugs });
    });

    it('collects EVERY slug a spelling names, so a traversal cannot smuggle a second workspace past', () => {
        expect(workspaceGateTarget('/w/ada/x%2F..%2F..%2F..%2Fw%2Fother%2Fbooks')?.slugs.sort()).toEqual(['ada', 'other']);
        // One `..` short resolves to /w/w/other: the candidate `w` is foreign too.
        expect(workspaceGateTarget('/w/ada/x%2F..%2F..%2Fw%2Fother%2Fbooks')?.slugs.sort()).toEqual(['ada', 'w']);
        expect(workspaceGateTarget('/w/ada/..%2F..%2Fapi%2Fw%2Fother%2Fmembers')).toMatchObject({ kind: 'api' });
        expect(workspaceGateTarget('/w/ada/..%2F..%2Fapi%2Fw%2Fother%2Fmembers')?.slugs.sort()).toEqual(['ada', 'other']);
    });

    it('a path that only resolves INTO a workspace is still gated', () => {
        expect(workspaceGateTarget('/books/..%2Fw%2Fother')).toEqual({ kind: 'page', slugs: ['other'] });
        expect(workspaceGateTarget('/w\\other/books')?.slugs).toContain('other');
    });

    it('a /w/ with no slug is gated with the empty slug', () => {
        expect(workspaceGateTarget('/w/')).toEqual({ kind: 'page', slugs: [''] });
    });

    it.each(['/', '/login', '/api/health', '/api/auth/session', '/books', '/window/ada', '/api/workspaces'])('%s is not a workspace path', (path) => {
        expect(workspaceGateTarget(path)).toBeNull();
    });
});

describe('checkWorkspaceAccess', () => {
    const mine = [{ slug: 'ada' }, { slug: 'shared' }];

    it('allows a slug the claims hold', () => {
        expect(checkWorkspaceAccess(['ada'], mine)).toBe('allow');
    });

    it('refuses a slug they do not, and refuses if ANY candidate is foreign', () => {
        expect(checkWorkspaceAccess(['other'], mine)).toBe('cross_workspace');
        expect(checkWorkspaceAccess(['ada', 'other'], mine)).toBe('cross_workspace');
    });

    it('is exact: slugs are stored lower-case and a different case names no workspace', () => {
        expect(checkWorkspaceAccess(['Ada'], mine)).toBe('cross_workspace');
    });

    it('no memberships at all is its own answer', () => {
        expect(checkWorkspaceAccess(['ada'], [])).toBe('no_workspace_access');
        expect(checkWorkspaceAccess(['ada'], undefined)).toBe('no_workspace_access');
    });

    it('admits a workspace\'s alias from before A-118 as it admits its own slug, and only that claim\'s (collab-1)', () => {
        const renamed = [{ slug: 'workspace-3fa9c1', previousSlug: 'ada-quill-s-workspace' }, { slug: 'shared' }];
        expect(checkWorkspaceAccess(['ada-quill-s-workspace'], renamed)).toBe('allow');
        expect(checkWorkspaceAccess(['workspace-3fa9c1'], renamed)).toBe('allow');
        // A path naming the alias and a workspace the session does not hold is still refused.
        expect(checkWorkspaceAccess(['ada-quill-s-workspace', 'other'], renamed)).toBe('cross_workspace');
        // Another session's alias is not this one's.
        expect(checkWorkspaceAccess(['ada-quill-s-workspace'], mine)).toBe('cross_workspace');
        expect(claimedSlugs({ slug: 'workspace-3fa9c1', previousSlug: 'ada-quill-s-workspace' })).toEqual(['workspace-3fa9c1', 'ada-quill-s-workspace']);
        expect(claimedSlugs({ slug: 'shared' })).toEqual(['shared']);
        expect(claimedSlugs({ slug: 'shared', previousSlug: '' })).toEqual(['shared']);
    });

    it('a capped claim list defers a miss to the server gate, but never the empty slug', () => {
        const capped = Array.from({ length: MAX_JWT_MEMBERSHIPS }, (_, i) => ({ slug: `ws-${i}` }));
        expect(checkWorkspaceAccess(['ws-999'], capped, true)).toBe('allow');
        expect(checkWorkspaceAccess(['ws-999'], capped, false)).toBe('cross_workspace');
        expect(checkWorkspaceAccess([''], capped, true)).toBe('cross_workspace');
    });
});

describe('gateAdmittedSlug (collab-1): the address a session\'s own gate admits', () => {
    const NEW = 'workspace-3fa9c1';
    const OLD = 'ada-quill-s-workspace';

    it('a cookie minted before the rename, claiming only the old slug, is addressed at the alias, never at the new slug its gate refuses', () => {
        const stale = gateClaimsOf({ memberships: [{ slug: OLD }] });
        expect(checkWorkspaceAccess([NEW], stale.memberships, stale.truncated)).toBe('cross_workspace');
        expect(gateAdmittedSlug(NEW, OLD, stale)).toBe(OLD);
    });

    it('claims that name the new slug, or a capped list, or claims that could not be read, are addressed at the new slug', () => {
        expect(gateAdmittedSlug(NEW, OLD, gateClaimsOf({ memberships: [{ slug: NEW, previousSlug: OLD }] }))).toBe(NEW);
        expect(gateAdmittedSlug(NEW, OLD, gateClaimsOf({ memberships: [{ slug: 'other' }], membershipsTruncated: true }))).toBe(NEW);
        expect(gateAdmittedSlug(NEW, OLD, null)).toBe(NEW);
        // A workspace with no alias has only its own slug, whatever the claims say.
        expect(gateAdmittedSlug(NEW, null, gateClaimsOf({ memberships: [{ slug: OLD }] }))).toBe(NEW);
    });

    it('claims that admit neither leave the workspace\'s own slug: the gate refuses it as it would have anyway', () => {
        expect(gateAdmittedSlug(NEW, OLD, gateClaimsOf({ memberships: [{ slug: 'other' }] }))).toBe(NEW);
        expect(gateAdmittedSlug(NEW, OLD, gateClaimsOf({ memberships: [] }))).toBe(NEW);
    });

    it('reads a token as the proxy does: a memberships value that is not a list is no claim at all', () => {
        expect(gateClaimsOf({ memberships: 'x' as never })).toEqual({ memberships: null, truncated: false });
        expect(gateClaimsOf({ memberships: [{ slug: OLD }], membershipsTruncated: 'yes' as never })).toEqual({ memberships: [{ slug: OLD }], truncated: false });
    });
});

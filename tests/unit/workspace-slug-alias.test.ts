/**
 * collab-1 (audit A-118): a workspace provisioned before A-118 had a slug built from its owner's name; migration
 * 20261226050000 renamed it to a neutral one and kept the old one as its alias. The pure half: which slugs are neutral
 * (provisioning's, and the migration's SQL, which must spell the same pattern), and where a page reached at an alias
 * moves to.
 */
import fs from 'node:fs';
import path from 'node:path';
import { PROVISIONED_SLUG_BASE } from '@/app-layer/usecases/sign-up';
import { NEUTRAL_WORKSPACE_SLUG, isNeutralWorkspaceSlug, movedWorkspaceAddress } from '@/lib/workspace/slug-alias';

const MIGRATION = path.resolve(__dirname, '../../prisma/migrations/20261226050000_workspace_slug_alias/migration.sql');

describe('the neutral slug', () => {
    it('is what provisioning makes, and what slugify fell back to before A-118', () => {
        expect(isNeutralWorkspaceSlug(`${PROVISIONED_SLUG_BASE}-3fa9c1`)).toBe(true);
        expect(isNeutralWorkspaceSlug(PROVISIONED_SLUG_BASE)).toBe(true);
    });

    it('is never a slug built from a name', () => {
        for (const slug of ['ada-quill-s-workspace', 'ada-quill-s-workspace-3fa9c1', 'workspace-3FA9C1', 'workspace-3fa9c', 'workspace-3fa9c1d', 'my-workspace', 'workspace-s-workspace']) {
            expect(isNeutralWorkspaceSlug(slug)).toBe(false);
        }
    });

    it('is the pattern the migration renames by, refuses as an alias and keeps every slug to', () => {
        const sql = fs.readFileSync(MIGRATION, 'utf8');
        const patterns = [...sql.matchAll(/'(\^workspace[^']*)'/g)].map((m) => m[1]);
        // The CHECK, the trigger, the rename function and the loop.
        expect(patterns.length).toBeGreaterThanOrEqual(4);
        expect(new Set(patterns)).toEqual(new Set([NEUTRAL_WORKSPACE_SLUG.source]));
    });
});

describe('movedWorkspaceAddress', () => {
    const at = (pathname: string, search = '', hash = '') => ({ pathname, search, hash });

    it('moves the same place, query and fragment to the new slug', () => {
        expect(movedWorkspaceAddress(at('/w/ada-quill-s-workspace/settings/billing', '?checkout=success', '#plan'), 'ada-quill-s-workspace', 'workspace-3fa9c1')).toBe(
            '/w/workspace-3fa9c1/settings/billing?checkout=success#plan',
        );
        expect(movedWorkspaceAddress(at('/w/ada-quill-s-workspace'), 'ada-quill-s-workspace', 'workspace-3fa9c1')).toBe('/w/workspace-3fa9c1');
        expect(movedWorkspaceAddress(at('/w/ada-quill-s-workspace/'), 'ada-quill-s-workspace', 'workspace-3fa9c1')).toBe('/w/workspace-3fa9c1/');
    });

    it('reads the slug segment as a route reads it (decoded) and writes the new one encoded', () => {
        expect(movedWorkspaceAddress(at('/w/ada%2Dquill/books'), 'ada-quill', 'workspace-3fa9c1')).toBe('/w/workspace-3fa9c1/books');
    });

    it('moves nothing when the path does not name the alias in the workspace segment', () => {
        expect(movedWorkspaceAddress(at('/w/workspace-3fa9c1/books'), 'ada-quill', 'workspace-3fa9c1')).toBeNull();
        expect(movedWorkspaceAddress(at('/books/ada-quill'), 'ada-quill', 'workspace-3fa9c1')).toBeNull();
        expect(movedWorkspaceAddress(at('/w/%E0%A4%A/books'), 'ada-quill', 'workspace-3fa9c1')).toBeNull();
        expect(movedWorkspaceAddress(at('/w/ada-quill/books'), 'ada-quill', 'ada-quill')).toBeNull();
    });
});

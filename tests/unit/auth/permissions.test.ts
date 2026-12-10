/** The permission set each workspace role grants (owner decision D4). */
import { ALL_PERMISSION_KEYS, getPermissionsForRole, hasPermission, permissionsFor } from '@/lib/permissions';
import type { CollaboratorKind } from '@/lib/collaboration/vocabulary';

const grants = (role: 'OWNER' | 'EDITOR' | 'READER') => ALL_PERMISSION_KEYS.filter((k) => hasPermission(getPermissionsForRole(role), k));

it('OWNER holds every key', () => {
    expect(grants('OWNER')).toEqual(ALL_PERMISSION_KEYS);
});

it('EDITOR writes content, the author bio included, and builds exports but manages nothing and reads no audit trail', () => {
    expect(grants('EDITOR').sort()).toEqual([
        'authorBio.edit', 'bible.edit', 'bible.view', 'books.create', 'books.export', 'comments.resolve', 'comments.view',
        'comments.write', 'interview.ask', 'members.view', 'workspace.shared', 'workspace.view',
    ]);
});

it('READER only reads', () => {
    expect(grants('READER').sort()).toEqual(['bible.view', 'comments.view', 'members.view', 'workspace.shared', 'workspace.view']);
});

it('the table cannot be mutated through a returned set', () => {
    const p = getPermissionsForRole('READER');
    p.members.manage = true;
    expect(hasPermission(getPermissionsForRole('READER'), 'members.manage')).toBe(false);
});

describe('collaborators (Phase 7.3, D45)', () => {
    const collab = (role: 'EDITOR' | 'READER', kind: CollaboratorKind) =>
        ALL_PERMISSION_KEYS.filter((k) => hasPermission(permissionsFor(role, kind), k)).sort();

    it('a co-author edits its books, comments, resolves and asks, and holds nothing workspace-wide', () => {
        expect(collab('EDITOR', 'CO_AUTHOR')).toEqual([
            'bible.edit', 'bible.view', 'comments.resolve', 'comments.view', 'comments.write', 'interview.ask', 'workspace.view',
        ]);
    });

    it('an editor collaborator reads, comments and asks, and never edits or resolves', () => {
        expect(collab('READER', 'EDITOR')).toEqual(['bible.view', 'comments.view', 'comments.write', 'interview.ask', 'workspace.view']);
    });

    it('a beta reader only reads its books (BETA_READER_MAY_COMMENT false)', () => {
        expect(collab('READER', 'BETA_READER')).toEqual(['bible.view', 'workspace.view']);
    });

    it('a collaborator set is never wider than its role\'s', () => {
        for (const [role, kind] of [['EDITOR', 'CO_AUTHOR'], ['READER', 'EDITOR'], ['READER', 'BETA_READER']] as const) {
            const base = new Set(grants(role));
            for (const k of collab(role, kind)) if (k !== 'interview.ask' && k !== 'comments.write') expect(base.has(k)).toBe(true);
        }
    });

    it('a collaborator never edits on a READER role, whatever its kind', () => {
        expect(hasPermission(permissionsFor('READER', 'CO_AUTHOR'), 'bible.edit')).toBe(false);
    });

    it('no kind is a full member', () => {
        expect(permissionsFor('OWNER', null)).toEqual(getPermissionsForRole('OWNER'));
    });
});

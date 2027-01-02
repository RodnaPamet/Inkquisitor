/** The permission set each workspace role grants (owner decision D4). */
import { ALL_PERMISSION_KEYS, getPermissionsForRole, hasPermission, permissionsFor } from '@/lib/permissions';
import type { CollaboratorKind } from '@/lib/collaboration/vocabulary';

const grants = (role: 'OWNER' | 'EDITOR' | 'READER') => ALL_PERMISSION_KEYS.filter((k) => hasPermission(getPermissionsForRole(role), k));

it('OWNER holds every key', () => {
    expect(grants('OWNER')).toEqual(ALL_PERMISSION_KEYS);
});

it('EDITOR writes content, the author bio included, and builds exports but manages nothing and reads no audit trail', () => {
    expect(grants('EDITOR').sort()).toEqual([
        'authorBio.edit', 'bible.edit', 'bible.export', 'bible.view', 'books.create', 'books.export', 'comments.resolve', 'comments.view',
        'comments.write', 'game.run', 'game.study', 'interview.ask', 'members.view', 'patterns.plan', 'patterns.view', 'series.view', 'workspace.shared', 'workspace.view',
    ]);
});

it('READER only reads', () => {
    expect(grants('READER').sort()).toEqual(['bible.export', 'bible.view', 'comments.view', 'members.view', 'patterns.view', 'series.view', 'workspace.shared', 'workspace.view']);
});

it('the table cannot be mutated through a returned set', () => {
    const p = getPermissionsForRole('READER');
    p.members.manage = true;
    expect(hasPermission(getPermissionsForRole('READER'), 'members.manage')).toBe(false);
});

it('the story-pattern catalogue (patterns.view, 8.2, D65) is every member\'s and every collaborator\'s', () => {
    for (const role of ['OWNER', 'EDITOR', 'READER'] as const) {
        expect([role, hasPermission(getPermissionsForRole(role), 'patterns.view')]).toEqual([role, true]);
        for (const kind of ['CO_AUTHOR', 'EDITOR', 'BETA_READER'] as const) expect([role, kind, hasPermission(permissionsFor(role, kind), 'patterns.view')]).toEqual([role, kind, true]);
    }
});

describe('collaborators (Phase 7.3, D46)', () => {
    const collab = (role: 'EDITOR' | 'READER', kind: CollaboratorKind) =>
        ALL_PERMISSION_KEYS.filter((k) => hasPermission(permissionsFor(role, kind), k)).sort();

    it('a co-author edits its books, exports them (answers 5 and 11), reads the series (answer 12), comments, resolves and asks, and holds nothing workspace-wide', () => {
        expect(collab('EDITOR', 'CO_AUTHOR')).toEqual([
            'bible.edit', 'bible.export', 'bible.view', 'books.export', 'comments.resolve', 'comments.view', 'comments.write', 'interview.ask', 'patterns.plan', 'patterns.view', 'series.view', 'workspace.view',
        ]);
    });

    it('an editor collaborator reads, comments and asks, and never edits or resolves', () => {
        expect(collab('READER', 'EDITOR')).toEqual(['bible.view', 'comments.view', 'comments.write', 'interview.ask', 'patterns.view', 'workspace.view']);
    });

    it('a beta reader reads its books and comments, never resolves (D46 answer 1), and exports nothing (answer 11)', () => {
        expect(collab('READER', 'BETA_READER')).toEqual(['bible.view', 'comments.view', 'comments.write', 'patterns.view', 'workspace.view']);
    });

    it('every full member keeps the bible export and the series (answers 11 and 12 narrow collaborators only)', () => {
        for (const role of ['OWNER', 'EDITOR', 'READER'] as const) {
            expect(grants(role)).toEqual(expect.arrayContaining(['bible.export', 'series.view']));
        }
    });

    it('a collaborator set is never wider than its role\'s', () => {
        for (const [role, kind] of [['EDITOR', 'CO_AUTHOR'], ['READER', 'EDITOR'], ['READER', 'BETA_READER']] as const) {
            const base = new Set(grants(role));
            for (const k of collab(role, kind)) if (k !== 'interview.ask' && k !== 'comments.write') expect(base.has(k)).toBe(true);
        }
    });

    it('deleting anyone\'s comment (comments.moderate) is the workspace OWNER\'s alone: never an EDITOR or a collaborator of any kind, on any role (owner decision 2026-12-22)', () => {
        expect(hasPermission(getPermissionsForRole('OWNER'), 'comments.moderate')).toBe(true);
        expect(hasPermission(getPermissionsForRole('EDITOR'), 'comments.moderate')).toBe(false);
        expect(hasPermission(getPermissionsForRole('READER'), 'comments.moderate')).toBe(false);
        for (const role of ['OWNER', 'EDITOR', 'READER'] as const) {
            for (const kind of ['CO_AUTHOR', 'EDITOR', 'BETA_READER'] as const) expect(hasPermission(permissionsFor(role, kind), 'comments.moderate')).toBe(false);
        }
    });

    it('the engine work of a game (game.run, 13.2, Q31) is the OWNER\'s and an EDITOR\'s, never a collaborator\'s of any kind, on any role', () => {
        for (const role of ['OWNER', 'EDITOR', 'READER'] as const) {
            expect([role, hasPermission(getPermissionsForRole(role), 'game.run')]).toEqual([role, role !== 'READER']);
            for (const kind of ['CO_AUTHOR', 'EDITOR', 'BETA_READER'] as const) expect(hasPermission(permissionsFor(role, kind), 'game.run')).toBe(false);
        }
    });

    it('studying a game (game.study, 17.1, D82) is the OWNER\'s and an EDITOR\'s, never a collaborator\'s: a study belongs to the author, not to one book', () => {
        for (const role of ['OWNER', 'EDITOR', 'READER'] as const) {
            expect([role, hasPermission(getPermissionsForRole(role), 'game.study')]).toEqual([role, role !== 'READER']);
            for (const kind of ['CO_AUTHOR', 'EDITOR', 'BETA_READER'] as const) expect(hasPermission(permissionsFor(role, kind), 'game.study')).toBe(false);
        }
    });

    it('a collaborator never edits on a READER role, whatever its kind', () => {
        expect(hasPermission(permissionsFor('READER', 'CO_AUTHOR'), 'bible.edit')).toBe(false);
    });

    it('no kind is a full member', () => {
        expect(permissionsFor('OWNER', null)).toEqual(getPermissionsForRole('OWNER'));
    });
});

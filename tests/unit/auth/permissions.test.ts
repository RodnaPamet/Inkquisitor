/** The permission set each workspace role grants (owner decision D4). */
import { ALL_PERMISSION_KEYS, getPermissionsForRole, hasPermission } from '@/lib/permissions';

const grants = (role: 'OWNER' | 'EDITOR' | 'READER') => ALL_PERMISSION_KEYS.filter((k) => hasPermission(getPermissionsForRole(role), k));

it('OWNER holds every key', () => {
    expect(grants('OWNER')).toEqual(ALL_PERMISSION_KEYS);
});

it('EDITOR writes content, the author bio included, and builds exports but manages nothing and reads no audit trail', () => {
    expect(grants('EDITOR').sort()).toEqual(['authorBio.edit', 'bible.edit', 'bible.view', 'books.export', 'members.view', 'workspace.view']);
});

it('READER only reads', () => {
    expect(grants('READER').sort()).toEqual(['bible.view', 'members.view', 'workspace.view']);
});

it('the table cannot be mutated through a returned set', () => {
    const p = getPermissionsForRole('READER');
    p.members.manage = true;
    expect(hasPermission(getPermissionsForRole('READER'), 'members.manage')).toBe(false);
});

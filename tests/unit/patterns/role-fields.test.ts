/**
 * The interview's reading of the role-fields table (8.4b) is the loader's reading: `role-fields.ts` reads the same file
 * with the codes alone so that the interview's path never loads the vocabulary's words, and this holds the two equal,
 * row for row and review state for review state, and every field to its kind's template.
 */
import { roleFieldsOf, roleFieldsReviewed } from '@/lib/patterns/role-fields';
import { fieldsForRole, tableReview, TABLES } from '@/lib/patterns/relations';
import { canonicalJson, sha256Hex, tableContentHash } from '@/lib/patterns/table-hash';
import * as relations from '@/lib/patterns/relations';
import { ROLE_KINDS } from '@/lib/patterns/vocabulary';
import { getTemplate } from '@/lib/bible/templates';

describe('role-fields.ts reads the table the loader reads', () => {
    it('gives every role kind the loader\'s fields, in order', () => {
        for (const kind of ROLE_KINDS) expect([kind, [...roleFieldsOf(kind)]]).toEqual([kind, [...fieldsForRole(kind)]]);
        expect(TABLES['role-fields'].rows.map((r) => r.kind).sort()).toEqual([...ROLE_KINDS].sort());
    });

    it('gives a kind the table does not list nothing', () => {
        expect(roleFieldsOf('PLOT_BEAT')).toEqual([]);
        expect(roleFieldsOf('NOT_A_KIND')).toEqual([]);
    });

    it('reads the review as tableReview does, for the owner and for anybody else', () => {
        expect(roleFieldsReviewed()).toBe(tableReview('role-fields').reviewed);
        expect(roleFieldsReviewed('somebody else')).toBe(false);
    });

    it('names only fields of the kind\'s own template', () => {
        for (const kind of ROLE_KINDS) {
            const keys = new Set(getTemplate(kind).fields.map((f) => f.key));
            expect([kind, roleFieldsOf(kind).filter((f) => !keys.has(f))]).toEqual([kind, []]);
        }
    });
});

describe('table-hash.ts is the hash the loader re-exports', () => {
    it('is the same three functions', () => {
        expect(relations.canonicalJson).toBe(canonicalJson);
        expect(relations.sha256Hex).toBe(sha256Hex);
        expect(relations.tableContentHash).toBe(tableContentHash);
    });

    it('hashes as FIPS 180-4 says', () => {
        expect(sha256Hex('')).toBe('e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855');
        expect(sha256Hex('abc')).toBe('ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad');
    });
});

/**
 * The names Windows keeps for a device (12.9; owner, 2026-12-30), as Microsoft's "Naming Files, Paths, and Namespaces"
 * lists them: CON, PRN, AUX, NUL, COM1–COM9 and LPT1–LPT9 and the three superscript digits of each, without case, with or
 * without an extension. COM0 and LPT0 are not on the list.
 */
import * as fs from 'node:fs';
import * as path from 'node:path';
import { SLUG_PATTERN } from '@/lib/bible/slug';
import { isWindowsReservedFileName, WINDOWS_RESERVED_NAMES, WINDOWS_RESERVED_SLUGS_MAX } from '@/lib/game/ink/windows-names';

describe('isWindowsReservedFileName', () => {
    it('holds exactly Microsoft’s 28 names', () => {
        const ports = (p: string) => ['1', '2', '3', '4', '5', '6', '7', '8', '9', '¹', '²', '³'].map((d) => `${p}${d}`);
        expect([...WINDOWS_RESERVED_NAMES].sort()).toEqual(['CON', 'PRN', 'AUX', 'NUL', ...ports('COM'), ...ports('LPT')].sort());
    });

    it('is any of them, in any case, alone or followed by an extension', () => {
        for (const name of ['con', 'CON', 'Con.ink', 'nul.txt', 'NUL.tar.gz', 'aux.ink', 'prn.ink', 'com1.ink', 'COM9', 'lpt5.ink', 'lpt¹.ink', 'COM³', 'con.']) {
            expect([name, isWindowsReservedFileName(name)]).toEqual([name, true]);
        }
    });

    it('is none of the names that only look like them', () => {
        for (const name of ['com0.ink', 'lpt0.ink', 'com10.ink', 'conx.ink', 'con-x.ink', 'the-con.ink', 'xcon.ink', '.con', 'icon.ink', 'console.ink', 'com.ink', 'lpt.ink', 'auxiliary.ink', 'nul-1.ink', 'com⁴.ink', 'com１.ink']) {
            expect([name, isWindowsReservedFileName(name)]).toEqual([name, false]);
        }
    });

    it('22 of them can be a slug, the bound the database holds', () => {
        expect([...WINDOWS_RESERVED_NAMES].filter((n) => SLUG_PATTERN.test(n.toLowerCase()))).toHaveLength(WINDOWS_RESERVED_SLUGS_MAX);
    });

    it('the database holds the same 22 as the name each file of an export holds (CHECK Export_windows_reserved_names)', () => {
        const sql = fs.readFileSync(path.join(process.cwd(), 'prisma', 'migrations', '20261231160000_ink_windows_names', 'migration.sql'), 'utf8');
        const at = sql.indexOf('"Export_windows_reserved_names"');
        const open = sql.indexOf('<@ ARRAY[', at) + '<@ ARRAY['.length;
        const listed = sql.slice(open, sql.indexOf(']', open)).split(',').map((v) => v.trim().replace(/^'|'$/g, ''));
        const slugs = [...WINDOWS_RESERVED_NAMES].map((n) => n.toLowerCase()).filter((n) => SLUG_PATTERN.test(n));
        expect([...listed].sort()).toEqual(slugs.sort());
    });
});

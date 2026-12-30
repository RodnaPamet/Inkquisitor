/**
 * The names Windows keeps for a device (12.9; owner, 2026-12-30), as Microsoft's "Naming Files, Paths, and Namespaces"
 * lists them: CON, PRN, AUX, NUL, COM1–COM9 and LPT1–LPT9 and the three superscript digits of each, without case, with or
 * without an extension. COM0 and LPT0 are not on the list.
 */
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
});

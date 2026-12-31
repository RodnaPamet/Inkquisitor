/**
 * THE WARNINGS AN EXPORT MAY CARRY are one list in two places (12.9; owner, 2026-12-30): `EXPORT_WARNINGS` in code and the
 * CHECK `Export_warnings_known` in the database. The CHECK is read from the LAST migration that sets it, so a new warning
 * that is not widened there in the same change fails here (and the write of it would fail in production).
 */
import * as fs from 'node:fs';
import * as path from 'node:path';
import { EXPORT_WARNINGS } from '@/lib/export/options';

const MIGRATIONS = path.join(process.cwd(), 'prisma', 'migrations');

function lastCheckList(): string[] {
    let found: string[] | null = null;
    for (const dir of fs.readdirSync(MIGRATIONS).filter((d) => /^\d{14}_/.test(d)).sort()) {
        const sql = fs.readFileSync(path.join(MIGRATIONS, dir, 'migration.sql'), 'utf8');
        const at = sql.indexOf('"Export_warnings_known"');
        if (at === -1) continue;
        const array = sql.slice(sql.indexOf('ARRAY[', at) + 'ARRAY['.length, sql.indexOf(']', at));
        found = array.split(',').map((v) => v.trim().replace(/^'|'$/g, ''));
    }
    if (found === null) throw new Error('no migration sets Export_warnings_known');
    return found;
}

it('the CHECK lists exactly the warnings the code knows', () => {
    expect([...lastCheckList()].sort()).toEqual([...EXPORT_WARNINGS].sort());
});

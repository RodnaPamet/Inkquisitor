/**
 * Every test that counts statements counts them through `countStatements` (`tests/helpers/statement-count.ts`),
 * never with a spy of its own on the pg driver (issue #150).
 *
 * A bare spy on `Client.prototype.query` also counts the workspace key manager's cache refresh — one extra statement
 * whenever a counted call starts just after the "no previous key" answer expires (30 s) — so an exact equality between
 * two counts fails at random for a reason that is not the code under test. The helper leaves exactly those reads out,
 * and `tests/integration/statement-count.test.ts` holds it to that across a forced expiry. A test that injects a
 * driver failure through `query` adds that seam to the helper too.
 *
 * The population is git's (`repoFiles`), never a hand-written skip list.
 */
import * as fs from 'node:fs';
import { repoFiles, repoRelative } from '../helpers/repo-files';

const HELPER = 'tests/helpers/statement-count.ts';
const SELF = 'tests/guards/statement-counts-use-the-helper.test.ts';

/**
 * Every way found of watching or replacing the statements the driver sends: a spy on any object's `query` (the
 * prototype named directly, through `require('pg')`, or through a variable holding it), an assignment to a
 * prototype's `query`, and Prisma's query event (`$on('query')`). Each spelling is held by the case below.
 */
const DRIVER_QUERY_HOOKS: readonly RegExp[] = [
    /spyOn\(\s*[^,]+,\s*['"`]query['"`]/,
    /\.prototype\.query\s*=(?!=)/,
    /\$on\(\s*['"`]query['"`]/,
];
const hooksTheDriver = (src: string): boolean => DRIVER_QUERY_HOOKS.some((re) => re.test(src));

const FIX =
    'Count statements with countStatements (tests/helpers/statement-count.ts), never with a spy of your own: a bare spy ' +
    'also counts the workspace key cache refresh. A test that injects a driver failure through query adds that seam to ' +
    'the helper too, so the one place that hooks the driver is the one that knows which statements are the key reads.';

describe('statement counts go through countStatements', () => {
    it('recognises a driver hook however it is spelled', () => {
        for (const hook of [
            "jest.spyOn(pg.Client.prototype, 'query')",
            'jest.spyOn(Client.prototype, "query")',
            "jest.spyOn(\n    pg.Pool.prototype,\n    'query',\n)",
            "jest.spyOn(require('pg').Client.prototype, 'query')",
            "const proto = pg.Client.prototype; jest.spyOn(proto, 'query')",
            'pg.Client.prototype.query = fake;',
            "prisma.$on('query', (e) => seen.push(e))",
        ]) {
            expect({ hook, caught: hooksTheDriver(hook) }).toEqual({ hook, caught: true });
        }
        for (const other of ["jest.spyOn(prisma, '$transaction')", "jest.spyOn(api, 'queryRaw')", 'if (Client.prototype.query === original) {}', "prisma.$on('beforeExit', stop)"]) {
            expect({ other, caught: hooksTheDriver(other) }).toEqual({ other, caught: false });
        }
    });

    it('no test but the helper hooks the driver’s query', () => {
        const files = [...repoFiles({ under: 'tests', extensions: ['.ts', '.tsx'] }), ...repoFiles({ under: 'eslint-rules', extensions: ['.ts', '.js'] })];
        expect(files.map(repoRelative)).toContain(HELPER);
        const offenders = files
            .filter((file) => ![HELPER, SELF].includes(repoRelative(file)))
            .filter((file) => hooksTheDriver(fs.readFileSync(file, 'utf8')))
            .map(repoRelative);
        expect({ offenders, fix: FIX }).toEqual({ offenders: [], fix: FIX });
    });
});

/**
 * Every test that counts statements counts them through `countStatements` (`tests/helpers/statement-count.ts`),
 * never with a spy of its own on the pg driver (issue #150).
 *
 * A bare spy on `Client.prototype.query` also counts the workspace key manager's cache refresh — one extra statement
 * whenever a counted call starts just after the "no previous key" answer expires (30 s) — so an exact equality between
 * two counts fails at random for a reason that is not the code under test. The helper leaves exactly those reads out,
 * and `tests/integration/statement-count.test.ts` holds it to that across a forced expiry.
 *
 * The population is git's (`repoFiles`), never a hand-written skip list.
 */
import * as fs from 'node:fs';
import { repoFiles, repoRelative } from '../helpers/repo-files';

const HELPER = 'tests/helpers/statement-count.ts';
const SELF = 'tests/guards/statement-counts-use-the-helper.test.ts';

/** A spy on a pg client's or pool's `query`, however `pg` was imported. */
const DRIVER_QUERY_SPY = /spyOn\(\s*(?:[A-Za-z_$][\w$]*\.)?(?:Client|Pool)\.prototype\s*,\s*['"`]query['"`]/;

describe('statement counts go through countStatements', () => {
    it('recognises a driver spy however it is spelled', () => {
        expect(DRIVER_QUERY_SPY.test("jest.spyOn(pg.Client.prototype, 'query')")).toBe(true);
        expect(DRIVER_QUERY_SPY.test('jest.spyOn(Client.prototype, "query")')).toBe(true);
        expect(DRIVER_QUERY_SPY.test("jest.spyOn(\n    pg.Pool.prototype,\n    'query',\n)")).toBe(true);
        expect(DRIVER_QUERY_SPY.test("jest.spyOn(prisma, '$transaction')")).toBe(false);
    });

    it('no test but the helper spies on the driver’s query', () => {
        const files = [...repoFiles({ under: 'tests', extensions: ['.ts', '.tsx'] }), ...repoFiles({ under: 'eslint-rules', extensions: ['.ts', '.js'] })];
        expect(files.map(repoRelative)).toContain(HELPER);
        const offenders = files
            .filter((file) => ![HELPER, SELF].includes(repoRelative(file)))
            .filter((file) => DRIVER_QUERY_SPY.test(fs.readFileSync(file, 'utf8')))
            .map(repoRelative);
        expect(offenders).toEqual([]);
    });
});

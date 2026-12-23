/**
 * The string-element-reads scan (tests/helpers/string-element-reads.ts), the half of a counted-work test that holds a
 * reader to no read the count cannot see: it finds an element access on a string however the string is typed, reports
 * a receiver it cannot type, leaves arrays and records alone, reaches an imported module only when asked to, and
 * refuses a module that does not type-check.
 */
import { stringElementReads } from '../helpers/string-element-reads';

const at = 'src/lib/__string_element_reads_fixture__';

describe('string element reads', () => {
    it('finds an element access on a string, whatever its type is spelt as', () => {
        const source = [
            'export function f(t: string, u: string | undefined, v: `x${string}`, w: "abc", i: number): string {',
            '    return t[i] + (u?.[0] ?? "") + v[1] + w[2] + t["0"];',
            '}',
            'export function g<T extends string>(t: T): string {',
            '    return t[0];',
            '}',
            'export function h(o: String): string {',
            '    return o[0];',
            '}',
        ].join('\n');
        const reads = stringElementReads([`${at}/reader.ts`], { virtualFiles: { [`${at}/reader.ts`]: source } });
        expect(reads.map((r) => [r.line, r.text, r.receiver])).toEqual([
            [2, 't[i]', 'string'],
            [2, 'u?.[0]', 'string'],
            [2, 'v[1]', 'string'],
            [2, 'w[2]', 'string'],
            [2, 't["0"]', 'string'],
            [5, 't[0]', 'string'],
            [8, 'o[0]', 'string'],
        ]);
    });

    it('reports a receiver it cannot type, and leaves arrays, tuples and records alone', () => {
        const source = [
            'export function f(a: string[], p: [string, number], r: Record<string, string>, x: any): unknown {',
            '    return [a[0], p[1], r["k"], x[0]];',
            '}',
        ].join('\n');
        const reads = stringElementReads([`${at}/mixed.ts`], { virtualFiles: { [`${at}/mixed.ts`]: source } });
        expect(reads.map((r) => [r.text, r.receiver])).toEqual([['x[0]', 'unknown']]);
    });

    it('reaches a module the reader imports only with importClosure', () => {
        const virtualFiles = {
            [`${at}/root.ts`]: "import { first } from './leaf';\nexport const read = (t: string): string => first(t);\n",
            [`${at}/leaf.ts`]: 'export function first(t: string): string {\n    return t[0];\n}\n',
        };
        expect(stringElementReads([`${at}/root.ts`], { virtualFiles })).toEqual([]);
        expect(stringElementReads([`${at}/root.ts`], { virtualFiles, importClosure: true })).toEqual([
            { file: `${at}/leaf.ts`, line: 2, text: 't[0]', receiver: 'string' },
        ]);
    });

    it('refuses a module that does not type-check, rather than calling it clean', () => {
        const source = "import { gone } from './nowhere';\nexport const f = (t: string) => gone(t);\n";
        expect(() => stringElementReads([`${at}/broken.ts`], { virtualFiles: { [`${at}/broken.ts`]: source } })).toThrow(/does not type-check/);
    });
});

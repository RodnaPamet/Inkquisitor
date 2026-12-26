/**
 * `docs/reasoning/Review.csv` is the register of the reasoning experiment. Until 24 December 2026 nine of its rows read
 * PASS with nobody named as the reader, several named a branch that no longer existed, and one cited two deleted tests.
 * These are the parts of its rule a machine can hold; whether a PASS is deserved is for its reader.
 *
 * Commit hashes are checked by shape only: CI clones one commit, so it cannot resolve them.
 */
import { readFileSync } from 'node:fs';
import * as path from 'node:path';

import { REPO_ROOT, repoRelativeFiles } from '../../helpers/repo-files';

/** RFC 4180: quoted cells may hold commas, doubled quotes and line breaks. */
function parseCsv(text: string): string[][] {
    const rows: string[][] = [];
    let row: string[] = [];
    let cell = '';
    let quoted = false;
    for (let i = 0; i < text.length; i++) {
        const c = text[i];
        if (quoted) {
            if (c !== '"') cell += c;
            else if (text[i + 1] === '"') { cell += '"'; i++; }
            else quoted = false;
        } else if (c === '"') quoted = true;
        else if (c === ',') { row.push(cell); cell = ''; }
        else if (c === '\n') { row.push(cell); rows.push(row); row = []; cell = ''; }
        else cell += c;
    }
    if (cell !== '' || row.length > 0) { row.push(cell); rows.push(row); }
    return rows;
}

const [HEADER, ...ROWS] = parseCsv(readFileSync(path.join(REPO_ROOT, 'docs/reasoning/Review.csv'), 'utf-8'));
const rows = ROWS.map((r) => Object.fromEntries(HEADER.map((h, i) => [h, r[i] ?? ''])));
const failing = (bad: (row: Record<string, string>) => boolean) => rows.filter(bad).map((r) => r.Phase);

describe('the review register', () => {
    it('is whole: eleven cells a row, each row once', () => {
        expect(HEADER).toHaveLength(11);
        expect(ROWS.filter((r) => r.length !== HEADER.length).map((r) => r[0])).toEqual([]);
        expect(ROWS.length).toBeGreaterThan(40);
        expect(new Set(rows.map((r) => r.Phase)).size).toBe(rows.length);
    });

    it('starts every decision with a word it knows', () => {
        expect(failing((r) => !/^(PASS|FIXED|CORRECTED|OPEN|BLOCKED|SUPERSEDED)\b/.test(r.Decision))).toEqual([]);
    });

    it('names merged commits, never a branch', () => {
        expect(failing((r) => /this branch|claude\/|hard\//.test(r.Revision) || !/\b[0-9a-f]{8}\b/.test(r.Revision))).toEqual([]);
    });

    it('cites only files that are in the tree', () => {
        const files = new Set(repoRelativeFiles());
        const cited = (text: string) => text.match(/\b(?:tests|docs|src|scripts)\/[\w./-]*\.\w+/g) ?? [];
        expect(rows.flatMap((r) => cited(r.Evidence)).length).toBeGreaterThan(40);
        expect(rows.flatMap((r) => cited(`${r.Evidence} ${r['Rollback tested']}`).filter((f) => !files.has(f)).map((f) => `${r.Phase}: ${f}`))).toEqual([]);
    });

    it('says who read every row that passed, was fixed or was corrected', () => {
        expect(failing((r) => /^(PASS|FIXED|CORRECTED)\b/.test(r.Decision) && (r.Reviewer.trim() === '' || /^none recorded/i.test(r.Reviewer)))).toEqual([]);
    });

    it('says what a blocked or an open row waits for', () => {
        expect(failing((r) => /^(BLOCKED|OPEN)\b/.test(r.Decision) && !/^(BLOCKED|OPEN) \([^)]+\)/.test(r.Decision))).toEqual([]);
    });
});

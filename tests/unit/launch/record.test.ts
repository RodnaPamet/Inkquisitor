/**
 * The launch record's schema (src/lib/launch/record.ts): strict, every bad shape refused by name, and the committed
 * file valid and empty.
 */
import { readFileSync } from 'node:fs';
import * as path from 'node:path';
import { REPO_ROOT } from '../../helpers/repo-files';
import { fullRecord, TODAY } from '../../helpers/launch';
import { launchRecordSchema, parseLaunchRecord, RECORD_GATE_IDS } from '@/lib/launch/record';

type Gates = Record<string, Record<string, unknown>>;

function withGate(id: string, change: (g: Record<string, unknown>) => void) {
    const r = fullRecord();
    const gates = r.gates as Gates;
    change(gates[id]);
    return r;
}

function problemsOf(raw: unknown): string[] {
    const parsed = parseLaunchRecord(raw, TODAY);
    return [...parsed.fileProblems, ...Object.values(parsed.entries).flatMap((e) => (e.status === 'INVALID' ? e.problems : []))];
}

describe('the launch record', () => {
    it('the committed record is valid and records nothing yet', () => {
        const raw = JSON.parse(readFileSync(path.join(REPO_ROOT, 'docs/launch-reviews/launch-record.json'), 'utf8'));
        const parsed = parseLaunchRecord(raw, TODAY);
        expect(parsed.fileProblems).toEqual([]);
        expect(Object.values(parsed.entries).every((e) => e.status === 'ABSENT')).toBe(true);
    });

    it('accepts the fixture recording every gate, through the whole-file schema too', () => {
        expect(problemsOf(fullRecord())).toEqual([]);
        expect(launchRecordSchema(TODAY).safeParse(fullRecord()).success).toBe(true);
        expect(Object.keys(fullRecord().gates).sort()).toEqual([...RECORD_GATE_IDS].sort());
    });

    it('refuses a date in the future', () => {
        const p = problemsOf(withGate('staging', (g) => (g.recordedAt = '2026-12-11')));
        expect(p).toEqual([expect.stringMatching(/^recordedAt: may not be in the future/)]);
    });

    it('refuses a date that is not a calendar date', () => {
        expect(problemsOf(withGate('staging', (g) => (g.recordedAt = '2026-02-30')))).toEqual([expect.stringMatching(/^recordedAt: must be a date/)]);
    });

    it('refuses a closed beta whose retention target was agreed on or after its start', () => {
        expect(problemsOf(withGate('closed-beta', (g) => (g.targetAgreedAt = '2026-10-12')))).toEqual([expect.stringMatching(/^targetAgreedAt: the retention target is agreed BEFORE/)]);
    });

    it('refuses a closed beta of fewer than fifty authors, or shorter than four weeks', () => {
        expect(problemsOf(withGate('closed-beta', (g) => (g.authors = 49)))).toEqual([expect.stringMatching(/^authors: at least 50 authors/)]);
        expect(problemsOf(withGate('closed-beta', (g) => (g.endedAt = '2026-11-08')))).toEqual([expect.stringMatching(/^endedAt: the beta ran at least 28 days/)]);
    });

    it('refuses a retentionMet that disagrees with the figures', () => {
        expect(problemsOf(withGate('closed-beta', (g) => (g.retentionMet = false)))).toEqual([expect.stringMatching(/^retentionMet: disagrees/)]);
    });

    it('refuses an author trial of fewer than ten authors, shorter than a week, or not five friction points', () => {
        expect(problemsOf(withGate('author-trial', (g) => (g.authors = 9)))).toEqual([expect.stringMatching(/^authors: at least 10/)]);
        expect(problemsOf(withGate('author-trial', (g) => (g.endedAt = '2026-10-07')))).toEqual([expect.stringMatching(/^endedAt: the trial ran at least 7 days/)]);
        expect(problemsOf(withGate('author-trial', (g) => (g.frictionPoints = (g.frictionPoints as unknown[]).slice(0, 4))))).toEqual([expect.stringMatching(/^frictionPoints: the top 5/)]);
    });

    it('refuses a friction point with neither a pull request nor an answer', () => {
        const p = problemsOf(withGate('author-trial', (g) => ((g.frictionPoints as Array<Record<string, unknown>>)[0].resolution = {})));
        expect(p.length).toBeGreaterThan(0);
        expect(p.every((l) => l.startsWith('frictionPoints.0.resolution'))).toBe(true);
    });

    it('refuses missing or malformed evidence', () => {
        expect(problemsOf(withGate('staging', (g) => delete g.evidence))).toEqual([expect.stringMatching(/^evidence: /)]);
        expect(problemsOf(withGate('staging', (g) => (g.evidence = '')))).toEqual([expect.stringMatching(/^evidence: evidence is required/)]);
        expect(problemsOf(withGate('staging', (g) => (g.evidence = 'http://example.test/x')))).toEqual([expect.stringMatching(/not an https URL/)]);
        expect(problemsOf(withGate('staging', (g) => (g.evidence = '../outside.md')))).toEqual([expect.stringMatching(/repository path/)]);
        expect(problemsOf(withGate('staging', (g) => (g.evidence = '/etc/passwd')))).toEqual([expect.stringMatching(/repository path/)]);
    });

    it('refuses an email address where a name goes', () => {
        expect(problemsOf(withGate('staging', (g) => (g.recordedBy = 'owner@example.test')))).toEqual([expect.stringMatching(/^recordedBy: a name, never an email address/)]);
    });

    it('refuses an unknown gate id by name, and then trusts no entry of the file', () => {
        const r = fullRecord();
        (r.gates as Gates)['launch-party'] = {};
        const parsed = parseLaunchRecord(r, TODAY);
        expect(parsed.fileProblems).toEqual(['gates: unknown gate id "launch-party"']);
        expect(launchRecordSchema(TODAY).safeParse(r).success).toBe(false);
    });

    it('refuses an unknown field by name', () => {
        expect(problemsOf(withGate('staging', (g) => (g.approvedBy = 'someone')))).toEqual(['unknown field "approvedBy"']);
    });

    it('refuses a wrong format', () => {
        expect(parseLaunchRecord({ format: 'something/2', gates: {} }, TODAY).fileProblems).toEqual([expect.stringMatching(/^format: /)]);
        expect(parseLaunchRecord(null, TODAY).fileProblems.length).toBeGreaterThan(0);
    });

    it('a bad entry fails only its own gate', () => {
        const parsed = parseLaunchRecord(withGate('staging', (g) => (g.mirrorsProduction = false)), TODAY);
        expect(parsed.entries.staging.status).toBe('INVALID');
        expect(Object.entries(parsed.entries).filter(([id]) => id !== 'staging').every(([, e]) => e.status === 'VALID')).toBe(true);
    });
});

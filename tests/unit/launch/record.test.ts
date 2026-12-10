/**
 * The launch record's schema (src/lib/launch/record.ts): strict, every bad shape refused by name, and the committed
 * file valid and empty.
 */
import { readFileSync } from 'node:fs';
import * as path from 'node:path';
import { REPO_ROOT } from '../../helpers/repo-files';
import { fullRecord, TEST_OWNER, TODAY } from '../../helpers/launch';
import { launchRecordSchema, parseLaunchRecord, RECORD_GATE_IDS } from '@/lib/launch/record';
import { LAUNCH_RECORD_OWNER } from '@/lib/launch/owner';

type Gates = Record<string, Record<string, unknown>>;

function withGate(id: string, change: (g: Record<string, unknown>) => void) {
    const r = fullRecord();
    const gates = r.gates as Gates;
    change(gates[id]);
    return r;
}

function problemsOf(raw: unknown, owner: string | null = TEST_OWNER): string[] {
    const parsed = parseLaunchRecord(raw, TODAY, owner);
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
        expect(launchRecordSchema(TODAY, TEST_OWNER).safeParse(fullRecord()).success).toBe(true);
        expect(Object.keys(fullRecord().gates).sort()).toEqual([...RECORD_GATE_IDS].sort());
    });

    it('refuses a date in the future', () => {
        const p = problemsOf(withGate('staging', (g) => (g.recordedAt = '2026-12-11')));
        expect(p).toEqual([expect.stringMatching(/^recordedAt: may not be in the future/)]);
    });

    it('refuses a date that is not a calendar date', () => {
        expect(problemsOf(withGate('staging', (g) => (g.recordedAt = '2026-02-30')))).toEqual([expect.stringMatching(/^recordedAt: must be a date/)]);
    });

    it('only the owner signs: any other name is refused by name, on every gate (D45)', () => {
        for (const id of RECORD_GATE_IDS) {
            expect(problemsOf(withGate(id, (g) => (g.recordedBy = 'B. Somebody')))).toEqual(['recordedBy: "B. Somebody" is not the owner; only the owner signs a launch record (D45)']);
        }
        expect(problemsOf(withGate('pen-test', (g) => (g.recordedBy = 'Example Security Ltd')))).toEqual([expect.stringMatching(/is not the owner/)]);
    });

    it('while the owner\'s name is not configured, every record is refused, and the committed name is a name or null', () => {
        const p = problemsOf(fullRecord(), null);
        expect(p).toHaveLength(RECORD_GATE_IDS.length);
        expect(p.every((l) => l.startsWith("recordedBy: the owner's name is not configured"))).toBe(true);
        if (LAUNCH_RECORD_OWNER !== null) {
            expect(LAUNCH_RECORD_OWNER.trim()).toBe(LAUNCH_RECORD_OWNER);
            expect(LAUNCH_RECORD_OWNER).not.toMatch(/@/);
            expect(LAUNCH_RECORD_OWNER.length).toBeGreaterThan(0);
        }
    });

    it('the owner\'s test needs the exports and the readiness checklists tested, and no minimum count of issues', () => {
        expect(problemsOf(withGate('owner-test', (g) => (g.exportsTested = false)))).toEqual([expect.stringMatching(/^exportsTested: /)]);
        expect(problemsOf(withGate('owner-test', (g) => delete g.readinessChecklistsTested))).toEqual([expect.stringMatching(/^readinessChecklistsTested: /)]);
        expect(problemsOf(withGate('owner-test', (g) => delete g.issues))).toEqual([]);
        expect(problemsOf(withGate('owner-test', (g) => (g.issues = [])))).toEqual([]);
    });

    it('refuses an issue with neither a pull request nor an answer', () => {
        const p = problemsOf(withGate('owner-test', (g) => ((g.issues as Array<Record<string, unknown>>)[0].resolution = {})));
        expect(p.length).toBeGreaterThan(0);
        expect(p.every((l) => l.startsWith('issues.0.resolution'))).toBe(true);
    });

    it('records no trial, beta or output review: those gates are gone (D45)', () => {
        for (const id of ['author-trial', 'closed-beta', 'output-review']) expect(RECORD_GATE_IDS).not.toContain(id);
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
        const parsed = parseLaunchRecord(r, TODAY, TEST_OWNER);
        expect(parsed.fileProblems).toEqual(['gates: unknown gate id "launch-party"']);
        expect(launchRecordSchema(TODAY, TEST_OWNER).safeParse(r).success).toBe(false);
    });

    it('refuses an unknown field by name', () => {
        expect(problemsOf(withGate('staging', (g) => (g.approvedBy = 'someone')))).toEqual(['unknown field "approvedBy"']);
    });

    it('refuses a wrong format', () => {
        expect(parseLaunchRecord({ format: 'something/2', gates: {} }, TODAY).fileProblems).toEqual([expect.stringMatching(/^format: /)]);
        expect(parseLaunchRecord(null, TODAY).fileProblems.length).toBeGreaterThan(0);
    });

    it('a bad entry fails only its own gate', () => {
        const parsed = parseLaunchRecord(withGate('staging', (g) => (g.mirrorsProduction = false)), TODAY, TEST_OWNER);
        expect(parsed.entries.staging.status).toBe('INVALID');
        expect(Object.entries(parsed.entries).filter(([id]) => id !== 'staging').every(([, e]) => e.status === 'VALID')).toBe(true);
    });
});

/**
 * THE CATALOGUE'S MOUNT GATE (Phase 8.2; `src/lib/patterns/catalogue/mount.ts`), over a SYNTHETIC catalogue built in a
 * temporary directory from the committed public-domain unit texts (`tests/helpers/pattern-catalogue.ts`: test
 * fixtures, never reviewed catalogue data). Each case fails when the gate stops refusing what it names:
 *   - a valid synthetic catalogue MOUNTS, with the evidence, coverage and shared patterns its record holds, and an
 *     absence reading NOT_FOUND over a work whose every unit is covered, NOT_FOUND_IN_REVIEWED when it is not found
 *     in the covered units of a partly covered one, UNKNOWN when none is covered (hazard 12, D112);
 *   - no record at all is NOT_PRESENT, never a failure;
 *   - it refuses, naming each: a changed file; a moved quote; an unreviewed occurrence and a re-hashed one; an
 *     unreviewed alias or figure table (never the tie-relation-type table, D112); a structural record in production; a pattern with no witness; and the rest of its checks;
 *   - the build writes the same bytes from the same files, and refuses a pattern with no witness;
 *   - the start-up line carries codes and counts, and nothing when the catalogue mounts.
 */
import fs from 'node:fs';
import path from 'node:path';
import { buildCatalogueRecord } from '@/lib/patterns/catalogue/build-record';
import { catalogueMountReport, dissectionRecordPin, judgeCatalogue, type CatalogueMount, type MountFailureCode } from '@/lib/patterns/catalogue/mount';
import { CATALOGUE_RECORD_FILE, workFilePath, type CatalogueRecord } from '@/lib/patterns/catalogue/record';
import { patternDissectRecordPin, PATTERN_DISSECT_RECORDS } from '@/lib/patterns/dissect/record-gate';
import { TENSOR_LOGIC_VERSION } from '@/lib/tensor-logic';
import { FIXTURE_WORKS, makeFixtureCatalogue, reviewedTables, type FixtureCatalogue } from '../../../helpers/pattern-catalogue';

const TABLES_REVIEWED = reviewedTables();
const judge = (c: FixtureCatalogue, mode: 'model' | 'structural' = 'model', tables = TABLES_REVIEWED): CatalogueMount => judgeCatalogue({ root: c.root, mode, tables });
const codes = (m: CatalogueMount): MountFailureCode[] => (m.state === 'REFUSED' ? [...new Set(m.failures.map((f) => f.code))].sort() : []);

let made: FixtureCatalogue[] = [];
const fixture = (...args: Parameters<typeof makeFixtureCatalogue>) => {
    const c = makeFixtureCatalogue(...args);
    made.push(c);
    return c;
};
afterEach(() => {
    for (const c of made) c.remove();
    made = [];
});

describe('a valid synthetic catalogue mounts', () => {
    it('MOUNTED, with each pattern\'s witnesses, the shared pattern and each work\'s coverage', () => {
        const c = fixture();
        const m = judge(c);
        if (m.state !== 'MOUNTED') throw new Error(JSON.stringify(m));
        const ev = new Map(m.catalogue.evidence.map((e) => [e.name, new Map(e.works.map((w) => [w.work, w] as const))] as const));
        // The descent with a guide: the offer in Inf. 1 told before the descent in Inf. 3.
        expect(ev.get('FixtureDescentWithAGuide')?.get('commedia')?.witnesses).toEqual([{ roles: { traveller: 'e.dante', guide: 'e.virgil', realm: 'e.hell' }, steps: { offer: 'inf.1:o1', descent: 'inf.3:o1' } }]);
        // The Odyssey is covered whole, so the absence reads NOT_FOUND; over the Commedia, partly covered, the escort
        // is not found in the covered units (Inf. 1 and 3) and reads NOT_FOUND_IN_REVIEWED (D112).
        expect(ev.get('FixtureDescentWithAGuide')?.get('odyssey')).toMatchObject({ witnesses: [], absent: 'NOT_FOUND' });
        expect(ev.get('FixtureEscortOfTheDead')?.get('commedia')).toMatchObject({ witnesses: [], absent: 'NOT_FOUND_IN_REVIEWED' });
        expect(ev.get('FixtureEscortOfTheDead')?.get('odyssey')?.witnesses).toEqual([{ roles: { escort: 'e.mercury', dead: 'e.suitors' }, steps: { escort: 'od.24:o1' } }]);
        expect(m.catalogue.shared).toEqual(['FixtureLeading']);
        const works = new Map(m.catalogue.works.map((w) => [w.work, w] as const));
        expect(works.get('odyssey')?.uncovered).toEqual([]);
        // Inf. 2's occurrence is unreviewed, so Inf. 2 is not covered; only Inf. 1 and Inf. 3 are.
        expect(works.get('commedia')?.covered).toEqual(['inf.1', 'inf.3']);
        // A rejected occurrence and an unreviewed one are not mounted.
        expect([...(works.get('commedia')?.occurrences.keys() ?? [])]).toEqual(['inf.1:o1', 'inf.3:o1']);
        expect(catalogueMountReport(m)).toBeNull();
    });

    it('a structural record mounts outside production, as the packs\' records do', () => {
        const c = fixture({ generatorKind: 'structural' });
        expect(judge(c, 'structural').state).toBe('MOUNTED');
    });

    it('the build writes the same bytes from the same files, and pins every file and the engine', () => {
        const c = fixture();
        const before = c.read(CATALOGUE_RECORD_FILE);
        c.rebuild();
        expect(c.read(CATALOGUE_RECORD_FILE)).toBe(before);
        const record = c.readJson<CatalogueRecord>(CATALOGUE_RECORD_FILE);
        expect(record.tensorLogicVersion).toBe(TENSOR_LOGIC_VERSION);
        expect(record.files.map((f) => f.path)).toEqual([
            'patterns.json',
            'texts.json',
            'works/commedia/candidate.json',
            'works/commedia/dissection-record.json',
            'works/commedia/review.json',
            'works/odyssey/candidate.json',
            'works/odyssey/dissection-record.json',
            'works/odyssey/review.json',
        ]);
    });

    it('pins the dissection record exactly as the reading gate pins one', () => {
        const committed = PATTERN_DISSECT_RECORDS.NARRATIVE as { format: string };
        expect(dissectionRecordPin(committed, committed.format)).toEqual(patternDissectRecordPin(committed));
    });
});

describe('coverage is judged per unit (D112)', () => {
    type RecordedAbsence = { name: string; works: { work: string; witnesses: unknown[]; absent: string | null }[] };
    const absenceOf = (c: FixtureCatalogue, name: string, work: string) => c.readJson<{ patterns: RecordedAbsence[] }>(CATALOGUE_RECORD_FILE).patterns.find((p) => p.name === name)?.works.find((w) => w.work === work);
    const withPattern = (pattern: unknown) => {
        const file = JSON.parse(fs.readFileSync(path.join(process.cwd(), 'tests/fixtures/patterns/catalogue-mount/patterns.json'), 'utf8')) as { patterns: unknown[] };
        file.patterns.push(pattern);
        return JSON.stringify(file, null, 4);
    };
    const SETTING_OUT = { name: 'FixtureSettingOut', label: 'a figure sets out', definition: 'A figure leaves for a journey.', roles: [{ key: 'traveller', label: 'the traveller' }], steps: [{ key: 'out', move: 'DEPART', slots: { traveller: 'traveller' }, label: 'the setting out' }] };

    it('a pattern not found in the covered units of a partly covered work reads NOT_FOUND_IN_REVIEWED, and so does the build', () => {
        const c = fixture();
        expect(absenceOf(c, 'FixtureEscortOfTheDead', 'commedia')).toMatchObject({ witnesses: [], absent: 'NOT_FOUND_IN_REVIEWED' });
        expect(absenceOf(c, 'FixtureDescentWithAGuide', 'odyssey')).toMatchObject({ witnesses: [], absent: 'NOT_FOUND' });
    });

    it('a pattern whose only possible witness is an unjudged occurrence of an uncovered unit is still NOT_FOUND_IN_REVIEWED: true of the reviewed part, which never holds it', () => {
        // Inf. 2's departure is unreviewed (Inf. 2 is not covered) and Inf. 1's is rejected: no departure is mounted.
        const c = fixture({ patterns: withPattern(SETTING_OUT), allowEmptyEvidence: true });
        expect(absenceOf(c, 'FixtureSettingOut', 'commedia')).toMatchObject({ witnesses: [], absent: 'NOT_FOUND_IN_REVIEWED' });
        expect(absenceOf(c, 'FixtureSettingOut', 'odyssey')).toMatchObject({ witnesses: [], absent: 'NOT_FOUND' });
    });

    it('a work with no covered unit reads UNKNOWN: nothing reviewed settles an absence there', () => {
        // Inf. 1's guide is accepted, but its other occurrence is left unjudged, and so is Inf. 2's: something is mounted,
        // and no unit is covered.
        const commedia = { ...FIXTURE_WORKS[0], read: ['inf.1', 'inf.2'], occurrences: FIXTURE_WORKS[0].occurrences.filter((o) => o.unit !== 'inf.3').map((o) => (o.key === 'inf.1:o2' ? { ...o, verdict: null } : o)) };
        const c = fixture({ works: [commedia, FIXTURE_WORKS[1]], allowEmptyEvidence: true });
        expect(absenceOf(c, 'FixtureEscortOfTheDead', 'commedia')).toMatchObject({ witnesses: [], absent: 'UNKNOWN' });
        expect(c.readJson<{ works: { work: string; covered: string[] }[] }>(CATALOGUE_RECORD_FILE).works.find((w) => w.work === 'commedia')?.covered).toEqual([]);
    });
});

describe('no catalogue is its own state', () => {
    it('NOT_PRESENT without a record, never a failure', () => {
        const c = fixture();
        fs.rmSync(path.join(c.root, CATALOGUE_RECORD_FILE));
        const m = judge(c);
        expect(m.state).toBe('NOT_PRESENT');
        expect(catalogueMountReport(m)).toMatch(/no story-pattern catalogue is committed yet/);
    });

    it('the committed catalogue holds no record yet, so it is NOT_PRESENT', () => {
        expect(judgeCatalogue({ mode: 'model' }).state).toBe('NOT_PRESENT');
    });
});

describe('the gate refuses, naming each failure', () => {
    it('a changed file', () => {
        const c = fixture();
        const patterns = c.readJson<{ patterns: { definition: string }[] }>('patterns.json');
        patterns.patterns[0].definition = 'One figure offers to lead another, and later both go down among the dead.';
        c.writeJson('patterns.json', patterns);
        const m = judge(c);
        expect(codes(m)).toContain('FILE_CHANGED');
        expect(m.state === 'REFUSED' && m.failures.find((f) => f.code === 'FILE_CHANGED')?.where).toBe('patterns.json');
        expect(catalogueMountReport(m)).toMatch(/cannot mount .*FILE_CHANGED ×1.*503 CATALOGUE_NOT_MOUNTABLE/);
    });

    it('a moved quote', () => {
        const c = fixture();
        const rel = workFilePath('commedia', 'candidate.json');
        const candidate = c.readJson<{ occurrences: { key: string; start: number; end: number }[] }>(rel);
        const o = candidate.occurrences.find((x) => x.key === 'inf.3:o1')!;
        o.start += 1;
        o.end += 1;
        c.writeJson(rel, candidate);
        expect(codes(judge(c))).toEqual(expect.arrayContaining(['FILE_CHANGED', 'QUOTE_MOVED']));
    });

    it('a changed unit text moves every quote in it (the text is pinned through texts.json)', () => {
        const c = fixture();
        const file = 'works/commedia/text/inf.3.txt';
        c.write(file, c.read(file).replace('Through me the way among the people lost', 'Through me the road among the people lost'));
        expect(codes(judge(c))).toContain('QUOTE_MOVED');
    });

    it('an unreviewed occurrence', () => {
        const c = fixture();
        const rel = workFilePath('commedia', 'review.json');
        const review = c.readJson<{ verdicts: { occurrence: string }[] }>(rel);
        review.verdicts = review.verdicts.filter((v) => v.occurrence !== 'inf.3:o1');
        c.writeJson(rel, review);
        const m = judge(c);
        expect(codes(m)).toEqual(expect.arrayContaining(['FILE_CHANGED', 'UNREVIEWED_OCCURRENCE', 'MOUNTED_CHANGED']));
        expect(m.state === 'REFUSED' && m.failures.some((f) => f.code === 'UNREVIEWED_OCCURRENCE' && f.where === 'commedia:inf.3:o1')).toBe(true);
    });

    it('a re-hashed occurrence: a verdict whose content hash is not the occurrence\'s own', () => {
        const c = fixture();
        const rel = workFilePath('commedia', 'review.json');
        const review = c.readJson<{ verdicts: { occurrence: string; contentHash: string }[] }>(rel);
        review.verdicts.find((v) => v.occurrence === 'inf.3:o1')!.contentHash = `sha256:${'b'.repeat(64)}`;
        c.writeJson(rel, review);
        expect(codes(judge(c))).toEqual(expect.arrayContaining(['REVIEW_HASH_MISMATCH']));
    });

    it('an unreviewed table: the alias and figure tables must each be reviewed (D62)', () => {
        const c = fixture();
        const unreviewed = { reviewedAt: null, reviewedBy: null, reviewedHash: null };
        const tables = { ...TABLES_REVIEWED, aliases: { ...TABLES_REVIEWED.aliases, ...unreviewed }, figures: { ...TABLES_REVIEWED.figures, ...unreviewed } };
        const m = judgeCatalogue({ root: c.root, mode: 'model', tables });
        expect(m.state === 'REFUSED' && m.failures.filter((f) => f.code === 'UNREVIEWED_TABLE').map((f) => f.where).sort()).toEqual(['aliases', 'figures']);
    });

    it('the tie-relation-type table is not asked (D112): no tie is mounted, so it may stand unreviewed', () => {
        const c = fixture();
        const tables = { ...TABLES_REVIEWED, 'tie-relation-type': { ...TABLES_REVIEWED['tie-relation-type'], reviewedAt: null, reviewedBy: null, reviewedHash: null } };
        expect(judgeCatalogue({ root: c.root, mode: 'model', tables }).state).toBe('MOUNTED');
    });

    it('a stale table review: the content changed after the owner reviewed it', () => {
        const c = fixture();
        const tables = { ...TABLES_REVIEWED, aliases: { ...TABLES_REVIEWED.aliases, reviewedHash: `sha256:${'c'.repeat(64)}` } };
        const m = judgeCatalogue({ root: c.root, mode: 'model', tables });
        expect(m.state === 'REFUSED' && m.failures.filter((f) => f.code === 'UNREVIEWED_TABLE').map((f) => f.where)).toEqual(['aliases']);
    });

    it('a structural record in production', () => {
        const c = fixture({ generatorKind: 'structural' });
        expect(codes(judge(c, 'model'))).toContain('STRUCTURAL_RECORD');
    });

    it('a pattern with no witness in any work (EMPTY_EVIDENCE); the build refuses to record one', () => {
        const extra = JSON.parse(fs.readFileSync(path.join(process.cwd(), 'tests/fixtures/patterns/catalogue-mount/patterns.json'), 'utf8')) as { patterns: unknown[] };
        extra.patterns.push({
            name: 'FixtureCallingUpTheDead',
            label: 'the dead called up from the threshold',
            definition: 'A living figure calls the dead up to speak with them.',
            roles: [{ key: 'caller', label: 'the one who calls' }, { key: 'dead', label: 'the dead called' }],
            steps: [{ key: 'call', move: 'CALL_UP_THE_DEAD', slots: { caller: 'caller', dead: 'dead' }, label: 'the calling' }],
        });
        const c = fixture({ patterns: `${JSON.stringify(extra, null, 2)}\n`, allowEmptyEvidence: true });
        expect(buildCatalogueRecord(c.root).ok).toBe(false);
        expect(buildCatalogueRecord(c.root)).toMatchObject({ problems: [expect.stringMatching(/^EMPTY_EVIDENCE FixtureCallingUpTheDead/)] });
        const m = judge(c);
        expect(codes(m)).toEqual(['EMPTY_EVIDENCE']);
        expect(m.state === 'REFUSED' && m.failures[0].where).toBe('FixtureCallingUpTheDead');
    });

    it('a record made under another engine version', () => {
        const c = fixture();
        const record = c.readJson<CatalogueRecord>(CATALOGUE_RECORD_FILE);
        c.writeJson(CATALOGUE_RECORD_FILE, { ...record, tensorLogicVersion: TENSOR_LOGIC_VERSION + 1 });
        expect(codes(judge(c))).toEqual(['ENGINE_VERSION_CHANGED']);
    });

    it('a recorded witness the engine does not find again', () => {
        const c = fixture();
        const record = c.readJson<CatalogueRecord>(CATALOGUE_RECORD_FILE);
        const p = record.patterns.find((x) => x.name === 'FixtureLeading')!;
        const commedia = p.works.find((w) => w.work === 'commedia')!;
        (commedia.witnesses as { roles: Record<string, string>; steps: Record<string, string> }[]).push({ roles: { guide: 'e.dante', ward: 'e.virgil' }, steps: { lead: 'inf.1:o1' } });
        c.writeJson(CATALOGUE_RECORD_FILE, record);
        expect(codes(judge(c))).toEqual(['EVIDENCE_CHANGED']);
    });

    it('a review that is not the owner\'s', () => {
        const c = fixture();
        const rel = workFilePath('odyssey', 'review.json');
        c.writeJson(rel, { ...c.readJson<Record<string, unknown>>(rel), reviewedBy: 'Somebody Else' });
        expect(codes(judge(c))).toEqual(expect.arrayContaining(['FILE_CHANGED', 'REVIEW_REFUSED']));
    });

    it('a dissection record other than the one the reading named', () => {
        const c = fixture();
        const rel = workFilePath('odyssey', 'dissection-record.json');
        c.writeJson(rel, { ...c.readJson<Record<string, unknown>>(rel), ranAt: '2026-12-31T01:00:00Z' });
        expect(codes(judge(c))).toEqual(expect.arrayContaining(['FILE_CHANGED', 'RECORD_PIN_MISMATCH']));
    });

    it('a pattern label that names a published framework', () => {
        const c = fixture();
        const patterns = c.readJson<{ patterns: { label: string }[] }>('patterns.json');
        patterns.patterns[1].label = 'the hero’s journey down';
        c.writeJson('patterns.json', patterns);
        expect(codes(judge(c))).toEqual(expect.arrayContaining(['FILE_CHANGED', 'FRAMEWORK_NAME']));
    });

    it('a record that leaves a file unpinned', () => {
        const c = fixture();
        const record = c.readJson<CatalogueRecord>(CATALOGUE_RECORD_FILE);
        c.writeJson(CATALOGUE_RECORD_FILE, { ...record, files: record.files.filter((f) => f.path !== 'texts.json') });
        expect(codes(judge(c))).toContain('RECORD_FILES_INCOMPLETE');
    });

    it('an unreadable record', () => {
        const c = fixture();
        c.write(CATALOGUE_RECORD_FILE, '{');
        expect(codes(judge(c))).toEqual(['RECORD_UNREADABLE']);
    });
});

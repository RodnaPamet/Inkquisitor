/**
 * EVERY ENGINE RECORD IS A RECORD, AND THE STALE ONES ARE KNOWN (Phase 13.1; THE BY-HAND RECORD in
 * `docs/game/ROADMAP.md`). A record in `docs/engine-records/` says what a person saw a tool do with one add-on folder and
 * one contract. This works both hashes out again from the files. An edit to an add-on, or to the contract, makes a record
 * stale, and the application then refuses writes on it (`recordStateFor`) whatever is said here.
 *
 * So a stale record does no harm, and nobody can be asked to own the tool in order to change a file. But it has to be
 * SEEN: a record that went stale is made again, removed, or named in `STALE` in the same pull request, which is the list
 * hardening reads (H11). A name there whose record is current again fails too.
 *
 * With no record at all this passes: then every write is refused, on every version.
 */
import path from 'node:path';
import { readRecord, readRecords, recordFactsAt, recordFileName, RECORDS_FOLDER, staleLines, type ReadRecord, type RecordFacts } from '@/lib/tools/records';
import { aRecord, factsOf } from '../helpers/engine-records';
import { GIT_POPULATION } from '../helpers/population';
import { REPO_ROOT } from '../helpers/repo-files';
import { sha256Of } from '@/lib/tools/command';

/** Records that are stale, by file name, each with the pull request that staled it. */
const STALE: Readonly<Record<string, string>> = {};

function problems(records: readonly ReadRecord[], facts: Pick<RecordFacts, 'bridgeSha256' | 'contractSha256'>, known: Readonly<Record<string, string>>): string[] {
    const out: string[] = [];
    const stale = new Set<string>();
    for (const { name, record } of records) {
        if (!record) {
            out.push(`${name}: not a record, or not under its own name`);
            continue;
        }
        const lines = staleLines(record, facts);
        if (lines.length === 0) continue;
        stale.add(name);
        if (!Object.hasOwn(known, name)) out.push(`${name}: stale (${lines.join(', ')}): make it again, remove it, or name it in STALE`);
    }
    for (const name of Object.keys(known)) if (!stale.has(name)) out.push(`${name}: in STALE, and not stale`);
    return out;
}

it('every engine record is one, and each stale one is named', () => {
    expect(problems(readRecords(REPO_ROOT), recordFactsAt(REPO_ROOT), STALE)).toEqual([]);
});

it('the folder is there, and holds records and its own notes alone', () => {
    const inside = GIT_POPULATION.files.filter((f) => f.startsWith(`${RECORDS_FOLDER}/`)).map((f) => path.posix.relative(RECORDS_FOLDER, f));
    expect(inside).toContain('README.md');
    expect(inside.filter((f) => f !== 'README.md' && !/^[^/]+\.json$/.test(f))).toEqual([]);
});

describe('planted', () => {
    const facts = factsOf([]);
    const file = (record: ReturnType<typeof aRecord>, name = recordFileName(record)) => readRecord(name, JSON.stringify(record));
    const older = aRecord({ version: '5.8.0', bridgeSha256: sha256Of('an older bridge') });
    const olderName = recordFileName(older);

    it('a current record passes', () => expect(problems([file(aRecord())], facts, {})).toEqual([]));
    it('an edit to the bridge or to the contract is seen', () => {
        expect(problems([file(older)], facts, {})).toEqual([expect.stringContaining('stale (project.check)')]);
        expect(problems([file(aRecord())], { ...facts, contractSha256: () => sha256Of('another') }, {})).toEqual([expect.stringContaining('stale (project.check)')]);
        expect(problems([file(aRecord())], { ...facts, bridgeSha256: () => null }, {})).toHaveLength(1);
    });
    it('a stale one that is named passes, and a name for a current or a missing one fails', () => {
        expect(problems([file(older)], facts, { [olderName]: '#1' })).toEqual([]);
        expect(problems([file(aRecord())], facts, { [recordFileName(aRecord())]: '#1', [olderName]: '#1' })).toHaveLength(2);
    });
    it('a file that is no record, and a record under another name, fail', () => {
        expect(problems([readRecord('notes.json', '{}'), file(aRecord(), 'unreal-5.9.2-2027-02-01.json')], facts, {})).toHaveLength(2);
    });
});

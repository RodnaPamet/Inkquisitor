/**
 * THE EVIDENCE ROOM'S WORDS AND SHAPES (Phase 17.1; D81, D82): the lists the code reads are the lists the database
 * holds; every refusal is one of the settlement's codes and is worded on its own; where studies are offered and where
 * evidence is kept; and what the sealer, the sanitisers and the folders take.
 */
import * as fs from 'node:fs';
import * as path from 'node:path';
import * as bibleText from '@/lib/bible/text';
import { CLAIM_STATUSES, EVIDENCE_KINDS } from '@/lib/game/dissection/evidence';
import { evidenceFolder, newFolderId } from '@/lib/game/evidence/folders';
import { STUDY_ACTS, STUDY_BASES } from '@/lib/game/evidence/rights';
import { EVIDENCE_DUMP_EXCLUDE, EVIDENCE_TABLES, isEvidenceTable } from '@/lib/game/evidence/room';
import { newStudyKey, openEvidence, sealEvidence, SealedFileError } from '@/lib/game/evidence/seal';
import { claimForStorage, claimShapeOk, declarationDetailsForStorage, EvidenceTextError, itemForStorage, oneGameKey, readStudyDetails, studyDetailsForStorage, unitForStorage } from '@/lib/game/evidence/storage';
import {
    ASK_STATES,
    SESSION_LENGTH_MODES,
    SESSION_STATES,
    CLAIM_DECISIONS,
    CLAIM_MAKERS,
    EVIDENCE_FOLDER,
    NEVER_PRINTED,
    PLAY_REFUSALS,
    RIGHTS_HOLDERS,
    RUN_STATES,
    STUDY_BOUND_REFUSALS,
    STUDY_COUNTRIES,
    STUDY_MODES,
    STUDY_REFUSALS,
    STUDY_STATES,
    STUDY_TITLE_MAX,
    TARGET_ANSWERS,
    TERMS_ANSWERS,
    UNIT_STATES,
} from '@/lib/game/evidence/vocabulary';
import { GAME_STUDIES_RELEASED } from '@/lib/game/release';
import { evidenceKeptHere, studiesOffered } from '@/lib/game/studies-offered';
import { LOCAL, LOCAL_LANE, ONLINE } from '../../helpers/edition';
import { REPO_ROOT, repoRelativeFiles } from '../../helpers/repo-files';

const read = (rel: string): string => fs.readFileSync(path.join(REPO_ROOT, rel), 'utf8');
const migrations = repoRelativeFiles()
    .filter((f) => /^prisma\/migrations\/.*\.sql$/.test(f))
    .sort()
    .map(read)
    .join('\n');

/** The values the CHECKs of `table` allow `column`, in the order written. */
function listed(table: string, column: string): string[] {
    const found = [...migrations.matchAll(new RegExp(`ALTER TABLE "${table}" ADD CONSTRAINT "[^"]+" CHECK \\(([\\s\\S]*?)\\);\\n`, 'g'))].flatMap((m) => [...m[1].matchAll(new RegExp(`"${column}" IN \\(([^)]*)\\)`, 'g'))]);
    if (found.length === 0) throw new Error(`${table}.${column}: no list in the migrations' CHECKs`);
    // Another CHECK may name some of the values (a run that is over says how it ended): the whole list is the longest.
    const lists = found.map((m) => m[1].split(',').map((v) => v.trim().replace(/^'|'$/g, ''))).sort((a, b) => b.length - a.length);
    for (const part of lists.slice(1)) for (const v of part) if (!lists[0].includes(v)) throw new Error(`${table}.${column}: a CHECK names ${v}, which its list does not hold`);
    return lists[0];
}

describe('the lists the code reads are the lists the database holds', () => {
    it.each([
        ['EvidenceStudy', 'basis', STUDY_BASES],
        ['EvidenceStudy', 'mode', STUDY_MODES],
        ['EvidenceStudy', 'state', STUDY_STATES],
        ['EvidenceDeclaration', 'rightsHolder', RIGHTS_HOLDERS],
        ['EvidenceDeclaration', 'protection', TARGET_ANSWERS],
        ['EvidenceDeclaration', 'antiCheat', TARGET_ANSWERS],
        ['EvidenceDeclaration', 'online', TARGET_ANSWERS],
        ['EvidenceDeclaration', 'termsBarAnalysis', TERMS_ANSWERS],
        ['EvidenceDeclaration', 'country', STUDY_COUNTRIES],
        ['EvidenceUnit', 'state', UNIT_STATES],
        ['EvidenceItem', 'kind', EVIDENCE_KINDS],
        ['EvidenceClaim', 'status', CLAIM_STATUSES],
        ['EvidenceClaim', 'madeBy', CLAIM_MAKERS],
        ['EvidenceClaim', 'decision', CLAIM_DECISIONS],
        ['EvidenceRun', 'act', STUDY_ACTS],
        ['EvidenceRun', 'state', RUN_STATES],
        ['EvidenceSession', 'lengthMode', SESSION_LENGTH_MODES],
        ['EvidenceSession', 'state', SESSION_STATES],
        ['EvidenceAsk', 'state', ASK_STATES],
    ] as Array<[string, string, readonly string[]]>)('%s.%s', (table, column, list) => {
        expect(listed(table, column)).toEqual([...list]);
    });

    it('no list offers "other", and no ground or act is a free text', () => {
        for (const list of [STUDY_BASES, STUDY_ACTS, STUDY_MODES, RIGHTS_HOLDERS]) expect((list as readonly string[]).filter((v) => /^(OTHER|CUSTOM|FREE)/.test(v))).toEqual([]);
        // A country is asked and unlocks nothing; there, "other" is an answer.
        expect(STUDY_COUNTRIES).toContain('OTHER');
    });

    it('the tables of the room all start "Evidence", which is what the one dump pattern matches', () => {
        expect(EVIDENCE_TABLES.every((t) => t.startsWith('Evidence') && isEvidenceTable(t))).toBe(true);
        expect(['Export', 'EngineReceipt', 'evidenceitem'].map(isEvidenceTable)).toEqual([false, false, false]);
        expect(EVIDENCE_DUMP_EXCLUDE).toBe(`--exclude-table-data="Evidence"*`);
        for (const table of EVIDENCE_TABLES) expect(migrations).toContain(`CREATE TABLE "${table}" (`);
    });
});

describe('the refusals', () => {
    const catalogue = (JSON.parse(read('messages/game/en.json')) as { study: { refusals: Record<string, string> } }).study.refusals;

    it('are the codes of the settlement\'s section 7.2, in its order, then STUDY_LOCAL_ONLY and TERMS_BAR_ANALYSIS (the owner, 2026-12-30)', () => {
        const report = read('docs/game/research/re-rights-lanes-settlement.md');
        const section = report.slice(report.indexOf('### 7.2 Refusal codes'), report.indexOf('The matrix itself is'));
        const theirs = section
            .split('\n')
            .filter((l) => l.startsWith('| `'))
            .flatMap((l) => [...l.split('|')[1].matchAll(/`([A-Z_]+)`/g)].map((m) => m[1]));
        expect(theirs.length).toBeGreaterThan(20);
        expect([...STUDY_REFUSALS]).toEqual([...theirs, 'STUDY_LOCAL_ONLY', 'TERMS_BAR_ANALYSIS']);
        expect(new Set([...STUDY_REFUSALS, ...STUDY_BOUND_REFUSALS]).size).toBe(STUDY_REFUSALS.length + STUDY_BOUND_REFUSALS.length);
    });

    it('each is worded on its own, and nothing else is worded there', () => {
        expect(Object.keys(catalogue)).toEqual([...STUDY_REFUSALS, ...STUDY_BOUND_REFUSALS]);
        const sentences = Object.values(catalogue);
        expect(new Set(sentences).size).toBe(sentences.length);
        for (const [code, text] of Object.entries(catalogue)) expect([code, text.length > 30, /[.]$/.test(text), text.includes(code)]).toEqual([code, true, true, false]);
    });

    it('no wording about a study prints a word that promises what nobody checked', () => {
        const printed = (text: string): string[] => NEVER_PRINTED.filter((w) => new RegExp(`(^|[^a-z])${w.replace(/[-]/g, '[- ]')}([^a-z]|$)`, 'i').test(text));
        expect(printed('It is legal.')).toEqual(['legal']);
        expect(printed('Clean room certified, and copyright free')).toEqual(['copyright-free', 'clean-room certified']);
        expect(printed('An illegally unsafe clearedness')).toEqual([]);
        for (const [code, text] of Object.entries(catalogue)) expect([code, printed(text)]).toEqual([code, []]);
        // Nor anything the study pages show (17.2): every string of the study's catalogue, whatever it is under.
        const study = (JSON.parse(read('messages/game/en.json')) as { study: unknown }).study;
        const strings = (v: unknown, at: string): Array<[string, string]> => (typeof v === 'string' ? [[at, v]] : v && typeof v === 'object' ? Object.entries(v).flatMap(([k, x]) => strings(x, `${at}.${k}`)) : []);
        const all = strings(study, 'study');
        expect(all.length).toBeGreaterThan(150);
        for (const [at, text] of all) expect([at, printed(text)]).toEqual([at, []]);
        // Nor the sentence the full export says of the room.
        expect(printed(read('src/lib/export/archive-layout.ts').split('\n').filter((l) => l.includes('Studies of games')).join(' '))).toEqual([]);
    });
});

describe('where studies are', () => {
    const LOOPBACK = { NODE_ENV: 'production', APP_URL: 'http://localhost:3100', NEXTAUTH_URL: 'http://127.0.0.1:3100' };
    const HOST = { NODE_ENV: 'production', APP_URL: 'https://app.example.test', NEXTAUTH_URL: 'https://app.example.test' };

    it('GAME_STUDIES_RELEASED is a plain boolean constant of its own, false, in the module that imports nothing', () => {
        const source = read('src/lib/game/release.ts');
        expect(source).toMatch(/^export const GAME_STUDIES_RELEASED: boolean = (?:true|false);$/m);
        expect(source).not.toMatch(/^\s*import\b|\brequire\(|\bimport\(/m);
        expect(GAME_STUDIES_RELEASED).toBe(false);
    });

    it.each([
        ['the hosted service', { ...HOST, ...ONLINE }, false],
        ['the hosted edition\'s own test server', { ...LOOPBACK, ...ONLINE }, true],
        ['a test', { NODE_ENV: 'test', ...ONLINE }, true],
        ['somebody\'s own desktop application', { ...LOOPBACK, ...LOCAL }, false],
        ['the desktop application\'s test lane', { ...LOOPBACK, ...LOCAL_LANE }, true],
        ['a packaged build that names the test lane', { ...LOOPBACK, ...LOCAL_LANE, INKQUISITOR_PACKAGED: '1' }, false],
    ] as Array<[string, Record<string, string | undefined>, boolean]>)('while they are not released, on %s they are offered: %s', (_what, e, offered) => {
        expect(studiesOffered(e, false)).toBe(offered);
        // Released, they are there everywhere; where evidence may be kept is another question.
        expect(studiesOffered(e, true)).toBe(true);
    });

    it('evidence is kept only on the author\'s own computer, released or not', () => {
        expect([{ ...HOST, ...ONLINE }, { ...LOOPBACK, ...ONLINE }, { NODE_ENV: 'test', ...ONLINE }].map((e) => evidenceKeptHere(e))).toEqual([false, false, false]);
        expect([{ ...LOOPBACK, ...LOCAL }, { ...LOOPBACK, ...LOCAL_LANE }].map((e) => evidenceKeptHere(e))).toEqual([true, true]);
    });
});

describe('the sealer', () => {
    const doc = studyDetailsForStorage({ title: 'Lanternfall', version: '1.0', platform: '', store: '' });

    it('seals a document under a study\'s key and opens it under that key alone', () => {
        const key = newStudyKey();
        const sealed = sealEvidence(doc, key);
        expect(sealed).toMatch(/^ev1:[A-Za-z0-9+/=]+$/);
        expect(sealed).not.toContain('Lanternfall');
        expect(readStudyDetails(openEvidence(sealed, key))).toEqual({ title: 'Lanternfall', version: '1.0', platform: '', store: '' });
        expect(() => openEvidence(sealed, newStudyKey())).toThrow(SealedFileError);
        // The same document twice is two different columns: nothing can be compared across rows.
        expect(sealEvidence(doc, key)).not.toBe(sealed);
        expect(newStudyKey()).not.toBe(newStudyKey());
    });

    it('refuses what it did not make, and what was changed since', () => {
        const key = newStudyKey();
        const sealed = sealEvidence(doc, key);
        expect(() => openEvidence(JSON.stringify(doc), key)).toThrow(SealedFileError);
        expect(() => openEvidence(`v2:${sealed.slice(4)}`, key)).toThrow(SealedFileError);
        const bytes = Buffer.from(sealed.slice(4), 'base64');
        bytes[bytes.length - 1] ^= 1;
        expect(() => openEvidence(`ev1:${bytes.toString('base64')}`, key)).toThrow(SealedFileError);
        expect(() => openEvidence('ev1:', key)).toThrow(SealedFileError);
    });
});

describe('what is sealed is cleaned and bounded first', () => {
    it('markup, control characters and line breaks leave a title; an empty or too long one is refused by name', () => {
        expect(studyDetailsForStorage({ title: ' <b>Lantern</b>\u0000fall\nII ', version: '1.0', platform: '', store: '' })).toMatchObject({ title: 'Lanternfall II' });
        const refused = (fn: () => unknown): unknown => {
            try {
                fn();
            } catch (err) {
                return err instanceof EvidenceTextError ? [err.problem, err.field] : err;
            }
            return null;
        };
        expect(refused(() => studyDetailsForStorage({ title: '<i></i>', version: '1', platform: '', store: '' }))).toEqual(['EMPTY', 'title']);
        expect(refused(() => studyDetailsForStorage({ title: 'x', version: '  ', platform: '', store: '' }))).toEqual(['EMPTY', 'version']);
        expect(refused(() => studyDetailsForStorage({ title: 'x'.repeat(STUDY_TITLE_MAX + 1), version: '1', platform: '', store: '' }))).toEqual(['TOO_LONG', 'title']);
        expect(refused(() => unitForStorage({ name: '' }))).toEqual(['EMPTY', 'name']);
        expect(refused(() => claimForStorage({ text: '<p></p>' }))).toEqual(['EMPTY', 'text']);
        expect(refused(() => itemForStorage({ evidence: { kind: 'PLAY_NOTE', locator: {} } }))).toEqual(['SHAPE', 'evidence']);
        // An error names a field and a problem: never the text.
        expect(String(refused(() => declarationDetailsForStorage({ rightsHolderName: `Studio ${'x'.repeat(900)}` })))).toBe('TOO_LONG,rightsHolderName');
    });

    it('a piece of evidence keeps its kind and locator, each text cleaned; a claim is held to how much evidence its status needs', () => {
        const quote = 'the lamps cost oil';
        const item = itemForStorage({ evidence: { kind: 'PLAY_NOTE', locator: { noteId: 'n1', span: { start: 0, end: quote.length }, sessionId: 's1', date: '2026-12-30', quote: `<em>${quote}</em>` } }, text: `${quote}<script>x</script>` });
        expect(item.evidence).toMatchObject({ kind: 'PLAY_NOTE', locator: { quote } });
        expect(item.text.startsWith(quote)).toBe(true);
        expect(item.text).not.toContain('<');
        expect([claimShapeOk('OBSERVED', []), claimShapeOk('OBSERVED', ['i1']), claimShapeOk('WORKED_OUT', ['i1']), claimShapeOk('WORKED_OUT', ['i1', 'i2']), claimShapeOk('INTENT_UNKNOWN', []), claimShapeOk('GUESSED', ['i1'])]).toEqual([false, true, false, true, true, false]);
    });

    it('a text inside a piece of evidence or a figure is bounded before it is cleaned: a long one, a deep one and a wide one are refused unread', () => {
        const clean = jest.spyOn(bibleText, 'plainBlock');
        try {
            const at = (quote: unknown) => ({ evidence: { kind: 'PLAY_NOTE', locator: { noteId: 'n1', span: { start: 0, end: 4 }, sessionId: 's1', date: '2026-12-30', quote } } });
            const problem = (fn: () => unknown): unknown => {
                try {
                    fn();
                } catch (err) {
                    return err instanceof EvidenceTextError ? err.problem : err;
                }
                return null;
            };
            expect(problem(() => itemForStorage(at('x'.repeat(1_000_000))))).toBe('TOO_LONG');
            let deep: unknown = 'the lamps';
            for (let i = 0; i < 50; i++) deep = [deep];
            expect(problem(() => itemForStorage(at(deep)))).toBe('SHAPE');
            expect(problem(() => claimForStorage({ text: 'oil is earned', number: { values: Array.from({ length: 100_000 }, () => 'a') } }))).toBe('SHAPE');
            // Not one of them reached the sanitiser: only the claim's own text did, which is bounded on its own.
            expect(clean.mock.calls.map(([v]) => v)).toEqual(['oil is earned']);
        } finally {
            clean.mockRestore();
        }
    });

    it('one game is one key however its title is typed, and another workspace\'s key for it is another', () => {
        process.env.DATA_ENCRYPTION_KEY ??= 'k'.repeat(64);
        const a = oneGameKey('ws_a', 'Lanternfall II');
        expect(a).toMatch(/^[0-9a-f]{64}$/);
        expect([oneGameKey('ws_a', '  LANTERNFALL — ii!'), oneGameKey('ws_a', 'Lanternfall\u00a0II')]).toEqual([a, a]);
        expect(oneGameKey('ws_a', 'Lanternfall III')).not.toBe(a);
        expect(oneGameKey('ws_b', 'Lanternfall II')).not.toBe(a);
    });
});

describe('a study\'s folder', () => {
    it('is named by 32 random hex characters under "evidence", and nothing else is ever joined to a path', () => {
        const id = newFolderId();
        expect(id).toMatch(/^[0-9a-f]{32}$/);
        expect(newFolderId()).not.toBe(id);
        expect(EVIDENCE_FOLDER).toBe('evidence');
        expect(evidenceFolder('/data', id)).toBe(path.join('/data', 'evidence', id));
        for (const bad of ['', '..', `../${id}`, `${id}/..`, id.toUpperCase(), id.slice(1), `${id}0`, 'projects']) expect(() => evidenceFolder('/data', bad)).toThrow('not a study folder id');
    });
});

describe('the play interview\'s refusals', () => {
    it('are each worded on the page, and nothing is worded that is not one', () => {
        const words = (JSON.parse(read('messages/game/en.json')) as { study: { play: { refusals: Record<string, string> } } }).study.play.refusals;
        // STUDY_TEXT_INVALID is the storage's (both 17.1's and 17.2's writers answer it), worded here for the play pages too.
        expect(Object.keys(words).sort()).toEqual([...PLAY_REFUSALS, 'STUDY_TEXT_INVALID'].sort());
    });
});

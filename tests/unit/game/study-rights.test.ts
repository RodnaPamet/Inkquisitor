/**
 * THE RIGHTS MATRIX AND ITS ONE FUNCTION (Phase 17.1; D81).
 *
 * The table is five grounds by nine acts. It is written out here a second time, by hand, so that a cell changed in
 * `src/lib/game/evidence/rights.ts` is a change in two places that a reviewer reads, never a quiet one. Every refused
 * cell answers the code of its state and names itself; every rule above the table has its own case.
 *
 * OPENING A CELL THAT WAITS FOR COUNSEL IS A CODE CHANGE THIS TEST REFUSES unless counsel's row for THAT cell stands in
 * `docs/launch-reviews/game-study-review.md` as committed, and nothing counsel reviewed has changed since
 * (`studyCellRefusals`). The planted cases build a scratch repository with real git, so every answer is git's own.
 */
import { execFileSync } from 'node:child_process';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { assertActAllowed, closedCells, isActGrant, judgeAct, playTarget, strictest, StudyRefusedError, type RightsDeclaration, type StudyTarget } from '@/lib/game/evidence/acts';
import { CELL_SOURCES, CELL_STATES, cellName, RIGHTS_MATRIX, STUDY_ACTS, STUDY_BASES, type CellState, type RightsCell, type StudyAct, type StudyBasis } from '@/lib/game/evidence/rights';
import { STUDY_REFUSALS } from '@/lib/game/evidence/vocabulary';
import { utcToday } from '@/lib/launch/dates';
import { realGit } from '@/lib/launch/git';
import { STUDY_REVIEW_PATH, STUDY_REVIEWED_PATHS } from '@/lib/launch/repo-facts';
import { tableAfterHeading } from '@/lib/launch/review-docs';
import { cellsIn, COUNSEL_CELLS, studyCellRefusals } from '@/lib/launch/study-rights';
import { REPO_ROOT } from '../../helpers/repo-files';

const TODAY = '2026-12-30';

/** The table, written out: one line an act, one column a ground, in `STUDY_BASES` order. */
const WRITTEN_OUT: Readonly<Record<StudyAct, readonly [CellState, CellState, CellState, CellState, CellState]>> = {
    //                  OWN_WORK  WRITTEN_PERMISSION  OPEN_SOURCE  PUBLIC_DOMAIN  OBSERVE_ONLY
    PLAY_NOTES:        ['ALLOW',  'ALLOW',            'ALLOW',     'ALLOW',       'ALLOW'],
    SCREEN_CAPTURE:    ['ALLOW',  'OWNER',            'OWNER',     'OWNER',       'COUNSEL'],
    PLAIN_FILES:       ['ALLOW',  'OWNER',            'OWNER',     'OWNER',       'COUNSEL'],
    MOD_KIT_DATA:      ['ALLOW',  'OWNER',            'OWNER',     'OWNER',       'COUNSEL'],
    CONTAINER_DATA:    ['ALLOW',  'OWNER',            'OWNER',     'OWNER',       'COUNSEL'],
    METADATA_NAMES:    ['ALLOW',  'OWNER',            'OWNER',     'OWNER',       'REFUSE'],
    DECOMPILED_CODE:   ['ALLOW',  'OWNER',            'OWNER',     'OWNER',       'REFUSE'],
    SAVE_FILES:        ['ALLOW',  'OWNER',            'OWNER',     'OWNER',       'COUNSEL'],
    PROTECTED_CONTENT: ['REFUSE', 'REFUSE',           'REFUSE',    'REFUSE',      'REFUSE'],
};

const CODE_OF: Readonly<Record<Exclude<CellState, 'ALLOW'>, string>> = { OWNER: 'RIGHTS_AWAITS_OWNER', COUNSEL: 'RIGHTS_AWAITS_COUNSEL', REFUSE: 'RIGHTS_ACT_NOT_ALLOWED' };

/** A declaration that says yes to everything a study of files asks, on `basis`. */
const declared = (basis: StudyBasis, over: Partial<RightsDeclaration> = {}): RightsDeclaration => ({
    studyId: 'study1',
    basis,
    lawfulCopy: true,
    noDuty: true,
    rightsHolder: basis === 'OWN_WORK' ? 'ME' : 'SOMEONE_ELSE',
    protection: 'NO',
    antiCheat: 'NO',
    online: 'NO',
    termsBarAnalysis: 'NO',
    stale: false,
    permission: null,
    ...over,
});
/** Files that were looked at and found plain. */
const plain = (over: Partial<StudyTarget> = {}): StudyTarget => ({ scan: { protection: 'NO', antiCheat: 'NO', online: 'NO', consoleImage: false }, today: TODAY, ...over });
const cells = STUDY_BASES.flatMap((basis, column) => STUDY_ACTS.map((act) => [basis, act, WRITTEN_OUT[act][column]] as const));

describe('the matrix', () => {
    it('is five grounds by nine acts, 45 cells, each a state and the row of the research it comes from', () => {
        expect([STUDY_BASES.length, STUDY_ACTS.length, cells.length]).toEqual([5, 9, 45]);
        expect(Object.keys(RIGHTS_MATRIX)).toEqual([...STUDY_BASES]);
        for (const basis of STUDY_BASES) {
            expect(Object.keys(RIGHTS_MATRIX[basis])).toEqual([...STUDY_ACTS]);
            for (const act of STUDY_ACTS) {
                const cell: RightsCell = RIGHTS_MATRIX[basis][act];
                expect([cellName(basis, act), Object.keys(cell).sort(), CELL_STATES.includes(cell.state), CELL_SOURCES.includes(cell.source)]).toEqual([cellName(basis, act), ['source', 'state'], true, true]);
            }
        }
    });

    it.each(cells)('%s / %s is %s', (basis, act, state) => {
        expect(RIGHTS_MATRIX[basis][act].state).toBe(state);
    });

    it('says the same as the table sent to counsel (the game review, group 1)', () => {
        const brief = fs.readFileSync(path.join(REPO_ROOT, 'docs/launch-reviews/game-review.md'), 'utf8');
        const rows = brief.split('\n').filter((l) => /^\| [A-Z][^|]+\| (ALLOW|REFUSE) \|/.test(l)).map((l) => l.split('|').slice(2, 7).map((c) => c.trim()));
        expect(rows).toEqual(STUDY_ACTS.map((act) => [...WRITTEN_OUT[act]]));
    });

    it('where each cell comes from: play is row a, a protected file row j, the owner\'s cells D81 and Q30, a cell for counsel a row of the research', () => {
        for (const basis of STUDY_BASES) {
            expect(RIGHTS_MATRIX[basis].PLAY_NOTES.source).toBe('a');
            expect(RIGHTS_MATRIX[basis].PROTECTED_CONTENT.source).toBe('j');
        }
        const sources = (basis: StudyBasis, state: CellState) => [...new Set(STUDY_ACTS.filter((a) => RIGHTS_MATRIX[basis][a].state === state).map((a) => RIGHTS_MATRIX[basis][a].source))].sort();
        expect(sources('WRITTEN_PERMISSION', 'OWNER')).toEqual(['Q30']);
        expect(sources('OPEN_SOURCE', 'OWNER')).toEqual(['Q30']);
        // The one change from the research, which has ALLOW here: D81 opens files of the author's own games only.
        expect(sources('PUBLIC_DOMAIN', 'OWNER')).toEqual(['D81']);
        expect(sources('OBSERVE_ONLY', 'COUNSEL')).toEqual(['b', 'c', 'd', 'i']);
        expect(sources('OBSERVE_ONLY', 'REFUSE')).toEqual(['g', 'j']);
    });

    it('is frozen: no cell is opened at run time', () => {
        expect(Object.isFrozen(RIGHTS_MATRIX) && Object.isFrozen(RIGHTS_MATRIX.OBSERVE_ONLY) && Object.isFrozen(RIGHTS_MATRIX.OBSERVE_ONLY.PLAIN_FILES)).toBe(true);
        expect(() => {
            (RIGHTS_MATRIX.OBSERVE_ONLY as Record<string, RightsCell>).PLAIN_FILES = { state: 'ALLOW', source: 'c' };
        }).toThrow(TypeError);
        expect(closedCells()).toHaveLength(cells.filter(([, , state]) => state !== 'ALLOW').length);
    });

    it('holds nothing that a setting, a variable or a file on the disk could change', () => {
        for (const file of ['rights.ts', 'acts.ts']) {
            const source = fs.readFileSync(path.join(REPO_ROOT, 'src/lib/game/evidence', file), 'utf8');
            expect([file, /process\.env|\benv\.|node:fs|readFile|localStorage|capabilities\(|isTestServer/.test(source)]).toEqual([file, false]);
        }
        const table = fs.readFileSync(path.join(REPO_ROOT, 'src/lib/game/evidence/rights.ts'), 'utf8');
        expect(table).not.toMatch(/^\s*import\b|\brequire\(|\bimport\(/m);
        // A rule is never beside the table, whose edit opens a cell and stales no sign-off: it is in acts.ts, which counsel reviews.
        expect([...table.matchAll(/export function (\w+)/g)].map((m) => m[1])).toEqual([]);
        expect(STUDY_REVIEWED_PATHS).toContain('src/lib/game/evidence/acts.ts');
    });
});

describe('assertActAllowed', () => {
    it.each(cells.filter(([, , state]) => state === 'ALLOW'))('%s / %s: allowed, and the grant names the study, the act and the ground', (basis, act) => {
        const grant = assertActAllowed(declared(basis), act, plain());
        expect([isActGrant(grant), grant.studyId, grant.act, grant.basis]).toEqual([true, 'study1', act, basis]);
    });

    it.each(cells.filter(([, , state]) => state !== 'ALLOW'))('%s / %s: refused %s by its own code, naming the cell', (basis, act, state) => {
        const verdict = judgeAct(declared(basis, { permission: { acts: [...STUDY_ACTS], endsOn: null } }), act, plain());
        expect(verdict).toEqual({ allowed: false, reason: CODE_OF[state as Exclude<CellState, 'ALLOW'>], basis, act });
        let thrown: unknown;
        try {
            assertActAllowed(declared(basis), act, plain());
        } catch (err) {
            thrown = err;
        }
        expect(thrown).toBeInstanceOf(StudyRefusedError);
        expect((thrown as StudyRefusedError).details).toEqual({ reason: CODE_OF[state as Exclude<CellState, 'ALLOW'>], basis, act });
        expect((thrown as StudyRefusedError).status).toBe(403);
    });

    it('a grant is what the function answered and nothing shaped like it: a copy, a look-alike and a refusal are none', () => {
        const grant = assertActAllowed(declared('OWN_WORK'), 'PLAIN_FILES', plain());
        expect(Object.isFrozen(grant)).toBe(true);
        for (const not of [{ ...grant }, { studyId: 'study1', act: 'PLAIN_FILES', basis: 'OWN_WORK' }, JSON.parse(JSON.stringify(grant)), null, undefined, 'study1', judgeAct(declared('OBSERVE_ONLY'), 'PLAIN_FILES', plain())]) {
            expect(isActGrant(not)).toBe(false);
        }
    });

    it('nothing declared is RIGHTS_BASIS_MISSING, for every act; so is a file act on a declaration that answered only what play asks', () => {
        for (const act of STUDY_ACTS) expect(judgeAct(null, act, plain())).toEqual({ allowed: false, reason: 'RIGHTS_BASIS_MISSING' });
        const playOnly = declared('OWN_WORK', { rightsHolder: null, protection: null, antiCheat: null, online: null, termsBarAnalysis: null });
        expect(judgeAct(playOnly, 'PLAY_NOTES', playTarget(TODAY))).toMatchObject({ allowed: true });
        expect(judgeAct(playOnly, 'PLAIN_FILES', plain())).toEqual({ allowed: false, reason: 'RIGHTS_BASIS_MISSING', act: 'PLAIN_FILES' });
    });

    it('a copy not come by properly and a duty not to look override every ALLOW, play included (rule 4), the copy asked first', () => {
        for (const [basis, act] of cells.filter(([, , state]) => state === 'ALLOW')) {
            expect([basis, act, judgeAct(declared(basis, { lawfulCopy: false }), act, plain())]).toEqual([basis, act, { allowed: false, reason: 'COPY_NOT_LAWFUL' }]);
            expect([basis, act, judgeAct(declared(basis, { noDuty: false }), act, plain())]).toEqual([basis, act, { allowed: false, reason: 'DUTY_NOT_TO_LOOK' }]);
        }
        expect(judgeAct(declared('OWN_WORK', { lawfulCopy: false, noDuty: false }), 'PLAY_NOTES', playTarget(TODAY))).toMatchObject({ reason: 'COPY_NOT_LAWFUL' });
    });

    it('"own work" with a rights holder of someone else is RIGHTS_BASIS_MISMATCH, for play too; my company\'s is my own', () => {
        for (const act of STUDY_ACTS) expect(judgeAct(declared('OWN_WORK', { rightsHolder: 'SOMEONE_ELSE' }), act, plain())).toEqual({ allowed: false, reason: 'RIGHTS_BASIS_MISMATCH', basis: 'OWN_WORK' });
        expect(judgeAct(declared('OWN_WORK', { rightsHolder: 'MY_COMPANY' }), 'DECOMPILED_CODE', plain())).toMatchObject({ allowed: true });
        // On any other ground someone else is who holds it.
        expect(judgeAct(declared('OBSERVE_ONLY', { rightsHolder: 'SOMEONE_ELSE' }), 'PLAY_NOTES', playTarget(TODAY))).toMatchObject({ allowed: true });
    });

    it('a mixed target takes the strictest cell, and the refusal names the ground that gave it (rule 1)', () => {
        expect(strictest(['ALLOW', 'OWNER', 'COUNSEL'])).toBe('COUNSEL');
        expect(strictest(['ALLOW', 'REFUSE', 'COUNSEL', 'OWNER'])).toBe('REFUSE');
        expect(strictest([])).toBe('ALLOW');
        // Every state has its place in the order: one left out of it would never win.
        for (const s of CELL_STATES) expect([s, strictest(['REFUSE', s]), strictest(['ALLOW', s])]).toEqual([s, 'REFUSE', s]);
        const own = declared('OWN_WORK');
        // A paid plug-in inside the author's own game.
        expect(judgeAct(own, 'PLAIN_FILES', plain({ otherBases: ['OBSERVE_ONLY'] }))).toEqual({ allowed: false, reason: 'RIGHTS_AWAITS_COUNSEL', basis: 'OBSERVE_ONLY', act: 'PLAIN_FILES' });
        expect(judgeAct(own, 'DECOMPILED_CODE', plain({ otherBases: ['OPEN_SOURCE', 'OBSERVE_ONLY'] }))).toEqual({ allowed: false, reason: 'RIGHTS_ACT_NOT_ALLOWED', basis: 'OBSERVE_ONLY', act: 'DECOMPILED_CODE' });
        expect(judgeAct(own, 'SAVE_FILES', plain({ otherBases: ['PUBLIC_DOMAIN'] }))).toEqual({ allowed: false, reason: 'RIGHTS_AWAITS_OWNER', basis: 'PUBLIC_DOMAIN', act: 'SAVE_FILES' });
        // Whichever is named first: the mix is the same mix.
        expect(judgeAct(declared('OBSERVE_ONLY'), 'PLAIN_FILES', plain({ otherBases: ['OWN_WORK'] }))).toMatchObject({ reason: 'RIGHTS_AWAITS_COUNSEL', basis: 'OBSERVE_ONLY' });
        // Play is open on every ground, so a mix changes nothing of it.
        expect(judgeAct(own, 'PLAY_NOTES', { ...playTarget(TODAY), otherBases: [...STUDY_BASES] })).toMatchObject({ allowed: true });
    });

    it('anti-cheat means no tool runs, online play is out, and a console image is not opened: said or found (rules 2 and 3)', () => {
        const own = declared('OWN_WORK');
        const found = (over: Partial<NonNullable<StudyTarget['scan']>>) => plain({ scan: { protection: 'NO', antiCheat: 'NO', online: 'NO', consoleImage: false, ...over } });
        expect(judgeAct(declared('OWN_WORK', { antiCheat: 'YES' }), 'PLAIN_FILES', plain())).toEqual({ allowed: false, reason: 'TARGET_ANTI_CHEAT', act: 'PLAIN_FILES' });
        expect(judgeAct(own, 'PLAIN_FILES', found({ antiCheat: 'YES' }))).toMatchObject({ reason: 'TARGET_ANTI_CHEAT' });
        expect(judgeAct(declared('OWN_WORK', { online: 'YES' }), 'SAVE_FILES', plain())).toMatchObject({ reason: 'TARGET_ONLINE' });
        expect(judgeAct(own, 'SAVE_FILES', found({ online: 'YES' }))).toMatchObject({ reason: 'TARGET_ONLINE' });
        expect(judgeAct(own, 'CONTAINER_DATA', found({ consoleImage: true }))).toMatchObject({ reason: 'TARGET_CONSOLE_IMAGE' });
        // A screen capture runs a tool beside the game too.
        expect(judgeAct(declared('OWN_WORK', { antiCheat: 'YES' }), 'SCREEN_CAPTURE', playTarget(TODAY))).toMatchObject({ reason: 'TARGET_ANTI_CHEAT' });
        // None of it stands in the way of playing and writing notes.
        expect(judgeAct(declared('OWN_WORK', { antiCheat: 'YES', online: 'YES', protection: 'YES' }), 'PLAY_NOTES', playTarget(TODAY))).toMatchObject({ allowed: true });
    });

    it('terms that bar analysis refuse every tool act, as online play does, and leave playing and notes alone (the owner, 2026-12-30)', () => {
        const barred = declared('OWN_WORK', { termsBarAnalysis: 'YES' });
        // Every act rule 2 applies to: every act but notes of play.
        for (const act of STUDY_ACTS.filter((a) => a !== 'PLAY_NOTES' && a !== 'PROTECTED_CONTENT')) {
            expect([act, judgeAct(barred, act, plain())]).toEqual([act, { allowed: false, reason: 'TERMS_BAR_ANALYSIS', act }]);
            // "No" and "not stated" change nothing: only a yes refuses.
            expect([act, judgeAct(declared('OWN_WORK', { termsBarAnalysis: 'NOT_STATED' }), act, plain()).allowed]).toEqual([act, true]);
        }
        expect(judgeAct(barred, 'SCREEN_CAPTURE', playTarget(TODAY))).toEqual({ allowed: false, reason: 'TERMS_BAR_ANALYSIS', act: 'SCREEN_CAPTURE' });
        expect(judgeAct(barred, 'PLAY_NOTES', playTarget(TODAY))).toMatchObject({ allowed: true });
        expect(() => assertActAllowed(barred, 'PLAIN_FILES', plain())).toThrow(StudyRefusedError);
        // Its place in the order: after the cell, a stale declaration, anti-cheat and online play; before a lock.
        expect(judgeAct(barred, 'PROTECTED_CONTENT', plain())).toMatchObject({ reason: 'RIGHTS_ACT_NOT_ALLOWED' });
        expect(judgeAct(declared('OBSERVE_ONLY', { termsBarAnalysis: 'YES' }), 'PLAIN_FILES', plain())).toMatchObject({ reason: 'RIGHTS_AWAITS_COUNSEL' });
        expect(judgeAct(barred, 'PLAIN_FILES', { ...plain(), forUse: true })).toMatchObject({ reason: 'ASSET_EXTRACTION_REFUSED' });
        expect(judgeAct(declared('OWN_WORK', { termsBarAnalysis: 'YES', stale: true }), 'PLAIN_FILES', plain())).toMatchObject({ reason: 'DECLARATION_STALE' });
        expect(judgeAct(declared('OWN_WORK', { termsBarAnalysis: 'YES', antiCheat: 'YES' }), 'PLAIN_FILES', plain())).toMatchObject({ reason: 'TARGET_ANTI_CHEAT' });
        expect(judgeAct(declared('OWN_WORK', { termsBarAnalysis: 'YES', online: 'YES' }), 'PLAIN_FILES', plain())).toMatchObject({ reason: 'TARGET_ONLINE' });
        expect(judgeAct(declared('OWN_WORK', { termsBarAnalysis: 'YES', protection: 'YES' }), 'PLAIN_FILES', plain())).toMatchObject({ reason: 'TERMS_BAR_ANALYSIS' });
        expect(judgeAct(declared('OWN_WORK', { termsBarAnalysis: 'YES', protection: 'UNKNOWN' }), 'PLAIN_FILES', plain())).toMatchObject({ reason: 'TERMS_BAR_ANALYSIS' });
        // A declaration that has not answered the question is a declaration a tool act has not got.
        expect(judgeAct(declared('OWN_WORK', { termsBarAnalysis: null }), 'SCREEN_CAPTURE', playTarget(TODAY))).toEqual({ allowed: false, reason: 'RIGHTS_BASIS_MISSING', act: 'SCREEN_CAPTURE' });
    });

    it('a protected file is never opened; not knowing counts as protected; and a file nobody looked at is not opened on the author\'s word', () => {
        const own = declared('OWN_WORK');
        expect(judgeAct(declared('OWN_WORK', { protection: 'YES' }), 'PLAIN_FILES', plain())).toMatchObject({ reason: 'TARGET_PROTECTED' });
        expect(judgeAct(own, 'PLAIN_FILES', plain({ scan: { protection: 'YES', antiCheat: 'NO', online: 'NO', consoleImage: false } }))).toMatchObject({ reason: 'TARGET_PROTECTED' });
        expect(judgeAct(declared('OWN_WORK', { protection: 'UNKNOWN' }), 'PLAIN_FILES', plain())).toMatchObject({ reason: 'TARGET_PROTECTION_UNKNOWN' });
        expect(judgeAct(own, 'PLAIN_FILES', plain({ scan: { protection: 'UNKNOWN', antiCheat: 'NO', online: 'NO', consoleImage: false } }))).toMatchObject({ reason: 'TARGET_PROTECTION_UNKNOWN' });
        expect(judgeAct(declared('OWN_WORK', { antiCheat: 'UNKNOWN' }), 'PLAIN_FILES', plain())).toMatchObject({ reason: 'TARGET_PROTECTION_UNKNOWN' });
        expect(judgeAct(own, 'PLAIN_FILES', playTarget(TODAY))).toMatchObject({ reason: 'TARGET_PROTECTION_UNKNOWN' });
        // What is known to be there outranks what is not known.
        expect(judgeAct(declared('OWN_WORK', { protection: 'UNKNOWN', antiCheat: 'YES' }), 'PLAIN_FILES', plain())).toMatchObject({ reason: 'TARGET_ANTI_CHEAT' });
        // The protected cell itself has no switch: the author's own game included.
        expect(judgeAct(own, 'PROTECTED_CONTENT', plain())).toEqual({ allowed: false, reason: 'RIGHTS_ACT_NOT_ALLOWED', basis: 'OWN_WORK', act: 'PROTECTED_CONTENT' });
    });

    it('a stale declaration, and files asked for to be used, are refused for every act but notes of play', () => {
        for (const act of STUDY_ACTS.filter((a) => a !== 'PLAY_NOTES' && a !== 'PROTECTED_CONTENT')) {
            expect([act, judgeAct(declared('OWN_WORK', { stale: true }), act, plain())]).toEqual([act, { allowed: false, reason: 'DECLARATION_STALE', act }]);
            expect([act, judgeAct(declared('OWN_WORK'), act, plain({ forUse: true }))]).toEqual([act, { allowed: false, reason: 'ASSET_EXTRACTION_REFUSED', act }]);
        }
        expect(judgeAct(declared('OWN_WORK', { stale: true }), 'PLAY_NOTES', playTarget(TODAY))).toMatchObject({ allowed: true });
    });

    it('written permission covers the acts it names until the day it ends: judged over a matrix with that ground opened, since the product\'s own is shut', () => {
        const opened = { ...RIGHTS_MATRIX, WRITTEN_PERMISSION: { ...RIGHTS_MATRIX.WRITTEN_PERMISSION, PLAIN_FILES: { state: 'ALLOW', source: 'Q30' } as RightsCell } };
        const permitted = (acts: StudyAct[], endsOn: string | null) => declared('WRITTEN_PERMISSION', { permission: { acts, endsOn } });
        expect(judgeAct(permitted(['PLAIN_FILES'], null), 'PLAIN_FILES', plain(), opened)).toMatchObject({ allowed: true });
        expect(judgeAct(permitted(['PLAIN_FILES'], TODAY), 'PLAIN_FILES', plain(), opened)).toMatchObject({ allowed: true });
        expect(judgeAct(permitted(['PLAIN_FILES'], '2026-12-29'), 'PLAIN_FILES', plain(), opened)).toEqual({ allowed: false, reason: 'PERMISSION_EXPIRED', basis: 'WRITTEN_PERMISSION', act: 'PLAIN_FILES' });
        expect(judgeAct(permitted(['SAVE_FILES'], null), 'PLAIN_FILES', plain(), opened)).toEqual({ allowed: false, reason: 'PERMISSION_OUT_OF_SCOPE', basis: 'WRITTEN_PERMISSION', act: 'PLAIN_FILES' });
        expect(judgeAct(declared('WRITTEN_PERMISSION'), 'PLAIN_FILES', plain(), opened)).toMatchObject({ reason: 'PERMISSION_OUT_OF_SCOPE' });
        // What a handed-in table allows is a verdict and no grant: no writer of evidence takes it.
        const overAnother = judgeAct(permitted(['PLAIN_FILES'], null), 'PLAIN_FILES', plain(), opened);
        expect(overAnother.allowed && isActGrant(overAnother.grant)).toBe(false);
        const everythingOpen = Object.fromEntries(STUDY_BASES.map((b) => [b, Object.fromEntries(STUDY_ACTS.map((a) => [a, { state: 'ALLOW', source: 'own' }]))])) as unknown as typeof RIGHTS_MATRIX;
        const forged = judgeAct(declared('OBSERVE_ONLY'), 'DECOMPILED_CODE', plain(), everythingOpen);
        expect([forged.allowed, forged.allowed && isActGrant(forged.grant)]).toEqual([true, false]);
        // And over the product's own matrix the same request waits for the owner, whatever the permission says.
        expect(judgeAct(permitted(['PLAIN_FILES'], null), 'PLAIN_FILES', plain())).toMatchObject({ reason: 'RIGHTS_AWAITS_OWNER' });
    });

    it('answers only codes of the list, and reads no clock', () => {
        const reasons = new Set<string>();
        for (const [basis, act] of cells) {
            for (const d of [null, declared(basis), declared(basis, { lawfulCopy: false }), declared(basis, { noDuty: false }), declared(basis, { protection: 'UNKNOWN' }), declared(basis, { stale: true }), declared(basis, { termsBarAnalysis: 'YES' })]) {
                const v = judgeAct(d, act, plain());
                if (!v.allowed) reasons.add(v.reason);
            }
        }
        expect([...reasons].filter((r) => !(STUDY_REFUSALS as readonly string[]).includes(r))).toEqual([]);
        expect(fs.readFileSync(path.join(REPO_ROOT, 'src/lib/game/evidence/acts.ts'), 'utf8')).not.toMatch(/Date\.now|new Date\(/);
    });
});

describe('the cells that wait for counsel', () => {
    it('are written out, and every COUNSEL cell of the matrix is among them: a new one joins the list and the brief', () => {
        const listed = COUNSEL_CELLS.map(([basis, act]) => cellName(basis, act));
        expect(new Set(listed).size).toBe(listed.length);
        expect(cellsIn('COUNSEL').filter((c) => !listed.includes(c))).toEqual([]);
        // None was opened, closed for good or handed to the owner without this list being read again.
        expect(COUNSEL_CELLS.map(([basis, act]) => RIGHTS_MATRIX[basis][act].state)).toEqual(listed.map(() => 'COUNSEL'));
    });

    it('the brief as committed names each of them once, in its Sign-off table, and signs none', () => {
        const brief = fs.readFileSync(path.join(REPO_ROOT, STUDY_REVIEW_PATH), 'utf8');
        const lines = brief.split('\n');
        const signOff = lines.slice(lines.indexOf('## Sign-off')).filter((l) => l.startsWith('| `'));
        expect(signOff.map((l) => l.split('|')[1].replace(/`/g, '').trim())).toEqual(COUNSEL_CELLS.map(([basis, act]) => cellName(basis, act)));
        for (const l of signOff) expect(l.split('|').slice(2, 7).map((c) => c.trim())).toEqual(['', '', '', '', '']);
        // A row that says nothing is no row: the reader the judge uses drops it.
        expect(tableAfterHeading(brief, 'Sign-off')?.filter((r) => r.slice(1).some((c) => c !== ''))).toEqual([]);
        for (const file of STUDY_REVIEWED_PATHS) expect([file, brief.includes(`\`${file}\``), fs.existsSync(path.join(REPO_ROOT, file))]).toEqual([file, true, true]);
        expect(brief).not.toMatch(/@[a-z0-9-]+\.[a-z]{2,}/i);
    });

    it('AT HEAD: a cell of theirs is ALLOW only where counsel\'s row for it stands (every refusal is named when one does not)', () => {
        const opened = COUNSEL_CELLS.filter(([basis, act]) => RIGHTS_MATRIX[basis][act].state === 'ALLOW');
        // A shallow checkout holds no commit counsel signed off: say why first.
        const shallow = realGit(['rev-parse', '--is-shallow-repository'], REPO_ROOT).stdout.trim() === 'true';
        if (opened.length > 0) expect(shallow ? ['this checkout is shallow: a cell\'s sign-off is judged over the history back to the commit counsel read, so check out with fetch-depth: 0'] : []).toEqual([]);
        const committedAt = Number(realGit(['show', '-s', '--format=%ct', 'HEAD'], REPO_ROOT).stdout.trim());
        expect(Number.isInteger(committedAt) && committedAt > 0).toBe(true);
        expect(studyCellRefusals(REPO_ROOT, { today: utcToday(new Date(committedAt * 1000)) })).toEqual([]);
    });
});

/** A scratch repository holding the rules counsel reads and the brief as it is committed here: unsigned. */
function scratch() {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), 'study-rights-'));
    const run = (...args: string[]) => execFileSync('git', args, { cwd: root, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim();
    const write = (rel: string, text: string) => {
        fs.mkdirSync(path.dirname(path.join(root, rel)), { recursive: true });
        fs.writeFileSync(path.join(root, rel), text);
    };
    const commit = (message: string) => {
        run('add', '-A');
        run('-c', 'commit.gpgsign=false', 'commit', '-q', '--no-verify', '--allow-empty', '-m', message);
        return run('rev-parse', 'HEAD');
    };
    run('init', '-q');
    run('config', 'user.email', 'study-rights-test@example.invalid');
    run('config', 'user.name', 'Study rights test');
    for (const f of STUDY_REVIEWED_PATHS) write(f, 'the rules counsel read\n');
    write('src/lib/game/evidence/rights.ts', 'the matrix, every cell shut\n');
    const brief = fs.readFileSync(path.join(REPO_ROOT, STUDY_REVIEW_PATH), 'utf8');
    write(STUDY_REVIEW_PATH, brief);
    const reviewed = commit('the rules counsel reviewed, and the brief unsigned');
    /** The brief with rows added under its Sign-off table. */
    const sign = (...rows: string[]) => write(STUDY_REVIEW_PATH, `${brief.trimEnd()}\n${rows.join('\n')}\n`);
    const row = (cell: string, sha: string, over: Partial<{ counsel: string; date: string; changes: string; done: string }> = {}) =>
        `| \`${cell}\` | ${over.counsel ?? 'A. Counsel'} | ${over.date ?? '2026-12-20'} | ${sha} | ${over.changes ?? 'none'} | ${over.done ?? ''} |`;
    const matrixWith = (...open: Array<readonly [StudyBasis, StudyAct]>) => {
        const m = Object.fromEntries(STUDY_BASES.map((b) => [b, { ...RIGHTS_MATRIX[b] }])) as Record<StudyBasis, Record<StudyAct, RightsCell>>;
        for (const [b, a] of open) m[b][a] = { state: 'ALLOW', source: RIGHTS_MATRIX[b][a].source };
        return m;
    };
    const refusals = (...open: Array<readonly [StudyBasis, StudyAct]>) => studyCellRefusals(root, { today: TODAY, matrix: matrixWith(...open) });
    return { root, run, write, commit, reviewed, sign, row, refusals, remove: () => fs.rmSync(root, { recursive: true, force: true }) };
}

describe('opening a cell that waits for counsel (a scratch repository, real git)', () => {
    const FILES = ['OBSERVE_ONLY', 'PLAIN_FILES'] as const;
    const SAVES = ['OBSERVE_ONLY', 'SAVE_FILES'] as const;
    const files = cellName(...FILES);
    const saves = cellName(...SAVES);
    let repo: ReturnType<typeof scratch>;
    beforeEach(() => {
        repo = scratch();
    });
    afterEach(() => repo.remove());

    it('while every such cell is shut, nothing is asked of the brief, signed or not, there or not', () => {
        expect(repo.refusals()).toEqual([]);
        repo.run('rm', '-q', STUDY_REVIEW_PATH);
        repo.commit('no brief');
        expect(repo.refusals()).toEqual([]);
    });

    it('a cell opened with no sign-off fails; so does each of two; and no brief at all fails by name', () => {
        expect(repo.refusals(FILES)).toEqual([{ cell: files, code: 'CELL_NOT_SIGNED' }]);
        expect(repo.refusals(FILES, SAVES)).toEqual([{ cell: files, code: 'CELL_NOT_SIGNED' }, { cell: saves, code: 'CELL_NOT_SIGNED' }]);
        repo.run('rm', '-q', STUDY_REVIEW_PATH);
        repo.commit('no brief');
        expect(repo.refusals(FILES)).toEqual([{ cell: files, code: 'BRIEF_MISSING' }]);
        repo.write(STUDY_REVIEW_PATH, '# Game study review\n\nNo table here.\n');
        repo.commit('a brief with no table');
        expect(repo.refusals(FILES)).toEqual([{ cell: files, code: 'TABLE_MISSING' }]);
    });

    it('with counsel\'s row for that cell committed, it stands: for that cell and no other', () => {
        repo.sign(repo.row(files, repo.reviewed));
        // Written and not committed is not signed: the brief is read at HEAD.
        expect(repo.refusals(FILES)).toEqual([{ cell: files, code: 'CELL_NOT_SIGNED' }]);
        repo.commit('counsel signs one cell');
        expect(repo.refusals(FILES)).toEqual([]);
        expect(repo.refusals(FILES, SAVES)).toEqual([{ cell: saves, code: 'CELL_NOT_SIGNED' }]);
        // The matrix is not among what counsel read: opening the cell is the edit the row allows.
        repo.write('src/lib/game/evidence/rights.ts', 'the matrix, one cell opened\n');
        repo.commit('the cell is opened');
        expect(repo.refusals(FILES)).toEqual([]);
    });

    it('a row that is not whole, signed by an address, dated ahead, or naming no commit, opens nothing', () => {
        const cases: Array<[string, string]> = [
            [repo.row(files, repo.reviewed, { counsel: '' }), 'SIGN_OFF_INCOMPLETE'],
            [repo.row(files, repo.reviewed, { counsel: 'counsel@example.test' }), 'NAME_IS_EMAIL'],
            [repo.row(files, repo.reviewed, { date: '2027-01-05' }), 'DATE_INVALID'],
            [repo.row(files, 'the latest'), 'COMMIT_INVALID'],
            [repo.row(files, repo.reviewed, { changes: 'reword the refusal' }), 'CHANGES_NOT_DONE'],
            [repo.row(files, repo.reviewed, { changes: 'reword the refusal', done: 'http://example.test/pull/1' }), 'PULL_REQUEST_INVALID'],
        ];
        for (const [row, code] of cases) {
            repo.sign(row);
            repo.commit(`a row that is ${code}`);
            expect([code, repo.refusals(FILES)]).toEqual([code, [{ cell: files, code }]]);
        }
        repo.sign(repo.row(files, repo.reviewed, { changes: 'reword the refusal', done: 'https://example.test/pull/1' }));
        repo.commit('changes asked for and made');
        expect(repo.refusals(FILES)).toEqual([]);
    });

    it('a sign-off naming a commit off the history, or no commit at all, opens nothing', () => {
        repo.run('checkout', '-q', '-b', 'elsewhere');
        repo.write(STUDY_REVIEWED_PATHS[0], 'a branch never merged\n');
        const off = repo.commit('elsewhere');
        repo.run('checkout', '-q', '-');
        repo.sign(repo.row(files, off));
        repo.commit('signed a commit that does not ship');
        expect(repo.refusals(FILES)).toEqual([{ cell: files, code: 'NOT_IN_HISTORY' }]);
        repo.sign(repo.row(files, '0000000deadbeef0000000000000000000000000'));
        repo.commit('signed no commit');
        expect(repo.refusals(FILES)).toEqual([{ cell: files, code: 'NOT_A_COMMIT' }]);
    });

    it('the rules changed since counsel read them: every row closes again, until counsel signs the new ones', () => {
        repo.sign(repo.row(files, repo.reviewed));
        repo.commit('counsel signs');
        for (const changed of STUDY_REVIEWED_PATHS) {
            repo.write(changed, 'a rule reworded\n');
            const now = repo.commit(`${changed} changed`);
            expect([changed, repo.refusals(FILES)]).toEqual([changed, [{ cell: files, code: 'REVIEWED_PATHS_CHANGED' }]]);
            repo.sign(repo.row(files, repo.reviewed), repo.row(files, now));
            repo.commit('counsel reads again');
            expect([changed, repo.refusals(FILES)]).toEqual([changed, []]);
            repo.sign(repo.row(files, now));
            repo.reviewed = now;
            repo.commit('one row');
        }
    });

    it('the last row for a cell counts: a later row that is not whole takes an earlier sign-off back', () => {
        repo.sign(repo.row(files, repo.reviewed), repo.row(saves, repo.reviewed), repo.row(files, 'withdrawn'));
        repo.commit('signed, then withdrawn');
        expect(repo.refusals(FILES, SAVES)).toEqual([{ cell: files, code: 'COMMIT_INVALID' }]);
    });
});

/**
 * The documents the game and desktop work waits on (10.0; D68 to D87): counsel's brief, the three letters to the tools'
 * makers and their outcome table, the accounts, and the decision rows. Later subphases read the brief's Sign-off table
 * and the letters' outcome words by code, so their shape is held here; and the letters and the accounts sit in a public
 * repository, so they are held to carry no address, number or price. Every rule is also shown a planted text it must
 * refuse. No verdict depends on today's date.
 */
import { GAME_REVIEWED_PATHS } from '@/lib/launch/repo-facts';
import * as fs from 'node:fs';
import * as path from 'node:path';
import { isIsoDate } from '@/lib/launch/dates';
import { judgeTrademarkReview, tableAfterHeading, trademarkSignOffCommit } from '@/lib/launch/review-docs';
import { REPO_ROOT, repoRelativeFiles } from '../../helpers/repo-files';

// CommonJS, no dependencies, so it is required as-is.
// eslint-disable-next-line @typescript-eslint/no-require-imports
const stage = require('../../../site/scripts/stage-docs.js');

const read = (rel: string) => fs.readFileSync(path.join(REPO_ROOT, rel), 'utf8');

const BRIEF = 'docs/launch-reviews/game-review.md';
const PATTERN_BRIEF = 'docs/launch-reviews/pattern-review.md';
const LETTERS = 'docs/game/letters/README.md';
const ACCOUNTS = 'docs/game/accounts.md';

/** The header cells of the first table after `## <heading>` (`tableAfterHeading` drops them). */
function tableHeader(markdown: string, heading: string): string[] {
    const lines = markdown.split(/\r?\n/);
    const start = lines.findIndex((l) => l.trim() === `## ${heading}`);
    const header = start < 0 ? undefined : lines.slice(start + 1).find((l) => l.startsWith('|') || l.startsWith('## '));
    return header?.startsWith('|') ? header.replace(/^\|/, '').replace(/\|\s*$/, '').split('|').map((c) => c.trim()) : [];
}

describe('counsel\'s brief', () => {
    const COLUMNS = ['Counsel', 'Date', 'Commit reviewed', 'Changes asked for', 'Done (pull request)'];
    const EMPTY_ROW = '| | | | | |';
    // Later than any row, so a real sign-off is never refused as a date to come.
    const FAR = '2999-12-31';
    const signed = (counsel: string) => {
        const brief = read(BRIEF).trimEnd();
        return `${brief.endsWith(EMPTY_ROW) ? brief.slice(0, -EMPTY_ROW.length).trimEnd() : brief}\n| ${counsel} | 2027-01-15 | 0123abc | none | |\n`;
    };

    it('has a Sign-off table with the pattern brief\'s five columns, in order', () => {
        expect(tableAfterHeading(read(BRIEF), 'Sign-off')).not.toBeNull();
        expect(tableHeader(read(BRIEF), 'Sign-off')).toEqual(COLUMNS);
        expect(tableHeader(read(PATTERN_BRIEF), 'Sign-off')).toEqual(COLUMNS);
    });

    it('is unsigned, or signed as the launch rules ask', () => {
        const verdict = judgeTrademarkReview(read(BRIEF), FAR);
        expect(verdict.done ? [] : verdict.problems).toEqual(verdict.done ? [] : [{ code: 'NOT_SIGNED_OFF', detail: 'counsel' }]);
    });

    it('is read as signed once counsel\'s row is filled, and refuses an email address in place of the name', () => {
        expect(judgeTrademarkReview(signed('Example LLP'), FAR)).toEqual({ done: true, problems: [] });
        expect(trademarkSignOffCommit(signed('Example LLP'))).toBe('0123abc');
        expect(judgeTrademarkReview(signed('counsel@example.test'), FAR).problems).toEqual([{ code: 'NAME_IS_EMAIL', detail: 'Counsel' }]);
    });

    it('sends the cells of studying games to a sign-off file of their own, never published', () => {
        expect(read(BRIEF)).toContain('`docs/launch-reviews/game-study-review.md`');
        expect(stage.publicationRefusals({ sections: [{ label: 'X', docs: [BRIEF] }] }, stage.readRepoFile, stage.listRepoFolder)).not.toEqual([]);
    });

    it('puts all 45 cells of the rights table to counsel, nine acts by five grounds, each with one of the four states', () => {
        const rows = tableAfterHeading(read(BRIEF), 'Questions for counsel') ?? [];
        expect(rows.map(([act, ...cells]) => ({ act, cells: cells.filter((c) => /^(ALLOW|OWNER|COUNSEL|REFUSE)$/.test(c)).length }))).toEqual(
            rows.map(([act]) => ({ act, cells: 5 })),
        );
        expect(new Set(rows.map((r) => r[0])).size).toBe(9);
        // Two rows are the product's position (D81): play is open on every ground, a protected file on none.
        expect(rows[0].slice(1)).toEqual(Array(5).fill('ALLOW'));
        expect(rows[8].slice(1)).toEqual(Array(5).fill('REFUSE'));
    });

    it('names every place game wording will live', () => {
        const section = read(BRIEF).split('## What counsel reviews')[1].split('\n## ')[0];
        // The code's own list (12.1), a glob entry spelt as the brief spells it: a directory and `game-<topic>.md`.
        const places = GAME_REVIEWED_PATHS.flatMap((entry) =>
            entry.includes('*') ? [entry.slice(0, entry.lastIndexOf('/') + 1), entry.slice(entry.lastIndexOf('/') + 1).split('*').join('<topic>')] : [entry],
        );
        expect(places).toEqual(expect.arrayContaining(['messages/game/en.json', 'docs/user/how-to/', 'game-<topic>.md']));
        for (const place of places) {
            expect(section).toContain(`\`${place}\``);
        }
    });
});

/** What a public document of ours may never carry, by name. Dates, versions and clause numbers are none of these. */
function privateDetails(text: string): string[] {
    // A link's address is the maker's own page: its digits are no phone number, and `package@1.2/…` no email address.
    const prose = text.replace(/https?:\/\/[^\s)>\]]+/g, ' ');
    const found: string[] = [];
    if (/[^\s@<>()]+@[^\s@<>()]+\.[^\s@<>()]+/.test(prose)) found.push('EMAIL');
    if (/\+\d[\d ().-]{6,}\d|\(\d{2,4}\)[ -]?\d{3,}|\b\d{2,4}[ .-]\d{3,4}[ .-]\d{3,4}\b/.test(prose)) found.push('PHONE');
    if (/[$€£¥]\s?\d|\b\d[\d,.]*\s?(?:[$€£¥]|(?:USD|EUR|GBP|BGN|dollars?|euros?|pounds?|leva)\b)|\b(?:USD|EUR|GBP|BGN)\s?\d/i.test(prose)) found.push('PRICE');
    // A registration number (D-U-N-S is nine digits, often 12-345-6789) or an id.
    if (/\b\d{8,}\b|\b\d{2}-\d{3}-\d{4}\b|\b[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}\b/i.test(prose)) found.push('NUMBER');
    return found;
}

describe('the letters and the accounts', () => {
    it.each([
        ['EMAIL', 'Write to someone@example.test today'],
        ['EMAIL', '[write](mailto:someone@example.test)'],
        ['PHONE', 'Call +359 2 123 4567'],
        ['PHONE', 'Call (02) 1234567'],
        ['PHONE', 'Call 555-123-4567'],
        ['PHONE', 'Call 020 7946 0958'],
        ['PRICE', 'It costs $99 a year'],
        ['PRICE', 'It costs 1,750 EUR'],
        ['PRICE', 'It costs 99 dollars'],
        ['NUMBER', 'Our number is 12-345-6789'],
        ['NUMBER', 'Our number is 123456789'],
    ])('the check finds a planted %s: %s', (kind, text) => {
        expect(privateDetails(text)).toContain(kind);
    });

    it('the check lets dates, versions, clauses and links through', () => {
        expect(privateDetails('On 2026-12-28, clause 17.2(gg), section 8.3, Unreal 5.9, EULA of 10 December 2026, https://example.test/com.example.pipeline@1.2/1234567890')).toEqual([]);
    });

    const CLAUSES: ReadonlyArray<readonly [string, readonly string[]]> = [
        ['docs/game/letters/unity.md', ['17.2(p)', '17.2(q)', '17.2(ff)', '17.2(gg)']],
        ['docs/game/letters/autodesk.md', ['8.3']],
        ['docs/game/letters/epic.md', ['Section 7', 'Engine Product']],
    ];

    it.each(CLAUSES)('%s names its clauses in the text to send, leaves the names blank and says when the terms were read', (file, clauses) => {
        const [note, ...rest] = read(file).split('\n---\n');
        const letter = rest.join('\n---\n');
        for (const clause of clauses) expect(letter).toContain(clause);
        for (const blank of ['[sender]', '[company]', '[contact]']) expect(letter).toContain(blank);
        expect(note).toMatch(/\b\d{4}-\d{2}-\d{2}\b/);
    });

    it('every file of the folder, and the accounts, carries no email address, phone number, price or registration number', () => {
        const files = [...new Set([...repoRelativeFiles().filter((f) => f.startsWith('docs/game/letters/')), LETTERS, ACCOUNTS, ...CLAUSES.map(([f]) => f)])];
        for (const file of files) expect({ file, found: privateDetails(read(file)) }).toEqual({ file, found: [] });
    });

    it('none is published on the help site, nor is the brief', () => {
        const published: string[] = stage.publishedDocs(stage.readManifest(), stage.listRepoFolder);
        expect(published.length).toBeGreaterThan(1);
        expect(published.filter((d) => d.startsWith('docs/game/') || d === BRIEF)).toEqual([]);
        // `publishedDocs` skips a folder outside docs/user/ in silence, so the manifest's own entries are read too.
        const entries: string[] = stage.readManifest().sections.flatMap((section: { docs: string[] }) => section.docs);
        expect(entries.filter((entry) => !entry.startsWith('docs/user/'))).toEqual([]);
        // And a manifest that names one is refused by the site's own policy.
        for (const entry of ['docs/game/letters/', 'docs/game/letters/unity.md', ACCOUNTS]) {
            expect(stage.publicationRefusals({ sections: [{ label: 'X', docs: [entry] }] }, stage.readRepoFile, stage.listRepoFolder)).not.toEqual([]);
        }
    });
});

const MAKERS = ['Unity', 'Autodesk', 'Epic'];
const OUTCOMES = ['NOT_SENT', 'SENT', 'ALLOWED', 'ALLOWED_WITH_CONDITIONS', 'REFUSED', 'WITHDRAWN'];
const COLUMNS = ['Maker', 'Sent on', 'Channel', 'Answered on', 'Outcome', 'Conditions', 'Gates'];

/** What is wrong with the letters table, as `<maker>: <code>`. */
function lettersProblems(markdown: string): string[] {
    const rows = tableAfterHeading(markdown, 'Where each stands') ?? [];
    const problems: string[] = [];
    if (rows.map((r) => r[0]).sort().join() !== [...MAKERS].sort().join()) problems.push('MAKERS');
    for (const row of rows) {
        const [maker, sentOn, , answeredOn, outcome, conditions, gates] = row;
        const say = (code: string) => problems.push(`${maker}: ${code}`);
        if (row.length !== COLUMNS.length) say('CELLS');
        if (!OUTCOMES.includes(outcome)) say('OUTCOME');
        if (!gates) say('GATES');
        if (outcome === 'NOT_SENT' ? sentOn !== '' : !isIsoDate(sentOn ?? '')) say('SENT_ON');
        const answered = outcome !== 'NOT_SENT' && outcome !== 'SENT';
        if (answered ? !isIsoDate(answeredOn ?? '') || (isIsoDate(sentOn ?? '') && answeredOn < sentOn) : answeredOn !== '') say('ANSWERED_ON');
        if (outcome === 'ALLOWED_WITH_CONDITIONS' && !conditions) say('CONDITIONS');
    }
    return problems;
}

describe('the letters\' outcomes', () => {
    const table = (unity: string) =>
        ['## Where each stands', '', `| ${COLUMNS.join(' | ')} |`, '|---|---|---|---|---|---|---|', unity, '| Autodesk | | | | NOT_SENT | | 18 |', '| Epic | | | | NOT_SENT | | 15 |'].join('\n');

    it('the table holds exactly the three makers, each with one of the six words, its dates and what it gates', () => {
        expect(tableHeader(read(LETTERS), 'Where each stands')).toEqual(COLUMNS);
        expect(lettersProblems(read(LETTERS))).toEqual([]);
        const gates = Object.fromEntries((tableAfterHeading(read(LETTERS), 'Where each stands') ?? []).map((r) => [r[0], r[6]]));
        expect(gates.Unity).toMatch(/16\.2.*16\.1/);
        expect(gates.Autodesk).toMatch(/Phase 18/);
        expect(gates.Epic).toMatch(/Phase 15/);
    });

    it.each([
        ['| Unity | 2027-01-04 | web form | | SENT | | 16 |', []],
        ['| Unity | 2027-01-04 | web form | 2027-02-01 | ALLOWED_WITH_CONDITIONS | sign the package | 16 |', []],
        ['| Unity | 2027-01-04 | web form | 2027-03-01 | WITHDRAWN | | 16 |', []],
        ['| Unity | 2027-01-04 | web form | | WITHDRAWN | | 16 |', ['Unity: ANSWERED_ON']],
        ['| Unity | 2027-01-04 | web form | 2026-12-30 | REFUSED | | 16 |', ['Unity: ANSWERED_ON']],
        ['| Unity | | web form | | SENT | | 16 |', ['Unity: SENT_ON']],
        ['| Unity | soon | web form | 2027-02-01 | REFUSED | | 16 |', ['Unity: SENT_ON']],
        ['| Unity | 2027-01-04 | web form | | ALLOWED | | 16 |', ['Unity: ANSWERED_ON']],
        ['| Unity | 2027-01-04 | web form | 2027-02-01 | ALLOWED_WITH_CONDITIONS | | 16 |', ['Unity: CONDITIONS']],
        ['| Unity | 2027-01-04 | web form | | WAITING | | 16 |', ['Unity: OUTCOME', 'Unity: ANSWERED_ON']],
        ['| Unity | | | | Allowed | | 16 |', ['Unity: OUTCOME', 'Unity: SENT_ON', 'Unity: ANSWERED_ON']],
        ['| Godot | | | | NOT_SENT | | 16 |', ['MAKERS']],
        ['| Unity | | | | NOT_SENT | | 16 |\n| Unity | | | | NOT_SENT | | 16 |', ['MAKERS']],
    ])('judges a planted row: %s', (row, problems) => {
        expect(lettersProblems(table(row))).toEqual(problems);
    });
});

describe('the decisions', () => {
    const rows = read('docs/ROADMAP.md').split('\n').flatMap((line) => {
        const m = /^\| (D\d+) \|/.exec(line);
        return m && Number(m[1].slice(1)) >= 68 && Number(m[1].slice(1)) <= 87 ? [{ id: m[1], status: line.replace(/\s*\|\s*$/, '').split(' | ').pop() ?? '' }] : [];
    });

    it('D68 to D87 stand once each, in order', () => {
        expect(rows.map((r) => r.id)).toEqual(Array.from({ length: 20 }, (_, i) => `D${68 + i}`));
    });

    it('the four questions that stop everything are answered, each with its date', () => {
        for (const id of ['D68', 'D69', 'D72', 'D73', 'D74']) {
            const status = rows.find((r) => r.id === id)?.status ?? '';
            expect({ id, status }).toEqual({ id, status: expect.stringMatching(/^Decided \(\d{4}-\d{2}-\d{2}\)/) });
        }
    });
});

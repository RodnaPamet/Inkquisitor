/**
 * The help site states the workspace's long-job bound as a number ("at most two long tasks at once"), on the page of
 * each of the three things it bounds: sources being read, research runs and stress tests (A-67; owner decision 6 of
 * the audit's round 2). The number is `LONG_JOBS_IN_FLIGHT_MAX`, and nothing else holds the pages to it: a change to
 * the constant would leave every page telling authors a figure the product no longer keeps.
 *
 * Every published page that speaks of long tasks is read (from git, never a hand-written list), and each count it
 * gives in that sentence must be the constant.
 */
import fs from 'node:fs';
import path from 'node:path';
import { LONG_JOBS_IN_FLIGHT_MAX } from '@/app-layer/jobs/types';
import { mdProseOf } from '../../helpers/source-blocks';
import { repoRelativeFiles } from '../../helpers/repo-files';

const ROOT = path.resolve(__dirname, '../../..');
const NUMBER_WORDS: Readonly<Record<string, number>> = { one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10 };

/** The sentences of a page that speak of long tasks. */
function longTaskSentences(file: string): string[] {
    const prose = mdProseOf(fs.readFileSync(path.join(ROOT, file), 'utf8')).replace(/\s+/g, ' ');
    return prose.split(/(?<=[.!?])\s+/).filter((s) => /\blong tasks?\b/i.test(s) || /\bwhile \w+ are under way\b/i.test(s));
}

/** Each count a sentence gives: "at most N long tasks", "while N are under way" (a word or digits). */
function countsIn(sentence: string): Array<number | string> {
    return [...sentence.matchAll(/\b(?:at most|while)\s+(\w+)\s+(?:long tasks?|are under way)\b/gi)].map((m) => {
        const word = m[1].toLowerCase();
        return /^\d+$/.test(word) ? Number(word) : (NUMBER_WORDS[word] ?? word);
    });
}

describe('the help pages state the long-job bound the product keeps', () => {
    const pages = repoRelativeFiles().filter((f) => f.startsWith('docs/user/') && f.endsWith('.md'));
    const stating = pages.map((file) => ({ file, sentences: longTaskSentences(file) })).filter((p) => p.sentences.length > 0);

    it('states it on the page of each thing it bounds', () => {
        expect(stating.map((p) => p.file)).toEqual(expect.arrayContaining(['docs/user/sources-and-facts.md', 'docs/user/research.md', 'docs/user/interrogate.md']));
    });

    it('gives LONG_JOBS_IN_FLIGHT_MAX wherever it gives a number', () => {
        const counts = stating.flatMap((p) => p.sentences.flatMap((s) => countsIn(s).map((n) => ({ file: p.file, n }))));
        // Every stating page gives the number at least once, so a page cannot drop it and pass.
        for (const p of stating) expect({ file: p.file, numbered: counts.some((c) => c.file === p.file) }).toEqual({ file: p.file, numbered: true });
        expect(counts.filter((c) => c.n !== LONG_JOBS_IN_FLIGHT_MAX)).toEqual([]);
    });
});

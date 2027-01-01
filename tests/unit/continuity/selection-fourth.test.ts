/**
 * The fourth holdout (1 January 2027): frozen, and UNUSED. NOTHING HERE RUNS AN ARM, A SELECTOR OR A MODEL ON IT, and nothing may until a
 * change needs it: the tests read what the cases are. The rules of its use are in the head of `fourth-cases.ts`.
 */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { contentTokens } from '@/lib/interview/text';
import { allSelectionCases, type PositiveKind, type SelectionCase } from '@/lib/continuity/evals/selection/cases';
import { fourthCases, fourthCasesDigest, fourthErrandOf, FOURTH_PAIRS, fourthRecentCases, FOURTH_WORLD } from '@/lib/continuity/evals/selection/fourth-cases';
import { FRESH_ENTRY_SIZES, FRESH_NEW_COUNTS, FRESH_PAIRS, freshCases } from '@/lib/continuity/evals/selection/fresh-cases';
import { pairedComparison, pairText } from '@/lib/continuity/evals/selection/paired';
import { supplementaryCases } from '@/lib/continuity/evals/selection/supplementary-cases';
import { THIRD_FEW_NEW, THIRD_MANY_NEW, THIRD_PAIRS, thirdCases } from '@/lib/continuity/evals/selection/third-cases';
import { REPO_ROOT, repoRelativeFiles } from '../../helpers/repo-files';

/** Committed before anything could be run on the set. A change to either is another set. */
const FOURTH_DIGEST = 'ad3103d020e9b87015846fea4967e8d83e138d2dbb1efb784d46b8bbf854b311';
const FOURTH_RECENT_DIGEST = 'e68d7fd9d40fec4e62480c4e925f96d26edaa0dee690a99b8437a532595e45f6';

const core = fourthCases();
const recent = fourthRecentCases();
const all = [...core, ...recent];
const older = { first: allSelectionCases(), fresh: freshCases(), third: thirdCases(), supplementary: supplementaryCases() };
const KINDS = Object.keys(FOURTH_PAIRS) as PositiveKind[];

const target = (c: SelectionCase) => c.facts.filter((f) => f.subjectId === c.target);
const newOf = (c: SelectionCase) => target(c).filter((f) => f.arrivedAt > c.coveredThrough);
const names = (cases: readonly SelectionCase[]) => new Set(cases.flatMap((c) => c.facts.map((f) => f.statement.split(' ')[0])));
/** A statement without its subject, so the same sentence about somebody else is the same sentence. */
const sentences = (cases: readonly SelectionCase[]) => new Set(cases.flatMap((c) => c.facts.map((f) => f.statement.replace(/^\S+ /, ''))));
const words = (cases: readonly SelectionCase[]) => new Set(cases.flatMap((c) => c.facts.flatMap((f) => contentTokens(f.statement))));
const shares = (p: { old: readonly [string, string]; now: readonly [string, string] }) => contentTokens(p.now[1]).some((w) => contentTokens(p.old[1]).includes(w));
const sharing = (pairs: typeof FOURTH_PAIRS) => KINDS.map((k) => pairs[k].filter(shares).length);

/** Words of grammar and quantity: none is what a pair is about. */
const COMMON = ['about', 'after', 'any', 'both', 'cannot', 'every', 'never', 'off', 'once', 'one', 'only', 'out', 'over', 'since', 'through', 'until', 'without'];

describe('the fourth holdout is unused', () => {
    // Its module, its functions, or the id of one of its cases: a stored result or a file of similarities names cases, not the module.
    const NAMES_IT = /fourth-cases|fourthCases|fourthRecentCases|FOURTH_(?:PAIRS|WORLD)|\bfourth-(?:positive|in_window|clean)-/;

    it('is named by no module, script, workflow or data file but its own test', () => {
        const self = ['src/lib/continuity/evals/selection/fourth-cases.ts', 'tests/unit/continuity/selection-fourth.test.ts'];
        const scanned = repoRelativeFiles().filter((f) => /\.(?:[cm]?[jt]sx?|ya?ml|sh|py|jsonl?|txt)$/.test(f));
        expect(scanned).toEqual(expect.arrayContaining([...self, 'scripts/continuity-selection.ts', 'src/lib/continuity/evals/selection/arms.ts', 'package.json', '.github/workflows/evals.yml', 'tests/fixtures/selection-semantic/third-scores.json']));
        const naming = scanned.filter((f) => !self.includes(f) && NAMES_IT.test(readFileSync(join(REPO_ROOT, f), 'utf8')));
        if (naming.length > 0) {
            throw new Error(
                `The fourth holdout is named by ${naming.join(', ')}. It may be used once, to judge one finished change to the selector. ` +
                    'If this is that use: commit the rule that judges the change first. Then, in the change that uses the set, remove this test, and write the date, the arms and ' +
                    'the result in the head of fourth-cases.ts and in docs/reasoning/ROADMAP.md ("The fourth holdout"). If it is not, use the development set or a used holdout.',
            );
        }
    });

    it('is read here without an arm, a selector or a similarity, and is built from the case builders alone', () => {
        const imports = (file: string) => [...readFileSync(join(REPO_ROOT, file), 'utf8').matchAll(/(?:from|import\(|require\(|requireActual\()\s*['\x22]([^'\x22]+)['\x22]/g)].map((m) => m[1].split('/').pop()!);
        expect(imports('src/lib/continuity/evals/selection/fourth-cases.ts')).toEqual(['cases', 'fresh-cases', 'third-cases']);
        const here = imports('tests/unit/continuity/selection-fourth.test.ts');
        expect(here).toContain('fourth-cases');
        expect(here.filter((m) => /arms|benchmark|pipeline|semantic|similarity|select|detection|many-new|work|plan/.test(m))).toEqual([]);
    });
});

describe('the fourth holdout', () => {
    it('is frozen: the generator reproduces both digests', () => {
        expect({ core: fourthCasesDigest(core), recent: fourthCasesDigest(recent) }).toEqual({ core: FOURTH_DIGEST, recent: FOURTH_RECENT_DIGEST });
    });

    it('shares no name, no sentence and no content word but plain ones with any older set', () => {
        const [name, sentence, word] = [names(all), sentences(all), words(all)];
        const common = new Set<string>();
        for (const [set, cases] of Object.entries(older)) {
            const [n, s, w] = [names(cases), sentences(cases), words(cases)];
            expect([set, [...name].filter((x) => n.has(x)), [...sentence].filter((x) => s.has(x))]).toEqual([set, [], []]);
            for (const x of word) if (w.has(x)) common.add(x);
        }
        expect([...common].sort()).toEqual(COMMON);
    });

    it('holds sixty different pairs, ten a kind, none of them an older holdout’s', () => {
        const text = (p: { old: readonly [string, string]; now: readonly [string, string] }) => `${p.old[1]} / ${p.now[1]}`;
        expect(KINDS.map((k) => FOURTH_PAIRS[k].length)).toEqual([10, 10, 10, 10, 10, 10]);
        expect(new Set([FOURTH_PAIRS, THIRD_PAIRS, FRESH_PAIRS].flatMap((x) => Object.values(x).flat().map(text))).size).toBe(180);
    });

    it('shares a content word in as many pairs of each kind as the older two holdouts, so the wording favours no way of choosing', () => {
        expect(sharing(FOURTH_PAIRS)).toEqual([10, 10, 10, 5, 7, 0]);
        expect([sharing(FRESH_PAIRS), sharing(THIRD_PAIRS)]).toEqual([sharing(FOURTH_PAIRS), sharing(FOURTH_PAIRS)]);
        // The recent cases of the core take the even places, the recent part the odd ones: neither is left with one sort of pair.
        const at = (odd: number) => KINDS.map((k) => FOURTH_PAIRS[k].filter((p, i) => i % 2 === odd && shares(p)).length);
        expect([at(0), at(1)]).toEqual([[5, 5, 5, 3, 3, 0], [5, 5, 5, 2, 4, 0]]);
    });

    it('names no thing or person of the filler in a pair, so no errand explains a contradiction away', () => {
        const filler = new Set([...FOURTH_WORLD.goods, ...FOURTH_WORLD.people].flatMap((w) => contentTokens(w)));
        expect(Object.values(FOURTH_PAIRS).flat().flatMap((p) => contentTokens(`${p.old[1]} ${p.now[1]}`)).filter((w) => filler.has(w))).toEqual([]);
        for (const [list, n] of [[FOURTH_WORLD.goods, 30], [FOURTH_WORLD.people, 24], [FOURTH_WORLD.towns, 24], [FOURTH_WORLD.names, 16]] as const) expect([new Set(list).size, list.length]).toEqual([n, n]);
        expect(FOURTH_WORLD.errands).toHaveLength(12);
    });

    it('fills every entry with errands its reader knows, and plants two facts in a case that expects a pair', () => {
        for (const c of all) {
            const planted = c.facts.filter((f) => !fourthErrandOf(f.statement)).map((f) => f.id);
            expect([c.id, planted]).toEqual([c.id, c.expect.flatMap((e) => [e.a, e.b])]);
        }
        // The two questionable sorts of two errands are read by these kinds (`clean-false-alarms.ts`): the wordings keep the order of the older sets.
        const kind = (statement: string) => fourthErrandOf(`Beatrix ${statement}`)?.kind;
        expect([kind('covets a pram from the dyer of Dunsel'), kind('possesses a pram from the dyer of Dunsel'), kind('purchased a pram from the dyer of Dunsel')]).toEqual(['HOPES_FOR', 'OWNS', 'BOUGHT']);
        expect([kind('requested an estimate for a pram from the dyer in Dunsel'), kind('has learnt the rate for a pram from the dyer of Dunsel')]).toEqual(['ASKED_PRICE', 'KNOWS_PRICE']);
        expect([kind('once loaned a pram to the dyer of Dunsel'), kind('is mute')]).toEqual(['PAWNED', undefined]);
    });

    it('has the third holdout’s shape: families, entry sizes, new-fact counts, half of every kind with few new facts', () => {
        const shape = (cases: readonly SelectionCase[]) => {
            const few = (xs: readonly SelectionCase[]) => xs.filter((c) => THIRD_FEW_NEW.includes(newOf(c).length)).length;
            return {
                families: ['POSITIVE', 'IN_WINDOW', 'CLEAN'].map((f) => cases.filter((c) => c.family === f).length),
                few: [...KINDS.map((k) => few(cases.filter((c) => c.kind === k))), ...['IN_WINDOW', 'CLEAN'].map((f) => few(cases.filter((c) => c.family === f)))],
                news: [...new Set(cases.map((c) => newOf(c).length))].sort((a, b) => a - b),
                sizes: [...new Set(cases.map((c) => target(c).length - newOf(c).length))].sort((a, b) => a - b),
            };
        };
        expect(shape(core)).toEqual({ families: [60, 30, 30], few: [5, 5, 5, 5, 5, 5, 15, 15], news: [...FRESH_NEW_COUNTS], sizes: [...FRESH_ENTRY_SIZES] });
        expect(shape(core)).toEqual(shape(older.third));
        const several = all.filter((c) => c.expect.length === 1 && newOf(c).length > 1);
        const newest = several.filter((c) => newOf(c).every((f) => f.arrivedAt <= c.facts.find((x) => x.id === c.expect[0].b)!.arrivedAt));
        expect(newest.length).toBeLessThan(several.length / 4);
        // Inside the read, so no figure will be the read's.
        expect(Math.max(...all.map((c) => c.facts.length))).toBeLessThan(4_000);
        expect(all.every((c) => c.split === 'fourth')).toBe(true);
        expect(new Set(all.map((c) => c.id)).size).toBe(150);
    });

    it('puts the old fact outside the newest hundred in a POSITIVE case and inside it in an IN_WINDOW one', () => {
        for (const c of all.filter((x) => x.family !== 'CLEAN')) {
            const window = new Set([...target(c)].sort((a, b) => b.arrivedAt - a.arrivedAt).slice(0, 100).map((f) => f.id));
            expect([c.id, window.has(c.expect[0].b), window.has(c.expect[0].a)]).toEqual([c.id, true, c.family === 'IN_WINDOW']);
        }
    });

    it('orders every POSSESSION pair: the thing is used after it was given up', () => {
        const pairs = all.filter((c) => c.expect.length === 1 && FOURTH_PAIRS.POSSESSION.some((p) => pairText(c) === `${p.old[1]} / ${p.now[1]}`));
        // Ten older pairs, five recent ones in the core and five in the recent part.
        expect(pairs).toHaveLength(20);
        for (const c of pairs) {
            const [a, b] = [c.expect[0].a, c.expect[0].b].map((id) => c.facts.find((f) => f.id === id)!.at!);
            expect([a.order, b.order]).toEqual(['plot beats', 'plot beats']);
            expect(a.position).toBeLessThan(b.position);
        }
    });
});

describe('the recent part', () => {
    it('is thirty recent pairs in entries with 25 or 60 new facts, five of each kind, none of them a recent pair of the core', () => {
        expect(recent).toHaveLength(30);
        expect(recent.every((c) => c.family === 'IN_WINDOW')).toBe(true);
        expect(THIRD_MANY_NEW.map((k) => recent.filter((c) => newOf(c).length === k).length)).toEqual([15, 15]);
        expect([...new Set(recent.map((c) => target(c).length - newOf(c).length))].sort((a, b) => a - b)).toEqual([...FRESH_ENTRY_SIZES]);
        const kindOf = (c: SelectionCase) => KINDS.find((k) => FOURTH_PAIRS[k].some((p) => pairText(c) === `${p.old[1]} / ${p.now[1]}`));
        expect(KINDS.map((k) => recent.filter((c) => kindOf(c) === k).length)).toEqual([5, 5, 5, 5, 5, 5]);
        const manyInCore = core.filter((c) => c.family === 'IN_WINDOW' && THIRD_MANY_NEW.includes(newOf(c).length));
        expect(manyInCore).toHaveLength(15);
        // Forty-five texts, so a resampling over texts and one over books are the same.
        expect(new Set([...manyInCore, ...recent].map(pairText)).size).toBe(45);
    });

    it('is enough to tell a small gain from chance where the core alone is not (invented results; the paired interval above zero)', () => {
        const needed = (cases: number, lost: number) => {
            const above = (gained: number) => pairedComparison(Array.from({ length: cases }, (_, i) => ({ cluster: `c${i}`, a: i < gained ? 1 : 0, b: i >= gained && i < gained + lost ? 1 : 0, of: 1 }))).interval![0] > 0;
            return Array.from({ length: cases - lost }, (_, i) => i + 1).find(above);
        };
        expect([0, 1, 2].map((lost) => needed(45, lost))).toEqual([4, 7, 9]);
        expect([0, 1, 2].map((lost) => needed(60, lost))).toEqual([4, 7, 9]);
        // The core alone: about seven to win back, and nine are needed once two are lost.
        expect([0, 1, 2].map((lost) => needed(15, lost))).toEqual([4, 6, 9]);
    });
});

/**
 * Every finding of the structure checks and of the economy, judged by itself over the set (12.7): precision and recall at 0.9 or better, and
 * every false alarm and every miss named, so that one more is seen by its case and not only as a fraction.
 */
import { checkEconomy, type EconomyFinding } from '@/lib/game/economy/checks';
import { playedAtOnce } from '@/lib/game/economy/simulate';
import { checkStructure } from '@/lib/game/structure/checks';
import { findingKey, gameOfCase, SET_FINDINGS, STRUCTURE_BAR, structureCases, type SetFindingId, type StructureCase } from '@/lib/game/structure/evals/eval-set';
import type { StructureFinding } from '@/lib/game/structure/checks';

/** What a finding is about, as the set writes it. */
function aboutOf(f: StructureFinding): string[] {
    if (f.ring) return [...new Set(f.ring.flatMap((p) => (p.entry === null ? [] : [p.entry])))];
    const holder = f.way ? `${f.way.fromId}>${f.way.toId}` : f.entry;
    return f.finding === 'CONDITION_WITHOUT_LINK' || f.finding === 'ABOVE_CAP' ? [holder, ...f.others] : [holder];
}
const aboutMoney = (f: EconomyFinding) => [f.finding === 'PRICE_NEVER_PAID' ? `${f.others[0]}>${f.entry}` : f.entry];
function raised(c: StructureCase): string[] {
    const game = gameOfCase(c);
    const { findings, graph } = checkStructure(game);
    return [...findings.map((f) => findingKey(f.finding, aboutOf(f))), ...playedAtOnce(checkEconomy(game, graph)).findings.map((f) => findingKey(f.finding, aboutMoney(f)))];
}

interface Grade {
    right: number;
    falseAlarms: string[];
    missed: string[];
}
const grades = new Map<SetFindingId, Grade>(SET_FINDINGS.map((id) => [id, { right: 0, falseAlarms: [], missed: [] }]));
for (const c of structureCases) {
    const said = raised(c);
    const expected = new Set(c.expect.map((e) => findingKey(e.finding, e.about)));
    for (const key of said) {
        const g = grades.get(key.split(' ')[0] as SetFindingId)!;
        if (expected.delete(key)) g.right += 1;
        else g.falseAlarms.push(`${c.id}: ${key}`);
    }
    for (const key of expected) grades.get(key.split(' ')[0] as SetFindingId)!.missed.push(`${c.id}: ${key}`);
}

it.each(SET_FINDINGS)('%s: right nine times in ten when it speaks, and it finds nine in ten', (id) => {
    const g = grades.get(id)!;
    expect(g.right).toBeGreaterThan(0);
    expect(g.right / (g.right + g.falseAlarms.length)).toBeGreaterThanOrEqual(STRUCTURE_BAR);
    expect(g.right / (g.right + g.missed.length)).toBeGreaterThanOrEqual(STRUCTURE_BAR);
});

it('every false alarm and every miss that is left, by name', () => {
    const left = Object.fromEntries([...grades].filter(([, g]) => g.falseAlarms.length + g.missed.length > 0).map(([id, g]) => [id, { falseAlarms: g.falseAlarms, missed: g.missed }]));
    expect(left).toEqual({});
});

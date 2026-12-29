/**
 * Every finding of the structure checks, judged by itself over the set (12.7): precision and recall at 0.9 or better, and
 * every false alarm and every miss named, so that one more is seen by its case and not only as a fraction.
 */
import { checkStructure } from '@/lib/game/structure/checks';
import { findingKey, gameOfCase, STRUCTURE_BAR, structureCases, type StructureCase } from '@/lib/game/structure/evals/eval-set';
import type { StructureFinding } from '@/lib/game/structure/checks';
import { STRUCTURE_FINDINGS, type StructureFindingId } from '@/lib/game/structure/vocabulary';

/** What a finding is about, as the set writes it. */
function aboutOf(f: StructureFinding): string[] {
    if (f.ring) return [...new Set(f.ring.flatMap((p) => (p.entry === null ? [] : [p.entry])))];
    const holder = f.way ? `${f.way.fromId}>${f.way.toId}` : f.entry;
    return f.finding === 'CONDITION_WITHOUT_LINK' || f.finding === 'ABOVE_CAP' ? [holder, ...f.others] : [holder];
}
const raised = (c: StructureCase) => checkStructure(gameOfCase(c)).findings.map((f) => findingKey(f.finding, aboutOf(f)));

interface Grade {
    right: number;
    falseAlarms: string[];
    missed: string[];
}
const grades = new Map<StructureFindingId, Grade>(STRUCTURE_FINDINGS.map((id) => [id, { right: 0, falseAlarms: [], missed: [] }]));
for (const c of structureCases) {
    const said = raised(c);
    const expected = new Set(c.expect.filter((e) => grades.has(e.finding as StructureFindingId)).map((e) => findingKey(e.finding, e.about)));
    for (const key of said) {
        const g = grades.get(key.split(' ')[0] as StructureFindingId)!;
        if (expected.delete(key)) g.right += 1;
        else g.falseAlarms.push(`${c.id}: ${key}`);
    }
    for (const key of expected) grades.get(key.split(' ')[0] as StructureFindingId)!.missed.push(`${c.id}: ${key}`);
}

it.each(STRUCTURE_FINDINGS)('%s: right nine times in ten when it speaks, and it finds nine in ten', (id) => {
    const g = grades.get(id)!;
    expect(g.right).toBeGreaterThan(0);
    expect(g.right / (g.right + g.falseAlarms.length)).toBeGreaterThanOrEqual(STRUCTURE_BAR);
    expect(g.right / (g.right + g.missed.length)).toBeGreaterThanOrEqual(STRUCTURE_BAR);
});

it('every false alarm and every miss that is left, by name', () => {
    const left = Object.fromEntries([...grades].filter(([, g]) => g.falseAlarms.length + g.missed.length > 0).map(([id, g]) => [id, { falseAlarms: g.falseAlarms, missed: g.missed }]));
    expect(left).toEqual({});
});

/**
 * The structure checks' set is a set of games the bible could hold (12.7), with enough of each finding to judge by: at
 * least five planted and five near misses, no case both, and every link and condition one the templates allow.
 */
import { conditionAtoms, conditionReferenceRefusal } from '@/lib/bible/condition';
import { isShippedKind, type ShippedKind } from '@/lib/bible/kinds';
import { getFieldDef, getRelationFieldDef, relationAllowed } from '@/lib/bible/templates';
import { findingKey, STRUCTURE_CASES_PER_FINDING, structureCases } from '@/lib/game/structure/evals/eval-set';
import { STRUCTURE_FINDINGS } from '@/lib/game/structure/vocabulary';

it('holds at least sixty games, each under a name of its own', () => {
    expect(structureCases.length).toBeGreaterThanOrEqual(60);
    expect(new Set(structureCases.map((c) => c.id)).size).toBe(structureCases.length);
});

it.each(STRUCTURE_FINDINGS)('%s: planted at least five times and nearly raised at least five times', (finding) => {
    expect(structureCases.filter((c) => c.expect.some((e) => e.finding === finding)).length).toBeGreaterThanOrEqual(STRUCTURE_CASES_PER_FINDING);
    expect(structureCases.filter((c) => c.nearMiss.includes(finding)).length).toBeGreaterThanOrEqual(STRUCTURE_CASES_PER_FINDING);
});

it('no case plants a finding it also calls a near miss, or plants one twice', () => {
    const both = structureCases.filter((c) => c.expect.some((e) => c.nearMiss.includes(e.finding))).map((c) => c.id);
    const twice = structureCases.filter((c) => new Set(c.expect.map((e) => findingKey(e.finding, e.about))).size !== c.expect.length).map((c) => c.id);
    expect({ both, twice }).toEqual({ both: [], twice: [] });
});

it('every game is one the bible could hold: its kinds, its links, where a condition sits and what it names', () => {
    const wrong: string[] = [];
    for (const c of structureCases) {
        const kind = new Map(c.entries.map((e) => [e.id, e.kind] as const));
        if (kind.size !== c.entries.length) wrong.push(`${c.id}: an id twice`);
        for (const e of c.entries) {
            if (!isShippedKind(e.kind)) wrong.push(`${c.id}: ${e.id} is a ${e.kind}`);
            for (const key of ['flow_role', 'start_amount', 'cap', 'needs'] as const) if (e[key] !== undefined && !getFieldDef(e.kind as ShippedKind, key)) wrong.push(`${c.id}: ${e.id} holds ${key}`);
        }
        const pairs = c.links.map((l) => `${l.from} ${l.type} ${l.to}`);
        if (new Set(pairs).size !== pairs.length) wrong.push(`${c.id}: a link twice`);
        for (const l of c.links) {
            const from = kind.get(l.from) as ShippedKind | undefined;
            const to = kind.get(l.to) as ShippedKind | undefined;
            if (!from || !to || l.from === l.to || !relationAllowed(from, l.type, to)) wrong.push(`${c.id}: ${l.from} ${l.type} ${l.to}`);
            else for (const key of ['needs', 'amount', 'chance'] as const) if (l[key] !== undefined && !getRelationFieldDef(from, l.type, key)) wrong.push(`${c.id}: ${l.type} holds ${key}`);
        }
        // `gone` is the one id a condition may name that no entry has: something that was deleted.
        for (const needs of [...c.entries, ...c.links].flatMap((x) => (x.needs ? [x.needs] : []))) {
            const refusal = conditionReferenceRefusal(needs, (id) => kind.get(id), [needs]);
            if (refusal !== null) wrong.push(`${c.id}: ${refusal}`);
            for (const a of conditionAtoms(needs)) if (!kind.has(a.id) && a.id !== 'gone') wrong.push(`${c.id}: a condition names ${a.id}`);
        }
        for (const e of c.expect) for (const id of e.about.flatMap((a) => a.split('>'))) if (!kind.has(id)) wrong.push(`${c.id}: ${e.finding} is about ${id}`);
    }
    expect(wrong).toEqual([]);
});

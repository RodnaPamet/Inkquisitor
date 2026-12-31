/**
 * What the page is handed of the checks (12.7): names in place of ids, and every long list cut with what it left out counted.
 * Pure.
 */
import type { StructureFinding, StructureReport } from './checks';
import type { StructureGraph } from './graph';
import { STRUCTURE_FINDINGS, STRUCTURE_SHOWN_MAX, STRUCTURE_TRAIL_MAX, type EntryRef, type StructureFindingView, type StructureView, type Trail } from './vocabulary';

function trail<T>(items: readonly T[]): Trail<T> {
    if (items.length <= STRUCTURE_TRAIL_MAX) return { first: [...items], leftOut: 0, last: [] };
    const half = STRUCTURE_TRAIL_MAX / 2;
    return { first: items.slice(0, half), leftOut: items.length - STRUCTURE_TRAIL_MAX, last: items.slice(-half) };
}

function findingView(f: StructureFinding, graph: StructureGraph): StructureFindingView {
    const ref = (id: string): EntryRef => {
        const { kind, name } = graph.entries.get(id)!;
        return { id, kind, name };
    };
    const way = (w: { fromId: string; toId: string }) => ({ from: ref(w.fromId), to: ref(w.toId) });
    const ways = new Map(f.ring?.some((p) => p.way !== null) ? graph.ways.map((w) => [w.way!.id, w.way!] as const) : []);
    return {
        finding: f.finding,
        entry: ref(f.entry),
        way: f.way && way(f.way),
        detail: f.detail,
        others: { shown: f.others.slice(0, STRUCTURE_TRAIL_MAX).map(ref), leftOut: Math.max(0, f.others.length - STRUCTURE_TRAIL_MAX) },
        path: f.path && trail(f.path.map(ref)),
        ring: f.ring && trail(f.ring.map((p) => ({ node: p.entry !== null ? { entry: ref(p.entry), way: null } : { entry: null, way: way(ways.get(p.way!)!) }, waits: p.waits }))),
        figures: f.figures,
    };
}

export function structureView({ checks, findings, graph }: StructureReport, unknownKindEntries: number): StructureView {
    const shown = STRUCTURE_FINDINGS.flatMap((id) => findings.filter((f) => f.finding === id).slice(0, STRUCTURE_SHOWN_MAX));
    return { checks, findings: shown.map((f) => findingView(f, graph)), unknownKindEntries };
}

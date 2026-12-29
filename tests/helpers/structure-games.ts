/** Small games for the structure checks' tests (12.7), written shortly: an entry is `[id, kind, more]`, a link `[from, type, to, needs, amount, chance]` (the chance in tenths of a percent). */
import type { Condition, ConditionAtom } from '@/lib/bible/condition';
import { checkStructure, type StructureReport } from '@/lib/game/structure/checks';
import type { StructureEntry, StructureGame } from '@/lib/game/structure/game';
import type { StructureFindingId, StructureKind, StructureLinkType } from '@/lib/game/structure/vocabulary';

export type EntrySpec = readonly [id: string, kind: StructureKind, more?: Partial<StructureEntry>];
export type LinkSpec = readonly [from: string, type: StructureLinkType, to: string, needs?: Condition | null, amount?: number, chance?: number];

export const START: Partial<StructureEntry> = { flowRole: 'start' };
export const ENDING: Partial<StructureEntry> = { flowRole: 'ending' };
export const has = (id: string, atLeast = 1): ConditionAtom => ({ is: 'HAS', id, atLeast });
export const done = (id: string): ConditionAtom => ({ is: 'DONE', id, atLeast: 1 });
export const reached = (id: string): ConditionAtom => ({ is: 'REACHED', id, atLeast: 1 });

export function gameOf(entries: readonly EntrySpec[], links: readonly LinkSpec[], more: Partial<StructureGame> = {}): StructureGame {
    return {
        entries: entries.map(([id, kind, m = {}]) => ({ id, kind, name: id, flowRole: null, startAmount: null, cap: null, lostOnFailure: null, needs: null, ...m })),
        links: links.map(([fromId, type, toId, needs = null, amount = null, chance = null], i) => ({ id: `link-${i}`, type, fromId, toId, needs, amount, chance })),
        standing: new Set(entries.map(([id]) => id)),
        cut: false,
        ...more,
    };
}

export const said = (report: StructureReport, finding: StructureFindingId) => report.findings.filter((f) => f.finding === finding);
export const check = (report: StructureReport, id: StructureFindingId) => report.checks.find((c) => c.id === id)!;
export const checkGame = (entries: readonly EntrySpec[], links: readonly LinkSpec[], more: Partial<StructureGame> = {}) => checkStructure(gameOf(entries, links, more));

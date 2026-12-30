/**
 * THE STRUCTURE CHECKS' SET (12.7): small games, each with every finding a careful reader would name and no other, and the
 * near misses a hasty check would raise. Read with Zod, so a case that could not be a game fails when it is loaded. Pure:
 * no model, no database. Original content written for Inkquisitor.
 */
import { z } from 'zod';
import { parseCondition, type Condition } from '@/lib/bible/condition';
import type { StructureGame } from '../game';
import { ECONOMY_FINDINGS, type EconomyFindingId } from '../../economy/vocabulary';
import { STRUCTURE_FINDINGS, STRUCTURE_KINDS, STRUCTURE_LINK_TYPES, type StructureFindingId, type StructureKind, type StructureLinkType } from '../vocabulary';
import setJson from './structure-cases.json';

/** Precision and recall, each finding by itself. */
export const STRUCTURE_BAR = 0.9;
/** The planted cases, and the near misses, there are at least of each finding. */
export const STRUCTURE_CASES_PER_FINDING = 5;

const Id = z.string().regex(/^[a-z][a-z0-9_]*$/);
const Needs = z.unknown().transform((raw, ctx): Condition => {
    const parsed = parseCondition(raw);
    if (parsed.ok) return parsed.value;
    ctx.addIssue({ code: 'custom', message: parsed.reason });
    return z.NEVER;
});
const Entry = z
    .object({ id: Id, kind: z.string(), flow_role: z.enum(['start', 'between', 'ending']).optional(), start_amount: z.number().int().min(0).optional(), cap: z.number().int().min(0).optional(), lost_on_failure: z.enum(['none', 'some', 'all']).optional(), needs: Needs.optional() })
    .strict();
const Link = z.object({ from: Id, type: z.string(), to: Id, needs: Needs.optional(), amount: z.number().int().min(1).optional(), chance: z.number().min(0).max(100).optional() }).strict();
/** The set judges both: the structure's findings and the economy's. */
export const SET_FINDINGS = [...STRUCTURE_FINDINGS, ...ECONOMY_FINDINGS] as const;
export type SetFindingId = StructureFindingId | EconomyFindingId;
const Case = z
    .object({
        id: z.string().regex(/^[a-z]+-\d{2}$/),
        name: z.string().min(1),
        entries: z.array(Entry).min(1),
        links: z.array(Link),
        expect: z.array(z.object({ finding: z.enum(SET_FINDINGS), about: z.array(z.string()).min(1) }).strict()),
        nearMiss: z.array(z.enum(SET_FINDINGS)),
    })
    .strict();

export type StructureCase = z.infer<typeof Case>;
export const structureCases: readonly StructureCase[] = z.object({ format: z.literal(1), about: z.string(), cases: z.array(Case) }).strict().parse(setJson).cases;

/** One finding as the set writes it, whatever the order of what it is about. */
export function findingKey(finding: SetFindingId, about: readonly string[]): string {
    return `${finding} ${[...about].sort().join(' ')}`;
}

/** The case as the checks read a game: what no check reads (a picture, a story entry, the link to one) is left out, as the page's read leaves it out. */
export function gameOfCase(c: StructureCase): StructureGame {
    return {
        entries: c.entries
            .filter((e): e is typeof e & { kind: StructureKind } => (STRUCTURE_KINDS as readonly string[]).includes(e.kind))
            .map((e) => ({ id: e.id, kind: e.kind, name: e.id, flowRole: e.flow_role ?? null, startAmount: e.start_amount ?? null, cap: e.cap ?? null, lostOnFailure: e.lost_on_failure ?? null, needs: e.needs ?? null })),
        links: c.links.flatMap((l, i) =>
            (STRUCTURE_LINK_TYPES as readonly string[]).includes(l.type) ? [{ id: `link-${i}`, type: l.type as StructureLinkType, fromId: l.from, toId: l.to, needs: l.needs ?? null, amount: l.amount ?? null, chance: l.chance === undefined ? null : Math.round(l.chance * 10) }] : [],
        ),
        standing: new Set(c.entries.map((e) => e.id)),
        cut: false,
    };
}

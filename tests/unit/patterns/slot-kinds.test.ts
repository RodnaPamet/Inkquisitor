/**
 * WHICH KINDS A SLOT TAKES has one switch point (`src/lib/patterns/slot-kinds.ts`; D89, the owner's decision of 2026-12-28).
 *
 * The owner decided that a slot takes exactly the kinds its move accepts, everywhere a dissection or a pattern is
 * checked, and that the reviewed role-kinds table stays 8.3's rule for binding a book's elements. Each case fails when
 * that regresses:
 *   - the rule in force is ACCEPTS, it reads no reviewed table, and under it a slot takes exactly what it accepts;
 *   - the other rule (ROLE_KINDS) is exactly the stand-in table's `kindMayFill`, so a switch would change what the
 *     table says and nothing else;
 *   - `kindsSlotTakes` is exactly the kinds `slotTakesKind` admits, in ROLE_KINDS order, under either rule;
 *   - THE READERS FOLLOW THE SWITCH: for every move, slot and kind, the input shape's verdict on a one-occurrence
 *     dissection (KIND_NOT_ACCEPTED) is `slotTakesKind`'s, and so is its verdict on a frame's teller and listeners and
 *     `patternRule`'s narrowing of a role's kinds (ROLE_KINDS_DISJOINT). Under ACCEPTS the shape's own reading of the
 *     slot's list would agree, so every case is run again with the switch point mocked: by the other rule's reading,
 *     and by a probe that disagrees with every slot's own list (the stand-in table adds nothing to a slot that already
 *     accepts a FACTION, so only the probe sees a reader bypass the switch there). A reader that read the slot's list
 *     itself, or the table itself, fails one or the other;
 *   - A TIE'S ENDS ARE NOT SLOTS, AND NO RULE MOVES THEM: for every tie code and every pair of end kinds, the input
 *     shape's verdict on a one-tie dissection (TIE_END_KIND) is the tie's own `endA` and `endB`, and a pattern role
 *     bound to a tie end and to a slot is narrowed to the slot's kinds by the switch and to the end's by the tie's own
 *     list (ROLE_KINDS_DISJOINT exactly where the two share none), under the rule in force, the other rule and the
 *     probe alike. A reader that judged a tie end by the switch (as if the end were a slot accepting its list) fails
 *     under the other rule, where the stand-in table admits a FACTION at a CHARACTER-only end, and under the probe;
 *   - under ACCEPTS a FACTION is refused where only a CHARACTER is accepted (a guide's ward, a frame's teller), and
 *     under the flipped rule the table's stand-in is admitted there, so the flip is seen to change something;
 *   - no module but the switch point reads `slotKindRuleOf`, the reading of a rule not in force.
 */
import { readFileSync } from 'node:fs';
import * as shapeInForce from '@/lib/patterns/input-shape';
import type { PatternDef, WorkDissection } from '@/lib/patterns/input-shape';
import { kindMayFill } from '@/lib/patterns/relations';
import * as kindsInForce from '@/lib/patterns/slot-kinds';
import { kindsSlotTakes, SLOT_KIND_RULE, SLOT_KIND_TABLES, slotKindRuleOf, slotTakesKind, type SlotKindRule } from '@/lib/patterns/slot-kinds';
import { moveByCode, MOVES, ROLE_KINDS, TIES, type MoveDef, type MoveSlot, type RoleKind, type TieDef } from '@/lib/patterns/vocabulary';
import { codeModuleFiles, repoRelative } from '../../helpers/repo-files';

type Shape = typeof import('@/lib/patterns/input-shape');
type Kinds = typeof import('@/lib/patterns/slot-kinds');

/**
 * The input shape and the switch point as a module graph loaded with the switch point's three readers replaced by
 * `reading`'s: the other rule's (`slotKindRuleOf`), or a PROBE that no rule is, used only to see every reader follow it.
 */
function graphWith(rule: SlotKindRule | 'PROBE'): { shape: Shape; kinds: Kinds } {
    let shape!: Shape;
    let kinds!: Kinds;
    jest.isolateModules(() => {
        jest.doMock('@/lib/patterns/slot-kinds', () => {
            const actual = jest.requireActual<Kinds>('@/lib/patterns/slot-kinds');
            const reading = rule === 'PROBE' ? probeReading() : actual.slotKindRuleOf(rule);
            return { ...actual, SLOT_KIND_RULE: rule, SLOT_KIND_TABLES: reading.tables, slotTakesKind: reading.takes, kindsSlotTakes: reading.kinds };
        });
        // eslint-disable-next-line @typescript-eslint/no-require-imports
        kinds = require('@/lib/patterns/slot-kinds') as Kinds;
        // eslint-disable-next-line @typescript-eslint/no-require-imports
        shape = require('@/lib/patterns/input-shape') as Shape;
    });
    jest.dontMock('@/lib/patterns/slot-kinds');
    return { shape, kinds };
}

/**
 * The probe: a slot takes exactly the kinds its move does NOT accept. With the stand-in table as it is, the other rule
 * agrees with ACCEPTS on most slots (a frame's listener already accepts a FACTION, so the table adds nothing there), so
 * a reader that bypassed the switch on such a slot would pass under it; under the probe every slot disagrees with its
 * own list, so every bypass is seen.
 */
function probeReading(): Pick<ReturnType<typeof slotKindRuleOf>, 'tables' | 'takes' | 'kinds'> {
    const takes = (slot: Pick<MoveSlot, 'accepts'>, kind: RoleKind) => !slot.accepts.includes(kind);
    return { tables: [], takes, kinds: (slot) => ROLE_KINDS.filter((k) => takes(slot, k)) };
}

/** Every slot of every move, with its move. */
const SLOTS: readonly { readonly move: MoveDef; readonly slot: MoveSlot }[] = MOVES.flatMap((move) => move.slots.map((slot) => ({ move, slot })));

/** One entity of each kind, keyed by its kind. */
const ENTITY: Readonly<Record<RoleKind, string>> = Object.fromEntries(ROLE_KINDS.map((k) => [k, `e.${k.toLowerCase()}`])) as Record<RoleKind, string>;
/** A second entity of each kind, so that a tie may join two entities of one kind. */
const OTHER: Readonly<Record<RoleKind, string>> = Object.fromEntries(ROLE_KINDS.map((k) => [k, `e.${k.toLowerCase()}.other`])) as Record<RoleKind, string>;

function work(over: Partial<Pick<WorkDissection, 'occurrences' | 'frames' | 'ties'>>): WorkDissection {
    return {
        work: { own: true },
        workUnits: ['u1'],
        units: [{ key: 'u1', state: 'READ' }],
        entities: ROLE_KINDS.flatMap((kind) => [{ key: ENTITY[kind], kind }, { key: OTHER[kind], kind }]),
        occurrences: over.occurrences ?? [],
        ties: over.ties ?? [],
        frames: over.frames ?? [],
        storyOrder: [],
    };
}

/**
 * A dissection of one occurrence of `move` whose `slot` holds an entity of `kind`, every other required slot filled by
 * the first kind `takes` lets it take.
 */
function oneOccurrence(move: MoveDef, slot: MoveSlot, kind: RoleKind, takes: (slot: MoveSlot) => readonly RoleKind[] = kindsSlotTakes): WorkDissection {
    const args: Record<string, string> = {};
    for (const s of move.slots) {
        if (s.key === slot.key) args[s.key] = ENTITY[kind];
        else if (s.required) args[s.key] = ENTITY[takes(s)[0]];
    }
    return work({ occurrences: [{ key: 'o1', move: move.code, at: { unit: 'u1', offset: 0 }, args }] });
}

const TELLER = moveByCode('TELL_ONE_OWN_STORY').slots.find((s) => s.key === 'teller')!;
const LISTENER = moveByCode('TELL_ONE_OWN_STORY').slots.find((s) => s.key === 'listener')!;

/** A dissection of one frame told by an entity of `teller` to one of `listener`. */
function oneFrame(teller: RoleKind, listener: RoleKind): WorkDissection {
    return work({ frames: [{ key: 'f1', teller: ENTITY[teller], listeners: [ENTITY[listener]], opens: { unit: 'u1', offset: 0 }, closes: { unit: 'u1', offset: 1 } }] });
}

/** A dissection of one tie of `tie` from an entity of `a` to another of `b`. */
function oneTie(tie: TieDef, a: RoleKind, b: RoleKind): WorkDissection {
    return work({ ties: [{ key: 't1', tie: tie.code, a: ENTITY[a], b: OTHER[b] }] });
}

/** One slot of each distinct list of accepted kinds: the narrowing is judged pair by pair over them. */
const SLOT_PER_LIST: readonly { readonly move: MoveDef; readonly slot: MoveSlot }[] = [...new Map(SLOTS.map((s) => [[...s.slot.accepts].sort().join(','), s])).values()];

/** Every case below, run against one module graph: the verdicts each reader gives, beside the ones the switch gives. */
function readersFollowTheSwitch({ shape, kinds }: { shape: Shape; kinds: Kinds }): void {
    // An occurrence's slot: KIND_NOT_ACCEPTED exactly where the switch says no, and nothing else refused.
    const occurrenceMismatches: string[] = [];
    for (const { move, slot } of SLOTS) {
        for (const kind of ROLE_KINDS) {
            const problems = shape.workProblems(oneOccurrence(move, slot, kind, kinds.kindsSlotTakes));
            const expected = kinds.slotTakesKind(slot, kind) ? [] : [{ code: 'KIND_NOT_ACCEPTED', path: `occurrences[0].args.${slot.key}` }];
            if (JSON.stringify(problems) !== JSON.stringify(expected)) occurrenceMismatches.push(`${move.code}.${slot.key} ${kind}: ${JSON.stringify(problems)}`);
        }
    }
    expect(occurrenceMismatches).toEqual([]);

    // A frame's teller and listener are TELL_ONE_OWN_STORY's: refused exactly as those slots are.
    const frameMismatches: string[] = [];
    for (const teller of ROLE_KINDS) {
        for (const listener of ROLE_KINDS) {
            const problems = shape.workProblems(oneFrame(teller, listener));
            const expected = [
                ...(kinds.slotTakesKind(LISTENER, listener) ? [] : [{ code: 'FRAME_LISTENER_KIND', path: 'frames[0].listeners[0]' }]),
                ...(kinds.slotTakesKind(TELLER, teller) ? [] : [{ code: 'FRAME_TELLER_KIND', path: 'frames[0].teller' }]),
            ];
            if (JSON.stringify(problems) !== JSON.stringify(expected)) frameMismatches.push(`${teller} to ${listener}: ${JSON.stringify(problems)}`);
        }
    }
    expect(frameMismatches).toEqual([]);

    // A pattern role filling two slots may be only a kind both take: disjoint exactly where the switch's lists are.
    const ruleMismatches: string[] = [];
    for (const a of SLOT_PER_LIST) {
        for (const b of SLOT_PER_LIST) {
            const r = shape.patternRule({
                name: 'Probe',
                roles: ['r'],
                steps: [
                    { key: 'a', move: a.move.code, slots: { [a.slot.key]: 'r' } },
                    { key: 'b', move: b.move.code, slots: { [b.slot.key]: 'r' } },
                ],
            });
            const shared = kinds.kindsSlotTakes(a.slot).filter((k) => kinds.kindsSlotTakes(b.slot).includes(k));
            const got = r.ok ? [] : r.problems;
            const expected = shared.length > 0 ? [] : [{ code: 'ROLE_KINDS_DISJOINT', path: 'roles[0]' }];
            if (JSON.stringify(got) !== JSON.stringify(expected)) ruleMismatches.push(`${a.move.code}.${a.slot.key} with ${b.move.code}.${b.slot.key}: ${JSON.stringify(got)}`);
        }
    }
    expect(ruleMismatches).toEqual([]);
    // A frame's teller narrows a role as the teller slot does.
    const told = shape.patternRule({ name: 'Told', roles: ['r'], steps: [{ key: 'a', move: 'RESTORE_A_HOUSEHOLD', slots: { household: 'r' } }], frames: [{ key: 'f', teller: 'r' }] });
    const tellerShared = kinds.kindsSlotTakes(TELLER).filter((k) => kinds.kindsSlotTakes(moveByCode('RESTORE_A_HOUSEHOLD').slots.find((s) => s.key === 'household')!).includes(k));
    expect(told.ok).toBe(tellerShared.length > 0);

    // A tie's ends are the tie's own lists, whatever the switch says: TIE_END_KIND exactly where an end's list says no.
    const tieMismatches: string[] = [];
    for (const tie of TIES) {
        for (const a of ROLE_KINDS) {
            for (const b of ROLE_KINDS) {
                const problems = shape.workProblems(oneTie(tie, a, b));
                const expected = [
                    ...(tie.endA.includes(a) ? [] : [{ code: 'TIE_END_KIND', path: 'ties[0].a' }]),
                    ...(tie.endB.includes(b) ? [] : [{ code: 'TIE_END_KIND', path: 'ties[0].b' }]),
                ];
                if (JSON.stringify(problems) !== JSON.stringify(expected)) tieMismatches.push(`${tie.code} ${a} to ${b}: ${JSON.stringify(problems)}`);
            }
        }
    }
    expect(tieMismatches).toEqual([]);

    // A role bound to a slot and to a tie end: the slot narrows it by the switch, the end by the tie's own list.
    const tieRoleMismatches: string[] = [];
    let disjoint = 0;
    for (const tie of TIES) {
        for (const end of ['a', 'b'] as const) {
            const endKinds: readonly RoleKind[] = end === 'a' ? tie.endA : tie.endB;
            const otherKinds: readonly RoleKind[] = end === 'a' ? tie.endB : tie.endA;
            for (const { move, slot } of SLOT_PER_LIST) {
                const r = shape.patternRule({
                    name: 'Probe',
                    roles: ['r', 's'],
                    steps: [{ key: 'x', move: move.code, slots: { [slot.key]: 'r' } }],
                    ties: [end === 'a' ? { tie: tie.code, a: 'r', b: 's' } : { tie: tie.code, a: 's', b: 'r' }],
                });
                const shared = kinds.kindsSlotTakes(slot).filter((k) => endKinds.includes(k));
                const got = r.ok ? [] : r.problems;
                const expected = shared.length > 0 ? [] : [{ code: 'ROLE_KINDS_DISJOINT', path: 'roles[0]' }];
                if (shared.length === 0) disjoint += 1;
                // The other role is bound only by the tie's other end, whose own list is never empty.
                expect(otherKinds.length).toBeGreaterThan(0);
                if (JSON.stringify(got) !== JSON.stringify(expected)) tieRoleMismatches.push(`${tie.code}.${end} with ${move.code}.${slot.key}: ${JSON.stringify(got)}`);
            }
        }
    }
    expect(tieRoleMismatches).toEqual([]);
    // The narrowing is seen to refuse somewhere and to admit somewhere, under every reading.
    expect(disjoint).toBeGreaterThan(0);
    expect(disjoint).toBeLessThan(TIES.length * 2 * SLOT_PER_LIST.length);
}

describe('the rule in force (D89)', () => {
    it('is ACCEPTS, reads no reviewed table, and a slot takes exactly what its move accepts', () => {
        expect(SLOT_KIND_RULE).toBe('ACCEPTS');
        expect(SLOT_KIND_TABLES).toEqual([]);
        expect(SLOT_KIND_TABLES).toEqual(slotKindRuleOf(SLOT_KIND_RULE).tables);
        for (const { slot } of SLOTS) for (const kind of ROLE_KINDS) expect(slotTakesKind(slot, kind)).toBe(slot.accepts.includes(kind));
    });

    it('names its tables exactly when it is not ACCEPTS', () => {
        expect(slotKindRuleOf('ACCEPTS').tables).toEqual([]);
        expect(slotKindRuleOf('ROLE_KINDS').tables).toEqual(['role-kinds']);
    });

    it('the other rule is exactly the stand-in table, and it changes something', () => {
        const flipped = slotKindRuleOf('ROLE_KINDS');
        let changed = 0;
        for (const { slot } of SLOTS) {
            for (const kind of ROLE_KINDS) {
                expect(flipped.takes(slot, kind)).toBe(kindMayFill(kind, slot.accepts));
                if (flipped.takes(slot, kind) !== slotTakesKind(slot, kind)) changed += 1;
            }
        }
        expect(changed).toBeGreaterThan(0);
    });

    it('kindsSlotTakes is every kind slotTakesKind admits, in ROLE_KINDS order, under either rule', () => {
        for (const rule of ['ACCEPTS', 'ROLE_KINDS'] as const) {
            const reading = slotKindRuleOf(rule);
            for (const { slot } of SLOTS) expect(reading.kinds(slot)).toEqual(ROLE_KINDS.filter((k) => reading.takes(slot, k)));
        }
        for (const { slot } of SLOTS) expect(kindsSlotTakes(slot)).toEqual(ROLE_KINDS.filter((k) => slotTakesKind(slot, k)));
    });
});

describe('every reader follows the switch', () => {
    it('under the rule in force', () => {
        readersFollowTheSwitch({ shape: shapeInForce, kinds: kindsInForce });
    });

    it('under the other rule too: a reader that read the slot or the table itself would fail here', () => {
        const graph = graphWith('ROLE_KINDS');
        expect(graph.kinds.SLOT_KIND_RULE).toBe('ROLE_KINDS');
        readersFollowTheSwitch(graph);
    });

    it('under the probe, which disagrees with every slot\'s own list: no reader reads the list itself anywhere', () => {
        const graph = graphWith('PROBE');
        for (const { slot } of SLOTS) for (const kind of ROLE_KINDS) expect(graph.kinds.slotTakesKind(slot, kind)).toBe(!slot.accepts.includes(kind));
        readersFollowTheSwitch(graph);
    });

    it('a FACTION where only a CHARACTER is accepted: refused under ACCEPTS, the stand-in admitted when the rule is flipped', () => {
        const guide = moveByCode('GUIDE');
        const ward = guide.slots.find((s) => s.key === 'ward')!;
        expect(ward.accepts).toEqual(['CHARACTER']);
        const wardFaction = oneOccurrence(guide, ward, 'FACTION');
        const accepts = shapeInForce;
        expect(accepts.workProblems(wardFaction)).toEqual([{ code: 'KIND_NOT_ACCEPTED', path: 'occurrences[0].args.ward' }]);
        expect(accepts.workProblems(oneFrame('FACTION', 'CHARACTER'))).toEqual([{ code: 'FRAME_TELLER_KIND', path: 'frames[0].teller' }]);
        const disjointRole: PatternDef = { name: 'Ward', roles: ['r'], steps: [{ key: 'a', move: 'GUIDE', slots: { ward: 'r' } }, { key: 'b', move: 'RESTORE_A_HOUSEHOLD', slots: { household: 'r' } }] };
        expect(accepts.patternRule(disjointRole)).toEqual({ ok: false, problems: [{ code: 'ROLE_KINDS_DISJOINT', path: 'roles[0]' }] });

        // A CHARACTER-only tie end refuses a FACTION under either rule: it is the tie's list, not a slot.
        const characterOnly = TIES.find((t) => t.endA.length === 1 && t.endA[0] === 'CHARACTER')!;
        expect(accepts.workProblems(oneTie(characterOnly, 'FACTION', 'CHARACTER'))).toEqual([{ code: 'TIE_END_KIND', path: 'ties[0].a' }]);

        const flipped = graphWith('ROLE_KINDS').shape;
        expect(flipped.workProblems(oneTie(characterOnly, 'FACTION', 'CHARACTER'))).toEqual([{ code: 'TIE_END_KIND', path: 'ties[0].a' }]);
        expect(flipped.workProblems(wardFaction)).toEqual([]);
        expect(flipped.workProblems(oneFrame('FACTION', 'CHARACTER'))).toEqual([]);
        expect(flipped.patternRule(disjointRole).ok).toBe(true);
    });
});

describe('one switch point', () => {
    it('no module but the switch point reads the reading of a rule not in force', () => {
        const readers = codeModuleFiles({ tests: false })
            .filter((f) => /\bslotKindRuleOf\b/.test(readFileSync(f, 'utf8')))
            .map(repoRelative);
        expect(readers).toEqual(['src/lib/patterns/slot-kinds.ts']);
    });
});

/**
 * WHICH KINDS A SLOT TAKES (Phase 8.1; owner decision 2 of 2026-12-28): the one place this is decided.
 *
 * A move's slot names the role kinds it ACCEPTS (`MoveSlot.accepts`, `./vocabulary.ts`). The reviewed role-kinds table
 * (`./relations/role-kinds.json`) says which kinds may stand for one another. The owner decided that a slot takes
 * exactly the kinds its move accepts, everywhere a dissection or a pattern is checked: the stand-in table is 8.3's rule
 * for binding a book's elements to roles, never a rule about what a work's dissection may state. So the rule in force,
 * `SLOT_KIND_RULE`, is `'ACCEPTS'`.
 *
 * Every reader of the rule goes through this module, and nothing else decides it. The input shape
 * (`./input-shape.ts`) reads it for an occurrence's slot (KIND_NOT_ACCEPTED), a frame's teller and listeners (the
 * TELL_ONE_OWN_STORY slots), and the kinds a pattern role is narrowed to by each slot it fills (`patternRule`). The
 * other 8.1 readers are to read it the same way: the dissection's validator, the kinds its prompt lists for each slot
 * (`kindsSlotTakes`, so a switch of the rule moves the prompt's content hash, its evaluation record and the engine's
 * input together, D67), and the abstraction's checks of a proposed pattern's roles. A tie's two ends are not slots:
 * they stay `TieDef.endA` and `endB`.
 *
 * The other rule, `'ROLE_KINDS'`, admits a kind that may stand for one the slot accepts (`kindMayFill`). It is kept so a
 * switch is a one-line, reviewed diff whose effect a test can see before anybody makes it: `slotKindRuleOf` builds the
 * reading of either rule, and a test mocks this module with the other one to run every reader under it. Product code
 * reads `slotTakesKind`, `kindsSlotTakes` and `SLOT_KIND_TABLES` alone (a unit test holds `slotKindRuleOf` to this
 * file and the tests).
 *
 * `SLOT_KIND_TABLES` names the reviewed tables the rule in force reads: none under ACCEPTS. A consumer that must hold
 * D62 (refusing while a table it reads is unreviewed) reads it, rather than knowing the rule.
 *
 * Importing `kindMayFill` makes every importer load the reviewed tables (`./relations.ts` parses and checks each at
 * module load), the input shape included. They are client-safe and small, and a table that fails its checks stops
 * that module whichever rule is in force.
 *
 * Client-safe: pure functions over the vocabulary and the reviewed tables.
 */
import { kindMayFill, type BuiltTableName } from './relations';
import { ROLE_KINDS, type MoveSlot, type RoleKind } from './vocabulary';

/** The two rules a slot may be read by: the kinds its move accepts, or those and every kind that may stand for one. */
export type SlotKindRule = 'ACCEPTS' | 'ROLE_KINDS';

/** THE SWITCH (owner decision 2, 2026-12-28): a slot takes exactly the kinds its move accepts. */
export const SLOT_KIND_RULE: SlotKindRule = 'ACCEPTS';

/** What a slot is checked against: its move's own list of kinds. */
export type SlotKinds = Pick<MoveSlot, 'accepts'>;

/** One rule, read: the reviewed tables it reads, whether a slot takes a kind, and the kinds a slot takes. */
export interface SlotKindReading {
    readonly rule: SlotKindRule;
    readonly tables: readonly BuiltTableName[];
    readonly takes: (slot: SlotKinds, kind: RoleKind) => boolean;
    /** In `ROLE_KINDS` order, the order the dissection's prompt lists them in. */
    readonly kinds: (slot: SlotKinds) => readonly RoleKind[];
}

/** Each rule's tables and test. A `Record`, so a third rule does not compile until it is written here. */
const RULES: { readonly [R in SlotKindRule]: { readonly tables: readonly BuiltTableName[]; readonly takes: (slot: SlotKinds, kind: RoleKind) => boolean } } = {
    ACCEPTS: { tables: [], takes: (slot, kind) => slot.accepts.includes(kind) },
    ROLE_KINDS: { tables: ['role-kinds'], takes: (slot, kind) => kindMayFill(kind, slot.accepts) },
};

/** The reading of `rule`. Product code reads the rule in force through the exports below, never this. */
export function slotKindRuleOf(rule: SlotKindRule): SlotKindReading {
    const { tables, takes } = RULES[rule];
    return Object.freeze({
        rule,
        tables: Object.freeze([...tables]),
        takes,
        kinds: (slot: SlotKinds): readonly RoleKind[] => Object.freeze(ROLE_KINDS.filter((kind) => takes(slot, kind))),
    });
}

const IN_FORCE: SlotKindReading = slotKindRuleOf(SLOT_KIND_RULE);

/** The reviewed tables the rule in force reads (none under ACCEPTS). */
export const SLOT_KIND_TABLES: readonly BuiltTableName[] = IN_FORCE.tables;

/** Whether a slot takes an entity, or a role, of `kind`, by the rule in force. */
export function slotTakesKind(slot: SlotKinds, kind: RoleKind): boolean {
    return IN_FORCE.takes(slot, kind);
}

/** Every kind a slot takes by the rule in force, in `ROLE_KINDS` order: exactly the kinds `slotTakesKind` admits. */
export function kindsSlotTakes(slot: SlotKinds): readonly RoleKind[] {
    return IN_FORCE.kinds(slot);
}

/**
 * What the structure checks read of a game (12.7): the entries, links and conditions, and nothing of what they say.
 * Pure types: `src/app-layer/usecases/game-structure.ts` fills them from the bible, the evaluation set from its cases.
 */
import type { Condition } from '@/lib/bible/condition';
import type { StructureKind, StructureLinkType } from './vocabulary';

export interface StructureEntry {
    id: string;
    kind: StructureKind;
    name: string;
    /** A LEVEL's place in the flow; null when it is not said. */
    flowRole: 'start' | 'between' | 'ending' | null;
    /** A RESOURCE's; null when it is not said, which is never nought. */
    startAmount: number | null;
    cap: number | null;
    /** Whether the player loses some of it on failing; null when it is not said. */
    lostOnFailure: 'none' | 'some' | 'all' | null;
    /** A QUEST's condition. */
    needs: Condition | null;
}

export interface StructureLink {
    id: string;
    type: StructureLinkType;
    fromId: string;
    toId: string;
    /** A `leads_to`'s condition. */
    needs: Condition | null;
    /** How many the link gives or takes, a whole number; null when it is not written, which is never nought (the economy's). */
    amount: number | null;
    /** An `earned_from`'s, in tenths of a percent; null when it is not written. */
    chance: number | null;
}

export interface StructureGame {
    entries: readonly StructureEntry[];
    links: readonly StructureLink[];
    /**
     * The entries a condition names that stand, whatever their kind and whether or not they are among `entries`: an atom
     * naming any other id names something that was deleted.
     */
    standing: ReadonlySet<string>;
    /**
     * Entries or links were left unread, past a bound or because a link ends at an entry of a kind this version does not
     * know: no finding that rests on a link that is not there may be said.
     */
    cut: boolean;
}

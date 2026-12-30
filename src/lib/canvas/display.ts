/**
 * What a story map's nodes and edges SHOW, built from the bible's rows
 * (Phase 3.1): an element's name, its kind's label and its completeness
 * badge; a relation's label. Resolved by the host, which has a translator, and
 * handed to the canvas beside the rows (`MapDisplay`); never persisted.
 *
 * The badge follows the bible's completeness rule (rule 6): a template with no
 * fields is "not assessed", never 100 %; only a measured value is a percent,
 * and 100 % only when every field is filled (`completenessPercent`).
 *
 * Client-safe.
 */
import type { EdgeLook, MapDisplay, NodeDisplay } from '@/components/canvas/tldraw/serializer';
import { completeness, completenessPercent } from '@/lib/bible/completeness';
import type { BibleKind } from '@/lib/bible/kinds';
import { sameFromBothEnds } from './relation-picker';

export interface DisplayElement {
    name: string;
    kind: BibleKind;
    customLabel: string | null;
    filledFieldCount: number;
    fieldCount: number;
}

export interface BadgeWords {
    notAssessed: string;
    percent: (percent: number) => string;
}

export function nodeDisplayFor(element: DisplayElement, kindLabels: Readonly<Record<string, string>>, words: BadgeWords, detail = ''): NodeDisplay {
    const c = completeness({ entries: 1, filled: element.filledFieldCount, fieldsPerEntry: element.fieldCount });
    const kindLabel = element.customLabel ?? kindLabels[element.kind] ?? element.kind;
    if (c.state !== 'measured') return { name: element.name, kindLabel, badgeLabel: words.notAssessed, badgeTone: 'none', detail };
    const percent = completenessPercent(c);
    return { name: element.name, kindLabel, badgeLabel: words.percent(percent), badgeTone: percent === 100 ? 'complete' : percent === 0 ? 'none' : 'partial', detail };
}

/** What a game map's relation holds beside its label (12.6: `MapRelationView`), and the words round it. */
export interface EdgeFacts {
    needs?: string;
    amount?: string;
    broken?: true;
    /** The relation's type: the built-in one says the same from either end. */
    type?: string;
}
export interface EdgeWords {
    needs: (what: string) => string;
    /** The one word a broken condition is called by, on the canvas and in the list alike. */
    broken: string;
}

/** "broken · needs Bell Key or something that was deleted", "3", or '' for a relation with nothing written. */
export function edgeLookOf(facts: EdgeFacts, words: EdgeWords): EdgeLook {
    const parts = [...(facts.broken ? [words.broken] : []), ...(facts.needs ? [words.needs(facts.needs)] : []), ...(facts.amount ? [facts.amount] : [])];
    return { note: parts.join(' · '), broken: facts.broken ?? false, bothWays: sameFromBothEnds(facts.type) };
}

/** A derived map's facts about an element (Phase 3.2), for its card's second line. */
export interface OrderFacts {
    kind: string;
    orderRank?: string | null;
    storyTime?: string | null;
}

/**
 * A card's second line (Phase 3.2): a timeline event shows "when it happens"
 * (the author's own words) and a plot beat or event not placed in the story
 * order yet says so; anything else shows none.
 */
export function nodeDetailFor(element: OrderFacts, words: { unplaced: string }): string {
    const ordered = element.kind === 'PLOT_BEAT' || element.kind === 'TIMELINE_EVENT';
    if (ordered && (element.orderRank ?? null) === null) return words.unplaced;
    if (element.kind === 'TIMELINE_EVENT') return element.storyTime ?? '';
    return '';
}

export function buildMapDisplay(
    nodes: ReadonlyArray<{ elementId: string; element: DisplayElement & Partial<OrderFacts> }>,
    relations: ReadonlyArray<{ relationId: string; label: string } & EdgeFacts>,
    kindLabels: Readonly<Record<string, string>>,
    words: BadgeWords & { unplaced?: string },
    /** 12.6: given on a game's map, whose edges then have a look each. */
    edgeWords?: EdgeWords,
): MapDisplay {
    const unplaced = words.unplaced ?? '';
    return {
        nodes: new Map(nodes.map((n) => [n.elementId, nodeDisplayFor(n.element, kindLabels, words, nodeDetailFor({ kind: n.element.kind, orderRank: n.element.orderRank, storyTime: n.element.storyTime }, { unplaced }))])),
        edgeLabels: new Map(relations.map((r) => [r.relationId, r.label])),
        ...(edgeWords ? { edgeLooks: new Map(relations.map((r) => [r.relationId, edgeLookOf(r, edgeWords)] as const)) } : {}),
    };
}

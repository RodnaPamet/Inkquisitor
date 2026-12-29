'use client';

/**
 * What a page knows about the entries its conditions name (12.3, D74): their names as they stand, the ones the author has
 * just picked, and the links that open the entry the condition is on. Every condition on the page is worded, checked for a
 * deleted entry and compared with its links from this one place.
 */
import { useCallback, useMemo, useState } from 'react';
import { brokenAtoms, openersOf, type Condition, type EntryNames, type OpeningLink } from '@/lib/bible/condition';
import type { FieldValue } from '@/lib/bible/field-values';
import { isConditionValue } from '@/lib/bible/value-shape';
import type { ElementView } from '@/lib/bible/api-client';
import type { FieldDef } from '@/lib/bible/template-schema';

export interface KnownEntry {
    id: string;
    name: string;
    kind: string;
}

export interface ConditionContext {
    workspaceSlug: string;
    bookId: string;
    entries: ReadonlyMap<string, KnownEntry>;
    names: EntryNames;
    /** The entries whose link says they open this one; null when the links are not all known, and then nothing is said of one. */
    openers: ReadonlySet<string> | null;
    /** The author picked an entry: the page can name it before the save is read back. */
    onPick: (entry: KnownEntry) => void;
}

/**
 * `known` are the entries the server says its conditions name, `openedId` the entry the conditions open and `links` its
 * links (null: cut, or not read).
 */
export function useConditionContext(o: { workspaceSlug: string; bookId: string; known: readonly KnownEntry[] | undefined; openedId: string; links: readonly OpeningLink[] | null }): ConditionContext {
    const { workspaceSlug, bookId, known, openedId, links } = o;
    const [picked, setPicked] = useState<readonly KnownEntry[]>([]);
    const onPick = useCallback((entry: KnownEntry) => setPicked((p) => (p.some((e) => e.id === entry.id) ? p : [...p, entry])), []);
    return useMemo(() => {
        const entries = new Map([...picked, ...(known ?? [])].map((e) => [e.id, e] as const));
        return {
            workspaceSlug,
            bookId,
            entries,
            names: new Map([...entries.values()].map((e) => [e.id, e.name] as const)),
            openers: links === null ? null : openersOf(openedId, links),
            onPick,
        };
    }, [workspaceSlug, bookId, known, openedId, links, picked, onPick]);
}

/** An entry's own links, as `openersOf` reads them; null when the page was not given them all, so nothing is said of a missing one. */
export function openingLinksOf(element: Pick<ElementView, 'id' | 'relations' | 'relationsTruncated'>): OpeningLink[] | null {
    if (element.relationsTruncated) return null;
    return element.relations.map((r) => (r.direction === 'outgoing' ? { type: r.type, fromElementId: element.id, toElementId: r.other.id } : { type: r.type, fromElementId: r.other.id, toElementId: element.id }));
}

/** The fields whose condition needs something that was deleted: broken, whatever else it asks for. */
export function brokenFields(fields: readonly FieldDef[], valueOf: (key: string) => FieldValue | null | undefined, names: EntryNames): FieldDef[] {
    return fields.filter((def) => {
        const value = valueOf(def.key);
        return isConditionValue(value) && brokenAtoms(value as Condition, names).length > 0;
    });
}

/** Where a field is on its page (a page's notice links to it). */
export const fieldAnchor = (key: string): string => `field-${key}`;

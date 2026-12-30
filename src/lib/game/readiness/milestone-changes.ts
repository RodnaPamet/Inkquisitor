/**
 * WHAT CHANGED SINCE A MILESTONE (12.9, D74): the game's spec as it was recorded against its spec as it stands, row by
 * row and link by link, by id. Pure.
 *
 * THE VERSION IS LEFT OUT of the comparison (`source`): a save that changed only a design note writes a new version of its
 * entry and changes nothing a tool would read, so it is no change here. Both specs are built the same way (the same
 * language, no design text), so what differs is what the game's data says: a name, a state, a figure, a condition, a tag, a
 * word a player reads, a link's ends.
 *
 * A STORY ENTRY A GAME'S LINK POINTS AT is in the file too (`refs`: its name and its key, and no more), so a tool reads a
 * rename of it. It is compared like a row and listed under "changed". One that came or went did so with the link that
 * names it, which is listed.
 *
 * WHAT IS NOT COMPARED: the counts of what the file leaves out (`leftOut`), which no entry or link of it holds. So the
 * page says that no entry or link a tool reads changed, never that the two files are the same.
 */
import { serialiseSorted } from '@/lib/game/spec/build';
import type { GameSpec, GameSpecLink, GameSpecRef, GameSpecRow } from '@/lib/game/spec/schema';
import { MILESTONE_CHANGES_SHOWN_MAX, type MilestoneChangeRow, type MilestoneChangesView } from './vocabulary';

/** A row, a link or a story entry a link points at, as it is compared: everything but the version it came from. */
function comparable(item: GameSpecRow | GameSpecLink | GameSpecRef): string {
    const rest: Record<string, unknown> = { ...item };
    delete rest.source;
    return serialiseSorted(rest);
}

function nameOf(spec: GameSpec): (id: string) => string {
    const names = new Map<string, string>();
    for (const r of spec.refs) names.set(r.id, r.name);
    for (const r of spec.rows) names.set(r.id, r.name);
    return (id) => names.get(id) ?? '';
}

const compare = (a: MilestoneChangeRow, b: MilestoneChangeRow): number => (a.what !== b.what ? (a.what === 'entry' ? -1 : 1) : a.name.toLowerCase() < b.name.toLowerCase() ? -1 : a.name.toLowerCase() > b.name.toLowerCase() ? 1 : a.id < b.id ? -1 : a.id > b.id ? 1 : 0);

function listed(rows: MilestoneChangeRow[]): { shown: MilestoneChangeRow[]; total: number } {
    rows.sort(compare);
    return { shown: rows.slice(0, MILESTONE_CHANGES_SHOWN_MAX), total: rows.length };
}

export function milestoneChanges(milestoneId: string, then: GameSpec, now: GameSpec): MilestoneChangesView {
    const thenName = nameOf(then);
    const nowName = nameOf(now);
    const entry = (r: GameSpecRow | GameSpecRef): MilestoneChangeRow => ({ id: r.id, what: 'entry', kind: r.kind, name: r.name, to: null });
    const link = (l: GameSpecLink, name: (id: string) => string): MilestoneChangeRow => ({ id: l.id, what: 'link', kind: l.type, name: name(l.from), to: name(l.to) });
    const added: MilestoneChangeRow[] = [];
    const removed: MilestoneChangeRow[] = [];
    const changed: MilestoneChangeRow[] = [];

    const rowsThen = new Map(then.rows.map((r) => [r.id, r] as const));
    const rowsNow = new Map(now.rows.map((r) => [r.id, r] as const));
    for (const r of now.rows) {
        const was = rowsThen.get(r.id);
        if (!was) added.push(entry(r));
        else if (comparable(was) !== comparable(r)) changed.push(entry(r));
    }
    for (const r of then.rows) if (!rowsNow.has(r.id)) removed.push(entry(r));

    // A story entry both files name: its name or its key changed. (An entry is a row or a ref, never both.)
    const refsThen = new Map(then.refs.map((r) => [r.id, r] as const));
    for (const r of now.refs) {
        const was = refsThen.get(r.id);
        if (was && comparable(was) !== comparable(r)) changed.push(entry(r));
    }

    const linksThen = new Map(then.links.map((l) => [l.id, l] as const));
    const linksNow = new Map(now.links.map((l) => [l.id, l] as const));
    for (const l of now.links) {
        const was = linksThen.get(l.id);
        if (!was) added.push(link(l, nowName));
        else if (comparable(was) !== comparable(l)) changed.push(link(l, nowName));
    }
    for (const l of then.links) if (!linksNow.has(l.id)) removed.push(link(l, thenName));

    return { milestoneId, added: listed(added), removed: listed(removed), changed: listed(changed) };
}

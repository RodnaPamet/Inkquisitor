'use client';

/**
 * The condition builder (12.3, D74): "all of" or "any of" over rows, each row an entry picked by name (an id is never
 * typed or shown) or one inner list of its own. What the entry is decides what is asked of it — an item, an ability or a
 * resource is had, a quest is done, a level is reached — and only what a player may hold several of takes a number.
 *
 * Rows live here while they are built: a row with no entry yet is not part of the value, a list with none is dropped, and
 * no row at all is no condition (`null`). An entry that was deleted keeps its row, said as such, until the author takes it
 * away; it is never quietly dropped. The bounds are the write path's own (`condition.ts`): two lists deep over the rows,
 * eight rows a list, sixteen in all.
 */
import { useEffect, useRef, useState } from 'react';
import { useTranslations } from 'next-intl';
import { ListPlus, Plus, X } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Combobox, type ComboboxOption } from '@/components/ui/combobox';
import { Input } from '@/components/ui/input';
import { ToggleGroup } from '@/components/ui/toggle-group';
import { BIBLE_API, bibleFetch } from '@/lib/bible/api-client';
import { CONDITION_AT_LEAST_MAX, CONDITION_ATOMS_MAX, CONDITION_DEPTH_MAX, CONDITION_LIST_MAX, conditionList, isAtom, validAtLeast, type Condition, type ConditionIs } from '@/lib/bible/condition';
import { CONDITION_ATOM_KINDS, COUNTED_KINDS } from '@/lib/bible/condition-kinds';
import { SHIPPED_KINDS } from '@/lib/bible/kinds';
import { pickerQuery } from '@/lib/bible/picker-query';
import { writtenNumber } from '@/lib/bible/number-field';
import type { ConditionContext, KnownEntry } from './condition-context';

type Join = 'all' | 'any';
interface RowDraft {
    key: number;
    is: ConditionIs;
    id: string | null;
    atLeast: number;
}
interface GroupDraft {
    key: number;
    join: Join;
    items: Array<RowDraft | GroupDraft>;
}

const PICKER_PAGE = 20;
const SEARCH_DEBOUNCE_MS = 200;
const isGroup = (d: RowDraft | GroupDraft): d is GroupDraft => 'join' in d;

/** The kinds a condition may ask about, of those this version holds: what the picker searches. */
export function pickableKinds(): string[] {
    return Object.values(CONDITION_ATOM_KINDS)
        .flat()
        .filter((k) => (SHIPPED_KINDS as readonly string[]).includes(k));
}

/** What is asked of an entry of this kind. */
function isOf(kind: string): ConditionIs {
    return (Object.keys(CONDITION_ATOM_KINDS) as ConditionIs[]).find((is) => CONDITION_ATOM_KINDS[is].includes(kind)) ?? 'HAS';
}

/** The rows a stored condition is edited as: one atom alone is a list of one. */
function draftOf(c: Condition | null, next: () => number): GroupDraft {
    const read = (node: Condition): RowDraft | GroupDraft => {
        if (isAtom(node)) return { key: next(), is: node.is, id: node.id, atLeast: node.atLeast };
        const { join, items } = conditionList(node);
        return { key: next(), join, items: items.map(read) };
    };
    const root = c === null ? null : read(c);
    if (root !== null && isGroup(root)) return root;
    return { key: next(), join: 'all', items: root === null ? [] : [root] };
}

/** The rows as a condition: what is not filled in is left out, and a list of one is that one. */
export function conditionOf(group: GroupDraft): Condition | null {
    const items = group.items.flatMap((i): Condition[] => {
        if (isGroup(i)) {
            const inner = conditionOf(i);
            return inner === null ? [] : [inner];
        }
        return i.id === null ? [] : [{ atLeast: i.atLeast, id: i.id, is: i.is }];
    });
    if (items.length === 0) return null;
    if (items.length === 1) return items[0];
    return group.join === 'all' ? { all: items } : { any: items };
}

const rowsIn = (g: GroupDraft): number => g.items.reduce((n, i) => n + (isGroup(i) ? rowsIn(i) : 1), 0);

export function ConditionBuilder({ value, onChange, context, label }: { value: Condition | null; onChange: (value: Condition | null) => void; context: ConditionContext; label: string }) {
    const t = useTranslations('game.condition');
    const keys = useRef(0);
    const [root, setRoot] = useState<GroupDraft>(() => {
        let n = 0;
        return draftOf(value, () => --n);
    });
    const nextKey = () => ++keys.current;
    const full = rowsIn(root) >= CONDITION_ATOMS_MAX;

    const change = (key: number, edit: (g: GroupDraft) => GroupDraft) => {
        const walk = (g: GroupDraft): GroupDraft => (g.key === key ? edit(g) : { ...g, items: g.items.map((i) => (isGroup(i) ? walk(i) : i)) });
        const next = walk(root);
        setRoot(next);
        const before = conditionOf(root);
        const after = conditionOf(next);
        if (JSON.stringify(before) !== JSON.stringify(after)) onChange(after);
    };

    const group = (g: GroupDraft, level: number, name: string) => (
        <div role="group" aria-label={name} className={level > 1 ? 'space-y-tight rounded-md border border-border-subtle p-3' : 'space-y-tight'} data-testid={level > 1 ? 'condition-inner' : 'condition-root'}>
            <div className="flex flex-wrap items-center gap-tight">
                <ToggleGroup
                    size="sm"
                    ariaLabel={t('join', { name })}
                    options={[
                        { value: 'all', label: t('allOf') },
                        { value: 'any', label: t('anyOf') },
                    ]}
                    selected={g.join}
                    selectAction={(v) => change(g.key, (x) => ({ ...x, join: v as Join }))}
                />
            </div>
            {g.items.map((item, i) => {
                const remove = () => change(g.key, (x) => ({ ...x, items: x.items.filter((y) => y.key !== item.key) }));
                const at = t('row', { name, index: i + 1 });
                return (
                    <div key={item.key} className="flex items-start gap-tight">
                        <div className="min-w-0 flex-1">
                            {isGroup(item) ? (
                                group(item, level + 1, at)
                            ) : (
                                <Row row={item} label={at} context={context} onChange={(row) => change(g.key, (x) => ({ ...x, items: x.items.map((y) => (y.key === row.key ? row : y)) }))} />
                            )}
                        </div>
                        <Button variant="secondary" size="sm" icon={<X className="size-3.5" aria-hidden="true" />} aria-label={t('remove', { name: at })} onClick={remove} />
                    </div>
                );
            })}
            <div className="flex flex-wrap gap-tight">
                <Button
                    variant="secondary"
                    size="sm"
                    icon={<Plus className="size-3.5" aria-hidden="true" />}
                    disabled={full || g.items.length >= CONDITION_LIST_MAX}
                    aria-label={t('addTo', { name })}
                    onClick={() => change(g.key, (x) => ({ ...x, items: [...x.items, { key: nextKey(), is: 'HAS', id: null, atLeast: 1 }] }))}
                >
                    {t('add')}
                </Button>
                {/* An inner list's own rows are one level further down, and the last level holds rows alone. */}
                {level + 1 < CONDITION_DEPTH_MAX ? (
                    <Button
                        variant="secondary"
                        size="sm"
                        icon={<ListPlus className="size-3.5" aria-hidden="true" />}
                        disabled={full || g.items.length >= CONDITION_LIST_MAX}
                        onClick={() => change(g.key, (x) => ({ ...x, items: [...x.items, { key: nextKey(), join: x.join === 'all' ? 'any' : 'all', items: [] }] }))}
                    >
                        {t('addList')}
                    </Button>
                ) : null}
            </div>
        </div>
    );

    return group(root, 1, label);
}

/** One row: the entry, by name, and how many of it when it can be counted. */
function Row({ row, label, context, onChange }: { row: RowDraft; label: string; context: ConditionContext; onChange: (row: RowDraft) => void }) {
    const t = useTranslations('game.condition');
    const [query, setQuery] = useState('');
    const [found, setFound] = useState<KnownEntry[]>([]);
    const [open, setOpen] = useState(false);
    const [searching, setSearching] = useState(false);
    const [failed, setFailed] = useState(false);
    const seq = useRef(0);
    const { workspaceSlug, bookId, entries, onPick } = context;
    const entry = row.id === null ? null : (entries.get(row.id) ?? null);
    const counted = entry !== null && COUNTED_KINDS.includes(entry.kind);
    const [count, setCount] = useState(String(row.atLeast));

    // The project's entries, searched on the server as the author types, once the picker is open.
    useEffect(() => {
        const kinds = pickableKinds();
        if (!open || kinds.length === 0) return;
        const mine = ++seq.current;
        const timer = setTimeout(() => {
            setSearching(true);
            bibleFetch<{ elements: KnownEntry[] }>(BIBLE_API.elementPage(workspaceSlug, bookId), { method: 'POST', body: { kinds, q: pickerQuery(query), take: PICKER_PAGE } })
                .then(({ elements }) => {
                    if (mine !== seq.current) return;
                    setFound(elements.map((e) => ({ id: e.id, name: e.name, kind: e.kind })));
                    setFailed(false);
                })
                .catch(() => {
                    if (mine === seq.current) setFailed(true);
                })
                .finally(() => {
                    if (mine === seq.current) setSearching(false);
                });
        }, SEARCH_DEBOUNCE_MS);
        return () => clearTimeout(timer);
    }, [open, query, workspaceSlug, bookId]);

    const options: ComboboxOption[] = found.map((e) => ({ value: e.id, label: e.name, meta: e.kind }));
    const pick = (o: ComboboxOption | null) => {
        const chosen = o === null ? null : (found.find((e) => e.id === o.value) ?? null);
        if (chosen === null) return;
        onPick(chosen);
        setCount('1');
        onChange({ ...row, id: chosen.id, is: isOf(chosen.kind), atLeast: 1 });
    };

    return (
        <div className="flex flex-wrap items-center gap-tight" data-testid="condition-row">
            {row.id !== null && entry === null ? <span className="text-sm text-content-error">{t('deleted')}</span> : null}
            <div className="min-w-48 flex-1">
                <Combobox
                    options={options}
                    selected={entry === null ? null : { value: entry.id, label: entry.name, meta: entry.kind }}
                    setSelected={pick}
                    onSearchChange={setQuery}
                    open={open}
                    onOpenChange={setOpen}
                    shouldFilter={false}
                    loading={searching}
                    placeholder={t('pick')}
                    searchPlaceholder={t('search')}
                    emptyState={failed ? t('searchFailed') : t('noneFound')}
                    buttonProps={{ 'aria-label': entry === null ? t('pickFor', { name: label }) : t('picked', { name: label, entry: entry.name }) }}
                    matchTriggerWidth
                />
            </div>
            {entry !== null ? <span className="text-sm text-content-muted">{t(`is.${row.is}`)}</span> : null}
            {counted ? (
                <label className="flex items-center gap-tight text-sm text-content-muted">
                    {t('atLeast')}
                    <Input
                        className="w-20"
                        value={count}
                        inputMode="numeric"
                        aria-label={t('atLeastFor', { name: label })}
                        aria-invalid={!validAtLeast(writtenNumber(count))}
                        onChange={(e) => {
                            setCount(e.target.value);
                            const n = writtenNumber(e.target.value);
                            if (validAtLeast(n)) onChange({ ...row, atLeast: n });
                        }}
                        // What is not a whole number of at least one is put back to the last one that was.
                        onBlur={() => setCount(String(Math.min(row.atLeast, CONDITION_AT_LEAST_MAX)))}
                    />
                </label>
            ) : null}
        </div>
    );
}

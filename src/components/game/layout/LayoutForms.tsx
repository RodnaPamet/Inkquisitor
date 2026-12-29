'use client';

/**
 * The Layout tab's forms (Phase 14.3): a level's size, one thing's own figures and pin, a new thing, a new rule. Each works on
 * what was typed and hands over a finished row; a figure that is no figure stops its button and says so under its box.
 */
import { useId, useMemo, useState, type FormEvent } from 'react';
import { useTranslations } from 'next-intl';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import { Combobox, type ComboboxOption } from '@/components/ui/combobox';
import { FormField } from '@/components/ui/form-field';
import { Input } from '@/components/ui/input';
import { writtenNumber } from '@/lib/bible/number-field';
import type { LayoutSubject, LevelLayoutView, TypedSize } from '@/lib/game/layout/api-client';
import { OFFERED_ROOM } from '@/lib/game/layout/limits';
import { LAYOUT_RULES, LAYOUT_SHAPES, MARKER_TYPES, newLayoutId, RULE_VALUE_UNITS, type LayoutMarker, type LayoutPart, type LayoutPiece, type LayoutPlace, type LayoutRule, type LayoutShape, type MarkerType, type RuleKind } from '@/lib/game/layout/schema';
import { turnAboutUp } from '@/lib/game/transform';
import { degreesOf, type LayoutWords } from './use-layout-words';

const newId = (): string => newLayoutId((b) => crypto.getRandomValues(b as Uint8Array<ArrayBuffer>));
type Figures = Record<string, string>;
const isFigure = (text: string, above: number | null = null): boolean => {
    const n = writtenNumber(text);
    return n !== null && (above === null || n > above);
};

/** A box for one figure. */
function Figure({ label, value, above = null, disabled, onChange, id }: { label: string; value: string; /** It has to be more than this. */ above?: number | null; disabled?: boolean; onChange: (text: string) => void; id?: string }) {
    const t = useTranslations('game.layout.forms');
    return (
        <div className="w-28">
            <FormField label={label} error={value.trim() !== '' && !isFigure(value, above) ? t(above === null ? 'notANumber' : 'notAbove') : undefined}>
                <Input id={id} value={value} inputMode="decimal" autoComplete="off" disabled={disabled} onChange={(e) => onChange(e.target.value)} />
            </FormField>
        </div>
    );
}

/** What a Combobox picks from, over plain values. */
function Pick({ label, options, value, onPick, placeholder }: { label: string; options: ComboboxOption[]; value: string | null; onPick: (value: string) => void; placeholder: string }) {
    const chosen = options.find((o) => o.value === value) ?? null;
    return (
        <div className="min-w-56 flex-1">
            <FormField label={label}>
                <Combobox options={options} selected={chosen} setSelected={(o) => o && onPick(o.value)} placeholder={placeholder} matchTriggerWidth buttonProps={{ 'aria-label': chosen ? `${label}: ${String(chosen.label)}` : label }} />
            </FormField>
        </div>
    );
}

// ─── The size of a level that gives none ───────────────────────────

export function SizeForm({ known, busy, onStart }: { known: LevelLayoutView['size']; busy: boolean; onStart: (size: TypedSize) => void }) {
    const t = useTranslations('game.layout.forms');
    const text = (n: number | null): string => (n === null ? '' : String(n));
    const [size, setSize] = useState<Figures>({ width: text(known.width), length: text(known.length), height: text(known.height) });
    const whole = Object.values(size).every((v) => isFigure(v, 0));
    const submit = (e: FormEvent): void => {
        e.preventDefault();
        if (whole) onStart({ width: writtenNumber(size.width)!, length: writtenNumber(size.length)!, height: writtenNumber(size.height)! });
    };
    return (
        <form onSubmit={submit} className="space-y-default" data-testid="layout-size">
            <p className="text-sm text-content-default">{t('sizeWhy')}</p>
            <div className="flex flex-wrap items-start gap-default">
                {(['width', 'length', 'height'] as const).map((k) => (
                    <Figure key={k} id={`layout-size-${k}`} label={t(k)} value={size[k]} above={0} onChange={(v) => setSize((s) => ({ ...s, [k]: v }))} />
                ))}
            </div>
            <div className="flex flex-wrap gap-tight">
                <Button type="button" variant="secondary" onClick={() => setSize({ width: String(OFFERED_ROOM.width), length: String(OFFERED_ROOM.length), height: String(OFFERED_ROOM.height) })}>
                    {t('offered', { width: String(OFFERED_ROOM.width), length: String(OFFERED_ROOM.length), height: String(OFFERED_ROOM.height) })}
                </Button>
                <Button type="submit" variant="primary" disabled={busy || !whole} id="layout-start">
                    {t('startWithSize')}
                </Button>
            </div>
        </form>
    );
}

// ─── One thing ─────────────────────────────────────────────────────

/** Its own figures and where it is pinned. A model's size is its entry's, and the room's is the level's: neither is here. */
export function ThingForm<T extends LayoutPiece | LayoutMarker>({ thing, name, sized, onDone, onCancel }: { thing: T; name: string; sized: boolean; onDone: (thing: T) => void; onCancel: () => void }) {
    const t = useTranslations('game.layout.forms');
    const id = useId();
    const place = thing.pin ?? thing.solved;
    const degrees = place && degreesOf(place.rotation);
    const [size, setSize] = useState<Figures>((): Figures => ('size' in thing ? { w: String(thing.size[0]), h: String(thing.size[1]), l: String(thing.size[2]) } : {}));
    const [radius, setRadius] = useState('radius' in thing ? String(thing.radius) : '0');
    const [pinned, setPinned] = useState(thing.pin !== null);
    const [at, setAt] = useState<Figures>({ x: String(place?.position[0] ?? 0), y: String(place?.position[1] ?? 0), z: String(place?.position[2] ?? 0), turn: degrees === null ? '' : String(degrees) });
    // A thing that was tipped over in a tool keeps its turn until another is typed.
    const keepsTurn = place !== null && at.turn.trim() === (degrees === null ? '' : String(degrees));
    const fine = Object.values(size).every((v) => isFigure(v, 0)) && isFigure(radius, null) && writtenNumber(radius)! >= 0 && (!pinned || ([at.x, at.y, at.z].every((v) => isFigure(v)) && (keepsTurn || isFigure(at.turn))));

    const submit = (e: FormEvent): void => {
        e.preventDefault();
        if (!fine) return;
        const turn = keepsTurn ? null : turnAboutUp(writtenNumber(at.turn)!);
        const pin: LayoutPlace | null = pinned
            ? { position: [writtenNumber(at.x)!, writtenNumber(at.y)!, writtenNumber(at.z)!], rotation: turn ? [turn.qx, turn.qy, turn.qz, turn.qw] : place!.rotation, scale: place?.scale ?? [1, 1, 1] }
            : null;
        onDone({ ...thing, pin, ...('size' in thing ? { size: sized ? [writtenNumber(size.w)!, writtenNumber(size.h)!, writtenNumber(size.l)!] : thing.size } : { radius: writtenNumber(radius)! }) });
    };
    return (
        <form onSubmit={submit} aria-label={t('editing', { name })} className="space-y-default rounded-lg border border-border-subtle p-default" data-testid="layout-thing-form">
            {'size' in thing ? (
                sized ? (
                    <div className="flex flex-wrap items-start gap-default">
                        <Figure label={t('width')} value={size.w} above={0} onChange={(v) => setSize((s) => ({ ...s, w: v }))} />
                        <Figure label={t('height')} value={size.h} above={0} onChange={(v) => setSize((s) => ({ ...s, h: v }))} />
                        <Figure label={t('length')} value={size.l} above={0} onChange={(v) => setSize((s) => ({ ...s, l: v }))} />
                    </div>
                ) : null
            ) : (
                <Figure label={t('radius')} value={radius} onChange={setRadius} />
            )}
            <div className="flex items-start gap-tight">
                <Checkbox id={`${id}-pin`} aria-describedby={`${id}-help`} checked={pinned} onCheckedChange={(v) => setPinned(v === true)} />
                <div>
                    <label htmlFor={`${id}-pin`} className="text-sm text-content-emphasis">
                        {t('pinned')}
                    </label>
                    <p id={`${id}-help`} className="text-xs text-content-muted">
                        {t('pinnedHelp')}
                    </p>
                </div>
            </div>
            {pinned ? (
                <div className="flex flex-wrap items-start gap-default">
                    <Figure label={t('x')} value={at.x} onChange={(v) => setAt((s) => ({ ...s, x: v }))} />
                    <Figure label={t('z')} value={at.z} onChange={(v) => setAt((s) => ({ ...s, z: v }))} />
                    <Figure label={t('y')} value={at.y} onChange={(v) => setAt((s) => ({ ...s, y: v }))} />
                    <Figure label={t('turn')} value={at.turn} onChange={(v) => setAt((s) => ({ ...s, turn: v }))} />
                </div>
            ) : null}
            <div className="flex flex-wrap gap-tight">
                <Button type="submit" variant="primary" size="sm" disabled={!fine}>
                    {t('done')}
                </Button>
                <Button type="button" variant="secondary" size="sm" onClick={onCancel}>
                    {t('cancel')}
                </Button>
            </div>
        </form>
    );
}

// ─── Something new ─────────────────────────────────────────────────

const subjectKey = (s: Pick<LayoutSubject, 'elementId' | 'relationId'>): string => `${s.elementId} ${s.relationId}`;

export function AddThing({ subjects, onAdd }: { subjects: readonly LayoutSubject[]; onAdd: (thing: LayoutPiece | LayoutMarker) => void }) {
    const t = useTranslations('game.layout');
    const [what, setWhat] = useState<string | null>(null);
    const [subject, setSubject] = useState<string | null>(null);
    const isMarker = (MARKER_TYPES as readonly (string | null)[]).includes(what);
    const kinds = useMemo<ComboboxOption[]>(() => [...LAYOUT_SHAPES.map((s) => ({ value: s, label: t(`shapes.${s}`) })), ...MARKER_TYPES.map((m) => ({ value: m, label: t(`markers.${m}`) }))], [t]);
    // A door has to be one of the level's own; anything else may stand for something here, or for nothing.
    const fits = subjects.filter((s) => (what === 'EXIT' ? s.type === 'EXIT' : s.type !== 'EXIT'));
    const chosen = fits.find((s) => subjectKey(s) === subject) ?? null;
    const submit = (e: FormEvent): void => {
        e.preventDefault();
        if (!what || (what === 'EXIT' && !chosen)) return;
        const row = { id: newId(), pin: null, solved: null, proposedPin: null };
        onAdd(isMarker ? { ...row, type: what as MarkerType, elementId: chosen?.elementId ?? null, relationId: chosen?.relationId ?? null, radius: 0 } : { ...row, what: { shape: what as LayoutShape }, size: [1, 1, 1] });
        setWhat(null);
        setSubject(null);
    };
    return (
        <form onSubmit={submit} aria-label={t('forms.addThing')} className="flex flex-wrap items-end gap-default" data-testid="layout-add-thing">
            <Pick label={t('forms.what')} options={kinds} value={what} onPick={(v) => { setWhat(v); setSubject(null); }} placeholder={t('forms.pick')} />
            {isMarker && fits.length > 0 ? <Pick label={what === 'EXIT' ? t('forms.door') : t('forms.standsFor')} options={fits.map((s) => ({ value: subjectKey(s), label: s.name }))} value={subject} onPick={setSubject} placeholder={what === 'EXIT' ? t('forms.pick') : t('forms.nothing')} /> : null}
            <Button type="submit" variant="secondary" disabled={!what || (what === 'EXIT' && !chosen)}>
                {t('forms.add')}
            </Button>
        </form>
    );
}

export function AddRule({ part, words, onAdd }: { part: LayoutPart; words: LayoutWords; onAdd: (rule: LayoutRule) => void }) {
    const t = useTranslations('game.layout');
    const id = useId();
    const [a, setA] = useState<string | null>(null);
    const [b, setB] = useState<string | null>(null);
    const [kind, setKind] = useState<RuleKind | null>(null);
    const [value, setValue] = useState('');
    const [must, setMust] = useState(true);
    const things = [...part.markers, ...part.pieces].map((s) => ({ value: s.id, label: words.nameOf(s.id) }));
    // The floor and the walls are where they are: a rule is about something that can be put somewhere.
    const movable = things.filter((o) => !/^(floor|north|south|east|west)[0-9a-f]{24}$/.test(o.value));
    const unit = kind ? RULE_VALUE_UNITS[kind] : undefined;
    const fine = a !== null && b !== null && a !== b && kind !== null && (unit === undefined || (isFigure(value) && writtenNumber(value)! >= 0));
    const submit = (e: FormEvent): void => {
        e.preventDefault();
        if (!fine) return;
        onAdd({ id: newId(), rule: kind, a, b, value: unit === undefined ? null : writtenNumber(value)!, must });
        setA(null);
        setB(null);
        setKind(null);
        setValue('');
    };
    return (
        <form onSubmit={submit} aria-label={t('forms.addRule')} className="space-y-default" data-testid="layout-add-rule">
            <div className="flex flex-wrap items-start gap-default">
                <Pick label={t('forms.ruleA')} options={movable} value={a} onPick={setA} placeholder={t('forms.pick')} />
                <Pick label={t('forms.ruleKind')} options={LAYOUT_RULES.map((r) => ({ value: r, label: t(`rules.${r}.name`) }))} value={kind} onPick={(v) => setKind(v as RuleKind)} placeholder={t('forms.pick')} />
                {unit ? <Figure label={t(`forms.${unit}`)} value={value} onChange={setValue} /> : null}
                <Pick label={t('forms.ruleB')} options={things.filter((o) => o.value !== a)} value={b} onPick={setB} placeholder={t('forms.pick')} />
            </div>
            {kind ? <p className="text-xs text-content-muted">{t(`rules.${kind}.help`)}</p> : null}
            <div className="flex flex-wrap items-center gap-default">
                <span className="flex items-center gap-tight">
                    <Checkbox id={`${id}-must`} checked={must} onCheckedChange={(v) => setMust(v === true)} />
                    <label htmlFor={`${id}-must`} className="text-sm text-content-emphasis">
                        {t('forms.must')}
                    </label>
                </span>
                <Button type="submit" variant="secondary" disabled={!fine}>
                    {t('forms.addRule')}
                </Button>
            </div>
        </form>
    );
}

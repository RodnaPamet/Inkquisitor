'use client';

/**
 * What the Layout tab says (Phase 14.3): the name of each thing, a place, a rule and a refusal in words. A thing is called
 * what the author calls it: a marker by the entry it stands for, a model by its asset's, a plain box by its number.
 */
import { useMemo } from 'react';
import { useTranslations } from 'next-intl';
import { BibleApiError, reasonOf } from '@/lib/bible/api-client';
import type { LevelLayoutView } from '@/lib/game/layout/api-client';
import type { LayoutProblem } from '@/lib/game/layout/check';
import { placeOf, roomPartOf, shapeOf, type LayoutMarker, type LayoutPart, type LayoutPiece, type LayoutPlace, type LayoutRule } from '@/lib/game/layout/schema';

export interface LayoutWords {
    readonly nameOf: (id: string) => string;
    /** Whether the layout holds it. */
    readonly knows: (id: string) => boolean;
    readonly rule: (rule: LayoutRule) => string;
    readonly place: (thing: LayoutPiece | LayoutMarker, workedOut: boolean) => string;
    readonly at: (place: Pick<LayoutPlace, 'position' | 'rotation'>) => string;
    readonly refusal: (err: unknown) => string;
}

/** The turn about up, 0 to 359.9 degrees; null for a thing that was tipped over in a tool. */
export function degreesOf([x, y, z, w]: readonly number[]): number | null {
    if (Math.abs(x) > 0.001 || Math.abs(z) > 0.001) return null;
    const degrees = Math.round(((2 * Math.atan2(y, w) * 180) / Math.PI) * 10) / 10;
    return ((degrees % 360) + 360) % 360;
}
const metres = (n: number): string => String(Math.round(n * 100) / 100 + 0);

export function useLayoutWords(view: LevelLayoutView, part: LayoutPart | null): LayoutWords {
    const t = useTranslations('game.layout');
    return useMemo(() => {
        const names = new Map<string, string>();
        const counted = new Map<string, number>();
        /** "Box 1", "Box 2"; an entry's second door is "Door to the gallery (2)". */
        const numbered = (name: string): number => {
            const n = (counted.get(name) ?? 0) + 1;
            counted.set(name, n);
            return n;
        };
        const assets = new Map(view.assets.map((a) => [a.assetId, a.name] as const));
        const entries = new Map([...view.subjects.map((s) => [s.elementId, s.name] as const), ...Object.entries(view.names)]);
        const oneOf = (name: string): string => {
            const n = numbered(name);
            return n === 1 ? name : t('names.another', { name, n });
        };
        for (const p of part?.pieces ?? []) {
            const room = roomPartOf(p.id);
            if (room) names.set(p.id, t(`names.room.${room}`));
            else if ('assetId' in p.what) names.set(p.id, oneOf(t('names.model', { name: assets.get(p.what.assetId) ?? t('names.gone') })));
            else names.set(p.id, t('names.numbered', { name: t(`shapes.${p.what.shape}`), n: numbered(shapeOf(p)) }));
        }
        for (const m of part?.markers ?? []) {
            const kind = t(`markers.${m.type}`);
            if (m.elementId !== null) names.set(m.id, oneOf(t('names.marker', { kind, name: entries.get(m.elementId) ?? t('names.gone') })));
            else if (m.type === 'PLAYER_START') names.set(m.id, oneOf(kind));
            else names.set(m.id, t('names.numbered', { name: kind, n: numbered(m.type) }));
        }
        const nameOf = (id: string): string => names.get(id) ?? t('names.gone');
        const at = ({ position: [x, y, z], rotation }: Pick<LayoutPlace, 'position' | 'rotation'>): string => {
            const degrees = degreesOf(rotation);
            // Never "-3 m south": the other side has its own name.
            const where = { x: t(x < 0 ? 'place.west' : 'place.east', { n: metres(Math.abs(x)) }), y: metres(y), z: t(z < 0 ? 'place.north' : 'place.south', { n: metres(Math.abs(z)) }) };
            return degrees === null ? t('place.tipped', where) : t('place.at', { ...where, turn: String(degrees) });
        };
        return {
            nameOf,
            knows: (id) => names.has(id),
            at,
            rule: (r) => t(`rules.${r.rule}.sentence`, { a: nameOf(r.a), b: nameOf(r.b), value: String(r.value) }),
            place: (thing, workedOut) => {
                const place = placeOf(thing);
                if (!place) return workedOut ? t('place.noRoom') : t('place.notYet');
                return t(thing.pin ? 'place.pinned' : 'place.solved', { at: at(place) });
            },
            refusal: (err) => {
                const reason = reasonOf(err);
                if (err instanceof BibleApiError && reason === 'LAYOUT_REFUSED') {
                    const { problems = [] } = (err.details ?? {}) as { problems?: LayoutProblem[] };
                    return problems.slice(0, 3).map((p) => t(`problems.${p.code}`, { name: p.id && names.has(p.id) ? nameOf(p.id) : t('names.aRow') })).join(' ');
                }
                const key = `refusals.${reason}`;
                return t.has(key) ? t(key) : t('refusals.generic');
            },
        };
    }, [t, view, part]);
}

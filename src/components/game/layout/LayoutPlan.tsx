'use client';

/**
 * The level from above (Phase 14.3): what the lists beside it say, drawn. It shows and does not edit, and nothing is in it
 * that the lists do not hold, so it is one picture to a screen reader. +X is right and +Z is down; a tick is a thing's front.
 */
import { useTranslations } from 'next-intl';
import { cn } from '@inkquisitor/ui/lib/cn';
import { markerSize, solidAt } from '@/lib/game/layout/geometry';
import { placeOf, roomPartOf, shapeOf, type LayoutPart } from '@/lib/game/layout/schema';

const MARGIN_M = 1;

export function LayoutPlan({ part, numbers, unmet }: { part: LayoutPart; /** The number each thing has in the lists. */ numbers: ReadonlyMap<string, number>; /** Things a rule that must hold does not hold for. */ unmet: ReadonlySet<string> }) {
    const t = useTranslations('game.layout.plan');
    const things = [
        ...part.pieces.map((p) => ({ id: p.id, shape: shapeOf(p), size: p.size, place: placeOf(p), pinned: p.pin !== null, radius: 0 })),
        ...part.markers.map((m) => ({ id: m.id, shape: 'MARKER' as const, size: markerSize(m.type), place: placeOf(m), pinned: m.pin !== null, radius: m.radius })),
    ].flatMap((s) => (s.place ? [{ ...s, solid: solidAt(s.id, s.shape, s.size, s.place) }] : []));
    if (things.length === 0) return null;
    const of = (pick: (m: { min: readonly number[]; max: readonly number[] }) => number, how: (...n: number[]) => number): number => things.reduce((n, s) => how(n, pick(s.solid)), pick(things[0].solid));
    const [x0, x1, z0, z1] = [of((s) => s.min[0], Math.min) - MARGIN_M, of((s) => s.max[0], Math.max) + MARGIN_M, of((s) => s.min[2], Math.min) - MARGIN_M, of((s) => s.max[2], Math.max) + MARGIN_M];
    const letter = Math.max(x1 - x0, z1 - z0) / 40;
    return (
        <figure className="space-y-tight">
            <svg viewBox={`${x0} ${z0} ${x1 - x0} ${z1 - z0}`} role="img" aria-label={t('label')} className="max-h-[70vh] w-full rounded-lg border border-border-subtle bg-bg-default" data-testid="layout-plan">
                {things.map(({ id, shape, pinned, radius, solid }) => {
                    const [w, , l] = solid.size;
                    const m = solid.turn;
                    const ground = (x: number, z: number): string => `${solid.at[0] + m[0] * x + m[2] * z},${solid.at[2] + m[6] * x + m[8] * z}`;
                    const part = roomPartOf(id);
                    const line = cn('[vector-effect:non-scaling-stroke]', unmet.has(id) ? 'stroke-content-error' : part ? 'stroke-border-default' : 'stroke-content-default', pinned ? 'stroke-2' : 'stroke-1');
                    const fill = part === 'floor' ? 'fill-bg-page' : part ? 'fill-bg-subtle' : shape === 'MARKER' ? 'fill-bg-default' : 'fill-bg-muted';
                    const [cx, cz] = [solid.at[0], solid.at[2]];
                    const corners = [ground(-w / 2, -l / 2), ground(w / 2, -l / 2), ground(w / 2, l / 2), ground(-w / 2, l / 2)].join(' ');
                    return (
                        <g key={id} data-thing={id}>
                            {radius > 0 ? <circle cx={cx} cy={cz} r={radius} className="fill-none stroke-border-strong [stroke-dasharray:4] [vector-effect:non-scaling-stroke]" /> : null}
                            {shape === 'MARKER' ? (
                                <circle cx={cx} cy={cz} r={w / 2} className={cn(fill, line)} />
                            ) : shape === 'CYLINDER' && solid.upright ? (
                                <ellipse cx={0} cy={0} rx={w / 2} ry={l / 2} transform={`matrix(${m[0]} ${m[6]} ${m[2]} ${m[8]} ${cx} ${cz})`} className={cn(fill, line)} />
                            ) : (
                                <polygon points={corners} className={cn(fill, line)} />
                            )}
                            {part ? null : <polyline points={`${cx},${cz} ${ground(0, l / 2)}`} className={cn('fill-none', line)} />}
                            {numbers.has(id) ? (
                                <text x={cx} y={cz} dy="0.35em" textAnchor="middle" fontSize={letter} className="fill-content-emphasis font-semibold">
                                    {numbers.get(id)}
                                </text>
                            ) : null}
                        </g>
                    );
                })}
            </svg>
            <figcaption className="text-xs text-content-muted">{t('caption')}</figcaption>
        </figure>
    );
}

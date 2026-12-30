'use client';

/**
 * One resource over the rounds (12.7), on the chart platform: the middle run as a line, and the band from the low run to the
 * high one behind it, in the one colour, since they are one thing. Loaded by itself (`EconomySection`), so a page that shows
 * no figures brings no chart. The table under it says the same in words and numbers, and is what a screen reader is given.
 */
import { Group } from '@visx/group';
import { Area } from '@visx/shape';
import { TimeSeriesChart, useChartContext, XAxis, YAxis, type Data, type Series } from '@inkquisitor/ui/components/ui/charts';
import type { EconomyPoint } from '@/lib/game/economy/vocabulary';

type Figures = Pick<EconomyPoint, 'low' | 'middle' | 'high'>;

/** The platform's axis is one of time: a round is a second on it, and is written as a round. */
const roundAt = (round: number) => new Date(round * 1000);
const roundOf = (date: Date) => String(date.getTime() / 1000);

const SERIES: Series<Figures>[] = [
    { id: 'middle', isActive: true, valueAccessor: (d) => d.values.middle, colorClassName: 'text-brand-emphasis' },
    // Not drawn: the scale takes in the band, begins at nought, and has some height where nothing is ever held.
    { id: 'high', valueAccessor: (d) => d.values.high },
    { id: 'floor', valueAccessor: () => 0 },
    { id: 'ceiling', valueAccessor: () => 1 },
];

/** At most so many rounds are written under the picture, evenly, the first among them. */
const ROUNDS_WRITTEN = 7;

function Spread() {
    const { data, margin, xScale, yScale } = useChartContext<Figures>();
    if (!('ticks' in xScale)) return null;
    const x = (d: Data<Figures>[number]) => xScale(d.date);
    return (
        <Group left={margin.left} top={margin.top} className="text-brand-emphasis" data-testid="economy-spread">
            <Area data={data} x={x} y0={(d) => yScale(d.values.low)} y1={(d) => yScale(d.values.high)} fill="currentColor" fillOpacity={0.18} />
            <Area data={data} x={x} y={(d) => yScale(d.values.middle)} stroke="currentColor" strokeWidth={2} fill="transparent" />
        </Group>
    );
}

export function EconomyChart({ points, words, format }: { points: readonly EconomyPoint[]; words: { round: string; low: string; middle: string; high: string }; format: (n: number) => string }) {
    const data: Data<Figures> = points.map(({ round, low, middle, high }) => ({ date: roundAt(round), values: { low, middle, high } }));
    const step = Math.ceil((data.length - 1) / (ROUNDS_WRITTEN - 1));
    const written = data.filter((_, i) => i % step === 0).map((d) => d.date);
    return (
        <div className="h-56 w-full" aria-hidden="true" data-testid="economy-chart">
            <TimeSeriesChart
                data={data}
                series={SERIES}
                padding={{ top: 0.1, bottom: 0 }}
                tooltipContent={(d) => (
                    <div className="space-y-tight text-xs text-content-default">
                        <p className="font-medium text-content-emphasis">
                            {words.round} {roundOf(d.date)}
                        </p>
                        {(['high', 'middle', 'low'] as const).map((k) => (
                            <p key={k}>
                                {words[k]}: {format(d.values[k])}
                            </p>
                        ))}
                    </div>
                )}
            >
                <YAxis showGridLines integerTicks tickFormat={format} />
                <Spread />
                <XAxis tickValues={written} tickFormat={roundOf} />
            </TimeSeriesChart>
        </div>
    );
}

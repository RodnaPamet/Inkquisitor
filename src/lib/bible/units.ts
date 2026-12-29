/**
 * The units a `number` field may carry (12.3, D74): a CLOSED list, the one the game spec writes (`docs/game/research/
 * game-spec-and-bridge-contract.md` §1.2). A template names the unit; the author types the number alone, and the unit is
 * printed beside the box, never typed.
 *
 * Client-safe and pure. `label` names the unit where no figure stands beside it (the `targets` block), `short` is its short
 * form, and `one` / `many` follow the figure, in a sentence ("1 minute", "12 minutes") and beside the box. A count has no
 * word of its own: "3" is the whole sentence, and its box prints none.
 */
export const NUMBER_UNITS = [
    'count',
    'point',
    'percent',
    'second',
    'millisecond',
    'minute',
    'metre',
    'metre_per_second',
    'degree',
    'kilogram',
    'triangle',
    'pixel',
    'megabyte',
    'frame_per_second',
] as const;
export type NumberUnit = (typeof NUMBER_UNITS)[number];

export interface UnitWords {
    readonly label: string;
    readonly short: string;
    readonly one: string;
    readonly many: string;
}

export const UNIT_WORDS: Readonly<Record<NumberUnit, UnitWords>> = Object.freeze({
    count: { label: 'count', short: '', one: '', many: '' },
    point: { label: 'points', short: 'pt', one: 'point', many: 'points' },
    percent: { label: 'percent', short: '%', one: 'percent', many: 'percent' },
    second: { label: 'seconds', short: 's', one: 'second', many: 'seconds' },
    millisecond: { label: 'milliseconds', short: 'ms', one: 'millisecond', many: 'milliseconds' },
    minute: { label: 'minutes', short: 'min', one: 'minute', many: 'minutes' },
    metre: { label: 'metres', short: 'm', one: 'metre', many: 'metres' },
    metre_per_second: { label: 'metres per second', short: 'm/s', one: 'metre per second', many: 'metres per second' },
    degree: { label: 'degrees', short: '°', one: 'degree', many: 'degrees' },
    kilogram: { label: 'kilograms', short: 'kg', one: 'kilogram', many: 'kilograms' },
    triangle: { label: 'triangles', short: 'tris', one: 'triangle', many: 'triangles' },
    pixel: { label: 'pixels', short: 'px', one: 'pixel', many: 'pixels' },
    megabyte: { label: 'megabytes', short: 'MB', one: 'megabyte', many: 'megabytes' },
    frame_per_second: { label: 'frames per second', short: 'fps', one: 'frame per second', many: 'frames per second' },
});

/** The figure with its unit, as every reader words it: "12 minutes", "1 minute", "0 points", "3" for a count. */
export function numberText(value: number, unit: NumberUnit): string {
    const words = UNIT_WORDS[unit];
    const word = Math.abs(value) === 1 ? words.one : words.many;
    return word === '' ? String(value) : `${value} ${word}`;
}

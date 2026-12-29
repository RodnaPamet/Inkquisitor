/**
 * The two game field types in pure code (12.3, D74): a figure's rules and words, both snapshot formats, what a bundle
 * carries, what an import coerces, and what no step may propose. The templates are the tests' own.
 */
import { buildRelationSnapshot, parseRelationSnapshot, serialiseRelationSnapshot } from '@/lib/bible/relation-snapshot';
import { buildSnapshot, parseSnapshot, serialiseSnapshot } from '@/lib/bible/snapshot';
import { snapshotToDiffHtml } from '@/lib/bible/snapshot-text';
import { coerceImportedFieldValue } from '@/lib/bible/field-coercion';
import { encodeFieldValue, normaliseFieldValue } from '@/lib/bible/field-values';
import { numberRefusal, writtenNumber } from '@/lib/bible/number-field';
import { relationFieldsSchema, type FieldDef } from '@/lib/bible/template-schema';
import { NUMBER_UNITS, numberText, UNIT_WORDS } from '@/lib/bible/units';
import { typedValueText } from '@/lib/bible/value-text';
import { bundleFieldValue, idsOfBundleCondition, parseBundleCondition } from '@/lib/bible/bundle-condition';
import { storedValuePlainText } from '@/lib/search/value-plain-text';
import { LEADS_TO, MINUTES, NEEDS, SPEED } from '../../helpers/number-and-condition-templates';

const minutes = MINUTES as unknown as FieldDef;
const speed = SPEED as unknown as FieldDef;
const needs = NEEDS as unknown as FieldDef;
const has = (id: string, atLeast = 1) => ({ is: 'HAS' as const, id, atLeast });
const NAMES = new Map([
    ['hook', 'Grapple Hook'],
    ['lamp', 'Lamp'],
    ['rope', 'Rope'],
]);
const hookOrBoth = { any: [has('hook'), { all: [has('lamp'), has('rope')] }] };

describe('a figure', () => {
    it('is stored as the number it is: 0 is 0, and nothing is nothing', () => {
        expect(normaliseFieldValue(minutes, 0)).toEqual({ ok: true, value: 0 });
        expect(encodeFieldValue(0)).toBe('0');
        const empty = normaliseFieldValue(minutes, null);
        expect(empty.ok && empty.value).toBeNull();
        expect(numberText(0, 'minute')).toBe('0 minutes');
    });

    it.each([
        ['not a number', Number.NaN, 'NOT_A_NUMBER'],
        ['no end to it', Number.POSITIVE_INFINITY, 'NOT_A_NUMBER'],
        ['text', '12', 'NOT_A_NUMBER'],
        ['past the bound', 50.01, 'OUT_OF_RANGE'],
        ['under it', -0.01, 'OUT_OF_RANGE'],
        ['too fine', 1.2345, 'TOO_MANY_DECIMALS'],
    ])('%s is refused by code, never rounded', (_label, value, reason) => {
        expect(normaliseFieldValue(speed, value)).toMatchObject({ ok: false, reason });
    });

    it('takes each figure at its bounds and with exactly its decimals', () => {
        for (const v of [0, 50, 0.1, 1.23, 19.99]) expect(numberRefusal(SPEED, v)).toBeNull();
        expect(numberRefusal({ min: 0, max: 1, decimals: 3 }, 0.001)).toBeNull();
        expect(numberRefusal(MINUTES, 1.5)).toBe('TOO_MANY_DECIMALS');
    });

    it('is read from text only when the text is exactly a number', () => {
        expect(writtenNumber(' 12 ')).toBe(12);
        expect(writtenNumber('-0')).toBe(0);
        for (const t of ['', '12 minutes', '1e3', '1,5', '.5', '5.', 'twelve', '0x10', 'Infinity']) expect(writtenNumber(t)).toBeNull();
        // More digits than a number keeps would come back as a rounded neighbour: refused, not taken as whole.
        expect(Number('999999999.00000001')).toBe(999999999);
        expect(writtenNumber('999999999.00000001')).toBeNull();
        expect(writtenNumber('999999999.125')).toBe(999999999.125);
        expect(writtenNumber('0012.50000000000000')).toBe(12.5);
    });

    it('reads with its unit, singular or plural, and every unit in the list has words', () => {
        expect(numberText(12, 'minute')).toBe('12 minutes');
        expect(numberText(1, 'minute')).toBe('1 minute');
        expect(numberText(3, 'count')).toBe('3');
        for (const unit of NUMBER_UNITS) expect(UNIT_WORDS[unit].label).not.toBe('');
    });
});

describe('a relation’s snapshot', () => {
    const relation = { type: 'leads_to', fromElementId: 'a', toElementId: 'b', note: null };
    const V1 = '{"format":1,"relation":{"type":"leads_to","fromElementId":"a","toElementId":"b","note":null},"fields":[{"key":"way","order":1,"value":"A bridge"}]}';

    it('all text: format 1, byte for byte what it was, and a stored one still reads', () => {
        expect(serialiseRelationSnapshot(buildRelationSnapshot({ relation, fields: [{ key: 'way', order: 1, value: 'A bridge' }] }))).toBe(V1);
        expect(parseRelationSnapshot(V1).fields).toEqual([{ key: 'way', order: 1, value: 'A bridge' }]);
    });

    it('a figure or a condition: format 2, nothing left out', () => {
        const fields = [
            { key: 'needs', order: 3, value: hookOrBoth },
            { key: 'distance', order: 2, value: 0 },
        ];
        const back = parseRelationSnapshot(serialiseRelationSnapshot(buildRelationSnapshot({ relation, fields })));
        expect(back).toEqual({ format: 2, relation, fields: [fields[1], fields[0]] });
    });

    it('throws on what it cannot hold: a value is never dropped from a history', () => {
        for (const value of [null, undefined, Number.NaN, true, { all: [] }]) {
            expect(() => buildRelationSnapshot({ relation, fields: [{ key: 'way', order: 1, value: 'x' }, { key: 'odd', order: 2, value: value as never }] })).toThrow(/odd/);
        }
    });
});

describe('an entry’s snapshot', () => {
    const element = { kind: 'SETTING' as const, name: 'Quarry', slug: 'quarry', status: 'DRAFT' as const, summary: null, customLabel: null };

    it('is format 2 only when a field holds a condition', () => {
        expect(buildSnapshot({ element, fields: [{ key: 'play_minutes', order: 14, value: 12 }] }).format).toBe(1);
        const s = buildSnapshot({ element, fields: [{ key: 'entry_needs', order: 16, value: hookOrBoth }] });
        expect(s.format).toBe(2);
        expect(parseSnapshot(serialiseSnapshot(s))).toEqual(s);
    });

    it('its history reads the figure with its unit and the condition as one sentence', () => {
        const s = buildSnapshot({ element, fields: [{ key: 'play_minutes', order: 14, value: 12 }, { key: 'entry_needs', order: 16, value: hookOrBoth }] });
        const labels = { name: 'Name', customLabel: 'Label', status: 'Status', summary: 'Summary', statusValue: (v: string) => v, scaleValue: (v: number) => String(v) };
        const html = snapshotToDiffHtml(s, [minutes, needs], { ...labels, entryNames: NAMES });
        expect(html).toContain('12 minutes');
        expect(html).toContain('Grapple Hook, or both Lamp and Rope');
        // With no names at hand it says "deleted", never an id.
        expect(snapshotToDiffHtml(s, [minutes, needs], labels)).not.toContain('hook');
    });
});

describe('a bundle’s condition', () => {
    const slugs = new Map([['hook', 'grapple-hook'], ['lamp', 'lamp'], ['rope', 'rope']]);
    const ids = new Map([...slugs].map(([id, slug]) => [slug, id]));

    it('is the same tree with slugs for ids, and comes back as it went', () => {
        const out = bundleFieldValue(hookOrBoth, (id) => slugs.get(id));
        expect(out).toEqual({ any: [{ is: 'HAS', to: 'grapple-hook', atLeast: 1 }, { all: [{ is: 'HAS', to: 'lamp', atLeast: 1 }, { is: 'HAS', to: 'rope', atLeast: 1 }] }] });
        const read = parseBundleCondition(out);
        expect(read.ok && idsOfBundleCondition(read.value, (s) => ids.get(s))).toEqual(hookOrBoth);
    });

    it('is held to the same bounds, and an id is not a way to name an entry in it', () => {
        expect(parseBundleCondition({ all: [] })).toEqual({ ok: false, reason: 'CONDITION_SHAPE' });
        expect(parseBundleCondition(has('hook'))).toEqual({ ok: false, reason: 'CONDITION_SHAPE' });
        expect(parseBundleCondition({ all: [{ any: [{ all: [{ is: 'HAS', to: 'lamp', atLeast: 1 }] }] }] })).toEqual({ ok: false, reason: 'CONDITION_TOO_DEEP' });
    });
});

describe('a value imported into a field whose type changed', () => {
    it('text that is exactly a number becomes one; anything else is refused by name', () => {
        expect(coerceImportedFieldValue(minutes, '12')).toEqual({ ok: true, value: 12, coerced: true });
        expect(coerceImportedFieldValue(minutes, 12)).toMatchObject({ ok: true, value: 12, coerced: false });
        for (const v of ['about 12', '12 minutes', ['12']]) expect(coerceImportedFieldValue(minutes, v)).toEqual({ ok: false, reason: 'FIELD_TYPE_CHANGED' });
    });

    it('a condition becomes nothing else, and nothing else becomes one', () => {
        for (const v of ['Lamp and Rope', 12, ['Lamp']]) expect(coerceImportedFieldValue(needs, v)).toEqual({ ok: false, reason: 'FIELD_TYPE_CHANGED' });
        const tree = bundleFieldValue(hookOrBoth, (id) => id);
        const text = { ...minutes, type: 'text' } as unknown as FieldDef;
        for (const def of [minutes, text]) expect(coerceImportedFieldValue(def, tree)).toEqual({ ok: false, reason: 'FIELD_TYPE_CHANGED' });
    });
});

describe('the words every reader shares', () => {
    it('a figure with its unit, a condition as its sentence, and any other value left to its own reader', () => {
        expect(typedValueText(minutes, 12, NAMES)).toBe('12 minutes');
        expect(typedValueText(needs, hookOrBoth, NAMES)).toBe('Grapple Hook, or both Lamp and Rope');
        expect(typedValueText({ ...minutes, type: 'scale' } as unknown as FieldDef, 4, NAMES)).toBeNull();
        const html = (v: string) => v;
        expect(storedValuePlainText(minutes, 12, html as never, NAMES)).toContain('12 minutes');
        expect(storedValuePlainText(needs, hookOrBoth, html as never, NAMES)).toContain('Grapple Hook, or both Lamp and Rope');
    });
});

describe('a template', () => {
    it('a relation may hold a figure and a condition beside its prose, four fields at most as before', () => {
        expect(relationFieldsSchema.safeParse(LEADS_TO.fields).success).toBe(true);
        const scale = { ...LEADS_TO.fields[0], type: 'scale', scaleLabels: { low: 'a', high: 'b' } };
        expect(relationFieldsSchema.safeParse([scale]).success).toBe(false);
        const five = Array.from({ length: 5 }, (_, i) => ({ ...LEADS_TO.fields[0], key: `way_${"abcde"[i]}`, label: `Way ${i}`, order: i + 1 }));
        expect(relationFieldsSchema.safeParse(five).success).toBe(false);
        expect(relationFieldsSchema.safeParse(five.slice(0, 4)).success).toBe(true);
    });

    it.each(['unit', 'min', 'max', 'decimals'])('a figure without its %s is refused', (member) => {
        const field: Record<string, unknown> = { ...LEADS_TO.fields[1], order: 1 };
        delete field[member];
        expect(relationFieldsSchema.safeParse([field]).success).toBe(false);
    });

    it('a figure with a unit off the list, four decimals or no room between its bounds is refused; the player-text mark is for text alone', () => {
        const field = { ...LEADS_TO.fields[1], order: 1 };
        for (const over of [{ unit: 'furlong' }, { decimals: 4 }, { min: 5, max: 5 }, { playerText: true }]) expect(relationFieldsSchema.safeParse([{ ...field, ...over }]).success).toBe(false);
        const text = { ...LEADS_TO.fields[0] };
        expect(relationFieldsSchema.safeParse([{ ...text, playerText: true }]).success).toBe(true);
        expect(relationFieldsSchema.safeParse([{ ...text, playerText: false }]).success).toBe(false);
        expect(relationFieldsSchema.safeParse([{ ...text, type: 'richtext', playerText: true }]).success).toBe(false);
    });
});

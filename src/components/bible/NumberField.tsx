'use client';

/**
 * A `number` field's box (12.3, D74): the author types the figure, and its unit is printed beside it.
 *
 * What is typed is kept as text here until it is exactly a figure the field takes (`writtenNumber`, `numberRefusal`: the
 * write path's own rules), so nothing is rounded, clamped or guessed. Anything else says why under the box, and the figure
 * that stood when the box was entered is what the page keeps, never a keystroke on the way to a figure it refuses. An
 * empty box is no figure (`null`), never 0.
 */
import { useRef, useState } from 'react';
import { useTranslations } from 'next-intl';
import { FormField } from '@/components/ui/form-field';
import { Input } from '@/components/ui/input';
import { numberRefusal, writtenNumber, type NumberRefusal } from '@/lib/bible/number-field';
import type { FieldDef } from '@/lib/bible/template-schema';
import { numberText, UNIT_WORDS } from '@/lib/bible/units';

export function NumberField({
    def,
    value,
    onChange,
    refused,
}: {
    def: Extract<FieldDef, { type: 'number' }>;
    value: number | null;
    onChange: (value: number | null) => void;
    /** The page's own error for this field (the API refused its last value). */
    refused?: string;
}) {
    const t = useTranslations('game.number');
    const [text, setText] = useState(value === null ? '' : String(value));
    const [left, setLeft] = useState(false);
    const stood = useRef(value);
    const unit = UNIT_WORDS[def.unit].many;

    const refusalOf = (typed: string): NumberRefusal | null => (typed.trim() === '' ? null : numberRefusal(def, writtenNumber(typed)));
    const refusal = refusalOf(text);
    // "1." on the way to "1.5" is not yet wrong: what is not a number is said once the box is left.
    const shown = refusal !== null && (left || refusal !== 'NOT_A_NUMBER') ? t(`refusal.${refusal}`, { min: String(def.min), max: String(def.max), decimals: def.decimals }) : undefined;

    return (
        <div className="flex items-end gap-tight" data-field-key={def.key}>
            <div className="min-w-0 flex-1">
                <FormField label={def.label} description={`${def.help} ${t('range', { min: String(def.min), max: numberText(def.max, def.unit) })}`} error={shown ?? refused}>
                    <Input
                        value={text}
                        inputMode={def.decimals > 0 || def.min < 0 ? 'text' : 'numeric'}
                        autoComplete="off"
                        onChange={(e) => {
                            const typed = e.target.value;
                            setText(typed);
                            setLeft(false);
                            if (typed.trim() === '') onChange(null);
                            else if (refusalOf(typed) === null) onChange(writtenNumber(typed));
                            else onChange(stood.current);
                        }}
                        onFocus={() => {
                            stood.current = value;
                        }}
                        onBlur={() => setLeft(true)}
                        data-testid={`field-number-${def.key}`}
                    />
                </FormField>
            </div>
            {unit ? (
                <span className="pb-2 text-sm text-content-muted" data-testid={`field-unit-${def.key}`}>
                    {unit}
                </span>
            ) : null}
        </div>
    );
}

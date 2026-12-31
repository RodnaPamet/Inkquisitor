'use client';

import { useId } from 'react';
import { Checkbox } from '@/components/ui/checkbox';

/** A question the author answers yes or no, with what a yes means under it. */
export function Question({ label, help, checked, disabled, onChange }: { label: string; help: string; checked: boolean; disabled: boolean; onChange: (yes: boolean) => void }) {
    const id = useId();
    return (
        <div className="flex items-start gap-tight">
            <Checkbox id={id} aria-describedby={`${id}-help`} checked={checked} disabled={disabled} onCheckedChange={(v) => onChange(v === true)} />
            <div className="min-w-0">
                <label htmlFor={id} className="text-sm text-content-emphasis">
                    {label}
                </label>
                <p id={`${id}-help`} className="text-xs text-content-muted">
                    {help}
                </p>
            </div>
        </div>
    );
}

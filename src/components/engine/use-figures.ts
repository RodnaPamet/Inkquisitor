'use client';

/** Sizes and counts in the page's language (Phase 13.3): the Engine page's, and the Assets page's. */
import { useCallback } from 'react';
import { useFormatter } from 'next-intl';

const UNITS = ['byte', 'kilobyte', 'megabyte', 'gigabyte', 'terabyte'] as const;
/** A size as a file manager shows it. */
export function useFileSize(): (bytes: number) => string {
    const format = useFormatter();
    return useCallback(
        (bytes: number) => {
            const step = Math.min(UNITS.length - 1, Math.max(0, Math.floor(Math.log10(Math.max(1, bytes)) / 3)));
            return format.number(bytes / 1_000 ** step, { style: 'unit', unit: UNITS[step], unitDisplay: 'short', maximumFractionDigits: step === 0 ? 0 : 1 });
        },
        [format],
    );
}

/** A count in the page's language. */
export function useCount(): (n: number) => string {
    const format = useFormatter();
    return useCallback((n: number) => format.number(n), [format]);
}

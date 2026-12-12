import { getTranslations } from 'next-intl/server';
import { BOOK_AREA_LABEL_KEYS, type BookAreaLabels } from './book-areas';

/** The board's link labels, read on the server from each page's own title (issue #120). */
export async function bookAreaLabels(): Promise<BookAreaLabels> {
    const t = await getTranslations();
    const out = {} as Record<keyof BookAreaLabels, string>;
    for (const [area, key] of Object.entries(BOOK_AREA_LABEL_KEYS) as [keyof BookAreaLabels, string][]) {
        out[area] = t(key as never);
    }
    return out;
}

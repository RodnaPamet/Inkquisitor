import messages from '../../messages/en.json';
import { BOOK_AREA_LABEL_KEYS, type BookAreaLabels } from '@/lib/bible/book-areas';

/** What the board page reads on the server (`bookAreaLabels`), read here from the catalogue. */
export const BOOK_AREA_LABELS: BookAreaLabels = Object.fromEntries(
    Object.entries(BOOK_AREA_LABEL_KEYS).map(([area, key]) => [
        area,
        key.split('.').reduce<unknown>((node, part) => (node as Record<string, unknown>)[part], messages) as string,
    ]),
) as unknown as BookAreaLabels;

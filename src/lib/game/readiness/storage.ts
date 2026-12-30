/**
 * A milestone's title as it is stored (12.9): one line of plain text, at most `MILESTONE_TITLE_MAX` characters after
 * sanitising, and holding a character that can be seen. Server-side (the sanitiser); the bound is in `vocabulary.ts`.
 */
import { plainLine } from '@/lib/bible/text';
import { MILESTONE_TITLE_MAX } from './vocabulary';

/** The title to store, or null when it is empty or too long once cleaned. */
export function sanitiseMilestoneTitle(raw: string): string | null {
    const title = plainLine(raw);
    // Invisible characters alone are no title (a default-ignorable code point, or a blank Braille cell).
    const visible = title.replace(/[\p{Default_Ignorable_Code_Point}\u2800\s]/gu, '');
    if (visible.length === 0 || [...title].length > MILESTONE_TITLE_MAX) return null;
    return title;
}

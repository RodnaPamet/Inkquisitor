/**
 * Whether the patterns page is offered in this deployment: the PATTERNS switch, read alone. Its own module so a page
 * that only links to the patterns page (Settings) does not import the page's usecase, which reaches the evaluation
 * records' mode and with it the model stub's module (`tests/guards/tool-text-stays-off-the-model-path.test.ts`).
 */
import { env } from '@/env';
import { patternsSwitchOn } from '@/lib/patterns/switch';

/** Is the patterns page offered in this deployment (the PATTERNS switch; the page and the navigation ask). */
export function patternsPageOffered(): boolean {
    return patternsSwitchOn(env.PATTERNS);
}

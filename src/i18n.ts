import { cookies } from 'next/headers';
import { getRequestConfig } from 'next-intl/server';

import { LOCALE_COOKIE, resolveLocale } from '@/lib/locale-constants';

/**
 * next-intl request config (no i18n routing — locale lives in a cookie, not the
 * URL). Runs once per request on the server; `getLocale()` / `getMessages()` in
 * the root layout delegate here, so resolving the locale from the
 * `inkquisitor_locale` cookie is enough to render the whole app — and every string
 * already wired to the catalog — in the chosen language on the first SSR byte.
 *
 * Unknown / absent cookie → `DEFAULT_LOCALE` ('en') via `resolveLocale`, so a
 * tampered cookie can never point the dynamic `import()` at a missing file.
 */
/**
 * The catalogue is three files: `messages/<locale>.json`; under its key `game`, `messages/game/<locale>.json` (12.1), the
 * wording of a game project; and under its key `patterns`, `messages/patterns/<locale>.json` (8.2, D51), the story
 * patterns' wording. Each is kept apart so that counsel reviews it on its own (`GAME_REVIEWED_PATHS`,
 * `PATTERN_REVIEWED_PATHS`). The Jest mock
 * (`__mocks__/next-intl.js`) and the namespace guard (`tests/helpers/client-namespaces.ts`) merge the same two.
 */
async function catalogueFor(locale: string) {
    const [core, game, patterns] = await Promise.all([import(`../messages/${locale}.json`), import(`../messages/game/${locale}.json`), import(`../messages/patterns/${locale}.json`)]);
    return { ...core.default, game: game.default, patterns: patterns.default };
}

export default getRequestConfig(async () => {
    const cookieStore = await cookies();
    const locale = resolveLocale(cookieStore.get(LOCALE_COOKIE)?.value);

    return {
        locale,
        messages: await catalogueFor(locale),
    };
});

/**
 * Global manual mock for `next-intl` (client entrypoint).
 *
 * `next-intl` ships ESM-only; Jest's node_modules transform does not parse it,
 * so ANY test that renders a component importing `next-intl` fails to run with
 * `SyntaxError: Unexpected token 'export'`. This CJS mock replaces the module
 * across every Jest project, so components that call `useTranslations()` render
 * cleanly in jsdom.
 *
 * Keys resolve against the REAL English catalog (`messages/en.json`, and
 * `messages/game/en.json` under its key `game`, and `messages/patterns/en.json` under
 * `patterns`, as `src/i18n.ts` merges them) with
 * `{param}` interpolation, so assertions on visible English text keep holding
 * without per-test message wiring. A test that needs bespoke translation
 * behaviour can still declare its own `jest.mock('next-intl', …)` — a local
 * factory overrides this manual mock.
 *
 * Auto-applied because it sits in `<rootDir>/__mocks__/` adjacent to
 * `node_modules` (Jest auto-mocks node_modules packages from that folder with
 * no `jest.mock()` call required).
 */
const React = require('react');
const en = { ...require('../messages/en.json'), game: require('../messages/game/en.json'), patterns: require('../messages/patterns/en.json') };

function lookup(namespace, key) {
    const path = namespace ? `${namespace}.${key}` : key;
    return path
        .split('.')
        .reduce((o, k) => (o && typeof o === 'object' ? o[k] : undefined), en);
}

function interpolate(str, params) {
    if (typeof str !== 'string' || !params) return str;
    return str.replace(/\{(\w+)\}/g, (m, name) =>
        Object.prototype.hasOwnProperty.call(params, name) ? String(params[name]) : m,
    );
}

/** Strip HTML tags to a fixed point (safe against crafted nesting like `<<b>x>`). */
function stripTags(value) {
    let s = String(value);
    let prev;
    do {
        prev = s;
        s = s.replace(/<[^<>]*>/g, '');
    } while (s !== prev);
    return s;
}

function makeT(namespace) {
    const t = (key, params) => {
        const val = lookup(namespace, key);
        return interpolate(typeof val === 'string' ? val : key, params);
    };
    // `.rich` resolves the string and strips tag placeholders — structural
    // tests only need the text content, not the wrapped elements.
    t.rich = (key) => {
        const val = lookup(namespace, key);
        return stripTags(typeof val === 'string' ? val : key);
    };
    t.markup = (key, params) => interpolate(
        typeof lookup(namespace, key) === 'string' ? lookup(namespace, key) : key,
        params,
    );
    t.raw = (key) => lookup(namespace, key);
    t.has = (key) => lookup(namespace, key) !== undefined;
    return t;
}

const useTranslations = (namespace) => makeT(namespace);
const useLocale = () => 'en';
const useMessages = () => en;
const useNow = () => new Date(0);
const useTimeZone = () => 'UTC';
/**
 * The formatter as next-intl's, over `Intl` in English and UTC (the provider's time zone in a test), so a rendered test
 * reads what the page shows ("95,000", "4 Dec 2026"). A named format (a string) is not resolved: it formats plainly.
 */
const formatter = {
    dateTime: (d, opts) => new Intl.DateTimeFormat('en', { timeZone: 'UTC', ...(opts && typeof opts === 'object' ? opts : {}) }).format(d instanceof Date ? d : new Date(d)),
    number: (n, opts) => new Intl.NumberFormat('en', opts && typeof opts === 'object' ? opts : undefined).format(n),
    relativeTime: (d) => String(d),
    list: (l) => new Intl.ListFormat('en', { type: 'conjunction' }).format(Array.from(l)),
    dateTimeRange: (a, b, opts) => new Intl.DateTimeFormat('en', { timeZone: 'UTC', ...(opts && typeof opts === 'object' ? opts : {}) }).formatRange(new Date(a), new Date(b)),
};
const useFormatter = () => formatter;
const NextIntlClientProvider = ({ children }) =>
    React.createElement(React.Fragment, null, children);
const IntlProvider = NextIntlClientProvider;

module.exports = {
    useTranslations,
    useLocale,
    useMessages,
    useNow,
    useTimeZone,
    useFormatter,
    NextIntlClientProvider,
    IntlProvider,
};

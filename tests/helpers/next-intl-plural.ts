/**
 * A `next-intl` mock that selects ICU plurals, for a rendered suite whose wording carries a count.
 *
 * The global mock (`__mocks__/next-intl.js`) interpolates `{param}` but leaves `{count, plural, one {…} other {…}}`
 * unformatted, so a count's wiring (the right parameter, the right number) cannot be asserted through it. This wraps it:
 * every string the global mock returns has its plural arguments selected by `Intl.PluralRules('en')` (`=N` cases,
 * then the category, then `other`), `#` replaced by the number, then the remaining `{param}`s interpolated again (a
 * branch may hold one). Everything else is the global mock's. Use it from a suite as
 *
 *     jest.mock('next-intl', () => jest.requireActual<typeof import('../helpers/next-intl-plural')>('../helpers/next-intl-plural').pluralNextIntl());
 */

type Params = Record<string, unknown> | undefined;

/** The index of the brace closing the one opened at `open`, or -1. */
function closing(text: string, open: number): number {
    let depth = 0;
    for (let i = open; i < text.length; i++) {
        if (text[i] === '{') depth++;
        else if (text[i] === '}' && --depth === 0) return i;
    }
    return -1;
}

const rules = new Intl.PluralRules('en');

/** `one {# passage} other {# passages}` as cases. */
function casesOf(body: string): Map<string, string> {
    const out = new Map<string, string>();
    let i = 0;
    while (i < body.length) {
        const open = body.indexOf('{', i);
        if (open < 0) break;
        const key = body.slice(i, open).trim();
        const end = closing(body, open);
        if (end < 0) break;
        out.set(key, body.slice(open + 1, end));
        i = end + 1;
    }
    return out;
}

export function selectPlurals(text: string, params: Params): string {
    if (!params) return text;
    let out = '';
    let i = 0;
    const pattern = /\{(\w+),\s*plural,/g;
    let match: RegExpExecArray | null;
    while ((match = pattern.exec(text))) {
        const start = match.index;
        const end = closing(text, start);
        if (end < 0) break;
        const value = Number(params[match[1]]);
        if (!Object.prototype.hasOwnProperty.call(params, match[1]) || Number.isNaN(value)) continue;
        const cases = casesOf(text.slice(start + match[0].length, end));
        const chosen = cases.get(`=${value}`) ?? cases.get(rules.select(value)) ?? cases.get('other') ?? '';
        out += text.slice(i, start) + selectPlurals(chosen, params).replace(/#/g, String(value));
        i = end + 1;
        pattern.lastIndex = i;
    }
    out += text.slice(i);
    return out.replace(/\{(\w+)\}/g, (m, name: string) => (Object.prototype.hasOwnProperty.call(params, name) ? String(params[name]) : m));
}

export function pluralNextIntl() {
    const base = jest.requireActual('../../__mocks__/next-intl.js');
    const useTranslations = (namespace?: string) => {
        const t0 = base.useTranslations(namespace);
        const t = (key: string, params?: Record<string, unknown>) => {
            const raw = t0.raw(key);
            return typeof raw === 'string' ? selectPlurals(raw, params) : t0(key, params);
        };
        return Object.assign(t, { rich: t0.rich, markup: t0.markup, raw: t0.raw, has: t0.has });
    };
    return { ...base, useTranslations };
}

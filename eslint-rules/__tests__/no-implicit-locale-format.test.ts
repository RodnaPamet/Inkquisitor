/**
 * `local/no-implicit-locale-format` (6.H-a, issue #84) — RuleTester. The `valid` half is every way to name a locale
 * (next-intl's formatter, a literal, a variable); the `invalid` half each shape the rule's header claims to cover.
 */
import { RuleTester } from 'eslint';

// CommonJS on purpose — see eslint-rules/index.js.
const rule = require('../rules/no-implicit-locale-format');

const ruleTester = new RuleTester({ languageOptions: { ecmaVersion: 2022, sourceType: 'module' } });

describe('local/no-implicit-locale-format', () => {
    ruleTester.run('no-implicit-locale-format', rule, {
        valid: [
            { name: "next-intl's formatter", code: 'const format = useFormatter(); format.number(words); format.dateTime(new Date(at), { dateStyle: "medium" });' },
            { name: 'a named locale', code: 'words.toLocaleString("en-US"); new Date(x).toLocaleDateString("en-GB", { day: "numeric" });' },
            { name: 'a locale held in a variable was chosen', code: 'n.toLocaleString(locale); new Intl.NumberFormat(locale).format(n);' },
            { name: 'Intl with a locale', code: 'new Intl.DateTimeFormat("en-US", { timeZone: "UTC" }); Intl.NumberFormat("en").format(1);' },
            { name: 'an Intl member that takes no locale', code: 'Intl.supportedValuesOf("currency"); Intl.getCanonicalLocales("en");' },
            { name: 'Segmenter cuts text, it formats nothing', code: 'new Intl.Segmenter(undefined, { granularity: "grapheme" });' },
            { name: 'a method that merely shares a prefix', code: 'x.toLocaleUpperCase(); x.toLocaleLowerCase();' },
        ],
        invalid: [
            { name: 'a number with no locale', code: 'const s = words.toLocaleString();', errors: [{ messageId: 'method' }] },
            { name: 'a date with no locale', code: 'new Date(at).toLocaleDateString();', errors: [{ messageId: 'method' }] },
            { name: 'a time with no locale', code: 'd.toLocaleTimeString();', errors: [{ messageId: 'method' }] },
            { name: 'undefined is no locale', code: 'd.toLocaleString(undefined, { dateStyle: "short" });', errors: [{ messageId: 'method' }] },
            { name: 'new Intl formatter with no locale', code: 'new Intl.NumberFormat().format(n);', errors: [{ messageId: 'intl' }] },
            { name: 'Intl formatter called without new', code: 'Intl.DateTimeFormat(undefined, { timeZone: "UTC" });', errors: [{ messageId: 'intl' }] },
            { name: 'every formatter that takes a locale first', code: 'new Intl.RelativeTimeFormat(); new Intl.ListFormat(); new Intl.PluralRules(); new Intl.Collator(); new Intl.DisplayNames(undefined, { type: "region" });', errors: 5 },
        ],
    });
});

'use strict';

/**
 * A number or a date is formatted in the APP's locale, never the runtime's (6.H-a, issue #84).
 *
 * THE BUG THIS PREVENTS. `count.toLocaleString()` with no locale formats in whatever locale the process happens to run
 * in: the server renders en-US, a browser set to German hydrates "95.000" over "95,000" (a hydration mismatch, and a
 * figure that changes format after load). A page formats through next-intl's formatter (`useFormatter()` in a client
 * component, `getFormatter()` on the server), which reads the app's locale; code outside React names its locale
 * (`toLocaleString('en-US')`, a DOCX's fixed wording).
 *
 * WHAT IT FLAGS. A call of `toLocaleString`, `toLocaleDateString` or `toLocaleTimeString` whose first argument is
 * missing or `undefined`; and `new Intl.<Formatter>()` / `Intl.<Formatter>()` the same, for the formatters that take a
 * locale first (DateTimeFormat, NumberFormat, RelativeTimeFormat, ListFormat, PluralRules, Collator,
 * DisplayNames; not Segmenter, which cuts text rather than formatting it). A locale held in a variable is accepted: it was chosen.
 */

const METHODS = new Set(['toLocaleString', 'toLocaleDateString', 'toLocaleTimeString']);
const INTL = new Set(['DateTimeFormat', 'NumberFormat', 'RelativeTimeFormat', 'ListFormat', 'PluralRules', 'Collator', 'DisplayNames']);

/** No locale named: the argument is absent, or the literal `undefined`. */
function noLocale(args) {
    const first = args[0];
    if (!first) return true;
    return first.type === 'Identifier' && first.name === 'undefined';
}

function intlName(callee) {
    if (callee && callee.type === 'MemberExpression' && !callee.computed && callee.object.type === 'Identifier' && callee.object.name === 'Intl' && callee.property.type === 'Identifier' && INTL.has(callee.property.name)) return callee.property.name;
    return null;
}

module.exports = {
    meta: {
        type: 'problem',
        docs: { description: "Format numbers and dates in the app's locale (next-intl's formatter), never the runtime's" },
        schema: [],
        messages: {
            method: "`{{name}}()` with no locale formats in the runtime's locale (a hydration mismatch in a page). Use next-intl's `useFormatter()` / `getFormatter()`, or name the locale.",
            intl: "`Intl.{{name}}` with no locale formats in the runtime's locale. Use next-intl's formatter, or name the locale.",
        },
    },

    create(context) {
        return {
            CallExpression(node) {
                const callee = node.callee;
                if (callee.type === 'MemberExpression' && !callee.computed && callee.property.type === 'Identifier' && METHODS.has(callee.property.name) && noLocale(node.arguments)) {
                    context.report({ node, messageId: 'method', data: { name: callee.property.name } });
                    return;
                }
                const name = intlName(callee);
                if (name && noLocale(node.arguments)) context.report({ node, messageId: 'intl', data: { name } });
            },
            NewExpression(node) {
                const name = intlName(node.callee);
                if (name && noLocale(node.arguments)) context.report({ node, messageId: 'intl', data: { name } });
            },
        };
    },
};

'use strict';

/**
 * `local/anthropic-client-single-seam`
 *
 * Roadmap rule 3, as decision D76 amended it (subphase 10.4): ONE FILE PER
 * PROVIDER loads that provider's SDK. They live in `src/lib/ai/providers/`,
 * and the table of which file may load which packages is
 * `src/lib/ai/providers/seams.json` (`PROVIDER_SEAMS`), read here as the
 * registry reads it. The hosted provider's file builds every client the
 * product uses (`clientForRun`, Phase 2.1), which refuses without a key, pins
 * what the SDK would otherwise read from the environment, and sends Messages
 * calls only — under the zero-retention terms of decision D5. A client
 * constructed anywhere else skips all of that, and nothing about the
 * construction would look wrong in review. The rule was turned on in Phase
 * 0.4, before the seam existed, so the first model call could not be written
 * anywhere else.
 *
 * Lifted from inflect-compliance's `eslint-rules/rules/anthropic-client-single-seam.js`
 * (the seam moved from `src/lib/agentic/tool-runner/client.ts`; the one
 * package scope became each provider's packages in 10.4).
 *
 * ── What it demands, exactly ─────────────────────────────────────────
 *
 * Outside a provider's own file, no module LOADS a package that provider's
 * seam names (for the hosted provider, every package under `@anthropic-ai/`):
 *
 *   • `import X from '@anthropic-ai/…'`, a named or namespace import, and a
 *     bare side-effect import;
 *   • `import X = require('@anthropic-ai/…')`;
 *   • `export … from '@anthropic-ai/…'` and `export * from …`, so no module
 *     can hand the class on;
 *   • `import('@anthropic-ai/…')` and `require('@anthropic-ai/…')`, also as
 *     `module.require(…)` and `createRequire(…)('…')`.
 *
 * With the class importable in one file only, a second construction site
 * cannot be written: there is no `Anthropic` to `new`. That is why the rule
 * polices the LOAD rather than the `new` expression, which an alias, a
 * re-export or a factory would hide.
 *
 * `import type` and `export type` are allowed: they are erased, load nothing,
 * and let an engine describe its tools and messages in the SDK's own types.
 * An import whose specifiers are all inline `type` is NOT accepted. Under
 * `isolatedModules` TypeScript may keep it as `import {} from '…'`, which
 * loads the package; write `import type` instead.
 *
 * ── What it cannot see ───────────────────────────────────────────────
 *
 * A dynamic `import()` or `require()` whose argument is not a string literal
 * (or a template with no expressions) is not resolved. It is not reported
 * either: the repo has no such call, and reporting every computed import in
 * `src/` to catch a hypothetical one would make the rule noise. The SDK keeps
 * no process-wide default client or provider registry, so there is no global
 * setter to police.
 *
 * ── Why a rule and not a selector ────────────────────────────────────
 *
 * A block in `eslint.config.mjs` that sets `no-restricted-syntax` REPLACES
 * the list for its files, so a selector there would silently stop applying
 * to them. A rule is turned on once and stays on.
 */

const path = require('node:path');

/** The repository's root, which the seam table's paths are relative to. */
const REPO_ROOT = path.resolve(__dirname, '..', '..');

/** THE seam table (`PROVIDER_SEAMS`): each provider's file and the package scopes it alone may load. */
const SEAMS = Object.values(require('../../src/lib/ai/providers/seams.json'));

/** The literal module name a node names, or null when it is computed. */
function literalSource(node) {
    if (!node) return null;
    if (node.type === 'Literal' && typeof node.value === 'string') return node.value;
    if (node.type === 'TemplateLiteral' && node.expressions.length === 0) {
        return node.quasis.map((q) => q.value.cooked).join('');
    }
    return null;
}

/** Node's module objects, whose `require` is the loader (`module.require(…)`). */
const LOADER_OWNERS = new Set(['module', 'global', 'globalThis']);

/**
 * Whether a call's callee is a CommonJS loader: `require`, `module.require`
 * (or `global.` / `globalThis.require`), or the function `createRequire(…)`
 * returns, called at once (`createRequire(import.meta.url)('…')`). Any other
 * method named `require` is not the loader (a registry's, say).
 */
function isLoader(callee) {
    if (callee.type === 'Identifier') return callee.name === 'require';
    if (callee.type === 'MemberExpression' && !callee.computed && callee.property.type === 'Identifier') {
        return callee.property.name === 'require' && callee.object.type === 'Identifier' && LOADER_OWNERS.has(callee.object.name);
    }
    if (callee.type === 'CallExpression') {
        const inner = callee.callee;
        if (inner.type === 'Identifier') return inner.name === 'createRequire';
        return inner.type === 'MemberExpression' && !inner.computed && inner.property.type === 'Identifier' && inner.property.name === 'createRequire';
    }
    return false;
}

/** The seam whose packages `source` is one of, or null. */
function seamOf(source) {
    if (typeof source !== 'string') return null;
    return SEAMS.find((seam) => seam.packages.some((scope) => source.startsWith(scope))) || null;
}

/** The file being linted, relative to the repository's root, with `/` separators. */
function relativeFile(context) {
    const file = context.filename || (context.getFilename && context.getFilename()) || '';
    return path.relative(REPO_ROOT, path.resolve(file)).split(path.sep).join('/');
}

module.exports = {
    meta: {
        type: 'problem',
        docs: {
            description:
                "Only a provider's own file under src/lib/ai/providers/ may load that provider's SDK; elsewhere, use providerForRun and `import type`.",
        },
        schema: [],
        messages: {
            valueImport:
                "Only {{seam}} loads '{{source}}'. Get a provider from providerForRun(); for the SDK's types, write `import type`.",
            inlineTypeOnly:
                "An import of '{{source}}' whose specifiers are all inline `type` may still load the package under isolatedModules. Write `import type { … } from '{{source}}'`.",
            reExport:
                "Do not re-export from '{{source}}': only {{seam}} may hand on that SDK. `export type` is allowed.",
            dynamicLoad:
                "Only {{seam}} loads '{{source}}'. Get a provider from providerForRun() instead of loading the SDK at run time.",
        },
    },

    create(context) {
        const self = relativeFile(context);
        /** The seam that refuses `source` here: one that names it and is not this file. */
        function refusingSeam(source) {
            const seam = seamOf(source);
            return seam && seam.file !== self ? seam : null;
        }
        function report(node, messageId, source) {
            const seam = seamOf(source);
            context.report({ node, messageId, data: { source, seam: seam ? seam.file : 'its provider file' } });
        }

        return {
            ImportDeclaration(node) {
                const source = literalSource(node.source);
                if (!refusingSeam(source)) return;
                if (node.importKind === 'type') return;
                const specifiers = node.specifiers || [];
                if (
                    specifiers.length > 0 &&
                    specifiers.every((s) => s.type === 'ImportSpecifier' && s.importKind === 'type')
                ) {
                    report(node, 'inlineTypeOnly', source);
                    return;
                }
                report(node, 'valueImport', source);
            },

            TSImportEqualsDeclaration(node) {
                if (node.importKind === 'type') return;
                const ref = node.moduleReference;
                if (!ref || ref.type !== 'TSExternalModuleReference') return;
                const source = literalSource(ref.expression);
                if (refusingSeam(source)) report(node, 'valueImport', source);
            },

            ExportNamedDeclaration(node) {
                const source = literalSource(node.source);
                if (!refusingSeam(source)) return;
                if (node.exportKind === 'type') return;
                const specifiers = node.specifiers || [];
                if (specifiers.length > 0 && specifiers.every((s) => s.exportKind === 'type')) return;
                report(node, 'reExport', source);
            },

            ExportAllDeclaration(node) {
                const source = literalSource(node.source);
                if (!refusingSeam(source)) return;
                if (node.exportKind === 'type') return;
                report(node, 'reExport', source);
            },

            ImportExpression(node) {
                const source = literalSource(node.source);
                if (refusingSeam(source)) report(node, 'dynamicLoad', source);
            },

            CallExpression(node) {
                if (!isLoader(node.callee)) return;
                const source = literalSource(node.arguments[0]);
                if (refusingSeam(source)) report(node, 'dynamicLoad', source);
            },
        };
    },
};

/**
 * Jest configuration — four projects.
 *
 *   `unit`        tests/unit, tests/guards and eslint-rules/__tests__. Node
 *                 environment, no database, no network.
 *   `rendered`    tests/rendered and co-located `__tests__` under
 *                 packages/ui/src. jsdom: real React renders of the UI
 *                 platform with Testing Library, jest-dom and jest-axe.
 *   `integration` tests/integration. Node environment against a real
 *                 PostgreSQL named by DATABASE_URL, run in band. Its
 *                 environment fails a file that leaves an open handle
 *                 (tests/helpers/open-handle-environment.ts).
 *   `local`       tests/local (10.3). The local edition's own tests: they
 *                 start the PRODUCTION build (`npm run build` first) as the
 *                 desktop app runs it, with a real PostgreSQL and Redis, and
 *                 fail without them. Run by the `Local` workflow.
 *
 * `npm test` runs `unit` and `rendered`; `npm run test:integration` runs
 * `integration`; `npm run test:local` runs `local`.
 *
 * `@/env` and `@/env-client` map to tests/mocks/env.ts in every project:
 * `@t3-oss/env-nextjs` ships ESM only, so a suite reaching either real module
 * would fail to load under Jest's CommonJS runtime (the same mapping
 * inflect-compliance uses). The mock answers from process.env.
 *
 * `@inkquisitor/ui/*` maps straight to packages/ui/src: jest-resolve does not
 * honour the package's `exports` ARRAY fallback, so `.tsx` subpaths would not
 * resolve through the workspace symlink (measured in inflect-compliance at
 * #3046 step 2b). The `rendered` project is adapted from inflect's `jsdom`
 * project (see docs/carve-manifest.md).
 */
/**
 * ESM-only packages the unit and integration projects load, transformed for
 * Jest's CommonJS runtime. The `sanitize-html` cluster (Phase 1.1, the
 * write-path sanitiser `src/lib/security/sanitize.ts`): htmlparser2 12,
 * domhandler, domutils, dom-serializer, domelementtype and entities are
 * `"type": "module"` with import-first entries. `sanitize-html` itself is
 * CommonJS and listed only so a copy nested under it is not ignored by the
 * outer path segment matching (`transformIgnorePatterns` is an unanchored
 * regex; inflect-compliance's jest.config.js tells the story). `@tldraw/assets`
 * (Phase 3.1) ships its asset-URL modules as plain ESM. The unified / retext
 * cluster (Phase 5.2, the prose checks' ported rules,
 * `src/lib/prose-checks/rules/ported.ts`) is ESM throughout.
 */
const NODE_ESM_ALLOW_LIST = [
    'sanitize-html',
    'htmlparser2',
    'domhandler',
    'domutils',
    'dom-serializer',
    'domelementtype',
    'entities',
    // The EPUB writer's selector cluster: epub-gen-memory declares css-select 4 and domutils 2, which have no patched release
    // (GHSA-42h4-gpjh-8xhf and five more; css-what's GHSA-4x64-245j-54h4), so package.json overrides them to ESM-only majors.
    'css-select',
    'css-what',
    'nth-check',
    'boolbase',
    '@tldraw/assets',
    'retext[^/]*',
    'unified',
    'bail',
    'devlop',
    'is-plain-obj',
    'trough',
    'vfile[^/]*',
    'unist-util-[^/]+',
    'nlcst-[^/]+',
    'parse-english',
    'parse-latin',
    'array-iterate',
    'quotation',
    'cuss',
    // glTF-Transform's own two (14.1, the checks of an asset): its entry for `require` requires them, and they are ESM alone.
    'property-graph',
    'ktx-parse',
    // What makes a model's preview smaller (14.5): ESM alone.
    'meshoptimizer',
].join('|');

const shared = {
    preset: 'ts-jest',
    testEnvironment: 'node',
    setupFiles: ['<rootDir>/jest.setup.js'],
    moduleNameMapper: {
        '\\.css$': '<rootDir>/tests/mocks/style.ts',
        '^@/env$': '<rootDir>/tests/mocks/env.ts',
        '^@/env-client$': '<rootDir>/tests/mocks/env.ts',
        '^@inkquisitor/ui/(.*)$': '<rootDir>/packages/ui/src/$1',
        '^@/(.*)$': '<rootDir>/src/$1',
    },
    transform: {
        '^.+\\.(ts|tsx)$': ['ts-jest', { tsconfig: { jsx: 'react-jsx' } }],
        // The ESM-only packages below, transpiled to CommonJS for Jest's runtime.
        '^.+\\.m?js$': ['ts-jest', { tsconfig: { allowJs: true } }],
    },
    transformIgnorePatterns: [`node_modules/(?!(${NODE_ESM_ALLOW_LIST})/)`],
    // `.claude/` is ANCHORED to the root (#103): `.claude/worktrees/<id>/` holds
    // full checkouts, and inside one every path holds `/.claude/`, so an
    // unanchored pattern made `npm test` there find nothing and pass.
    testPathIgnorePatterns: ['/node_modules/', '/.next/', '<rootDir>/.claude/'],
    // …and without this the haste map finds a second copy of every manual mock.
    modulePathIgnorePatterns: ['<rootDir>/.claude/'],
};

/**
 * ESM-only packages in the UI platform's graph, transformed for the jsdom
 * project's CommonJS runtime. TanStack Table v9 is ESM-only (no `require`
 * condition); the TipTap / ProseMirror cluster ships ESM entries; the chart
 * platform's visx packages re-export d3 modules that ship as ESM.
 */
const RENDERED_ESM_ALLOW_LIST = [
    '@tanstack/(?:react-table|table-core)',
    '@visx/[^/]+',
    'd3-[^/]+',
    'internmap',
    '@tiptap/[^/]+',
    'prosemirror-[^/]+',
    'linkify-it',
    'linkifyjs',
    'markdown-it',
    'orderedmap',
    'rope-sequence',
    'w3c-keyname',
    '@tldraw/assets',
].join('|');

/** @type {import('jest').Config} */
module.exports = {
    projects: [
        {
            ...shared,
            displayName: 'unit',
            testMatch: [
                '<rootDir>/tests/unit/**/*.test.ts?(x)',
                '<rootDir>/tests/guards/**/*.test.ts?(x)',
                // RuleTester suites for the local ESLint plugin (Phase 0.4).
                '<rootDir>/eslint-rules/__tests__/**/*.test.ts',
            ],
        },
        {
            ...shared,
            displayName: 'rendered',
            testEnvironment: 'jsdom',
            setupFilesAfterEnv: ['<rootDir>/tests/rendered/setup.ts'],
            moduleNameMapper: {
                // Vaul's drawer crashes under React 19 in jsdom (pointer
                // math on an undefined transform). The stub renders its
                // slots through Radix Dialog so Modal's drawer branch mounts.
                '^vaul$': '<rootDir>/tests/rendered/vaul-mock.tsx',
                '\\.(css|less|scss|sass)$': '<rootDir>/tests/rendered/style-mock.ts',
                ...shared.moduleNameMapper,
            },
            testMatch: [
                '<rootDir>/tests/rendered/**/*.test.ts?(x)',
                // Co-located package tests (e.g. packages/ui hooks). Anchored
                // here explicitly: inflect found such a test matched by NO
                // project once it moved into the package, and silently
                // stopped running.
                '<rootDir>/packages/*/src/**/__tests__/**/*.test.ts?(x)',
                // …and next to the app's own primitives (src/components/ui/hooks).
                '<rootDir>/src/**/__tests__/**/*.test.ts?(x)',
            ],
            transform: {
                '^.+\\.(ts|tsx)$': ['ts-jest', { tsconfig: '<rootDir>/tests/rendered/tsconfig.json' }],
                '^.+\\.m?js$': ['ts-jest', { tsconfig: '<rootDir>/tests/rendered/tsconfig.json' }],
            },
            transformIgnorePatterns: [`node_modules/(?!(${RENDERED_ESM_ALLOW_LIST})/)`],
        },
        {
            ...shared,
            displayName: 'integration',
            // Node's environment plus an open-handle check: a file that leaves
            // a socket, pool, server or timer holding the process fails, named
            // (tests/helpers/open-handle-environment.ts).
            testEnvironment: '<rootDir>/tests/helpers/open-handle-environment.ts',
            // A 120 s default timeout in place of Jest's 5 s: these tests hit a real
            // database, so their duration is the machine's, not a verdict
            // (tests/helpers/integration-test-timeout.ts says why it is a setup file).
            setupFilesAfterEnv: ['<rootDir>/tests/helpers/integration-test-timeout.ts'],
            testMatch: ['<rootDir>/tests/integration/**/*.test.ts?(x)'],
        },
        {
            ...shared,
            displayName: 'local',
            testEnvironment: '<rootDir>/tests/helpers/open-handle-environment.ts',
            testMatch: ['<rootDir>/tests/local/**/*.test.ts?(x)'],
        },
        {
            // The adapter on a real Blender (14.2, `npm run test:blender`): it needs INK_BLENDER, and fails without it.
            ...shared,
            displayName: 'blender',
            testMatch: ['<rootDir>/tests/blender/**/*.test.ts?(x)'],
        },
    ],
};

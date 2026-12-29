'use strict';
/**
 * Does this checkout hold the bytes git stored? (Phase 10.1.) Prisma records a migration by the SHA-256 of its file, so
 * a checkout that rewrote its line endings (Git on Windows does, with `core.autocrlf=true` and no .gitattributes) would
 * refuse to migrate. This compares each named file on disk with git's own blob of it:
 *
 *   node scripts/compare-checkout.js [path ...]     # prisma/migrations and LICENSE when none is named
 *
 * It exits 1 naming each file that differs, or when git lists no file there (zero is never complete). CommonJS with
 * node: built-ins and git only, as scripts/check-lock.js is: `.github/workflows/windows-checkout.yml` runs it before
 * anything is installed, and tests/unit/line-endings.test.ts runs it over a checkout made under Windows' settings.
 */
const { execFileSync } = require('node:child_process');
const { createHash } = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');

const DEFAULT_PATHS = ['prisma/migrations', 'LICENSE'];
const sha256 = (bytes) => createHash('sha256').update(bytes).digest('hex');
const git = (cwd, args) => execFileSync('git', args, { cwd, maxBuffer: 256 * 1024 * 1024 });

/** The tracked files under `paths` in the checkout at `root`, and those whose bytes on disk are not git's blob. */
function compareCheckout(root, paths = DEFAULT_PATHS) {
    const files = git(root, ['ls-files', '-z', '--', ...paths]).toString('utf8').split('\0').filter((f) => f !== '');
    const differ = files.filter((f) => {
        const file = path.join(root, f);
        return !fs.existsSync(file) || sha256(fs.readFileSync(file)) !== sha256(git(root, ['cat-file', 'blob', `:${f}`]));
    });
    return { files, differ };
}

function main(paths) {
    const { files, differ } = compareCheckout(process.cwd(), paths.length > 0 ? paths : DEFAULT_PATHS);
    if (files.length === 0) {
        process.stderr.write('compare-checkout: git lists no file there, so nothing was compared.\n');
        return 1;
    }
    for (const f of differ) process.stderr.write(`  ${f}: not the bytes git stored\n`);
    (differ.length > 0 ? process.stderr : process.stdout).write(`compare-checkout: ${files.length - differ.length} of ${files.length} files hold the bytes git stored.\n`);
    return differ.length > 0 ? 1 : 0;
}

module.exports = { compareCheckout, DEFAULT_PATHS };

if (require.main === module) process.exit(main(process.argv.slice(2)));

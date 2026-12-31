#!/usr/bin/env node
/**
 * THE GPL FOLDER HOLDS ITS OWN CODE, AND SHIPS WITH ITS LICENCE AND ITS SOURCE (Phase 14.H, item 12; D80).
 *
 *     node scripts/check-gpl-folder.js [--package <folder of the unpacked application>]
 *
 * `bridges/blender/` is GPL-3.0-or-later and the product is BUSL-1.1: nothing of one may be carried into the other. The
 * guard `tests/guards/bridge-folders.test.ts` holds the imports both ways; this holds the TEXT. It refuses, and exits 1:
 *   - a file under the folder git tracks that is no source a person reads (a compiled `.pyc`, a library, an archive), or a
 *     Python file whose first line is not its SPDX GPL line;
 *   - a file of the folder whose bytes are those of a file of the product (`src/`, `scripts/`, `packages/`, `desktop/`);
 *   - three significant lines in a row that a product file holds in the same order, once spaces and the comment marks of
 *     either language are set aside: a passage carried over, whatever its language;
 *   - with `--package`, a package that does not carry the folder's LICENSE and every file of `runner/` byte for byte, as
 *     the source the licence asks to travel with it, or that carries a compiled file of it with no source beside it.
 * With no `--package` it says that the package was not checked, since the desktop application has none yet (11.x).
 * Node built-ins and git only. The answer names files and line numbers, never their text.
 */
'use strict';
const { execFileSync } = require('node:child_process');
const { createHash } = require('node:crypto');
const { readFileSync, readdirSync } = require('node:fs');
const path = require('node:path');

const FOLDER = 'bridges/blender';
const PRODUCT = ['src/', 'scripts/', 'packages/', 'desktop/'];
const READABLE = /\.(?:py|json|md|toml|in|lock|sh|txt)$|(?:^|\/)LICENSE$/;
const PRODUCT_CODE = /\.(?:[cm]?[jt]sx?)$/;
const SPDX = '# SPDX-License-Identifier: GPL-3.0-or-later';
/** A line shorter than this, set aside its marks, is too common to say anything (a bracket, `return`, `else:`). */
const LINE_MIN = 24;
const RUN = 3;

/** A line as both languages may write it: no comment mark, no spaces at its ends, runs of spaces as one. */
function significant(line) {
    const bare = line.trim().replace(/^(?:\/\/+|#+|\*+|\/\*+|"""|''')\s*/, '').replace(/\s*(?:\*\/|"""|''')$/, '').replace(/\s+/g, ' ').trim();
    return bare.length >= LINE_MIN && /[A-Za-z]{3}/.test(bare) ? bare : null;
}
/** Every run of `RUN` significant lines in a row, by its text, with the line it starts at. */
function runsOf(text) {
    const lines = text.split(/\r?\n/).map((l, i) => [significant(l), i + 1]).filter(([s]) => s !== null);
    const out = [];
    for (let i = 0; i + RUN <= lines.length; i++) out.push([lines.slice(i, i + RUN).map(([s]) => s).join('\n'), lines[i][1]]);
    return out;
}
const sha256 = (bytes) => createHash('sha256').update(bytes).digest('hex');

/** What is wrong, as lines. `files` are paths from `root`; `read` answers a file's bytes. */
function problemsOf(files, read, packageRoot = null) {
    const out = [];
    const ours = files.filter((f) => f.startsWith(`${FOLDER}/`));
    const product = files.filter((f) => PRODUCT.some((p) => f.startsWith(p)));
    for (const f of ours) {
        if (!READABLE.test(f)) out.push(`${f}: no source a person reads (only text files are kept in the folder)`);
        else if (f.endsWith('.py') && !read(f).toString('utf8').startsWith(SPDX)) out.push(`${f}: its first line is not its SPDX GPL line`);
    }
    const productHashes = new Map(product.map((f) => [sha256(read(f)), f]));
    const productRuns = new Map();
    for (const f of product.filter((p) => PRODUCT_CODE.test(p))) for (const [run, line] of runsOf(read(f).toString('utf8'))) if (!productRuns.has(run)) productRuns.set(run, `${f}:${line}`);
    for (const f of ours) {
        const bytes = read(f);
        if (bytes.length > 0 && productHashes.has(sha256(bytes))) out.push(`${f}: the same bytes as ${productHashes.get(sha256(bytes))}`);
        if (!READABLE.test(f)) continue;
        for (const [run, line] of runsOf(bytes.toString('utf8'))) if (productRuns.has(run)) out.push(`${f}:${line}: three lines in a row that ${productRuns.get(run)} holds too`);
    }
    if (packageRoot) {
        const shipped = ours.filter((f) => f === `${FOLDER}/LICENSE` || f.startsWith(`${FOLDER}/runner/`));
        for (const f of shipped) {
            let there;
            try {
                there = readFileSync(path.join(packageRoot, f));
            } catch {
                out.push(`${f}: not in the package`);
                continue;
            }
            if (!there.equals(read(f))) out.push(`${f}: in the package, and other bytes than the source`);
        }
        const walk = (at) => readdirSync(path.join(packageRoot, at), { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? walk(`${at}/${e.name}`) : [`${at}/${e.name}`]));
        let packed = [];
        try {
            packed = walk(FOLDER);
        } catch {
            packed = [];
        }
        for (const f of packed.filter((p) => p.endsWith('.pyc') && !p.includes('/__pycache__/'))) out.push(`${f}: compiled, and the package carries no source in its place`);
    }
    return out;
}

module.exports = { significant, runsOf, problemsOf };

if (require.main === module) {
    const root = execFileSync('git', ['rev-parse', '--show-toplevel'], { encoding: 'utf8' }).trim();
    const files = execFileSync('git', ['ls-files', '-z'], { cwd: root, encoding: 'utf8' }).split('\0').filter(Boolean);
    const at = process.argv.indexOf('--package');
    const pkg = at > 0 ? path.resolve(process.argv[at + 1] ?? '') : null;
    const problems = problemsOf(files, (f) => readFileSync(path.join(root, f)), pkg);
    for (const p of problems) process.stderr.write(`check-gpl-folder: ${p}\n`);
    if (problems.length > 0) process.exit(1);
    process.stdout.write(`check-gpl-folder: ${FOLDER} holds its own code alone${pkg ? ', and the package carries it with its licence and its source' : '; no package was checked (the desktop application has none yet)'}\n`);
}

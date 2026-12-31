'use strict';
/**
 * Fetches the two pinned public-domain files the story pattern catalogue is read from (Phase 8.2; D53), for the Evals
 * workflow's catalogue reading (`catalogue_work`), and writes them to a directory, verified:
 *
 *     NODE_USE_ENV_PROXY=1 node scripts/patterns/fetch-sources.js <directory>
 *
 * Each file is fetched from its GITenberg mirror at its PINNED COMMIT (`SOURCES` in ./build-gold-excerpts.js, the one
 * pin), once, with no redirect followed, a deadline and a byte bound, and is written only when its SHA-256 is the pinned
 * one (`verifiedText`); nothing is written otherwise, and the script exits 1. `npm run patterns:dissect` then reads the
 * directory and checks both hashes again before it uses a byte.
 *
 * Plain Node, no dependency: `node:` built-ins and the global fetch. CommonJS, as its neighbours are, so the Jest suite
 * requires these same functions.
 */
const { mkdirSync, writeFileSync } = require('node:fs');
const { join, resolve } = require('node:path');
const { SOURCES, SOURCE_MAX_BYTES, verifiedText } = require('./build-gold-excerpts.js');

/** One fetch's deadline. */
const FETCH_TIMEOUT_MS = 60_000;

/** One source's bytes, fetched once: no redirect, bounded, with a deadline. */
async function fetchPinned(source, fetchImpl = fetch) {
    const response = await fetchImpl(source.url, { redirect: 'error', signal: AbortSignal.timeout(FETCH_TIMEOUT_MS) });
    if (!response.ok) throw new Error(`${source.file}: the mirror answered ${response.status}`);
    const declared = Number(response.headers.get('content-length') ?? '0');
    if (declared > SOURCE_MAX_BYTES) throw new Error(`${source.file}: ${declared} bytes declared, past ${SOURCE_MAX_BYTES}`);
    const chunks = [];
    let total = 0;
    for await (const chunk of response.body) {
        total += chunk.length;
        if (total > SOURCE_MAX_BYTES) throw new Error(`${source.file}: past ${SOURCE_MAX_BYTES} bytes`);
        chunks.push(chunk);
    }
    return Buffer.concat(chunks);
}

/** Both sources fetched and verified, then written to `dir` under their own names; nothing written unless both verify. */
async function fetchSourcesTo(dir, fetchImpl = fetch) {
    const verified = [];
    for (const source of Object.values(SOURCES)) {
        const bytes = await fetchPinned(source, fetchImpl);
        verifiedText(source, bytes); // throws unless the SHA-256 is the pinned one
        verified.push([source, bytes]);
    }
    mkdirSync(dir, { recursive: true });
    for (const [source, bytes] of verified) writeFileSync(join(dir, source.file), bytes);
    return verified.map(([source]) => source.file);
}

module.exports = { FETCH_TIMEOUT_MS, fetchPinned, fetchSourcesTo };

if (require.main === module) {
    const dir = process.argv[2];
    if (!dir || dir.startsWith('-')) {
        process.stderr.write('usage: node scripts/patterns/fetch-sources.js <directory>\n');
        process.exit(2);
    }
    fetchSourcesTo(resolve(dir))
        .then((files) => process.stdout.write(`fetched and verified ${files.join(', ')}\n`))
        .catch((err) => {
            process.stderr.write(`${err instanceof Error ? err.message : String(err)}\n`);
            process.exit(1);
        });
}

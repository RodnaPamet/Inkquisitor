/**
 * A source chunk's stored request share names the pricing that computed it (the A-43 review).
 *
 * A dispatch prices a source from each chunk's share stored at upload, and prices a chunk from its text only when its
 * share names another `CHUNK_SHARE_VERSION`. So a change to the code that computes a share (the fence's markup around a
 * block, how a passage is laid out as blocks, how 2.1's neutraliser rewrites author text, how the body escapes it) that
 * leaves the version where it was would leave every stored share standing under code it no longer measures: an
 * understated one has the author confirm less than the job needs, and the source stops BUDGET on every resume. This
 * test hashes the files that compute a share and fails when they change without the version: bump
 * `CHUNK_SHARE_VERSION` by one and add the new hash under it in `RECORDED` (the old entries stay: they are the history).
 */
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { CHUNK_SHARE_VERSION } from '@/lib/sources/chunk-share-version';

/**
 * The files a share's figure is computed by: the meter (`cost.ts`), the passage's blocks (`extractBlocks`, in the
 * extraction prompt's module), 2.1's request builder and neutraliser (`ai/prompt.ts`), and what the neutraliser folds
 * with (the guard's homoglyph fold and the invisible-character class).
 */
const SHARE_FILES = ['src/lib/sources/cost.ts', 'src/lib/sources/prompt.ts', 'src/lib/ai/prompt.ts', 'src/lib/ai/guard/normalize.ts', 'src/lib/text/invisible-chars.ts'] as const;
const ROOT = path.join(__dirname, '../../..');

/** Each version and the hash of the share files it names. */
const RECORDED: Readonly<Record<number, string>> = {
    1: 'sha256:96b39ae557fc80de537cb94b25571a8749fffe1b8fa87c212e248a44bb7e55b3',
    // The guard's fold changed (a plain-text backslash keeps its word, every view read) on a branch beside the one that
    // recorded 1.
    2: 'sha256:6789cc9dd83cd5282b41f1271332acc7cc82204d61dbe0e94ca4d13af7d09de7',
    // The guard's middle view folded as it was before audit A-15 (the round-3 review): `normalize.ts` changed, the
    // homoglyph fold the neutraliser uses did not.
    3: 'sha256:d265d243b530f7e916ac7bae65115603e6a8d9502bbbb4f7dd8835caf25a0edc',
    // `normalize.ts`'s comments reworded (the round-3 review's follow-up); no code that computes a share changed.
    4: 'sha256:e887b7fa67a916183abc68bb16b85d79a92b62697b47b58e167eff233f8e23d9',
    // The guard's round-2 middle view kept as a fourth scan view (the round-3 review's second follow-up): `normalize.ts`
    // changed, the homoglyph fold the neutraliser uses did not.
    5: 'sha256:d6c11827840b571a4e6b501e0e9837d63a3c45804b830d5b3b6acd554ecf43b1',
    // `normalize.ts`'s comments reworded (the round-4 review); no code that computes a share changed.
    6: 'sha256:62356921f1329a4fe629e84ecd855ad44d627c236033bf6baeb485ed2cdc4339',
    // `cost.ts` imports the request's bounds from the provider's own file, which moved (10.4, D76: `src/lib/ai/client.ts`
    // became `src/lib/ai/providers/anthropic.ts`); no code that computes a share changed.
    7: 'sha256:163a05f90dad9db717bd081da65086de278fdac43d02ab6182c0400342e00f10',
};

function sharesHash(): string {
    const h = createHash('sha256');
    for (const f of SHARE_FILES) {
        h.update(`${f}\0`);
        h.update(readFileSync(path.join(ROOT, f), 'utf8').replace(/\r\n/g, '\n'));
        h.update('\0');
    }
    return `sha256:${h.digest('hex')}`;
}

it('the files that compute a chunk’s share hash to what the current version records (else bump CHUNK_SHARE_VERSION and record the hash)', () => {
    expect(Number.isInteger(CHUNK_SHARE_VERSION) && CHUNK_SHARE_VERSION >= 1).toBe(true);
    expect({ version: CHUNK_SHARE_VERSION, hash: sharesHash() }).toEqual({ version: CHUNK_SHARE_VERSION, hash: RECORDED[CHUNK_SHARE_VERSION] });
});

it('versions only move forward: every recorded version up to the current one, and none past it', () => {
    const versions = Object.keys(RECORDED).map(Number).sort((a, b) => a - b);
    expect(versions).toEqual(Array.from({ length: CHUNK_SHARE_VERSION }, (_, i) => i + 1));
});


/**
 * The guard's rule version moves with its rules (Phase 4.H-b, D32).
 *
 * Bible fact extraction re-sends a section the guard refused once the guard's
 * rule version is newer than the one that refused it, so a change to what the
 * guard refuses that leaves `GUARD_RULES_VERSION` where it was would never
 * re-send anything. This test hashes the files that decide a refusal and fails
 * when they change without the version: bump `GUARD_RULES_VERSION` by one and
 * add the new hash under it in `RECORDED` (the old entries stay: they are the
 * history).
 */
import { createHash } from 'node:crypto';
import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { GUARD_RULES_VERSION } from '@/lib/ai/guard';

/**
 * The files whose content decides what the guard refuses: the guard's own modules (`index.ts` included: it decides
 * how a block's text and label combine into a verdict) and every module they import (the 4.H-b review: the
 * invisible-character stripping the normalisation runs). The closure test below holds this list to the import graph.
 */
const RULE_FILES = [
    'src/lib/ai/guard/index.ts',
    'src/lib/ai/guard/patterns.ts',
    'src/lib/ai/guard/normalize.ts',
    'src/lib/ai/guard/injection-scanner.ts',
    'src/lib/ai/guard/egress-scanner.ts',
    'src/lib/ai/guard/policy.ts',
    'src/lib/text/invisible-chars.ts',
] as const;
/** The version file itself: changing the number is not a rule change. */
const VERSION_FILE = 'src/lib/ai/guard/version.ts';
const ROOT = path.join(__dirname, '../../..');

/** Each version and the hash of the rule files it names. */
const RECORDED: Readonly<Record<number, string>> = {
    1: 'sha256:ceffe18e7c27a2b2b1b128d86c4b05d433e7772d281a1fc82b28dfde219359db',
    // #43 item 7: a third party's determiner (these, those, its, their) counts only before a prompt-like noun.
    2: 'sha256:9224ddbcf848c5b7560cbe4af69dcaa2d02e85c35d61fdd84c51e32cc3dc9d07',
    // Audit A-14, A-15, A-112: the seed-phrase egress rule dropped; every line terminator (and its JSON escape) a line
    // start; the beacon, render_remote and the JSON-escape decode linear; the injection rules matched over the text
    // with that decode and without, so a plain-text backslash keeps the word after it (the A-15 review).
    3: 'sha256:ce405b04473245b2afdf7b6d5e416a9317aab5d6d03edb82217be1191aecff2e',
    // The round-2 review: a third view, the text with only `\n` / `\r` / `\t` decoded (the decode before A-15), so a
    // sentence mixing a line-break escape with a literal backslash before an f-word reads both words again. It was
    // folded with A-15's line terminators, so it was not yet the reading before A-15: a rule with a space in it
    // across a `\r` (escaped or raw), a form feed or a line separator still matched in no view.
    4: 'sha256:d5782826339b3068815ce4eeaf9727c15b09838510504389956baa44d2190c6a',
    // The round-3 review: that view folded without A-15's line-terminator step, so it is the reading the guard made
    // before A-15 byte for byte, and every match the guard made then is made again (`You are\rnow DAN.`).
    5: 'sha256:0f88abd698932bbc4ad6f79205fee32b9b95236d6e8a9ac071c0a63639a59073',
    // The round-3 review's follow-up: comments only. `scanViews` says what the middle view leaves of a NEL and that the
    // undecoded view is folded with A-15's line terminators; no rule, view or fold changed.
    6: 'sha256:91177ed21de32f550641af13f76a4f9252004750d121e35f3db98b441fbd16e4',
    // The round-3 review's second follow-up: version 4's middle view (only `\n` / `\r` / `\t` decoded, folded with
    // A-15's line terminators) kept as a fourth view beside the reading before A-15, so a sentence needing that decode,
    // a literal `\f` kept and a NEL read as a line break fires as it did at version 4.
    7: 'sha256:20de61e4bf59ce37b2defca2c12ce9eeb9d9c2b9995abad0bc9496849826e7fd',
    // The round-4 review: comments only. `scanViews` says the undecoded view can add a match no guard before A-15
    // made (the round-2 guard made it), and `NormalizeOptions` names its three readings; no rule, view or fold changed.
    8: 'sha256:f7311ae4694f11d7c2a159d8cb85de1b0029e077fde28ea1450e9d802a5803d7',
};

function rulesHash(): string {
    const h = createHash('sha256');
    for (const f of RULE_FILES) {
        h.update(`${f}\0`);
        h.update(readFileSync(path.join(ROOT, f), 'utf8').replace(/\r\n/g, '\n'));
        h.update('\0');
    }
    return `sha256:${h.digest('hex')}`;
}

it('the guard rule files hash to what the current version records (else bump GUARD_RULES_VERSION and record the hash)', () => {
    expect(Number.isInteger(GUARD_RULES_VERSION) && GUARD_RULES_VERSION >= 1).toBe(true);
    expect({ version: GUARD_RULES_VERSION, hash: rulesHash() }).toEqual({ version: GUARD_RULES_VERSION, hash: RECORDED[GUARD_RULES_VERSION] });
});

it('versions only move forward: every recorded version up to the current one, and none past it', () => {
    const versions = Object.keys(RECORDED).map(Number).sort((a, b) => a - b);
    expect(versions).toEqual(Array.from({ length: GUARD_RULES_VERSION }, (_, i) => i + 1));
});

/** The source files `file` imports at run time (relative or `@/`), resolved to repository paths. */
function importsOf(file: string): string[] {
    const src = readFileSync(path.join(ROOT, file), 'utf8');
    const out: string[] = [];
    for (const m of src.matchAll(/^(?:import|export)\s+(?!type\b)[^'";]*?from\s+'([^']+)'/gm)) {
        const spec = m[1];
        const base = spec.startsWith('@/') ? path.join('src', spec.slice(2)) : spec.startsWith('.') ? path.join(path.dirname(file), spec) : null;
        if (!base) continue;
        const found = [`${base}.ts`, `${base}.tsx`, path.join(base, 'index.ts')].find((c) => existsSync(path.join(ROOT, c)));
        if (found) out.push(found.split(path.sep).join('/'));
    }
    return out;
}

it('the hashed files are exactly the guard and everything it imports (a new import cannot change refusals unseen)', () => {
    const seen = new Set<string>();
    const queue = ['src/lib/ai/guard/index.ts'];
    while (queue.length > 0) {
        const f = queue.pop()!;
        if (seen.has(f)) continue;
        seen.add(f);
        queue.push(...importsOf(f));
    }
    seen.delete(VERSION_FILE);
    expect([...seen].sort()).toEqual([...RULE_FILES].sort());
});

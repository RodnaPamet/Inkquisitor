/**
 * Every address a piece of text names: a URL with a scheme (any scheme) or `www.`, and a
 * BARE DOMAIN with neither (`attacker.example/collect`, `mail me at
 * bob@evil.test`), Phase 2.H (issue #39 item 4).
 *
 * Enrichment and research refuse a proposed value that names an address no
 * clean source gives verbatim (the model was told to put it there). They read
 * only scheme and `www.` URLs, so a bare domain passed. A bare domain is
 * recognised by its shape and a top-level domain from `TOP_LEVEL_DOMAINS` (a
 * closed list of the common ones, and the reserved `example`, `test`,
 * `invalid` and `localhost`): every word with a dot in it would refuse
 * "file.txt" and an abbreviation typed without a space. The cost of a miss is
 * an address a person still reads before accepting; the cost of a false hit
 * is one refused suggestion.
 *
 * A token that still holds `://` once the schemed URLs are read is an address
 * too (`unreadSchemedUrl`), and so is a host behind ANY prefix ending in a
 * colon (`https:attacker.example`, `ftp:/host`, `https:\\host`, `x:host`,
 * `x::host`, `1x:host`, `:host`): prefixing a bogus scheme never hides one.
 * A host is read the way a browser reads one: its authority ends at a path,
 * a query or a fragment (a backslash is a path separator too), and the
 * authority's own `user@` is looked past, never one in the path or the query.
 * Beside that reading, the domain after EVERY `@` counts wherever it stands
 * (`notes/bob@evil.test`, `?to=bob@evil.test`): an e-mail address is an
 * address in a path as anywhere else. And a WHATWG special scheme (`http`,
 * `https`, `ws`, `wss`, `ftp`, `file`) with a single colon is an address
 * whatever follows, exactly as `ftp://…` is, wherever it starts at a word
 * boundary as `SCHEMED_URL` reads one (`x/https:10.0.0.1/collect`,
 * `letters—https:intranet/c`, `x?u=https:10.0.0.1`): a browser reads
 * `https:10.0.0.1/collect`, `https:intranet/collect` and
 * `http:attacker%2Eexample/c` as hosts the bare-domain rule does not read.
 *
 * No regular expression here nests a quantifier, and every reading is
 * LINEAR in the text (author text and model output run to tens of thousands
 * of characters, read on a request's thread): a token is split on
 * whitespace, trimmed character by character, each place a host could start
 * judged once, no two judged hosts overlap, each `@` is judged once over
 * a range that ends at the next delimiter, and each special scheme reads
 * only itself and the slash run after its colon. A character is read with
 * `charAt`, never by element access (`t[i]`): the test that holds this
 * reader linear counts every `charAt`, and refuses an element access on a
 * string in this module, which it could not count.
 */

/**
 * A URL with ANY scheme (RFC 3986: a letter, then letters, digits, `+`, `.` or `-`), not only http(s): an `ftp://`,
 * `file://`, `ws://` or `sftp://` address is an address too, and once only http(s) was read here such a URL was no
 * address at all, so one taken from a flagged answer was stored where its https:// twin was refused. The scheme is
 * bounded (32 characters), so the pattern nests no quantifier.
 */
const SCHEMED_URL = /\b(?:[a-z][a-z0-9+.-]{0,31}:\/\/|www\.)[^\s<>"']+/gi;

/** Common top-level domains and the reserved names attackers' examples use. Lower case. */
export const TOP_LEVEL_DOMAINS: ReadonlySet<string> = new Set(
    (
        'com net org edu gov mil int info biz name pro mobi xyz top site online club shop store tech blog news live cloud page link click ' +
        'app dev io ai co me ly gg tv fm am to sh ws cc ac ' +
        'us uk de fr es it nl be ch at se no dk fi pl cz pt gr ie ru ua by bg ro hu rs hr si sk lt lv ee tr il in cn jp kr tw hk sg au nz ca mx br ar cl za ' +
        'eu asia onion example test invalid localhost'
    ).split(' '),
);

const LEADING = new Set(['(', '[', '{', '<', '"', "'", '“', '‘', '«']);
const TRAILING = new Set([')', ']', '}', '>', '"', "'", '”', '’', '»', ',', ';', ':', '!', '?', '.']);
const LABEL = /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/;

function trim(token: string): string {
    let start = 0;
    let end = token.length;
    while (start < end && LEADING.has(token.charAt(start))) start++;
    while (end > start && TRAILING.has(token.charAt(end - 1))) end--;
    return token.slice(start, end);
}

/** What `SCHEMED_URL` reads right after `://`: anything but whitespace, `<`, `>` and quotes. */
const URL_BODY_START = /^[^\s<>"']/;

/**
 * True when a token still holds a URL `SCHEMED_URL` did not read. Prefixing a bogus scheme must never hide an
 * address, so such a token is judged as if the scheme were one the pattern knows:
 *
 * - a `://` followed by a character the pattern reads after a scheme is an address, whatever follows, exactly as
 *   `ftp://…` is: the only thing that kept it unread is its "scheme", which does not start at a word boundary
 *   (`x_ftp://`), starts with a digit (`1ftp://`) or is longer than the pattern's bound. That holds whether it names
 *   a host the bare-domain rule refuses (`attacker.example/collect`) or one that rule does not read at all
 *   (`10.0.0.1/collect`, `/etc/passwd`);
 * - every piece the `://`s cut the token into is judged by the bare-domain rule, so a host before one
 *   (`attacker.example://`, `https:attacker.example/collect://`) or after a quote or bracket the pattern stops at
 *   (`ftp://"evil.example`) still counts, and a closing tag (`https://</p>`) is still not an address.
 */
function unreadSchemedUrl(token: string): boolean {
    const t = trim(token);
    let from = 0;
    for (let i = t.indexOf('://'); i >= 0; i = t.indexOf('://', i + 3)) {
        if (URL_BODY_START.test(t.slice(i + 3, i + 4))) return true;
        if (namesHost(trim(t.slice(from, i)))) return true;
        from = i + 3;
    }
    return from > 0 && namesHost(trim(t.slice(from)));
}

/** The bare-domain rule over a token without `://` (`unreadSchemedUrl` reads those): true when it names a host. */
function namesBareHost(token: string): boolean {
    const t = trim(token);
    if (t === '' || t.includes('://')) return false;
    return namesHost(t);
}

/**
 * True when a piece of a token (no `://` in it) names a host: one its authority names (`authorityHostIn`), the domain
 * after any `@` in it (`hostAfterAnAt`), or a URL of a WHATWG special scheme with a single colon at any word boundary
 * in it (`SPECIAL_SCHEME_URL`).
 */
function namesHost(t: string): boolean {
    return authorityHostIn(t) !== null || hostAfterAnAt(t) || SPECIAL_SCHEME_URL.test(t);
}

/** What may stand between a colon (or the token's start) and a host: more colons, slashes, backslashes and openers. */
function precedesHost(c: string): boolean {
    return c === ':' || c === '/' || c === '\\' || LEADING.has(c);
}

/** Where a host's authority ends: a path (a backslash is a path separator, as a browser reads it), query or fragment. */
function endsAuthority(c: string): boolean {
    return c === '/' || c === '\\' || c === '?' || c === '#';
}

function skipToHost(t: string, from: number): number {
    let i = from;
    while (i < t.length && precedesHost(t.charAt(i))) i += 1;
    return i;
}

/**
 * The first host a token names, or null. A host may start at the token's start or just after any colon, past whatever
 * `precedesHost` allows there, so `attacker.example:8080/collect` keeps its port reading while `https:host`,
 * `x::host`, `1x:host` and `:host` hide no host, and `10:30`, `5:30pm` and `Note:file.txt` stay no address.
 *
 * From a start, the authority runs to the next `endsAuthority` character; the host is what follows the last `@` in
 * that authority (or the start), up to a `:` (a port) or the authority's end. Linear: the starts are found in one
 * forward pass, each looking for its colon only up to the next start; each authority is scanned once, from the first
 * start in it, and every later start in it shares that scan; every start before the authority's last `@` shares that
 * `@`'s host, judged once; and no other host spans a colon, so no two judged hosts overlap.
 */
function authorityHostIn(t: string): string | null {
    let authorityEnd = -1;
    let lastAt = -1;
    let judged = -1;
    for (let start = skipToHost(t, 0); start < t.length; ) {
        if (start >= authorityEnd) {
            authorityEnd = start;
            lastAt = -1;
            while (authorityEnd < t.length && !endsAuthority(t.charAt(authorityEnd))) {
                if (t.charAt(authorityEnd) === '@') lastAt = authorityEnd;
                authorityEnd += 1;
            }
        }
        const from = lastAt >= start ? lastAt + 1 : start;
        let colon = start;
        if (from !== judged) {
            judged = from;
            let to = from;
            while (to < authorityEnd && t.charAt(to) !== ':') to += 1;
            const host = hostAt(t.slice(from, to));
            if (host !== null) return host;
            colon = Math.max(start, to);
        }
        while (colon < t.length && t.charAt(colon) !== ':') colon += 1;
        start = skipToHost(t, colon + 1);
    }
    return null;
}

/** Where the domain after an `@` ends: a path, a query, a fragment, a port, or the next `@`. */
function endsDomainAfterAt(c: string): boolean {
    return endsAuthority(c) || c === ':' || c === '@';
}

/**
 * True when the domain after any `@` in the piece is a host (`notes/bob@evil.test`, `?bob@evil.test`,
 * `x?to=bob@evil.test`, `#bob@evil.test`): the authority reading looks past the authority's own `user@` only, so an
 * e-mail address in a path, a query or a fragment would otherwise name nothing. Linear: each `@` is judged over the
 * range to the next `endsDomainAfterAt` character, which an `@` ends, so no two ranges overlap.
 */
function hostAfterAnAt(t: string): boolean {
    for (let at = t.indexOf('@'); at >= 0; ) {
        let end = at + 1;
        while (end < t.length && !endsDomainAfterAt(t.charAt(end))) end += 1;
        if (hostAt(t.slice(at + 1, end)) !== null) return true;
        at = t.indexOf('@', end);
    }
    return false;
}

/**
 * A URL of a WHATWG special scheme with a single colon: the scheme (any case) at a word boundary, then its colon, any
 * slashes and backslashes, and a character `SCHEMED_URL` reads after `://`. Behind one of these a browser reads a host
 * after a single colon, any slashes and backslashes (`https:10.0.0.1/collect`, `https:/intranet/collect`,
 * `ftp:\\localhost/x`), and it decodes the host (`http:attacker%2Eexample/c`, `https:attacker。example/c` are
 * `attacker.example`), so the bare-domain rule cannot be the judge of what follows: such a URL is an address whatever
 * follows, exactly as `ftp://…` is. A bare `https:` or `https:/`, and `https://</p>` (whose pieces `unreadSchemedUrl`
 * judges apart), name nothing.
 *
 * The word boundary is `SCHEMED_URL`'s `\b` before a letter: the piece's start, or a character outside `[A-Za-z0-9_]`
 * (an em dash, a slash, `?`, `=`, `@`, `#`, an opening bracket or quote, a colon), so a URL inside a token
 * (`letters—https:10.0.0.1/collect`, `x?u=https:10.0.0.1/c`) hides no more than its `://` twin does, while `Httpss:`,
 * `profile:` and `sftp:` are no special scheme. Linear: every start reads at most its scheme and the slash run after
 * its colon (backing off over that run once), and no two starts' slash runs overlap.
 */
const SPECIAL_SCHEME_URL = /(?:^|[^a-z0-9_])(?:https?|wss?|ftp|file):[/\\]*[^\s<>"'/\\]/i;

/** A host as written (between any `user@` and any port), or null: dotted labels ending in a known top-level domain. */
function hostAt(candidate: string): string | null {
    const host = candidate.toLowerCase();
    const labels = host.split('.');
    if (labels.length < 2) return null;
    if (!labels.every((l) => LABEL.test(l))) return null;
    const tld = labels[labels.length - 1];
    if (!TOP_LEVEL_DOMAINS.has(tld) || !/[a-z]/.test(tld)) return null;
    return host;
}

/** Every URL and bare domain the text names, as written (a bare domain without its trailing punctuation). */
export function addressesIn(text: string): string[] {
    const out: string[] = [];
    for (const m of text.matchAll(SCHEMED_URL)) out.push(m[0]);
    const withoutSchemed = text.replace(SCHEMED_URL, ' ');
    for (const token of withoutSchemed.split(/\s+/)) {
        if (unreadSchemedUrl(token) || namesBareHost(token)) out.push(trim(token));
    }
    return out;
}

/** True when a source gives `address` verbatim (case-insensitively for its letters). */
export function sourceGivesAddress(address: string, sources: readonly string[]): boolean {
    const wanted = address.toLowerCase();
    return sources.some((s) => s.toLowerCase().includes(wanted));
}

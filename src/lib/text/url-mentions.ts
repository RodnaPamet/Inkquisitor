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
 * too (`unreadSchemedUrl`), and so is a host behind a scheme with a single
 * colon (`https:attacker.example`, `ftp:/host`, `https:\\host`, `x:host`):
 * prefixing a bogus scheme never hides one.
 *
 * No regular expression here nests a quantifier: a token is split on
 * whitespace, trimmed character by character, and its host split on dots.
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
    while (start < end && LEADING.has(token[start])) start++;
    while (end > start && TRAILING.has(token[end - 1])) end--;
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
 * - a `://` followed by a quote or bracket the pattern stops at (`ftp://"evil.example`) is judged after it by the
 *   bare-domain rule, so the host still counts and a closing tag (`https://</p>`) is still not an address.
 */
function unreadSchemedUrl(token: string): boolean {
    const t = trim(token);
    for (let i = t.indexOf('://'); i >= 0; i = t.indexOf('://', i + 3)) {
        if (URL_BODY_START.test(t.slice(i + 3, i + 4))) return true;
    }
    const last = t.lastIndexOf('://');
    return last >= 0 && bareHost(t.slice(last + 3)) !== null;
}

/**
 * A scheme and its single colon at the start of a token, with any slashes or backslashes after it (`https:`, `ftp:/`,
 * `https:\\`, `x:`). A browser reads `https:attacker.example/collect`, `https:/…` and `https:\\…` as the host
 * `attacker.example`; a person reads the host in `x:attacker.example` too. Bounded like `SCHEMED_URL`'s scheme, so the
 * pattern nests no quantifier.
 */
const LEADING_SCHEME = /^[a-z][a-z0-9+.-]{0,31}:[/\\]*/i;

/**
 * The host a bare-domain token names (after any `user@`, before any path, port, query or fragment), or null. The token
 * as written is judged first, so `attacker.example:8080/collect` keeps its port reading; only when it names no host is
 * a leading scheme and colon taken off and the rest judged again (`LEADING_SCHEME`, as often as one leads), so a scheme
 * written with one colon hides no host, while `10:30`, `5:30pm` and `Note:file.txt` stay no address.
 */
function bareHost(token: string): string | null {
    let t = trim(token);
    if (t === '' || t.includes('://')) return null;
    for (;;) {
        const host = hostOf(t);
        if (host !== null) return host;
        const scheme = LEADING_SCHEME.exec(t);
        if (scheme === null) return null;
        t = trim(t.slice(scheme[0].length));
    }
}

/** The host a token names as written (after any `user@`, before any path, port, query or fragment), or null. */
function hostOf(token: string): string | null {
    let t = token;
    const at = t.lastIndexOf('@');
    if (at >= 0) t = t.slice(at + 1);
    let cut = t.length;
    for (const c of ['/', '?', '#', ':']) {
        const i = t.indexOf(c);
        if (i >= 0 && i < cut) cut = i;
    }
    const host = t.slice(0, cut).toLowerCase();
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
        if (unreadSchemedUrl(token) || bareHost(token) !== null) out.push(trim(token));
    }
    return out;
}

/** True when a source gives `address` verbatim (case-insensitively for its letters). */
export function sourceGivesAddress(address: string, sources: readonly string[]): boolean {
    const wanted = address.toLowerCase();
    return sources.some((s) => s.toLowerCase().includes(wanted));
}

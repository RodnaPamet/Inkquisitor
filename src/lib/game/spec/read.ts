/**
 * READING A GAME SPEC (12.9, D77): what a reader of version 1 does with a file, written once as code and as the rule every
 * bridge follows in its own language.
 *
 * A file may be from a LATER release of version 1 than its reader: the frame is frozen, a kind is not (12.8 adds five).
 * So a reader refuses a file that is not the frame, or whose version it does not know, and takes everything else it has a
 * shape for. What it has none for it LEAVES OUT AND COUNTS, without judging the fields:
 *
 *   a row of a kind it does not know
 *   a link of a type it does not know, and a link with an end it left out
 *   a ref of a kind it does not know
 *
 * and it keeps every `leftOut` count as written, a code it does not know included. `notRead` says how many of each, the
 * kinds, the types and the ids, so whoever shows the game can say "rows of a kind this version does not know: 3" (rule 6:
 * never silence). A condition that names a row the reader left out is neither met nor open: `notRead.ids` holds the id,
 * and the reader's own rule for a broken condition applies.
 *
 * NO READER FOR VERSION 0 IS KEPT: it was a draft, and "export this again" is the answer. Pure.
 */
import { isGameKind, isShippedKind, SHIPPED_GAME_KINDS } from '@/lib/bible/kinds';
import { getTemplate } from '@/lib/bible/templates';
import { openGameSpecSchema, type GameSpec, type GameSpecLink, type GameSpecRef, type GameSpecRow } from './schema';

export interface SpecNotRead {
    rows: number;
    links: number;
    refs: number;
    /** The kinds of the rows and refs left out, and the types of the links, each once, in order. */
    kinds: string[];
    types: string[];
    /** The ids of the rows and refs left out: a condition or a link that names one cannot be followed. */
    ids: string[];
}

export interface SpecReading {
    /** What this version has a shape for. Its `leftOut` is the writer's, code for code. */
    spec: Omit<GameSpec, 'leftOut'> & { leftOut: Array<{ what: string; count: number }> };
    notRead: SpecNotRead;
}

export type SpecReadResult = { ok: true; reading: SpecReading } | { ok: false; faults: Array<{ code: 'NOT_THE_SHAPE'; at: string }> };

const KNOWN_TYPES: ReadonlySet<string> = new Set(SHIPPED_GAME_KINDS.flatMap((k) => getTemplate(k).relationTypes.map((r) => r.key)));

const once = (values: readonly string[]): string[] => [...new Set(values)].sort();

/** Read a file of version 1, whichever release wrote it. */
export function readGameSpec(value: unknown): SpecReadResult {
    const parsed = openGameSpecSchema.safeParse(value);
    if (!parsed.success) return { ok: false, faults: parsed.error.issues.map((i) => ({ code: 'NOT_THE_SHAPE', at: i.path.map(String).join('.') })) };
    const file = parsed.data;

    // The open schema held a row of a kind named here to that kind's own shape, so the cast says what was checked.
    const isRow = (kind: string) => isShippedKind(kind) && isGameKind(kind);
    const rows = file.rows.filter((r) => isRow(r.kind)) as unknown as GameSpecRow[];
    const refs = file.refs.filter((r) => isShippedKind(r.kind)) as unknown as GameSpecRef[];
    const gone = [...file.rows.filter((r) => !isRow(r.kind)), ...file.refs.filter((r) => !isShippedKind(r.kind))];
    const goneIds = new Set(gone.map((g) => g.id));
    const follows = (l: { type: string; from: string; to: string }) => KNOWN_TYPES.has(l.type) && !goneIds.has(l.from) && !goneIds.has(l.to);
    const links = file.links.filter(follows) as unknown as GameSpecLink[];
    const linksOut = file.links.filter((l) => !follows(l));

    return {
        ok: true,
        reading: {
            spec: { format: file.format, formatVersion: file.formatVersion, bookId: file.bookId, language: file.language, detail: file.detail, rows, links, refs, leftOut: file.leftOut },
            notRead: {
                rows: file.rows.length - rows.length,
                links: linksOut.length,
                refs: file.refs.length - refs.length,
                kinds: once(gone.map((g) => g.kind)),
                types: once(linksOut.filter((l) => !KNOWN_TYPES.has(l.type)).map((l) => l.type)),
                ids: [...goneIds].sort(),
            },
        },
    };
}

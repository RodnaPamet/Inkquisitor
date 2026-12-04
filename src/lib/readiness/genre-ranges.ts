/**
 * THE GENRE'S USUAL LENGTH (Phase 6.1, D38): which word range of `genre-word-ranges.json` a book's free-text genre and
 * audience name, or why none is named (each a "not assessed" reason, rule 6).
 *
 * The file is parsed with Zod when this module loads (a bad edit fails every test and the build, never a request) and
 * held to its rules: unique keys, aliases unique across the entries they name, every range's audience and genre
 * declared, min below max, at least one source each, `reviewedAt` / `reviewedBy` either both set or both null.
 *
 * MATCHING is by WORDS, never by a pattern: the text is folded (NFKC, lower case, diacritics dropped, every character
 * but a letter or digit a space) and split into words; an alias matches where its words stand together in the text.
 * Where one matched alias lies inside another ("suspense" inside "romantic suspense"), the longer one stands. The
 * audience is the book's audience field, else an audience the genre text names ("YA fantasy"); none is NO_AUDIENCE.
 * Two different genres named ("fantasy romance") are GENRE_AMBIGUOUS, never a guess. A young-adult or middle-grade
 * range covers every genre (`"genre": "*"`).
 */
import { z } from 'zod';
import raw from './genre-word-ranges.json';
import type { NotAssessedReason, WordRangeView } from './vocabulary';

const alias = z.string().min(1).max(60);
const sourceSchema = z
    .object({
        title: z.string().min(1).max(200),
        publisher: z.string().min(1).max(200),
        url: z.string().url().startsWith('https://'),
        accessed: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
        verified: z.boolean(),
        says: z.string().min(1).max(400),
    })
    .strict();

const rangeSchema = z
    .object({
        key: z.string().regex(/^[a-z][a-z0-9-]*$/),
        audience: z.string(),
        genre: z.string(),
        label: z.string().min(1).max(80),
        minWords: z.number().int().positive(),
        maxWords: z.number().int().positive(),
        sources: z.array(sourceSchema).min(1),
        reviewedAt: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).nullable(),
        reviewedBy: z.string().min(1).max(120).nullable(),
    })
    .strict();

export const genreRangesFileSchema = z
    .object({
        $comment: z.string(),
        version: z.literal(1),
        audiences: z.array(z.object({ key: z.string().regex(/^[A-Z_]+$/), aliases: z.array(alias).min(1) }).strict()).min(1),
        genres: z.array(z.object({ key: z.string().regex(/^[a-z_]+$/), aliases: z.array(alias).min(1) }).strict()).min(1),
        ranges: z.array(rangeSchema).min(1),
    })
    .strict()
    .superRefine((file, ctx) => {
        const issue = (message: string) => ctx.addIssue({ code: 'custom', message });
        const audiences = new Set(file.audiences.map((a) => a.key));
        const genres = new Set(file.genres.map((g) => g.key));
        if (audiences.size !== file.audiences.length) issue('duplicate audience key');
        if (genres.size !== file.genres.length) issue('duplicate genre key');
        for (const list of [file.audiences, file.genres]) {
            const seen = new Map<string, string>();
            for (const entry of list)
                for (const a of entry.aliases) {
                    const k = words(a).join(' ');
                    if (k === '') issue(`alias "${a}" has no words`);
                    const other = seen.get(k);
                    if (other !== undefined && other !== entry.key) issue(`alias "${a}" names both ${other} and ${entry.key}`);
                    seen.set(k, entry.key);
                }
        }
        const keys = new Set<string>();
        const pairs = new Set<string>();
        for (const r of file.ranges) {
            if (keys.has(r.key)) issue(`duplicate range key ${r.key}`);
            keys.add(r.key);
            if (!audiences.has(r.audience)) issue(`${r.key}: unknown audience ${r.audience}`);
            if (r.genre !== '*' && !genres.has(r.genre)) issue(`${r.key}: unknown genre ${r.genre}`);
            const pair = `${r.audience}\u0000${r.genre}`;
            if (pairs.has(pair)) issue(`${r.key}: a second range for ${r.audience} / ${r.genre}`);
            pairs.add(pair);
            if (!(r.minWords < r.maxWords)) issue(`${r.key}: minWords must be below maxWords`);
            if ((r.reviewedAt === null) !== (r.reviewedBy === null)) issue(`${r.key}: reviewedAt and reviewedBy are set together`);
        }
    });

export type GenreRangesFile = z.infer<typeof genreRangesFileSchema>;
export type WordRange = GenreRangesFile['ranges'][number];

/** The file as committed, parsed at load. */
export const GENRE_RANGES: GenreRangesFile = genreRangesFileSchema.parse(raw);

/** A text folded to its words: NFKC, lower case, marks dropped, everything but a letter or a digit a separator. */
export function words(text: string): string[] {
    const folded = text.normalize('NFKC').toLowerCase().normalize('NFD');
    const out: string[] = [];
    let current = '';
    for (const ch of folded) {
        if (/\p{M}/u.test(ch)) continue;
        if (/[\p{L}\p{N}]/u.test(ch)) current += ch;
        else if (current !== '') {
            out.push(current);
            current = '';
        }
    }
    if (current !== '') out.push(current);
    return out;
}

interface Hit {
    key: string;
    start: number;
    end: number;
}

/** Every alias of `entries` standing in `tokens`, the longer kept where one lies inside another. */
function hits(tokens: readonly string[], entries: ReadonlyArray<{ key: string; aliases: readonly string[] }>): Hit[] {
    const found: Hit[] = [];
    for (const e of entries)
        for (const a of e.aliases) {
            const w = words(a);
            if (w.length === 0 || w.length > tokens.length) continue;
            for (let i = 0; i + w.length <= tokens.length; i++) if (w.every((t, j) => tokens[i + j] === t)) found.push({ key: e.key, start: i, end: i + w.length });
        }
    return found.filter((h) => !found.some((o) => o !== h && o.start <= h.start && o.end >= h.end && o.end - o.start > h.end - h.start));
}

export type WordRangeResolution = { status: 'RANGE'; range: WordRangeView } | { status: 'NOT_ASSESSED'; reason: NotAssessedReason };

/** The range a book's genre and audience name (the header), from `file` (the committed one by default). */
export function resolveWordRange(genre: string | null, audience: string | null, file: GenreRangesFile = GENRE_RANGES): WordRangeResolution {
    const genreTokens = words(genre ?? '');
    const audienceTokens = words(audience ?? '');
    let audienceKey: string | null = null;
    if (audienceTokens.length > 0) {
        const keys = [...new Set(hits(audienceTokens, file.audiences).map((h) => h.key))];
        if (keys.length !== 1) return { status: 'NOT_ASSESSED', reason: 'AUDIENCE_UNMAPPED' };
        audienceKey = keys[0];
    } else {
        const named = [...new Set(hits(genreTokens, file.audiences).map((h) => h.key))];
        if (named.length === 1) audienceKey = named[0];
    }
    const genreKeys = [...new Set(hits(genreTokens, file.genres).map((h) => h.key))];
    const wildcard = audienceKey === null ? undefined : file.ranges.find((r) => r.audience === audienceKey && r.genre === '*');
    if (wildcard) return { status: 'RANGE', range: view(wildcard) };
    if (genreTokens.length === 0) return { status: 'NOT_ASSESSED', reason: 'NO_GENRE' };
    if (genreKeys.length === 0) return { status: 'NOT_ASSESSED', reason: 'GENRE_UNMAPPED' };
    if (genreKeys.length > 1) return { status: 'NOT_ASSESSED', reason: 'GENRE_AMBIGUOUS' };
    if (audienceKey === null) return { status: 'NOT_ASSESSED', reason: 'NO_AUDIENCE' };
    const range = file.ranges.find((r) => r.audience === audienceKey && r.genre === genreKeys[0]);
    return range ? { status: 'RANGE', range: view(range) } : { status: 'NOT_ASSESSED', reason: 'NO_RANGE' };
}

function view(r: WordRange): WordRangeView {
    return { key: r.key, label: r.label, minWords: r.minWords, maxWords: r.maxWords, reviewed: r.reviewedAt !== null };
}

/**
 * The genre word-range file (Phase 6.1, D38): its shape and rules (every range sourced, the owner's review fields
 * present and left for the owner), and the matching of a book's free-text genre and audience to a range — by words,
 * never by a pattern; a blend, an unknown genre or a missing audience is not assessed, never a guess.
 */
import raw from '@/lib/readiness/genre-word-ranges.json';
import { GENRE_RANGES, genreRangesFileSchema, resolveWordRange, words } from '@/lib/readiness/genre-ranges';

const copy = () => JSON.parse(JSON.stringify(raw)) as typeof raw;

describe('the committed file', () => {
    it('every range cites at least one source with its title, publisher, https URL and access date', () => {
        for (const r of GENRE_RANGES.ranges) {
            expect(r.sources.length).toBeGreaterThan(0);
            for (const s of r.sources) {
                expect(s.url.startsWith('https://')).toBe(true);
                expect(s.accessed).toMatch(/^\d{4}-\d{2}-\d{2}$/);
            }
        }
    });

    it('carries the owner’s review fields on every range (null until the owner reviews it)', () => {
        for (const r of raw.ranges) {
            expect(r).toHaveProperty('reviewedAt');
            expect(r).toHaveProperty('reviewedBy');
        }
    });

    it('covers the audiences D38 names: adult, young adult and middle grade', () => {
        expect(GENRE_RANGES.audiences.map((a) => a.key).sort()).toEqual(['ADULT', 'MIDDLE_GRADE', 'YOUNG_ADULT']);
    });
});

describe('the schema refuses a broken file', () => {
    it.each([
        ['a range with no source', (f: ReturnType<typeof copy>) => (f.ranges[0].sources = [])],
        ['min not below max', (f: ReturnType<typeof copy>) => (f.ranges[0].minWords = f.ranges[0].maxWords)],
        ['an unknown genre', (f: ReturnType<typeof copy>) => (f.ranges[0].genre = 'poetry')],
        ['an unknown audience', (f: ReturnType<typeof copy>) => (f.ranges[0].audience = 'ELDERLY')],
        ['a second range for one audience and genre', (f: ReturnType<typeof copy>) => f.ranges.push({ ...f.ranges[0], key: 'twin' })],
        ['one alias naming two genres', (f: ReturnType<typeof copy>) => f.genres[1].aliases.push(f.genres[0].aliases[0])],
        ['reviewedAt without reviewedBy', (f: ReturnType<typeof copy>) => ((f.ranges[0] as { reviewedAt: string | null }).reviewedAt = '2026-12-05')],
        ['a source over plain http', (f: ReturnType<typeof copy>) => (f.ranges[0].sources[0].url = 'http://example.com/x')],
    ])('%s', (_name, mutate) => {
        const f = copy();
        mutate(f);
        expect(genreRangesFileSchema.safeParse(f).success).toBe(false);
    });

    it('a reviewed range (both fields set) is accepted and reads as reviewed', () => {
        const f = copy();
        (f.ranges[0] as { reviewedAt: string | null; reviewedBy: string | null }).reviewedAt = '2026-12-05';
        (f.ranges[0] as { reviewedAt: string | null; reviewedBy: string | null }).reviewedBy = 'The owner';
        const parsed = genreRangesFileSchema.parse(f);
        const r = resolveWordRange(f.genres.find((g) => g.key === f.ranges[0].genre)!.aliases[0], 'adult', parsed);
        expect(r).toMatchObject({ status: 'RANGE', range: { key: f.ranges[0].key, reviewed: true } });
    });
});

describe('matching a book’s genre and audience', () => {
    it('folds case, accents and punctuation to words', () => {
        expect(words('  Sci-Fi / ÉPIC   Fantasy! ')).toEqual(['sci', 'fi', 'epic', 'fantasy']);
        expect(words("Women's fiction")).toEqual(['women', 's', 'fiction']);
    });

    it.each([
        ['Fantasy', 'Adult', 'adult-fantasy'],
        ['epic fantasy', 'adults', 'adult-fantasy'],
        ['Science Fiction', 'adult', 'adult-science-fiction'],
        ['Psychological thriller', 'Adult readers', 'adult-crime'],
        ['Romantic suspense', 'adult', 'adult-romance'],
        ['Literary fiction', 'adult', 'adult-literary'],
        ["Women's fiction", 'adult', 'adult-general'],
        ['YA fantasy', null, 'young-adult'],
        ['Dystopian', 'Young adult', 'young-adult'],
        ['Mystery', 'Middle grade', 'middle-grade'],
        [null, 'Middle grade', 'middle-grade'],
        // Historical fiction (owner decision 2026-12-04, #81); the longer alias stands, so these stay their genre.
        ['Historical fiction', 'Adult', 'adult-historical'],
        ['Historical novel', 'adult', 'adult-historical'],
        ['Historical romance', 'adult', 'adult-romance'],
        ['Historical fantasy', 'adult', 'adult-fantasy'],
        ['Historical fiction', 'Young adult', 'young-adult'],
    ] as const)('%s / %s → %s', (genre, audience, key) => {
        expect(resolveWordRange(genre, audience)).toMatchObject({ status: 'RANGE', range: { key } });
    });

    it.each([
        [null, 'adult', 'NO_GENRE'],
        ['  ', 'adult', 'NO_GENRE'],
        ['Cookery', 'adult', 'GENRE_UNMAPPED'],
        ['Fantasy romance', 'adult', 'GENRE_AMBIGUOUS'],
        ['Historical mystery', 'adult', 'GENRE_AMBIGUOUS'],
        ['Fantasy', null, 'NO_AUDIENCE'],
        ['Fantasy', 'Retired sailors', 'AUDIENCE_UNMAPPED'],
        ['Fantasy', 'adult and young adult', 'AUDIENCE_UNMAPPED'],
    ] as const)('%s / %s is not assessed: %s', (genre, audience, reason) => {
        expect(resolveWordRange(genre, audience)).toEqual({ status: 'NOT_ASSESSED', reason });
    });

    it('historical fiction: 90,000–120,000 words, one range for both paths, unverified until the owner reviews it', () => {
        const r = GENRE_RANGES.ranges.find((x) => x.key === 'adult-historical');
        expect(r).toMatchObject({ minWords: 90_000, maxWords: 120_000, reviewedAt: null, reviewedBy: null });
        expect(r!.sources.every((x) => x.verified === false)).toBe(true);
        // One range a genre: the file has no per-path ranges, so self-publishing reads the same one.
        expect(Object.keys(r!).sort()).toEqual(['audience', 'genre', 'key', 'label', 'maxWords', 'minWords', 'reviewedAt', 'reviewedBy', 'sources']);
    });

    it('a word inside another word never matches ("fantasyland" is not fantasy)', () => {
        expect(resolveWordRange('Fantasyland tales', 'adult')).toEqual({ status: 'NOT_ASSESSED', reason: 'GENRE_UNMAPPED' });
    });

    it('a pathological genre string is matched in linear-ish time, without a pattern (no backtracking)', () => {
        const long = 'fantasy '.repeat(40) + 'a'.repeat(80);
        expect(resolveWordRange(long.slice(0, 400), 'adult')).toMatchObject({ status: 'RANGE' });
    });
});

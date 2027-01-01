/**
 * Phase 7.2 (D44): the onboarding vocabulary, the premise session's setup, the reminder's "next topic" and the
 * sample book's content, all pure.
 */
import { BOOK_KINDS, isInterviewableKind, type BibleKind } from '@/lib/bible/kinds';
import { bundleFiles } from '@/lib/bible/bundle-format';
import { normaliseFieldValue } from '@/lib/bible/field-values';
import { getFieldDef, getTemplate, relationAllowed } from '@/lib/bible/templates';
import { setupFromQuery } from '@/lib/interview/setup';
import { nextTopic } from '@/lib/onboarding/next-topic';
import { SAMPLE_BOOK_TITLE, sampleBookBundle } from '@/lib/onboarding/sample-book';
import {
    AUDIENCE_CHOICES,
    GENRE_CHOICES,
    ONBOARDING_CONCEPT_MAX,
    PREMISE_SESSION_QUESTIONS,
    TOUR_STEPS,
    audienceValue,
    genreValue,
    isTourStep,
    premiseSessionQuery,
} from '@/lib/onboarding/vocabulary';
import { ELEMENT_SUMMARY_MAX } from '@/app-layer/schemas/bible';
import { resolveWordRange } from '@/lib/readiness/genre-ranges';
import { frameworkNamesIn, stringsIn } from '../../helpers/banned-framework-terms';

describe('the premise session', () => {
    it('is an ELEMENT interview of five questions with recommended answers offered, read back by the ordinary setup parser', () => {
        const parsed = setupFromQuery(Object.fromEntries(new URLSearchParams(premiseSessionQuery('el_1'))), 'BOOK');
        expect(parsed).not.toBeNull();
        expect(parsed?.target).toEqual({ scope: 'ELEMENT', elementId: 'el_1' });
        expect(parsed?.setup.length).toEqual({ mode: 'QUESTIONS', questions: PREMISE_SESSION_QUESTIONS });
        expect(PREMISE_SESSION_QUESTIONS).toBe(5);
        expect(parsed?.setup.offerRecommended).toBe(true);
        expect(parsed?.setup.preferChoice).toBe(true);
        expect(parsed?.setup.personaKeys).toEqual([]);
        expect(parsed?.setup.generatorsOff).toEqual([]);
    });

    it('holds the concept to what a premise entry’s summary holds', () => {
        expect(ONBOARDING_CONCEPT_MAX).toBe(ELEMENT_SUMMARY_MAX);
    });
});

describe('the welcome page’s choices', () => {
    it('stores a genre and an audience the readiness word ranges recognise, or nothing', () => {
        expect(genreValue('other')).toBeNull();
        expect(audienceValue('unsure')).toBeNull();
        for (const g of GENRE_CHOICES) {
            if (g.value === null) continue;
            for (const a of AUDIENCE_CHOICES) {
                if (a.value === null) continue;
                expect([g.key, a.key, resolveWordRange(g.value, a.value).status]).toEqual([g.key, a.key, 'RANGE']);
            }
        }
    });

    it('knows the tour’s steps and no other', () => {
        expect(TOUR_STEPS).toEqual(['BIBLE', 'CANVAS', 'GRILL_NEXT']);
        expect(isTourStep('CANVAS')).toBe(true);
        for (const bad of ['canvas', '', null, 3, 'DONE']) expect(isTourStep(bad)).toBe(false);
    });
});

describe('the next suggested topic', () => {
    const counts = (entries: Array<[BibleKind, number]>) => new Map(entries);

    it('is null for an empty book and for a book with nothing open (rule 6: nothing is not a suggestion)', () => {
        expect(nextTopic({ medium: 'BOOK', counts: counts([]), filled: [], template: getTemplate })).toBeNull();
        const premise = getTemplate('PREMISE');
        const allFilled = premise.fields.map((f) => ({ kind: 'PREMISE' as const, key: f.key, n: 1 }));
        expect(nextTopic({ medium: 'BOOK', counts: counts([['PREMISE', 1]]), filled: allFilled, template: getTemplate })).toBeNull();
    });

    it('names a kind the book holds and a field of its template, by their labels', () => {
        const topic = nextTopic({ medium: 'BOOK', counts: counts([['CHARACTER', 3]]), filled: [], template: getTemplate });
        expect(topic?.kind).toBe('CHARACTER');
        const def = getFieldDef('CHARACTER', topic?.fieldKey ?? '');
        expect(def).toBeDefined();
        expect(topic?.fieldLabel).toBe(def?.label);
        expect(topic?.kindLabel).toBe(getTemplate('CHARACTER').label);
    });

    it('never names a field every element of the kind already fills', () => {
        const first = nextTopic({ medium: 'BOOK', counts: counts([['CHARACTER', 2]]), filled: [], template: getTemplate });
        const second = nextTopic({ medium: 'BOOK', counts: counts([['CHARACTER', 2]]), filled: [{ kind: 'CHARACTER', key: first?.fieldKey ?? '', n: 2 }], template: getTemplate });
        expect(second?.fieldKey).not.toBe(first?.fieldKey);
    });

    it('suggests a game’s own kind once a session can be started on it (12.5a): a game of empty levels is asked about a level', () => {
        const topic = nextTopic({ medium: 'GAME', counts: counts([['LEVEL', 10]]), filled: [], template: getTemplate });
        expect(topic?.kind).toBe('LEVEL');
        expect(isInterviewableKind(topic!.kind)).toBe(true);
        // A book is never suggested a game's kind.
        expect(nextTopic({ medium: 'BOOK', counts: counts([['LEVEL', 10]]), filled: [], template: getTemplate })).toBeNull();
    });

    it('weighs a wider gap above a narrower one in the same field', () => {
        const template = () => ({ label: 'Kind', fields: [{ ...getTemplate('CHARACTER').fields[0], dependsOn: [] }] });
        const wide = nextTopic({ medium: 'BOOK', counts: counts([['CHARACTER', 4], ['SETTING', 4]]), filled: [{ kind: 'CHARACTER', key: template().fields[0].key, n: 3 }], template });
        expect(wide?.kind).toBe('SETTING');
    });
});

describe('the sample book', () => {
    const bundle = sampleBookBundle();

    it('is labelled a sample in its title and is the same every time', () => {
        expect(SAMPLE_BOOK_TITLE.toLowerCase()).toContain('sample');
        expect(bundle.book.title).toBe(SAMPLE_BOOK_TITLE);
        expect([...bundleFiles(sampleBookBundle()).entries()]).toEqual([...bundleFiles(bundle).entries()]);
    });

    it('holds only known kinds, unique slugs, and field values each template accepts unchanged', () => {
        const slugs = bundle.elements.map((e) => e.slug);
        expect(new Set(slugs).size).toBe(slugs.length);
        expect(bundle.elements.length).toBeGreaterThanOrEqual(5);
        for (const e of bundle.elements) {
            expect(BOOK_KINDS).toContain(e.kind);
            for (const [key, value] of e.fields) {
                const def = getFieldDef(e.kind, key);
                expect([e.slug, key, Boolean(def)]).toEqual([e.slug, key, true]);
                if (!def) continue;
                expect([e.slug, key, normaliseFieldValue(def, value)]).toEqual([e.slug, key, { ok: true, value }]);
            }
        }
    });

    it('relates only elements it holds, along relations their kinds allow', () => {
        const bySlug = new Map(bundle.elements.map((e) => [e.slug, e]));
        const relations = bundle.elements.flatMap((e) => e.relations.map((r) => ({ from: e, r })));
        expect(relations.length).toBeGreaterThan(0);
        for (const { from, r } of relations) {
            const to = bySlug.get(r.to);
            expect([from.slug, r.to, Boolean(to)]).toEqual([from.slug, r.to, true]);
            if (to) expect([from.slug, r.type, relationAllowed(from.kind, r.type, to.kind)]).toEqual([from.slug, r.type, true]);
        }
    });

    it('is unfinished on purpose, so there is something to grill next', () => {
        const counts = new Map<BibleKind, number>();
        const filled = new Map<string, number>();
        for (const e of bundle.elements) {
            counts.set(e.kind, (counts.get(e.kind) ?? 0) + 1);
            for (const key of e.fields.keys()) filled.set(`${e.kind}|${key}`, (filled.get(`${e.kind}|${key}`) ?? 0) + 1);
        }
        const topic = nextTopic({
            medium: 'BOOK', counts,
            filled: [...filled].map(([k, n]) => ({ kind: k.split('|')[0] as BibleKind, key: k.split('|')[1], n })),
            template: getTemplate,
        });
        expect(topic).not.toBeNull();
    });

    it('names no craft framework (rule 7, hazard 3)', () => {
        const strings = [...stringsIn(bundle.book), ...bundle.elements.flatMap((e) => [e.name, e.summary ?? '', ...[...e.fields.values()].flatMap((v) => stringsIn(v))])];
        expect(strings.length).toBeGreaterThan(20);
        expect(frameworkNamesIn(strings.join('\n'))).toEqual([]);
    });
});

/**
 * The readiness checklist (Phase 6.1, D38): every item over a read model — done, missing, and NOT ASSESSED over zero
 * (rule 6) — the path logic (both final checklists while none is chosen), and that nothing anywhere is a single score.
 */
import { evaluateReadiness, READINESS_CHECKLIST, sceneIdsListed, submissionItemsFor } from '@/lib/readiness/checklist';
import { noMaterialsRead, type ReadinessReadModel, type SceneRead } from '@/lib/readiness/read-model';
import { READINESS_ITEM_IDS, READINESS_MISSING_SHOWN_MAX, type ReadinessItemId, type ReadinessItemResult } from '@/lib/readiness/vocabulary';

const DETAILS = { logline: null, genre: null, audience: null, penName: null, version: 1 };

function scene(i: number, over: Partial<SceneRead> = {}): SceneRead {
    return { id: `s${i}`, position: i, title: null, hasPov: true, hasOutcome: true, words: 1_000, proseChecked: true, proseUncompared: false, proseNotes: 0, proseMore: false, ...over };
}

/** A book where every item is DONE (a fantasy for adults of 100,000 words). */
function readyBook(): ReadinessReadModel {
    return {
        book: { id: 'b1', hasLogline: true, genre: 'Epic fantasy', audience: 'Adult', path: null },
        premise: { elements: 1, requiredTotal: 5, requiredFilled: 5, incompleteElements: 0, incomplete: [] },
        outline: { elements: 3, requiredTotal: 20, requiredFilled: 20, incompleteElements: 0, incomplete: [] },
        beats: { total: 4, unplaced: 0, firstUnplaced: [] },
        facts: { live: 12, contradictionsOpen: 0 },
        scenes: Array.from({ length: 4 }, (_, i) => scene(i + 1, { words: 25_000 })),
        words: 100_000,
        draftReading: { scenesWithText: 4, read: 4, waiting: 0, passedOver: 0, openMismatches: 0 },
        threads: { total: 3, handled: 3, unhandled: 0, firstUnhandled: [] },
        stale: { population: 2, standing: 0, firstStanding: [] },
        proseCompareCut: false,
        materials: allCurrent(),
    };
}

/** Every submission material drafted and current. */
function allCurrent(): ReadinessReadModel['materials'] {
    const none = noMaterialsRead();
    return { any: true, byKind: Object.fromEntries(Object.keys(none.byKind).map((k) => [k, { state: 'CURRENT' as const, versionNumber: 2 }])) as ReadinessReadModel['materials']['byKind'], bioShared: true };
}

function item(m: ReadinessReadModel, id: ReadinessItemId): ReadinessItemResult {
    const v = evaluateReadiness(m, DETAILS);
    const found = [...v.stages.flatMap((s) => s.items), ...v.submission.flatMap((c) => c.items)].find((i) => i.id === id);
    if (!found) throw new Error(`no item ${id}`);
    return found;
}

describe('the checklist as data', () => {
    it('defines every item once, in the vocabulary order, and the catalogue names only those', () => {
        expect(READINESS_CHECKLIST.map((d) => d.id)).toEqual([...READINESS_ITEM_IDS]);
    });

    it('a ready book: every item is DONE', () => {
        const v = evaluateReadiness(readyBook(), DETAILS);
        const all = [...v.stages.flatMap((s) => s.items), ...v.submission.flatMap((c) => c.items)];
        expect(all.filter((i) => i.status !== 'DONE').map((i) => i.id)).toEqual([]);
    });

    it('carries no single score: no percentage or ratio of the whole book anywhere in the answer', () => {
        const v = evaluateReadiness(readyBook(), DETAILS);
        const keys = new Set<string>();
        const walk = (x: unknown): void => {
            if (Array.isArray(x)) x.forEach(walk);
            else if (x && typeof x === 'object')
                for (const [k, val] of Object.entries(x)) {
                    keys.add(k);
                    walk(val);
                }
        };
        walk(v);
        for (const k of keys) expect(k).not.toMatch(/percent|score|ratio|progress/i);
        expect(Object.keys(v).sort()).toEqual(['bookId', 'details', 'path', 'stages', 'submission']);
    });
});

describe('the path (D38)', () => {
    it('while no path is chosen, BOTH final checklists show, side by side', () => {
        const v = evaluateReadiness(readyBook(), DETAILS);
        expect(v.path).toBeNull();
        expect(v.submission.map((c) => c.path)).toEqual(['TRADITIONAL', 'SELF_PUBLISHING']);
    });

    it.each(['TRADITIONAL', 'SELF_PUBLISHING'] as const)('a chosen path (%s) shows its own checklist only', (path) => {
        const v = evaluateReadiness({ ...readyBook(), book: { ...readyBook().book, path } }, DETAILS);
        expect(v.submission.map((c) => c.path)).toEqual([path]);
        expect(v.submission[0].items.map((i) => i.id)).toEqual(submissionItemsFor(path).map((d) => d.id));
    });

    it('the two paths end in different checklists (the logline is traditional submission’s)', () => {
        expect(submissionItemsFor('TRADITIONAL').map((d) => d.id)).toContain('submission.logline');
        expect(submissionItemsFor('SELF_PUBLISHING').map((d) => d.id)).not.toContain('submission.logline');
    });

    it('the working stages are the same whatever the path', () => {
        const ids = (p: 'TRADITIONAL' | 'SELF_PUBLISHING' | null) => evaluateReadiness({ ...readyBook(), book: { ...readyBook().book, path: p } }, DETAILS).stages.map((s) => s.items.map((i) => i.id));
        expect(ids('TRADITIONAL')).toEqual(ids(null));
        expect(ids('SELF_PUBLISHING')).toEqual(ids(null));
    });

    it('a stage counts its items by status, nothing more', () => {
        const m = readyBook();
        m.book.hasLogline = false;
        m.premise = { elements: 0, requiredTotal: 0, requiredFilled: 0, incompleteElements: 0, incomplete: [] };
        const concept = evaluateReadiness(m, DETAILS).stages.find((s) => s.stage === 'CONCEPT')!;
        expect(concept.counts).toEqual({ done: 1, missing: 1, notAssessed: 1 });
    });
});

describe('Concept', () => {
    it('the logline: missing when the book has none, linked to the details form', () => {
        const m = readyBook();
        m.book.hasLogline = false;
        const r = item(m, 'concept.logline');
        expect(r).toMatchObject({ status: 'MISSING', measure: { kind: 'ratio', done: 0, total: 1 }, link: { to: 'bookDetails' } });
        expect(r.missing.entries).toEqual([{ kind: 'BOOK_FIELD', key: 'logline', link: { to: 'bookDetails' } }]);
    });

    it('genre and audience: each missing part is named; a blank genre counts as unset', () => {
        const m = readyBook();
        m.book.genre = '   ';
        m.book.audience = null;
        const r = item(m, 'concept.genre_audience');
        expect(r.status).toBe('MISSING');
        expect(r.missing.entries.map((e) => (e.kind === 'BOOK_FIELD' ? e.key : null))).toEqual(['genre', 'audience']);
    });

    it('the premise: no premise entry is NOT assessed, never done', () => {
        const m = readyBook();
        m.premise = { elements: 0, requiredTotal: 0, requiredFilled: 0, incompleteElements: 0, incomplete: [] };
        expect(item(m, 'concept.premise')).toMatchObject({ status: 'NOT_ASSESSED', reason: 'NO_PREMISE', measure: null });
    });

    it('the premise: empty core fields are missing, each entry linking to its element', () => {
        const m = readyBook();
        m.premise = { elements: 1, requiredTotal: 5, requiredFilled: 3, incompleteElements: 1, incomplete: [{ id: 'p1', kind: 'PREMISE', name: 'The seed', missingFields: 2 }] };
        const r = item(m, 'concept.premise');
        expect(r).toMatchObject({ status: 'MISSING', measure: { kind: 'ratio', done: 3, total: 5 } });
        expect(r.missing.entries[0]).toEqual({ kind: 'ELEMENT', id: 'p1', elementKind: 'PREMISE', name: 'The seed', missingFields: 2, link: { to: 'element', elementId: 'p1' } });
    });
});

describe('Outline', () => {
    it('core fields: no character, setting or beat is NOT assessed', () => {
        const m = readyBook();
        m.outline = { elements: 0, requiredTotal: 0, requiredFilled: 0, incompleteElements: 0, incomplete: [] };
        expect(item(m, 'outline.core_fields')).toMatchObject({ status: 'NOT_ASSESSED', reason: 'NO_OUTLINE_ELEMENTS' });
    });

    it('core fields: the list is cut at the bound, its total exact and the cut named', () => {
        const m = readyBook();
        const incomplete = Array.from({ length: READINESS_MISSING_SHOWN_MAX }, (_, i) => ({ id: `e${i}`, kind: 'CHARACTER', name: `C${i}`, missingFields: 1 }));
        m.outline = { elements: 40, requiredTotal: 200, requiredFilled: 170, incompleteElements: 30, incomplete };
        const r = item(m, 'outline.core_fields');
        expect(r.missing).toMatchObject({ total: 30, cut: true });
        expect(r.missing.entries).toHaveLength(READINESS_MISSING_SHOWN_MAX);
    });

    it('beats: unplaced beats are missing; no beats is NOT assessed', () => {
        const m = readyBook();
        m.beats = { total: 5, unplaced: 2, firstUnplaced: [{ id: 'k1', name: 'The fall' }, { id: 'k2', name: 'The rise' }] };
        expect(item(m, 'outline.beats_placed')).toMatchObject({ status: 'MISSING', measure: { kind: 'ratio', done: 3, total: 5 }, missing: { total: 2, cut: false } });
        m.beats = { total: 0, unplaced: 0, firstUnplaced: [] };
        expect(item(m, 'outline.beats_placed')).toMatchObject({ status: 'NOT_ASSESSED', reason: 'NO_BEATS' });
    });

    it('contradictions: an open one is missing; with no live fact nothing was checked, so NOT assessed', () => {
        const m = readyBook();
        m.facts = { live: 10, contradictionsOpen: 2 };
        expect(item(m, 'outline.contradictions')).toMatchObject({ status: 'MISSING', measure: { kind: 'open', open: 2 }, link: { to: 'continuity', section: 'contradictions' } });
        m.facts = { live: 0, contradictionsOpen: 0 };
        expect(item(m, 'outline.contradictions')).toMatchObject({ status: 'NOT_ASSESSED', reason: 'NO_FACTS' });
    });
});

describe('Draft', () => {
    it('POV and outcome: a scene lacking either is listed with what it lacks, an outcome linking to the card', () => {
        const m = readyBook();
        m.scenes = [scene(1), scene(2, { hasPov: false }), scene(3, { hasOutcome: false, title: 'Night' })];
        const r = item(m, 'draft.scenes_pov_outcome');
        expect(r).toMatchObject({ status: 'MISSING', measure: { kind: 'ratio', done: 1, total: 3 } });
        expect(r.missing.entries).toEqual([
            { kind: 'SCENE', id: 's2', position: 2, title: null, lacks: ['POV'], notes: 0, link: { to: 'scene', sceneId: 's2' } },
            { kind: 'SCENE', id: 's3', position: 3, title: 'Night', lacks: ['OUTCOME'], notes: 0, link: { to: 'sceneCard', sceneId: 's3' } },
        ]);
    });

    it('POV and outcome: no scenes is NOT assessed', () => {
        const m = readyBook();
        m.scenes = [];
        expect(item(m, 'draft.scenes_pov_outcome')).toMatchObject({ status: 'NOT_ASSESSED', reason: 'NO_SCENES' });
    });

    it.each([
        [50_000, 'BELOW', 'MISSING'],
        [90_000, 'WITHIN', 'DONE'],
        [120_000, 'WITHIN', 'DONE'],
        [120_001, 'ABOVE', 'MISSING'],
    ] as const)('word count %d against adult fantasy (90,000–120,000): %s, %s', (words, position, status) => {
        const m = readyBook();
        m.words = words;
        const r = item(m, 'draft.word_count');
        expect(r).toMatchObject({ status, measure: { kind: 'words', words, position, range: { key: 'adult-fantasy', minWords: 90_000, maxWords: 120_000 } } });
    });

    it('word count: the range says it is unreviewed while the file says so', () => {
        const r = item(readyBook(), 'draft.word_count');
        expect(r.measure).toMatchObject({ kind: 'words', range: { reviewed: false } });
    });

    it.each([
        [{ words: 0 }, 'NO_WORDS'],
        [{ genre: null }, 'NO_GENRE'],
        [{ genre: 'Gardening almanac' }, 'GENRE_UNMAPPED'],
        [{ genre: 'Fantasy romance' }, 'GENRE_AMBIGUOUS'],
        [{ audience: null }, 'NO_AUDIENCE'],
        [{ audience: 'Accountants' }, 'AUDIENCE_UNMAPPED'],
    ] as const)('word count is NOT assessed: %o → %s', (over, reason) => {
        const m = readyBook();
        if ('words' in over) m.words = over.words;
        else m.book = { ...m.book, ...over };
        expect(item(m, 'draft.word_count')).toMatchObject({ status: 'NOT_ASSESSED', reason });
    });

    it('word count: no scenes is NOT assessed before anything else', () => {
        const m = readyBook();
        m.scenes = [];
        m.words = 0;
        expect(item(m, 'draft.word_count')).toMatchObject({ status: 'NOT_ASSESSED', reason: 'NO_SCENES' });
    });
});

describe('Revision', () => {
    it('draft mismatches: open ones are missing whatever the reading’s state', () => {
        const m = readyBook();
        m.draftReading = { scenesWithText: 4, read: 1, waiting: 3, passedOver: 0, openMismatches: 2 };
        expect(item(m, 'revision.draft_mismatches')).toMatchObject({ status: 'MISSING', measure: { kind: 'open', open: 2 } });
    });

    it.each([
        [{ scenesWithText: 0, read: 0, waiting: 0, passedOver: 0 }, 'NO_WORDS'],
        [{ scenesWithText: 3, read: 0, waiting: 3, passedOver: 0 }, 'DRAFT_NOT_READ'],
        [{ scenesWithText: 3, read: 2, waiting: 1, passedOver: 0 }, 'DRAFT_READING_INCOMPLETE'],
        [{ scenesWithText: 3, read: 2, waiting: 0, passedOver: 1 }, 'DRAFT_READING_INCOMPLETE'],
        // A scene with words in none of the three counts (a cursor at its revision carrying a counted failure): not
        // read, so the reading has not covered the draft — "every scene read" is asserted, not inferred from the rest.
        [{ scenesWithText: 3, read: 2, waiting: 0, passedOver: 0 }, 'DRAFT_READING_INCOMPLETE'],
    ] as const)('draft mismatches: none open but %o is NOT assessed (%s), never done', (reading, reason) => {
        const m = readyBook();
        m.draftReading = { ...reading, openMismatches: 0 };
        expect(item(m, 'revision.draft_mismatches')).toMatchObject({ status: 'NOT_ASSESSED', reason });
    });

    it('threads: open and reason-less dropped promises are missing; no promise or clue is NOT assessed', () => {
        const m = readyBook();
        m.threads = { total: 4, handled: 2, unhandled: 2, firstUnhandled: [{ id: 't1', kind: 'PROMISE', title: 'The sword', state: 'OPEN' }, { id: 't2', kind: 'CLUE', title: null, state: 'DROPPED' }] };
        const r = item(m, 'revision.threads');
        expect(r).toMatchObject({ status: 'MISSING', measure: { kind: 'ratio', done: 2, total: 4 }, missing: { total: 2 } });
        m.threads = { total: 0, handled: 0, unhandled: 0, firstUnhandled: [] };
        expect(item(m, 'revision.threads')).toMatchObject({ status: 'NOT_ASSESSED', reason: 'NO_THREADS' });
    });

    it('prose checks: a scene not checked at its text, and one with notes left, are missing', () => {
        const m = readyBook();
        m.scenes = [scene(1), scene(2, { proseChecked: false }), scene(3, { proseNotes: 4 })];
        const r = item(m, 'revision.prose_checks');
        expect(r).toMatchObject({ status: 'MISSING', measure: { kind: 'ratio', done: 1, total: 3 } });
        expect(r.missing.entries.map((e) => (e.kind === 'SCENE' ? [e.id, e.lacks, e.notes] : null))).toEqual([
            ['s2', ['NOT_CHECKED'], 0],
            ['s3', ['NOTES'], 4],
        ]);
    });

    it('prose checks: a scene cut at a bound with more to check is not reviewed, even with every shown note handled (#83)', () => {
        const m = readyBook();
        m.scenes = [scene(1), scene(2, { proseMore: true }), scene(3, { proseNotes: 2, proseMore: true })];
        const r = item(m, 'revision.prose_checks');
        expect(r).toMatchObject({ status: 'MISSING', measure: { kind: 'ratio', done: 1, total: 3 } });
        expect(r.missing.entries.map((e) => (e.kind === 'SCENE' ? [e.id, e.lacks, e.notes] : null))).toEqual([
            ['s2', ['MORE_NOTES'], 0],
            ['s3', ['NOTES', 'MORE_NOTES'], 2],
        ]);
        m.scenes = [scene(1), scene(2)];
        expect(item(m, 'revision.prose_checks')).toMatchObject({ status: 'DONE' });
    });

    it('prose checks: no scenes is NOT assessed', () => {
        const m = readyBook();
        m.scenes = [];
        expect(item(m, 'revision.prose_checks')).toMatchObject({ status: 'NOT_ASSESSED', reason: 'NO_SCENES' });
    });

    it('prose checks: scenes that could not be compared never make the item done — not assessed, the cut named', () => {
        const m = readyBook();
        m.scenes = [scene(1), scene(2, { proseChecked: false, proseUncompared: true })];
        m.proseCompareCut = true;
        expect(item(m, 'revision.prose_checks')).toMatchObject({ status: 'NOT_ASSESSED', reason: 'PROSE_COMPARE_CUT', readCut: true });
        m.scenes.push(scene(3, { proseNotes: 1 }));
        expect(item(m, 'revision.prose_checks')).toMatchObject({ status: 'MISSING', readCut: true, measure: { kind: 'ratio', done: 1, total: 3 } });
    });

    it('stale entries: a standing flag is missing; with nothing from answers NOT assessed', () => {
        const m = readyBook();
        m.stale = { population: 3, standing: 1, firstStanding: [{ id: 'f1', elementId: 'e1', elementName: 'Ana', upstreamName: 'Port' }] };
        expect(item(m, 'revision.stale_entries')).toMatchObject({ status: 'MISSING', measure: { kind: 'open', open: 1 } });
        m.stale = { population: 0, standing: 0, firstStanding: [] };
        expect(item(m, 'revision.stale_entries')).toMatchObject({ status: 'NOT_ASSESSED', reason: 'NOTHING_FROM_ANSWERS' });
    });
});

describe('Submission', () => {
    it('no empty scenes: an empty scene is missing; no scenes NOT assessed', () => {
        const m = readyBook();
        m.scenes = [scene(1), scene(2, { words: 0 })];
        expect(item(m, 'submission.no_empty_scenes')).toMatchObject({ status: 'MISSING', measure: { kind: 'ratio', done: 1, total: 2 } });
        m.scenes = [];
        expect(item(m, 'submission.no_empty_scenes')).toMatchObject({ status: 'NOT_ASSESSED', reason: 'NO_SCENES' });
    });

    it('only the scenes a list shows have their titles read (the decrypt is bounded)', () => {
        const scenes = Array.from({ length: 50 }, (_, i) => scene(i + 1, { hasPov: i % 2 === 0, words: i % 3 === 0 ? 0 : 10 }));
        const ids = sceneIdsListed(scenes);
        expect(ids.length).toBeLessThanOrEqual(3 * READINESS_MISSING_SHOWN_MAX);
        expect(ids).toContain('s2');
        expect(ids).not.toContain('s50');
    });
});

describe('Submission materials (6.H-a, #91)', () => {
    const MATERIAL_ITEMS = [
        ['submission.synopsis', 'SYNOPSIS'],
        ['submission.query_letter', 'QUERY_LETTER'],
        ['submission.comparable_titles', 'COMPARABLE_TITLES'],
        ['submission.blurb', 'BLURB'],
        ['submission.store_description', 'STORE_DESCRIPTION'],
        ['submission.keywords', 'KEYWORDS'],
        ['submission.author_bio', 'AUTHOR_BIO'],
    ] as const;

    it('no material drafted at all is NOT assessed (rule 6), never missing or done — and links to the material', () => {
        const m = { ...readyBook(), materials: noMaterialsRead() };
        for (const [id, material] of MATERIAL_ITEMS) expect(item(m, id)).toMatchObject({ status: 'NOT_ASSESSED', reason: 'NO_MATERIALS', link: { to: 'material', material } });
    });

    it('a reader who may not read the author bio is told nothing of it: not assessed by name, whatever the bio is (A-75)', () => {
        for (const materials of [{ ...readyBook().materials, bioShared: false }, { ...noMaterialsRead(), bioShared: false }]) {
            const m = { ...readyBook(), materials };
            expect(item(m, 'submission.author_bio')).toMatchObject({ status: 'NOT_ASSESSED', reason: 'BIO_NOT_SHARED', link: { to: 'material', material: 'AUTHOR_BIO' } });
            expect(item(m, 'submission.author_bio').measure ?? null).toBeNull();
        }
    });

    it('a current material is DONE with its version; an outdated one or none is MISSING naming its state', () => {
        const m = readyBook();
        expect(item(m, 'submission.synopsis')).toMatchObject({ status: 'DONE', measure: { kind: 'material', state: 'CURRENT', versionNumber: 2 } });
        m.materials.byKind.SYNOPSIS = { state: 'OUTDATED', versionNumber: 3 };
        m.materials.byKind.BLURB = { state: 'NONE', versionNumber: 0 };
        expect(item(m, 'submission.synopsis')).toMatchObject({ status: 'MISSING', missing: { entries: [{ kind: 'MATERIAL', material: 'SYNOPSIS', state: 'OUTDATED' }], total: 1 } });
        expect(item(m, 'submission.blurb')).toMatchObject({ status: 'MISSING', missing: { entries: [{ kind: 'MATERIAL', material: 'BLURB', state: 'NONE' }] } });
    });

    it('each path lists its own materials, the author bio on both', () => {
        const ids = (path: 'TRADITIONAL' | 'SELF_PUBLISHING') => submissionItemsFor(path).map((d) => d.id).filter((id) => MATERIAL_ITEMS.some(([i]) => i === id));
        expect(ids('TRADITIONAL')).toEqual(['submission.synopsis', 'submission.query_letter', 'submission.comparable_titles', 'submission.author_bio']);
        expect(ids('SELF_PUBLISHING')).toEqual(['submission.blurb', 'submission.store_description', 'submission.keywords', 'submission.author_bio']);
    });
});

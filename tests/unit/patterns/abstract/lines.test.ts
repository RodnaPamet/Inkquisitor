/**
 * A work's occurrences as the abstraction's tagged code lines (Phase 8.1, ABSTRACT; D53, D64): the telling order is the
 * engine's, the tags do not depend on how the dissection was written, the places are cited as each work is (an Odyssey
 * place by its Butler paragraph, never a line), no line carries a key or a name, every line fits its byte bound at the
 * widest the bounds allow, and each refusal is the one named, in its order.
 */
import { workInput, type WorkDissection } from '@/lib/patterns/input-shape';
import { BUTLER_PARAGRAPHS, CANTO_LINES, MOVES_BY_DOMAIN, TIES } from '@/lib/patterns/vocabulary';
import { catalogueWorkUnits } from '@/lib/patterns/input-shape';
import {
    buildAbstractLines,
    FRAME_LISTENERS_SHOWN,
    frameLineText,
    occurrenceLineText,
    placeLocator,
    storyLineText,
    tieLineText,
    type AbstractLines,
} from '@/lib/patterns/abstract/lines';
import {
    ABSTRACT_FIGURE_NAME_MAX_CHARS,
    ABSTRACT_FIGURE_NAMES_MAX,
    ABSTRACT_LINE_BYTES_MAX,
    ABSTRACT_OFFSET_MAX,
    ABSTRACT_WORK_ENTITIES_MAX,
    ABSTRACT_WORK_OCCURRENCES_MAX,
    ABSTRACT_WORK_UNITS_MAX,
} from '@/lib/patterns/abstract/limits';
import { catalogueFixture, randomWork, rng } from '../../../helpers/pattern-queries';

const INFERNO = catalogueFixture('inferno');
const ODYSSEY = catalogueFixture('odyssey');

function linesOf(d: WorkDissection, figureNames: readonly string[] = []): AbstractLines {
    const r = buildAbstractLines({ dissection: d, figureNames });
    if (!r.ok) throw new Error(`refused: ${r.reason} ${r.problems.join(', ')}`);
    return r.lines;
}

const allText = (l: AbstractLines) => [...l.occurrences.map((o) => o.text), ...l.context.map((c) => c.text)];
const bytes = (text: string) => new TextEncoder().encode(text).length;

function shuffled<T>(seed: number, items: readonly T[]): T[] {
    const next = rng(seed);
    const out = [...items];
    for (let i = out.length - 1; i > 0; i--) {
        const j = Math.floor(next() * (i + 1));
        [out[i], out[j]] = [out[j], out[i]];
    }
    return out;
}

/** The dissection with every list shuffled and every object's keys in another order: the same work as a set. */
function reordered(seed: number, d: WorkDissection): WorkDissection {
    return {
        ...d,
        entities: shuffled(seed, d.entities),
        occurrences: shuffled(seed + 1, d.occurrences).map((o) => ({ ...o, args: Object.fromEntries(shuffled(seed + 2, Object.entries(o.args))) })),
        ties: shuffled(seed + 3, d.ties),
        frames: shuffled(seed + 4, d.frames).map((f) => ({ ...f, listeners: shuffled(seed + 5, f.listeners) })),
        storyOrder: shuffled(seed + 6, d.storyOrder),
        units: shuffled(seed + 7, d.units),
    };
}

describe('the telling order is the engine’s', () => {
    it('lists the occurrences by their Pos rank, then key, for both fixtures and 200 seeded works', () => {
        const works = [INFERNO, ODYSSEY, ...Array.from({ length: 200 }, (_, i) => randomWork(rng(70_000 + i)))];
        for (const d of works) {
            const built = workInput(d);
            if (!built.ok) throw new Error('a work the input shape refuses');
            const pos = new Map(built.input.ranks!.Pos.entries.map((e) => [e.key, e.rank] as const));
            const lines = linesOf(d).occurrences;
            for (let i = 1; i < lines.length; i++) {
                const [a, b] = [lines[i - 1], lines[i]];
                expect(pos.get(a.key)! < pos.get(b.key)! || (pos.get(a.key) === pos.get(b.key) && a.key < b.key)).toBe(true);
            }
            expect(lines.map((l) => l.tag)).toEqual(lines.map((_, i) => `O${i + 1}`));
        }
    });
});

describe('the tags are a function of the dissection as a set', () => {
    it('gives the same lines however the lists and arguments are ordered, on 100 seeds of each fixture and a random work', () => {
        for (let seed = 1; seed <= 100; seed++) {
            for (const d of [INFERNO, ODYSSEY, randomWork(rng(80_000 + seed))]) {
                expect(allText(linesOf(reordered(seed, d)))).toEqual(allText(linesOf(d)));
            }
        }
    });

    it('tags entities by first appearance in slot order, then the tie- and frame-only ones by key', () => {
        const d: WorkDissection = {
            work: { own: true },
            workUnits: ['a'],
            units: [{ key: 'a', state: 'READ' }],
            entities: ['zed', 'amy', 'bob', 'cat'].map((key) => ({ key, kind: 'CHARACTER' })),
            occurrences: [{ key: 'o1', move: 'TEST', at: { unit: 'a', offset: 1 }, args: { tested: 'amy', tester: 'zed' } }],
            ties: [{ key: 't1', tie: 'GUIDANCE', a: 'cat', b: 'bob' }],
            frames: [],
            storyOrder: [],
        };
        const l = linesOf(d);
        expect(l.occurrences[0].text).toBe('O1 [u1 @1] TEST tester=E1 tested=E2');
        expect([...l.entityTag]).toEqual([
            ['zed', 'E1'],
            ['amy', 'E2'],
            ['bob', 'E3'],
            ['cat', 'E4'],
        ]);
        expect(l.context.map((c) => c.text)).toEqual(['GUIDANCE a=E4 b=E3']);
    });
});

describe('a place is cited as its work is cited', () => {
    it('cites the Inferno by canto and line', () => {
        const l = linesOf(INFERNO);
        expect(l.occurrences[0].text.startsWith('O1 [Inf. 1.112] GUIDE ')).toBe(true);
        for (const o of l.occurrences) expect(o.text).toMatch(/^O\d+ \[Inf\. \d+\.\d+\] /);
    });

    it('cites the Odyssey by book and Butler paragraph, never by a line', () => {
        const l = linesOf(ODYSSEY);
        for (const o of l.occurrences) expect(o.text).toMatch(/^O\d+ \[Butler [IVXL]+ ¶\d+\] /);
        for (const t of allText(l)) expect(t).not.toMatch(/\bOd\b|\bOd\.|\d+\.\d+/);
        expect(placeLocator({ catalogue: 'ODYSSEY' }, 'od.11', 10, 15)).toBe('Butler XI ¶15');
    });

    it('cites each cantica of the whole Commedia, and an author’s own work by unit number and offset', () => {
        expect(placeLocator({ catalogue: 'COMMEDIA' }, 'purg.5', 0, 28)).toBe('Purg. 5.28');
        expect(placeLocator({ catalogue: 'COMMEDIA' }, 'par.33', 0, 145)).toBe('Par. 33.145');
        expect(placeLocator({ own: true }, 'chapter-one', 0, 7)).toBe('u1 @7');
    });
});

describe('no line carries a key or a name', () => {
    it('holds tags, codes and places only, for both fixtures', () => {
        for (const d of [INFERNO, ODYSSEY]) {
            const l = linesOf(d);
            const keys = [...d.entities.map((e) => e.key), ...d.occurrences.map((o) => o.key), ...d.ties.map((t) => t.key), ...d.frames.map((f) => f.key)];
            for (const text of allText(l)) {
                for (const key of keys) expect(text.includes(key)).toBe(false);
                expect(text).toMatch(/^[A-Z0-9_ =[\]¶.,+@a-z–-]+$/);
            }
        }
    });

    it('keeps the figure names, sanitised and with the empty ones dropped, and shows none of them', () => {
        const l = linesOf(INFERNO, ['  Virgil  ', '', 'Beatrice\u0000']);
        expect(l.figureNames).toEqual(['Virgil', 'Beatrice']);
        for (const text of allText(l)) expect(/virgil|beatrice/i.test(text)).toBe(false);
    });
});

describe('every line fits its bound at the widest the bounds allow', () => {
    const widestOcc = `O${ABSTRACT_WORK_OCCURRENCES_MAX}`;
    const widestEntity = `E${ABSTRACT_WORK_ENTITIES_MAX}`;
    const locators = [
        placeLocator({ own: true }, 'u', ABSTRACT_WORK_UNITS_MAX - 1, ABSTRACT_OFFSET_MAX),
        ...catalogueWorkUnits('COMMEDIA').map((unit) => {
            const [prefix, n] = unit.split('.');
            const cantica = prefix === 'inf' ? 'INFERNO' : prefix === 'purg' ? 'PURGATORIO' : 'PARADISO';
            return placeLocator({ catalogue: 'COMMEDIA' }, unit, 0, CANTO_LINES[cantica][Number(n) - 1]);
        }),
        ...catalogueWorkUnits('ODYSSEY').map((unit, i) => placeLocator({ catalogue: 'ODYSSEY' }, unit, i, BUTLER_PARAGRAPHS[i])),
    ];
    const widest = locators.reduce((a, b) => (bytes(b) > bytes(a) ? b : a));

    it('an occurrence of every move, every slot filled, at the widest tags and place', () => {
        for (const m of MOVES_BY_DOMAIN.NARRATIVE) {
            const text = occurrenceLineText(widestOcc, widest, m.code, m.slots.map((s) => [s.key, widestEntity] as const));
            expect([m.code, bytes(text) <= ABSTRACT_LINE_BYTES_MAX]).toEqual([m.code, true]);
        }
    });

    it('a tie of every code, a frame with its listeners cut, and a story pair', () => {
        for (const t of TIES) expect(bytes(tieLineText(t.code, widestEntity, widestEntity, widestOcc))).toBeLessThanOrEqual(ABSTRACT_LINE_BYTES_MAX);
        const listeners = Array.from({ length: ABSTRACT_WORK_ENTITIES_MAX }, () => widestEntity);
        const frame = frameLineText(widestEntity, listeners, widest, widest);
        expect(frame).toContain(`+${ABSTRACT_WORK_ENTITIES_MAX - FRAME_LISTENERS_SHOWN}`);
        expect(bytes(frame)).toBeLessThanOrEqual(ABSTRACT_LINE_BYTES_MAX);
        expect(bytes(storyLineText(widestOcc, widestOcc))).toBeLessThanOrEqual(ABSTRACT_LINE_BYTES_MAX);
    });

    it('refuses a line past the bound rather than sending it', () => {
        expect(() => occurrenceLineText(widestOcc, 'x'.repeat(ABSTRACT_LINE_BYTES_MAX), 'TEST', [])).toThrow(/byte bound/);
    });
});

describe('the context lines', () => {
    it('orders frames by where they open, ties at an occurrence by it, other ties by key, story pairs by their ends', () => {
        const l = linesOf(INFERNO);
        const kinds = l.context.map((c) => c.kind);
        const firstOf = (k: string) => kinds.indexOf(k as never);
        const lastOf = (k: string) => kinds.lastIndexOf(k as never);
        expect(lastOf('FRAME') < firstOf('TIE_AT') || firstOf('TIE_AT') < 0).toBe(true);
        expect(l.context.filter((c) => c.kind === 'FRAME')).toHaveLength(INFERNO.frames.length);
        expect(l.context.filter((c) => c.kind === 'STORY')).toHaveLength(INFERNO.storyOrder.length);
        for (const c of l.context.filter((x) => x.kind === 'STORY')) expect(c.text).toMatch(/^O\d+ BEFORE O\d+ IN STORY$/);
        const odyssey = linesOf(ODYSSEY);
        expect(odyssey.context.find((c) => c.kind === 'TIE_AT')?.text).toMatch(/^KIN a=E\d+ b=E\d+ at=O\d+$/);
    });
});

describe('the refusals, in their order', () => {
    const base = randomWork(rng(1));

    it('refuses a work read in part, or past a bound, before it checks anything else', () => {
        const r = buildAbstractLines({ dissection: { ...base, truncated: true, occurrences: [...base.occurrences, { key: 'bad', move: 'NO_SUCH_MOVE', at: { unit: 'u1', offset: 1 }, args: {} }] }, figureNames: [] });
        expect(r).toEqual({ ok: false, reason: 'WORK_TOO_LARGE', problems: ['TRUNCATED'] });
        const big = Array.from({ length: ABSTRACT_WORK_OCCURRENCES_MAX + 1 }, (_, i) => ({ ...base.occurrences[0], key: `o${i}` }));
        expect(buildAbstractLines({ dissection: { ...base, occurrences: big }, figureNames: [] })).toMatchObject({ ok: false, reason: 'WORK_TOO_LARGE', problems: ['OCCURRENCES'] });
    });

    it('refuses a dissection the input shape refuses, naming its problems', () => {
        const r = buildAbstractLines({ dissection: { ...base, occurrences: [...base.occurrences, { key: 'bad', move: 'NO_SUCH_MOVE', at: { unit: 'u1', offset: 1 }, args: {} }] }, figureNames: [] });
        expect(r).toMatchObject({ ok: false, reason: 'DISSECTION_INVALID' });
        expect(!r.ok && r.problems.length > 0).toBe(true);
    });

    it('refuses an empty work as nothing to abstract, an offset past its bound, and the names past theirs', () => {
        expect(buildAbstractLines({ dissection: { ...base, occurrences: [], ties: base.ties.map((t) => ({ key: t.key, tie: t.tie, a: t.a, b: t.b })), storyOrder: [] }, figureNames: [] })).toEqual({ ok: false, reason: 'EMPTY_WORK', problems: [] });
        const far = { ...base, occurrences: base.occurrences.map((o, i) => (i === 0 ? { ...o, at: { ...o.at, offset: ABSTRACT_OFFSET_MAX + 1 } } : o)) };
        expect(buildAbstractLines({ dissection: far, figureNames: [] })).toEqual({ ok: false, reason: 'OFFSET_TOO_LARGE', problems: [] });
        expect(buildAbstractLines({ dissection: base, figureNames: Array.from({ length: ABSTRACT_FIGURE_NAMES_MAX + 1 }, () => 'n') })).toEqual({ ok: false, reason: 'FIGURE_NAMES_TOO_MANY', problems: [] });
        expect(buildAbstractLines({ dissection: base, figureNames: ['n'.repeat(ABSTRACT_FIGURE_NAME_MAX_CHARS + 1)] })).toEqual({ ok: false, reason: 'FIGURE_NAME_TOO_LONG', problems: [] });
        expect(buildAbstractLines({ dissection: base, figureNames: ['n'.repeat(ABSTRACT_FIGURE_NAME_MAX_CHARS * 4 + 1)] })).toEqual({ ok: false, reason: 'FIGURE_NAME_TOO_LONG', problems: [] });
        expect(buildAbstractLines({ dissection: base, figureNames: ['n'.repeat(ABSTRACT_FIGURE_NAME_MAX_CHARS)] }).ok).toBe(true);
    });

    it('takes each bound itself: as many occurrences, as many names and as far an offset as the bounds allow', () => {
        const atMost = Array.from({ length: ABSTRACT_WORK_OCCURRENCES_MAX }, (_, i) => ({ ...base.occurrences[0], key: `o${i}` }));
        const built = buildAbstractLines({ dissection: { ...base, occurrences: atMost, ties: [], storyOrder: [] }, figureNames: [] });
        expect(built.ok && built.lines.occurrences.length).toBe(ABSTRACT_WORK_OCCURRENCES_MAX);
        expect(buildAbstractLines({ dissection: base, figureNames: Array.from({ length: ABSTRACT_FIGURE_NAMES_MAX }, () => 'n') }).ok).toBe(true);
        const farthest = { ...base, occurrences: base.occurrences.map((o, i) => (i === 0 ? { ...o, at: { ...o.at, offset: ABSTRACT_OFFSET_MAX } } : o)) };
        expect(buildAbstractLines({ dissection: farthest, figureNames: [] }).ok).toBe(true);
    });
});

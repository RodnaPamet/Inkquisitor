/**
 * The bundle of a bible with an element of thousands of relations is built in slices (audit A-58 and A-115, third
 * round). One element may store all 20,000 relations a bundle carries, and its file was built in one go: the relation
 * lines grouped by copying each element's list (quadratic, 2.3 s at one hub), then the file's YAML (0.9 s for 20,000
 * relations), every workspace's requests waiting behind it; and a file far past the zip reader's bound was built whole
 * before it was refused. The slices are COUNTED (turns of the event loop that ran before the build reached the zip,
 * relations handed to the YAML writer before a refusal), never timed, and slicing changes no byte of a file.
 */
// The YAML writer, counted: the relations each call was handed.
jest.mock('yaml', () => {
    const actual = jest.requireActual('yaml');
    return { ...actual, stringify: jest.fn(actual.stringify) };
});
// The zip, counted: the build is over when it is called.
jest.mock('@/lib/archive/zip', () => {
    const actual = jest.requireActual('@/lib/archive/zip');
    return { ...actual, writeZipPaced: jest.fn(actual.writeZipPaced) };
});

import { stringify } from 'yaml';
import { bibleBundleZipPaced } from '@/app-layer/usecases/bible-export';
import { BUNDLE_ZIP_LIMITS } from '@/app-layer/schemas/bible-transfer';
import { writeZipPaced } from '@/lib/archive/zip';
import { BUNDLE_RELATIONS_PER_STEP, bundleBuildSteps, elementFileSteps, isBuildPause, relationLinesBySlug, sortElements, type BibleBundle, type BundleElement } from '@/lib/bible/bundle-format';
import { AppError } from '@/lib/errors/types';

const yamlWriter = stringify as unknown as jest.Mock;
const zipped = writeZipPaced as jest.MockedFunction<typeof writeZipPaced>;

// The verdicts are counts and bytes; the timeout only has to outlast a loaded machine building a large bundle.
jest.setTimeout(120_000);

const TYPES = ['related_to', 'mentor_of', 'parent_of', 'sibling_of', 'loves', 'allied_with', 'opposes', 'answers_to', 'member_of', 'takes_part_in', 'voiced_against'];

const character = (i: number, relations: BundleElement['relations'] = []): BundleElement => ({
    kind: 'CHARACTER',
    name: `Person ${i}`,
    slug: `person-${String(i).padStart(4, '0')}`,
    status: 'DRAFT',
    customLabel: null,
    orderRank: null,
    summary: null,
    fields: new Map(),
    relations,
});

/** 2,000 characters, the first storing `relations` relations to the others (each other at most once a type). */
function hubBundle(relations: number, note: (i: number) => string | null = () => null, storing = true): BibleBundle {
    const stored: Array<Array<{ type: string; to: string; note: string | null }>> = Array.from({ length: 2_000 }, () => []);
    for (let i = 0; i < relations; i++) {
        const other = 1 + (i % 1_999);
        const type = TYPES[Math.floor(i / 1_999)];
        if (storing) stored[0].push({ type, to: character(other).slug, note: note(i) });
        else stored[other].push({ type, to: character(0).slug, note: note(i) });
    }
    const elements = stored.map((list, i) => character(i, list));
    return { book: { title: 'Hub', logline: null, genre: null, audience: null, targetLength: null, stage: 'CONCEPT' }, elements };
}

/** Run `work`, counting the event loop's turns that ran before the zip was asked for (the build's own turns). */
async function buildTurns(work: () => Promise<unknown>): Promise<number> {
    let turns = 0;
    let atZip: number | null = null;
    zipped.mockImplementationOnce((...args) => {
        atZip = turns;
        return jest.requireActual('@/lib/archive/zip').writeZipPaced(...args);
    });
    let running = true;
    const tick = () => {
        if (!running) return;
        turns++;
        setImmediate(tick);
    };
    setImmediate(tick);
    try {
        await work();
    } finally {
        running = false;
    }
    expect(atZip).not.toBeNull();
    return atZip!;
}

/**
 * Run `work`, counting every time a Map's list was REPLACED by another list under the same key: what a grouping that
 * copies an element's list to append to it does once a relation, and a grouping that pushes onto it never does.
 */
async function listReplacements(work: () => unknown): Promise<number> {
    const set = Map.prototype.set;
    const get = Map.prototype.get;
    let replaced = 0;
    const spy = jest.spyOn(Map.prototype, 'set').mockImplementation(function (this: Map<unknown, unknown>, key: unknown, value: unknown) {
        const before = get.call(this, key);
        if (Array.isArray(before) && Array.isArray(value) && before !== value) replaced++;
        return set.call(this, key, value);
    });
    try {
        await work();
    } finally {
        spy.mockRestore();
    }
    return replaced;
}

beforeEach(() => {
    yamlWriter.mockClear();
    zipped.mockClear();
});

it('groups a hub’s relation lines onto one list an element, never copying it to append (linear, not quadratic)', async () => {
    // 20,000 relations at one element, from it and to it: copied on every append, the hub's list was copied 20,000
    // times, its last copy 20,000 long (2.3 s of one turn of the event loop, audit A-58, third round).
    for (const storing of [true, false]) {
        const bundle = hubBundle(20_000, () => null, storing);
        const elements = sortElements(bundle.elements);
        let lines: Map<string, unknown[]> | undefined;
        expect(await listReplacements(() => (lines = relationLinesBySlug(elements)))).toBe(0);
        // Every relation is a line at both its ends: nothing was dropped by not copying.
        expect([...lines!.values()].reduce((n, l) => n + l.length, 0)).toBe(40_000);
        // The bundle's own build groups them the same way.
        expect(await listReplacements(() => bibleBundleZipPaced(bundle))).toBe(0);
    }
});

it('gives the event loop a turn for every slice of a hub’s relations, the element storing them or the one they point at', async () => {
    const relations = 20_000;
    for (const storing of [true, false]) {
        // The storing hub's file is 1.8 MB with no notes, inside the reader's 2 MiB bound: a file the bundle carries.
        const turns = await buildTurns(() => bibleBundleZipPaced(hubBundle(relations, (i) => (!storing && i % 3 === 0 ? 'Old friends.' : null), storing)));
        // Built in one go, the hub's file (and its relation lines) gave the event loop a handful of turns in all.
        expect(turns).toBeGreaterThanOrEqual(relations / BUNDLE_RELATIONS_PER_STEP);
    }
});

it('refuses an element file at the slice that passes the file bound, before the rest of it is built', async () => {
    // 9,000 relations with 2,000-character notes: an 18 MB file, refused by the reader's 2 MiB bound for one file.
    const relations = 9_000;
    const bundle = hubBundle(relations, () => 'n'.repeat(2_000));
    let refusal: unknown;
    try {
        await bibleBundleZipPaced(bundle);
    } catch (err) {
        refusal = err;
    }
    expect(refusal).toBeInstanceOf(AppError);
    expect((refusal as AppError).details).toMatchObject({ reason: 'EXPORT_TOO_LARGE', what: 'bytes', max: BUNDLE_ZIP_LIMITS.maxEntryBytes });
    const written = (yamlWriter.mock.calls as Array<[unknown]>).reduce((n, [value]) => n + ((value as { relations?: unknown[] }).relations?.length ?? 0), 0);
    // The relations written before the refusal: the bound's worth, and one slice more at most.
    expect(written).toBeLessThanOrEqual(Math.ceil(BUNDLE_ZIP_LIMITS.maxEntryBytes / 2_000) + BUNDLE_RELATIONS_PER_STEP);
    expect(written).toBeLessThan(relations / 2);
    expect(zipped).not.toHaveBeenCalled();
});

it('writes the same bytes in slices as at once, and never counts more of a file than it holds', () => {
    const notes = [null, 'Old friends.', 'x\n\n', 'multi\nline', ' lead', 'trail ', '#hash', 'a: b', 'Ünïcode — “quoted”', '[link](javascript:x) <b>'];
    const bundle = hubBundle(1_300, (i) => notes[i % notes.length]);
    const hub = { ...bundle.elements[0], summary: 'A hub.\n\nOf many.', fields: new Map<string, string | number | string[]>([['role', 'Lead'], ['agency', 3]]) };
    const elements = sortElements([hub, ...bundle.elements.slice(1)]);
    const lines = relationLinesBySlug(elements);
    const run = (e: BundleElement, perStep: number) => {
        const steps = elementFileSteps(e, lines.get(e.slug) ?? [], new Map(), perStep);
        const pauses: number[] = [];
        for (;;) {
            const step = steps.next();
            if (step.done) return { file: step.value, pauses };
            pauses.push(step.value.fileBytes);
        }
    };
    const pointedAt = elements.find((e) => e.slug === 'person-0001')!;
    for (const e of [hub, pointedAt]) {
        const whole = run(e, Number.POSITIVE_INFINITY);
        expect(whole.pauses).toEqual([]);
        for (const perStep of [1, 7, BUNDLE_RELATIONS_PER_STEP]) {
            const sliced = run(e, perStep);
            expect(sliced.file).toBe(whole.file);
            const bytes = Buffer.byteLength(whole.file, 'utf8');
            for (const at of sliced.pauses) expect(at).toBeLessThanOrEqual(bytes);
            expect(sliced.pauses.every((at, i) => i === 0 || at >= sliced.pauses[i - 1])).toBe(true);
        }
    }
    // The whole bundle's steps: its files are what they were, with pauses between parts.
    const steps = [...bundleBuildSteps({ ...bundle, elements: [hub, ...bundle.elements.slice(1)] })];
    expect(steps.some(isBuildPause)).toBe(true);
    const hubFile = steps.find((s): s is readonly [string, string] => !isBuildPause(s) && s[0] === 'character/person-0000.md')!;
    expect(hubFile[1]).toBe(run(hub, Number.POSITIVE_INFINITY).file);
});

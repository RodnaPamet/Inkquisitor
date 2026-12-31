/**
 * A SYNTHETIC built-in catalogue for the mount gate's and the patterns page's tests (Phase 8.2), written to a fresh
 * temporary directory laid out as `src/lib/patterns/catalogue/` is: the committed public-domain unit texts the
 * occurrences quote (copied, with their `texts.json` entries), each work's reading (`candidate.json`), the owner's
 * review of it (`review.json`), the evaluation record it names (`dissection-record.json`), the fixture patterns
 * (`tests/fixtures/patterns/catalogue-mount/patterns.json`) and the record the build writes. The occurrences are TEST
 * FIXTURES, made up over the real texts: never reviewed catalogue data, and never committed under the catalogue.
 *
 *   the Divine Comedy   a guide offered in Inf. 1 and a descent in Inf. 3 (both accepted), an occurrence in Inf. 2 left
 *                       unreviewed (so Inf. 2 is not covered) and a rejected one in Inf. 1; the reading read Inf. 1 to 3
 *                       only, so the work's coverage is partial
 *   the Odyssey         a god's guidance in Book X and Mercury's escort of the dead in Book XXIV (both accepted); the
 *                       reading read every book in full, so the work is covered and an absence there reads NOT_FOUND
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { LAUNCH_RECORD_OWNER } from '@/lib/launch/owner';
import { buildCatalogueRecord } from '@/lib/patterns/catalogue/build-record';
import { catalogueRoot, unitTextReader } from '@/lib/patterns/catalogue/candidate-file';
import { dissectionRecordPin, MOUNT_TABLES } from '@/lib/patterns/catalogue/mount';
import { CATALOGUE_RECORD_FILE, workFilePath } from '@/lib/patterns/catalogue/record';
import { parseCatalogueCandidate, reviewFileOf, type CatalogueReviewWork, type CatalogueVerdict, type StoredVerdict } from '@/lib/patterns/catalogue/review';
import { indexUnit, positionsForWork } from '@/lib/patterns/dissect/unit-text';
import { catalogueWorkUnits } from '@/lib/patterns/input-shape';
import { TABLES, tableContentHash, type ReviewedTables } from '@/lib/patterns/relations';

const REAL = catalogueRoot();
export const FIXTURE_PATTERNS = path.join(process.cwd(), 'tests/fixtures/patterns/catalogue-mount/patterns.json');
export const FIXTURE_GENERATOR_ID = 'evals-run:4242';

interface FixtureOccurrence {
    readonly key: string;
    readonly unit: string;
    readonly move: string;
    readonly args: Readonly<Record<string, string>>;
    readonly quote: string;
    readonly gloss: string;
    readonly verdict: CatalogueVerdict | null;
}

interface FixtureWork {
    readonly work: CatalogueReviewWork;
    readonly read: readonly string[];
    readonly entities: readonly { key: string; kind: string; name: string }[];
    readonly occurrences: readonly FixtureOccurrence[];
}

const COMMEDIA: FixtureWork = {
    work: 'commedia',
    read: ['inf.1', 'inf.2', 'inf.3'],
    entities: [
        { key: 'e.dante', kind: 'CHARACTER', name: 'Dante' },
        { key: 'e.virgil', kind: 'CHARACTER', name: 'Virgil' },
        { key: 'e.hell', kind: 'SETTING', name: 'Hell' },
    ],
    occurrences: [
        { key: 'inf.1:o1', unit: 'inf.1', move: 'GUIDE', args: { guide: 'e.virgil', ward: 'e.dante' }, quote: 'Thou follow me, and I will be thy guide', gloss: 'Virgil offers to lead Dante.', verdict: 'ACCEPT' },
        { key: 'inf.1:o2', unit: 'inf.1', move: 'DEPART', args: { traveller: 'e.dante' }, quote: 'Midway upon the journey of our life', gloss: 'Dante sets out.', verdict: 'REJECT' },
        { key: 'inf.2:o1', unit: 'inf.2', move: 'DEPART', args: { traveller: 'e.dante' }, quote: 'Day was departing, and the embrowned air', gloss: 'Day departs.', verdict: null },
        { key: 'inf.3:o1', unit: 'inf.3', move: 'GO_DOWN_AMONG_THE_DEAD', args: { traveller: 'e.dante', realm: 'e.hell', guide: 'e.virgil' }, quote: 'Through me the way among the people lost', gloss: 'The way leads down among the lost.', verdict: 'ACCEPT' },
    ],
};

const ODYSSEY: FixtureWork = {
    work: 'odyssey',
    read: [...catalogueWorkUnits('ODYSSEY')],
    entities: [
        { key: 'e.ulysses', kind: 'CHARACTER', name: 'Ulysses' },
        { key: 'e.god', kind: 'CHARACTER', name: 'some god' },
        { key: 'e.mercury', kind: 'CHARACTER', name: 'Mercury' },
        { key: 'e.suitors', kind: 'FACTION', name: 'the suitors' },
    ],
    occurrences: [
        { key: 'od.10:o1', unit: 'od.10', move: 'GUIDE', args: { guide: 'e.god', ward: 'e.ulysses' }, quote: 'for some god guided us thither', gloss: 'A god guides the ship in.', verdict: 'ACCEPT' },
        { key: 'od.24:o1', unit: 'od.24', move: 'ESCORT_THE_DEAD', args: { escort: 'e.mercury', dead: 'e.suitors' }, quote: 'Mercury of Cyllene summoned the ghosts of the suitors', gloss: 'Mercury gathers the suitors’ ghosts.', verdict: 'ACCEPT' },
    ],
};

export const FIXTURE_WORKS: readonly FixtureWork[] = [COMMEDIA, ODYSSEY];

/** The committed reviewed tables with the three the mount reads marked reviewed by the owner over exactly their content. */
export function reviewedTables(): ReviewedTables {
    const out = { ...TABLES } as Record<string, unknown>;
    for (const name of MOUNT_TABLES) {
        const t = TABLES[name];
        out[name] = { ...t, reviewedAt: '2026-12-31', reviewedBy: LAUNCH_RECORD_OWNER, reviewedHash: tableContentHash(t) };
    }
    return out as unknown as ReviewedTables;
}

export interface FixtureCatalogue {
    readonly root: string;
    read(rel: string): string;
    write(rel: string, text: string): void;
    readJson<T = Record<string, unknown>>(rel: string): T;
    writeJson(rel: string, value: unknown): void;
    /** Build `catalogue-record.json` again from the files as they stand (throws with the problems when it cannot). */
    rebuild(options?: { allowEmptyEvidence?: boolean }): void;
    remove(): void;
}

export interface FixtureOptions {
    readonly works?: readonly FixtureWork[];
    /** Who made the evaluation record the reading names (the reading itself is always an Evals run's). */
    readonly generatorKind?: 'model' | 'structural';
    /** Build the first record even with a witnessless pattern (the EMPTY_EVIDENCE case). */
    readonly allowEmptyEvidence?: boolean;
    readonly patterns?: string;
}

export function makeFixtureCatalogue(options: FixtureOptions = {}): FixtureCatalogue {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), 'pattern-catalogue-'));
    const works = options.works ?? FIXTURE_WORKS;
    const write = (rel: string, text: string) => {
        fs.mkdirSync(path.dirname(path.join(root, rel)), { recursive: true });
        fs.writeFileSync(path.join(root, rel), text);
    };
    const writeJson = (rel: string, value: unknown) => write(rel, `${JSON.stringify(value, null, 2)}\n`);

    // The texts the occurrences quote, and their index entries.
    const realIndex = JSON.parse(fs.readFileSync(path.join(REAL, 'texts.json'), 'utf8')) as Record<string, unknown>;
    const index: Record<string, unknown> = { format: realIndex.format };
    for (const w of works) {
        const units = new Set(w.occurrences.map((o) => o.unit));
        const entries = (realIndex[w.work] as { unit: string; file: string }[]).filter((e) => units.has(e.unit));
        for (const e of entries) write(e.file, fs.readFileSync(path.join(REAL, e.file), 'utf8'));
        index[w.work] = entries;
    }
    writeJson('texts.json', index);
    write('patterns.json', options.patterns ?? fs.readFileSync(FIXTURE_PATTERNS, 'utf8'));

    for (const w of works) {
        const dissected = w.work === 'commedia' ? 'COMMEDIA' : 'ODYSSEY';
        const dissectionRecord = {
            format: 'inkquisitor-pattern-dissect-evaluation/2',
            domain: 'NARRATIVE',
            set: 'fixture',
            promptVersion: 'fixture.1',
            promptHash: `sha256:${'a'.repeat(64)}`,
            generator: { kind: options.generatorKind ?? 'model', id: options.generatorKind === 'structural' ? 'structural' : FIXTURE_GENERATOR_ID },
            ranAt: '2026-12-31T00:00:00Z',
            answers: [],
        };
        writeJson(workFilePath(w.work, 'dissection-record.json'), dissectionRecord);
        const pin = dissectionRecordPin(dissectionRecord, dissectionRecord.format);
        const textOf = unitTextReader(w.work, root);
        const positions = positionsForWork({ catalogue: dissected });
        const occurrences = w.occurrences.map((o) => {
            const text = textOf(o.unit);
            if (text === null) throw new Error(`no text for ${o.unit}`);
            const start = text.indexOf(o.quote);
            if (start < 0) throw new Error(`${o.key}: the quote is not in ${o.unit}`);
            const end = start + o.quote.length;
            const idx = indexUnit({ key: o.unit, text }, positions);
            return { ...o, start, end, opens: idx.positionAt(start), closes: idx.positionAt(end - 1) };
        });
        const candidate = {
            format: 'inkquisitor-pattern-dissection/1',
            domain: 'NARRATIVE',
            prompt: { id: 'pattern-dissect.narrative', version: dissectionRecord.promptVersion, contentHash: dissectionRecord.promptHash },
            record: pin,
            generator: { kind: 'model', id: FIXTURE_GENERATOR_ID },
            slotKindRule: 'fixture',
            dissection: {
                work: { catalogue: dissected },
                workUnits: catalogueWorkUnits(dissected),
                units: w.read.map((u) => ({ key: u, state: 'READ' })),
                entities: w.entities.map((e) => ({ key: e.key, kind: e.kind })),
                occurrences: occurrences.map((o) => ({ key: o.key, move: o.move, at: { unit: o.unit, offset: o.opens }, args: o.args })),
                ties: [],
                frames: [],
                storyOrder: [],
            },
            entities: w.entities.map((e) => ({ ...e, origin: 'DECLARED', resolution: 'RESOLVED', collidesWith: [], declaredAt: null })),
            occurrences: occurrences.map((o) => ({ key: o.key, unit: o.unit, call: 0, start: o.start, end: o.end, quote: o.quote, gloss: o.gloss, opens: { unit: o.unit, offset: o.opens }, closes: { unit: o.unit, offset: o.closes }, flags: [] })),
            ties: [],
            frames: [],
            storyOrder: [],
            units: [],
            dropped: {},
            stopped: null,
        };
        writeJson(workFilePath(w.work, 'candidate.json'), candidate);
        const bytes = fs.readFileSync(path.join(root, workFilePath(w.work, 'candidate.json')));
        const parsed = parseCatalogueCandidate(w.work, bytes, textOf);
        if (!parsed.ok) throw new Error(`the fixture reading of ${w.work} is refused: ${parsed.reason}`);
        const verdicts: StoredVerdict[] = parsed.candidate.occurrences.flatMap((o) => {
            const spec = w.occurrences.find((x) => x.key === o.key);
            if (spec === undefined || spec.verdict === null) return [];
            return [{ occurrenceKey: o.key, contentHash: o.contentHash, verdict: spec.verdict, correctedMove: null, correctedArgs: null, correctedGloss: null }];
        });
        writeJson(workFilePath(w.work, 'review.json'), reviewFileOf(parsed.candidate, verdicts, LAUNCH_RECORD_OWNER ?? ''));
    }

    const catalogue: FixtureCatalogue = {
        root,
        read: (rel) => fs.readFileSync(path.join(root, rel), 'utf8'),
        write,
        readJson: <T,>(rel: string) => JSON.parse(fs.readFileSync(path.join(root, rel), 'utf8')) as T,
        writeJson,
        rebuild: (o = {}) => {
            const built = buildCatalogueRecord(root, LAUNCH_RECORD_OWNER, o);
            if (!built.ok) throw new Error(built.problems.join('; '));
            fs.writeFileSync(path.join(root, CATALOGUE_RECORD_FILE), built.bytes);
        },
        remove: () => fs.rmSync(root, { recursive: true, force: true }),
    };
    catalogue.rebuild({ allowEmptyEvidence: options.allowEmptyEvidence });
    return catalogue;
}

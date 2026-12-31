/**
 * THE EVIDENCE ROOM STAYS OFF THE DESIGN ROOM'S MODEL PATH (Phase 17.1; D82). What an author recorded of someone else's
 * game must never reach a model call that works on their own. The database's second lock (`evidence_room`) refuses an
 * ordinary workspace transaction, but it does not bind `runWithoutRls` or the plain client, so THIS is the main proof and
 * the lock the backstop. Held here, over the code as a bundler follows it:
 *
 *   1. THE CENSUS. Every module of the product that names a table of the room (a Prisma delegate, a model's name, the
 *      table in SQL, the repository's objects, `runInEvidenceRoom`, its transaction or the table list), through whatever
 *      client, is listed below with what it does there. A module that names one and is not listed fails; so does a
 *      listed module that no longer does. ROOM modules read or write the rows; a NAMES one only spells a name.
 *   2. NO MODEL MODULE REACHES THE ROOM. From every model module (the model-call core and each module that imports it
 *      directly: every seam of the product, derived, so a new one is covered by being written) no import chain leads to
 *      a ROOM module, the sealer or the evidence sanitisers. The one exception to come is the evidence room's own seam
 *      (17.3), which reads the author's play notes.
 *   3. THE ROOM REACHES NO MODEL MODULE: no ROOM module's own imports lead to one, so nothing that reads evidence can
 *      hand it to a call by itself.
 *   4. NOBODY STANDS ON BOTH SIDES: no module imports a ROOM module and a model module directly. The one exception to
 *      come is the concept-card gate (17.4), which lets a reviewed card, and nothing else, through.
 *
 * It is written for honest mistakes: the ordinary code a contributor or an assistant might write. A computed `import()`
 * is an edge it cannot see (the D3 guard refuses those under `src`), and a table reached by a name built from pieces is
 * a deliberate act that review catches, not this.
 */
import path from 'node:path';
import { bundledSpecifiers, resolveSpecifier } from '../helpers/client-import-graph';
import { GIT_POPULATION, withPlants, type Population } from '../helpers/population';
import { codeModuleFiles, REPO_ROOT, repoRelative } from '../helpers/repo-files';
import { codeOf } from '../helpers/source-blocks';
import { EVIDENCE_TABLES } from '@/lib/game/evidence/room';

const REPOSITORY = 'src/app-layer/repositories/evidence.repository.ts';

/** Rule 1: who names a table of the room, and what for. */
const CENSUS: Readonly<Record<string, { side: 'ROOM' | 'NAMES'; why: string }>> = {
    [REPOSITORY]: { side: 'ROOM', why: 'the one repository of the room: every query of its tables, each taking the room\'s own transaction' },
    'src/lib/game/evidence/room.ts': { side: 'ROOM', why: 'the one setter of `app.evidence_room`, the table list and the dump pattern' },
    'src/app-layer/usecases/game-studies.ts': { side: 'ROOM', why: 'the usecases of a study: declare, read, delete; the one caller of the room in 17.1' },
    'src/app-layer/usecases/game-study-play.ts': { side: 'ROOM', why: 'the play interview (17.2): its sittings, questions, notes, marks and the author\'s own copy of them, all in the room' },
    'src/app-layer/repositories/workspace-deletion.repository.ts': {
        side: 'ROOM',
        why: 'the purge of a workspace reads its studies\' folder ids (two random ids a row, never a sealed column) outside row-level security, to remove the folders no cascade takes',
    },
    'src/lib/security/encrypted-fields.ts': { side: 'NAMES', why: 'the encrypted manifest lists `EvidenceKey.studyKey`: a model\'s name as a key, no query' },
};

/** Rule 2's exception to come, and rule 4's. Neither exists yet: each is admitted only at this path. */
const EVIDENCE_SEAM = 'src/lib/game/evidence/model-seam.ts';
const BOTH_SIDES = 'src/lib/game/evidence/concept-card-gate.ts';

/** What holds a word of a studied game in the clear beside the rows: the sealer and the sanitisers a row's text passes. */
const ROOM_TEXT = ['src/lib/game/evidence/seal.ts', 'src/lib/game/evidence/storage.ts'];

/** The model-call core, as the D3 guard names it (`scene-text-stays-off-the-model-path.test.ts`). */
const MODEL_CORE = ['src/lib/ai/providers/anthropic.ts', 'src/lib/ai/providers/registry.ts', 'src/lib/ai/call-structured.ts', 'src/lib/ai/server-tool-loop.ts', 'src/lib/ai/model-stub.ts', 'src/app-layer/usecases/model-calls.ts'];

const TABLE = `(?:${EVIDENCE_TABLES.map((t) => t.slice('Evidence'.length)).join('|')})`;
/** A delegate (`db.evidenceItem`), a model or its repository (`EvidenceItem`, `EvidenceItemRepository`, `EvidenceItemRow`), a table in SQL, or the room's own way in. */
const NAMES_THE_ROOM = new RegExp(`\\bevidence${TABLE}\\b|\\bEvidence${TABLE}(?:Repository|Row)?\\b|"Evidence|\\brunInEvidenceRoom\\b|\\bEvidenceTx\\b|\\bEVIDENCE_TABLES\\b`);

const abs = (rel: string): string => path.join(REPO_ROOT, rel);
const isProduct = (rel: string): boolean => /^(src|scripts|desktop|packages)\//.test(rel);

function modules(p: Population): string[] {
    return codeModuleFiles({ tests: false }, p.files)
        .map((f) => (path.isAbsolute(f) ? repoRelative(f) : f))
        .filter(isProduct);
}

/** A module's imports, kept while its text is the same: a planted population differs from git's in a file or two. */
const edges = new Map<string, { text: string; to: string[] }>();
function importsOf(p: Population, rel: string, files: ReadonlySet<string>): string[] {
    const text = p.textOf(rel);
    const known = edges.get(rel);
    if (known && known.text === text) return known.to;
    const to = bundledSpecifiers(text, rel).flatMap((spec) => {
        const at = resolveSpecifier(spec, abs(rel), (f) => files.has(repoRelative(f)));
        return at && /\.[cm]?[jt]sx?$/.test(at) ? [repoRelative(at)] : [];
    });
    edges.set(rel, { text, to });
    return to;
}

/** Every module that names a table of the room, in code (a comment names nothing). */
function naming(p: Population): string[] {
    return modules(p).filter((rel) => {
        const text = p.textOf(rel);
        // The whole text first: masking the comments of every module costs more than this guard should.
        return NAMES_THE_ROOM.test(text) && NAMES_THE_ROOM.test(codeOf(text));
    });
}

/** The model-call core and every module that imports it directly. */
function modelModules(p: Population): string[] {
    const files = new Set(p.files);
    const core = new Set(MODEL_CORE);
    return [...new Set([...MODEL_CORE, ...modules(p).filter((rel) => importsOf(p, rel, files).some((to) => core.has(to)))])].sort();
}

/** The modules a model module must not reach: whatever reads or writes the rows, by the census or by naming one unlisted, and the room's text modules. */
function roomModules(p: Population): Set<string> {
    const listed = Object.entries(CENSUS).filter(([, c]) => c.side === 'ROOM').map(([rel]) => rel);
    const unlisted = naming(p).filter((rel) => !(rel in CENSUS));
    return new Set([...listed, ...unlisted, ...ROOM_TEXT]);
}

/** `a → b → c` for each start whose imports lead to a target, by its first such path. A start that is itself a target is not followed. */
function chains(p: Population, starts: readonly string[], isTarget: (rel: string) => boolean, skip: (rel: string) => boolean = () => false): string[] {
    const files = new Set(p.files);
    const found: string[] = [];
    for (const start of starts) {
        if (skip(start)) continue;
        const from = new Map<string, string | null>([[start, null]]);
        const queue = [start];
        search: for (let i = 0; i < queue.length; i++) {
            for (const next of importsOf(p, queue[i], files)) {
                if (isTarget(next)) {
                    const chain = [next];
                    for (let at: string | null = queue[i]; at; at = from.get(at) ?? null) chain.unshift(at);
                    found.push(chain.join(' → '));
                    break search;
                }
                if (!from.has(next)) {
                    from.set(next, queue[i]);
                    queue.push(next);
                }
            }
        }
    }
    return found;
}

/** Rule 1's problems. */
function censusProblems(p: Population): string[] {
    const names = naming(p);
    return [
        ...names.filter((rel) => !(rel in CENSUS)).map((rel) => `${rel} names a table of the evidence room and is not on the census`),
        ...Object.keys(CENSUS).filter((rel) => !names.includes(rel)).map((rel) => `${rel} is on the census and names no table of the evidence room any more`),
    ];
}

/** Rule 2: each model module whose imports lead into the room. */
function modelReachesRoom(p: Population): string[] {
    const room = roomModules(p);
    return chains(p, modelModules(p), (rel) => room.has(rel), (rel) => rel === EVIDENCE_SEAM);
}

/** Rule 3: each ROOM module whose imports lead to a model module. */
function roomReachesModel(p: Population): string[] {
    const models = new Set(modelModules(p));
    return chains(p, [...roomModules(p)].filter((rel) => p.files.includes(rel)).sort(), (rel) => models.has(rel));
}

/** Rule 4: each module that imports a ROOM module and a model module itself. */
function onBothSides(p: Population): string[] {
    const files = new Set(p.files);
    const room = roomModules(p);
    const models = new Set(modelModules(p));
    return modules(p)
        .filter((rel) => rel !== BOTH_SIDES)
        .filter((rel) => {
            const to = importsOf(p, rel, files);
            return to.some((t) => room.has(t)) && to.some((t) => models.has(t));
        });
}

describe('at HEAD', () => {
    beforeAll(() => {
        const files = new Set(GIT_POPULATION.files);
        for (const rel of modules(GIT_POPULATION)) importsOf(GIT_POPULATION, rel, files);
    });

    it('the census is exactly the modules that name a table of the room, each with what it does there', () => {
        expect(censusProblems(GIT_POPULATION)).toEqual([]);
        for (const [rel, c] of Object.entries(CENSUS)) expect([rel, c.why.length > 20]).toEqual([rel, true]);
    });

    it('the model modules are found (zero would prove nothing), and the seams of the design are among them', () => {
        const models = modelModules(GIT_POPULATION);
        expect(models.length).toBeGreaterThanOrEqual(10);
        expect(models).toEqual(expect.arrayContaining(['src/lib/interview/model-seam.ts', 'src/lib/enrichment/model-seam.ts', 'src/lib/research/model-seam.ts', 'src/lib/materials/model-seam.ts']));
        for (const rel of [REPOSITORY, ...ROOM_TEXT]) expect([rel, GIT_POPULATION.files.includes(rel)]).toEqual([rel, true]);
    });

    it('no model module reaches the room', () => {
        expect(modelReachesRoom(GIT_POPULATION)).toEqual([]);
    });

    it('the room reaches no model module', () => {
        expect(roomReachesModel(GIT_POPULATION)).toEqual([]);
    });

    it('nobody stands on both sides', () => {
        expect(onBothSides(GIT_POPULATION)).toEqual([]);
    });

    it('the two exceptions to come are not here yet, and nothing else is written in their names', () => {
        // 17.3 and 17.4 write them; each then gets its own rules here, in the same change.
        expect([EVIDENCE_SEAM, BOTH_SIDES].filter((rel) => GIT_POPULATION.files.includes(rel))).toEqual([]);
    });
});

describe('what it would catch (planted, in memory)', () => {
    const SEAM = 'src/lib/interview/model-seam.ts';

    it('a module that imports the evidence repository beside a model seam', () => {
        const p = withPlants({ 'src/app-layer/usecases/planted-cards.ts': "import { EvidenceClaimRepository } from '@/app-layer/repositories/evidence.repository';\nimport { defaultQuestionGenerator } from '@/lib/interview/model-seam';\nexport const x = [EvidenceClaimRepository, defaultQuestionGenerator];" });
        expect(onBothSides(p)).toEqual(['src/app-layer/usecases/planted-cards.ts']);
        expect(censusProblems(p)).toEqual(['src/app-layer/usecases/planted-cards.ts names a table of the evidence room and is not on the census']);
    });

    it('the same beside the model-call wrapper itself, and through `runInEvidenceRoom` alone', () => {
        const p = withPlants({ 'src/app-layer/usecases/planted.ts': "import { callStructured } from '@/app-layer/usecases/model-calls';\nimport { runInEvidenceRoom } from '@/lib/game/evidence/room';\nexport const x = [callStructured, runInEvidenceRoom];" });
        expect(onBothSides(p)).toEqual(['src/app-layer/usecases/planted.ts']);
    });

    it('a model seam that reaches the repository, directly or through a module between', () => {
        const seam = GIT_POPULATION.textOf(SEAM);
        const direct = withPlants({ [SEAM]: `${seam}\nimport '@/app-layer/repositories/evidence.repository';` });
        expect(modelReachesRoom(direct)).toContain(`${SEAM} → ${REPOSITORY}`);
        const between = withPlants({ [SEAM]: `${seam}\nimport '@/lib/planted-notes';`, 'src/lib/planted-notes.ts': "export * from '@/app-layer/usecases/game-studies';" });
        expect(modelReachesRoom(between)).toContain(`${SEAM} → src/lib/planted-notes.ts → src/app-layer/usecases/game-studies.ts`);
    });

    it('a new seam, in a new folder, that opens a sealed column', () => {
        const p = withPlants({ 'src/lib/planted/model-seam.ts': "import { callStructured } from '@/app-layer/usecases/model-calls';\nimport { openEvidence } from '@/lib/game/evidence/seal';\nexport const x = [callStructured, openEvidence];" });
        expect(modelReachesRoom(p)).toEqual(['src/lib/planted/model-seam.ts → src/lib/game/evidence/seal.ts']);
    });

    it.each([
        ['the plain client', "import { prisma } from '@/lib/db';\nexport const read = () => prisma.evidenceItem.findMany({ take: 1 });"],
        ['outside row-level security', "import { runWithoutRls } from '@/lib/db/rls-middleware';\nexport const read = () => runWithoutRls({ reason: 'test' }, (db) => db.evidenceClaim.count());"],
        ['SQL', 'export const read = (db: { $queryRaw: (s: TemplateStringsArray) => unknown }) => db.$queryRaw`SELECT "sealed" FROM "EvidenceItem" LIMIT 1`;'],
    ])('a module that reads a table of the room through %s counts as reaching it: it is off the census, and a model seam that imports it is named', (_how, text) => {
        const reader = 'src/lib/planted-reader.ts';
        const p = withPlants({ [reader]: text, [SEAM]: `${GIT_POPULATION.textOf(SEAM)}\nimport '@/lib/planted-reader';` });
        expect(censusProblems(p)).toEqual([`${reader} names a table of the evidence room and is not on the census`]);
        expect(modelReachesRoom(p)).toContain(`${SEAM} → ${reader}`);
    });

    it('the room reaching a model call by itself', () => {
        const p = withPlants({ [REPOSITORY]: `${GIT_POPULATION.textOf(REPOSITORY)}\nimport '@/lib/materials/model-seam';` });
        expect(roomReachesModel(p)).toContain(`${REPOSITORY} → src/lib/materials/model-seam.ts`);
    });

    it('a script and the desktop application are read too; a comment that names a table is not a reading', () => {
        for (const file of ['scripts/planted.ts', 'desktop/planted.ts']) {
            expect(censusProblems(withPlants({ [file]: 'export const t = "EvidenceItem";\nexport const q = (db: { evidenceItem: unknown }) => db.evidenceItem;' }))).toEqual([`${file} names a table of the evidence room and is not on the census`]);
        }
        expect(censusProblems(withPlants({ 'src/lib/planted.ts': '// EvidenceItem holds a note; db.evidenceItem is never read here.\nexport const x = 1;' }))).toEqual([]);
    });

    it('a census entry left behind after its module stopped naming the room', () => {
        const p = withPlants({ 'src/app-layer/usecases/game-studies.ts': 'export const nothing = 1;' });
        expect(censusProblems(p)).toContain('src/app-layer/usecases/game-studies.ts is on the census and names no table of the evidence room any more');
    });

    it('the exceptions are paths, not names: a seam or a gate anywhere else is refused like any module', () => {
        const gate = "import { EvidenceClaimRepository } from '@/app-layer/repositories/evidence.repository';\nimport '@/lib/materials/model-seam';\nexport const x = EvidenceClaimRepository;";
        expect(onBothSides(withPlants({ 'src/lib/game/concept-card-gate.ts': gate }))).toEqual(['src/lib/game/concept-card-gate.ts']);
        expect(onBothSides(withPlants({ [BOTH_SIDES]: gate }))).toEqual([]);
    });
});

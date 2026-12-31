/**
 * EVERY String COLUMN OF THE EVIDENCE ROOM IS A CODE, A HASH, AN ID, `sealed` OR THE KEY (Phase 17.1; D82).
 *
 * The room is the stated exception to "author text is encrypted by listing its column in the manifest": a word of a
 * studied game is sealed with a key made for that ONE study, by `src/lib/game/evidence/seal.ts`, so that deleting the
 * study makes its text unreadable. The shared guards (the manifest's sanitiser coverage, the archive's coverage, the
 * research egress list, the privacy sinks) therefore see `EvidenceKey.studyKey` and nothing else of it. What they cannot
 * see is held here instead:
 *
 *   - every String column of every `Evidence…` model is classified below, and a new one fails until it is;
 *   - a code, a hash and a random id are held to their shape by a CHECK of the table, so no word fits in one;
 *   - each `sealed` column is named with the sanitiser its document passes and why the shared lists leave it out, and
 *     the database refuses anything in it that the sealer did not make;
 *   - only `storage.ts` marks a document fit to seal, only `seal.ts` reaches the sealing primitive, and no `sealed`
 *     column is in the manifest (the extension would seal it under the workspace's key, which a study's deletion leaves).
 *
 * Written for honest mistakes: a column added in a hurry, a text put in a code's column, a sealer called on raw input.
 */
import fs from 'node:fs';
import path from 'node:path';
import { bundledSpecifiers, resolveSpecifier } from '../helpers/client-import-graph';
import { parseSchemaModels } from '../helpers/prisma-schema-models';
import { codeModuleFiles, REPO_ROOT, repoRelative, repoRelativeFiles } from '../helpers/repo-files';
import { codeOf } from '../helpers/source-blocks';
import { ENCRYPTED_FIELDS } from '@/lib/security/encrypted-fields';
import { EVIDENCE_TABLES, isEvidenceTable } from '@/lib/game/evidence/room';

const SEAL = 'src/lib/game/evidence/seal.ts';
const STORAGE = 'src/lib/game/evidence/storage.ts';

type Column =
    | { is: 'ID'; of: string }
    /** A code or a keyed hash: `check` is the table's CHECK that holds it to its list or its shape. */
    | { is: 'CODE' | 'HASH' | 'RANDOM_ID'; check: string }
    /** One JSON document under the study's key: the sanitiser in `storage.ts` that makes it, and why no shared list holds it. */
    | { is: 'SEALED'; sanitiser: string; holds: string; leftOut: string }
    | { is: 'KEY'; why: string };

const row: Column = { is: 'ID', of: 'the row' };
const workspace: Column = { is: 'ID', of: 'its workspace' };
const study: Column = { is: 'ID', of: 'its study' };
const LEFT_OUT = 'sealed under the study\'s own key by seal.ts, so it is in no manifest, export, bundle, search, vector, research index or dump; read back only by the usecases of a study';

const COLUMNS: Readonly<Record<string, Readonly<Record<string, Column>>>> = {
    EvidenceStudy: {
        id: row,
        workspaceId: workspace,
        sealed: { is: 'SEALED', sanitiser: 'studyDetailsForStorage', holds: 'the game\'s title, version, platform and store', leftOut: LEFT_OUT },
        folderId: { is: 'RANDOM_ID', check: 'EvidenceStudy_shapes' },
        basis: { is: 'CODE', check: 'EvidenceStudy_basis_known' },
        mode: { is: 'CODE', check: 'EvidenceStudy_mode_known' },
        state: { is: 'CODE', check: 'EvidenceStudy_state_known' },
        oneGameKey: { is: 'HASH', check: 'EvidenceStudy_shapes' },
    },
    EvidenceDeclaration: {
        id: row,
        workspaceId: workspace,
        studyId: study,
        rightsHolder: { is: 'CODE', check: 'EvidenceDeclaration_holder_known' },
        protection: { is: 'CODE', check: 'EvidenceDeclaration_target_known' },
        antiCheat: { is: 'CODE', check: 'EvidenceDeclaration_target_known' },
        online: { is: 'CODE', check: 'EvidenceDeclaration_target_known' },
        termsBarAnalysis: { is: 'CODE', check: 'EvidenceDeclaration_terms_known' },
        country: { is: 'CODE', check: 'EvidenceDeclaration_country_known' },
        sealed: { is: 'SEALED', sanitiser: 'declarationDetailsForStorage', holds: 'names, dates, permission and licence texts, other people\'s parts, the listed files with their hashes', leftOut: LEFT_OUT },
    },
    EvidenceUnit: {
        id: row,
        workspaceId: workspace,
        studyId: study,
        state: { is: 'CODE', check: 'EvidenceUnit_state_known' },
        sealed: { is: 'SEALED', sanitiser: 'unitForStorage', holds: 'the part\'s name', leftOut: LEFT_OUT },
    },
    EvidenceItem: {
        id: row,
        workspaceId: workspace,
        studyId: study,
        kind: { is: 'CODE', check: 'EvidenceItem_kind_known' },
        sealed: { is: 'SEALED', sanitiser: 'itemForStorage', holds: 'the evidence\'s text, its locator and the file\'s hash (a public file\'s plain hash names the game)', leftOut: LEFT_OUT },
    },
    EvidenceClaim: {
        id: row,
        workspaceId: workspace,
        studyId: study,
        code: { is: 'CODE', check: 'EvidenceClaim_code_shape' },
        status: { is: 'CODE', check: 'EvidenceClaim_status_known' },
        sealed: { is: 'SEALED', sanitiser: 'claimForStorage', holds: 'the claim in the words of whoever made it, and its figure', leftOut: LEFT_OUT },
        madeBy: { is: 'CODE', check: 'EvidenceClaim_made_by_known' },
        decision: { is: 'CODE', check: 'EvidenceClaim_decision' },
    },
    EvidenceCitation: { workspaceId: workspace, studyId: study, claimId: { is: 'ID', of: 'its claim' }, itemId: { is: 'ID', of: 'its item' } },
    EvidenceRun: {
        id: row,
        workspaceId: workspace,
        studyId: study,
        act: { is: 'CODE', check: 'EvidenceRun_act_known' },
        tool: { is: 'CODE', check: 'EvidenceRun_shapes' },
        toolVersion: { is: 'CODE', check: 'EvidenceRun_shapes' },
        state: { is: 'CODE', check: 'EvidenceRun_state_known' },
        outcome: { is: 'CODE', check: 'EvidenceRun_shapes' },
        requestedById: { is: 'ID', of: 'who asked' },
    },
    EvidenceSession: {
        id: row,
        workspaceId: workspace,
        studyId: study,
        unitId: { is: 'ID', of: 'the part played, a unit of the same study' },
        lengthMode: { is: 'CODE', check: 'EvidenceSession_length_known' },
        state: { is: 'CODE', check: 'EvidenceSession_state_known' },
    },
    EvidenceAsk: {
        id: row,
        workspaceId: workspace,
        studyId: study,
        sessionId: { is: 'ID', of: 'its sitting, an EvidenceSession of the same study' },
        templateKey: { is: 'CODE', check: 'EvidenceAsk_template_shape' },
        sealed: { is: 'SEALED', sanitiser: 'askForStorage', holds: 'the question as it was shown, a follow-up\'s quoted name of a thing of the game among it', leftOut: LEFT_OUT },
        state: { is: 'CODE', check: 'EvidenceAsk_state_known' },
        itemId: { is: 'ID', of: 'the note that answered it, an item of the same study' },
    },
    EvidenceKey: {
        id: row,
        workspaceId: workspace,
        studyId: study,
        studyKey: { is: 'KEY', why: 'a random 256-bit key, in the encrypted manifest: sealed under the workspace\'s data key by the shared extension, like any column of it' },
    },
};

/** What a column of the room may be. Anything else (a Json, a Bytes, a list) is a place a document could hide. */
const PLAIN_TYPES = ['String', 'Boolean', 'Int', 'DateTime'];

const models = parseSchemaModels().filter((m) => isEvidenceTable(m.tableName) || isEvidenceTable(m.name));
const modelNames = new Set(parseSchemaModels().map((m) => m.name));
const scalars = (m: (typeof models)[number]) => m.fields.filter((f) => !modelNames.has(f.type));
const migrations = repoRelativeFiles()
    .filter((f) => /^prisma\/migrations\/.*\.sql$/.test(f))
    .sort()
    .map((f) => fs.readFileSync(path.join(REPO_ROOT, f), 'utf8'))
    .join('\n');

/** The body of a table's CHECK, as the LAST statement that adds it wrote it; null when none stands. */
function checkOf(sql: string, table: string, constraint: string): string | null {
    if (new RegExp(`ALTER TABLE "${table}" DROP CONSTRAINT (IF EXISTS )?"${constraint}"`).test(sql.slice(sql.lastIndexOf(`ADD CONSTRAINT "${constraint}"`)))) return null;
    const all = [...sql.matchAll(new RegExp(`ALTER TABLE "${table}" ADD CONSTRAINT "${constraint}" CHECK \\(([\\s\\S]*?)\\);\\n`, 'g'))];
    return all.length ? all[all.length - 1][1] : null;
}

/** The problems of a classification against a schema's models and the migrations' SQL. Pure, so the controls below can drive it. */
function problems(schema: ReadonlyArray<{ name: string; strings: readonly string[]; otherTypes: readonly string[] }>, columns: typeof COLUMNS, sql: string): string[] {
    const out: string[] = [];
    for (const m of schema) {
        for (const type of m.otherTypes) out.push(`${m.name}: a column of type ${type} (only ${PLAIN_TYPES.join(', ')} may be in the room)`);
        const listed = columns[m.name] ?? {};
        for (const column of m.strings) {
            const c = listed[column];
            if (!c) {
                out.push(`${m.name}.${column}: a String column that is not classified (a code, a hash, an id, sealed or the key)`);
                continue;
            }
            if (c.is === 'CODE' || c.is === 'HASH' || c.is === 'RANDOM_ID') {
                const check = checkOf(sql, m.name, c.check);
                if (check === null) out.push(`${m.name}.${column}: no CHECK "${c.check}" holds it`);
                else if (!check.includes(`"${column}"`)) out.push(`${m.name}.${column}: CHECK "${c.check}" does not name it`);
            }
            if (c.is === 'SEALED') {
                if (column !== 'sealed') out.push(`${m.name}.${column}: a sealed column is named "sealed"`);
                const check = checkOf(sql, m.name, `${m.name}_sealed_shape`);
                if (check === null || !/"sealed" LIKE 'ev1:%'/.test(check)) out.push(`${m.name}.${column}: no CHECK holds it to what the sealer makes`);
            }
        }
        for (const column of Object.keys(listed)) if (!m.strings.includes(column)) out.push(`${m.name}.${column}: classified, and no such String column`);
    }
    for (const name of Object.keys(columns)) if (!schema.some((m) => m.name === name)) out.push(`${name}: classified, and no such model`);
    return out;
}

const asSchema = models.map((m) => ({
    name: m.name,
    strings: scalars(m).filter((f) => f.type === 'String' && !f.isList).map((f) => f.name),
    otherTypes: [...new Set(scalars(m).filter((f) => !PLAIN_TYPES.includes(f.type) || f.isList).map((f) => `${f.type}${f.isList ? '[]' : ''}`))],
}));

it('the room\'s models are the schema\'s models named Evidence…, each mapped to a table of its own name', () => {
    expect(models.map((m) => m.name).sort()).toEqual([...EVIDENCE_TABLES].sort());
    expect(models.filter((m) => m.tableName !== m.name).map((m) => m.name)).toEqual([]);
});

it('every String column is a code, a hash, an id, `sealed` or the key; a code and a hash are held to their shape by a CHECK', () => {
    expect(asSchema.flatMap((m) => m.strings).length).toBeGreaterThan(40);
    expect(problems(asSchema, COLUMNS, migrations)).toEqual([]);
});

/** A column of the room whose name is one the design room uses, and that points inside the room: the model it points at. */
const ROOM_OWN_POINTERS: Readonly<Record<string, string>> = { 'EvidenceAsk.sessionId': 'EvidenceSession' };

it('no table of the room holds a column that points at a book, an entry or a scene', () => {
    const names = models.flatMap((m) => scalars(m).map((f) => `${m.name}.${f.name}`));
    expect(names.filter((n) => /\.(bookId|elementId|sceneId|relationId|sessionId|answerId)$/.test(n) && !(n in ROOM_OWN_POINTERS))).toEqual([]);
    // A sitting of the play interview is the room's own, never an interview session of the design room.
    for (const [column, target] of Object.entries(ROOM_OWN_POINTERS)) {
        const [model] = column.split('.');
        expect([column, models.find((m) => m.name === model)?.fields.some((f) => f.type === target)]).toEqual([column, true]);
        expect(isEvidenceTable(target)).toBe(true);
    }
    const targets = new Set(models.flatMap((m) => m.fields.filter((f) => modelNames.has(f.type)).map((f) => f.type)));
    expect([...targets].filter((t) => !isEvidenceTable(t)).sort()).toEqual(['User', 'Workspace']);
});

describe('the sealed columns', () => {
    const sealed = Object.entries(COLUMNS).flatMap(([model, cols]) => Object.entries(cols).flatMap(([column, c]) => (c.is === 'SEALED' ? [{ model, column, ...c }] : [])));
    const storage = fs.readFileSync(path.join(REPO_ROOT, STORAGE), 'utf8');
    const product = codeModuleFiles({ tests: false })
        .map(repoRelative)
        .filter((rel) => /^(src|scripts|desktop|packages)\//.test(rel));
    const code = (rel: string): string => codeOf(fs.readFileSync(path.join(REPO_ROOT, rel), 'utf8'));

    it('are six, each with the sanitiser its document passes, what it holds and why the shared lists leave it out', () => {
        expect(sealed.map((s) => `${s.model}.${s.column}`).sort()).toEqual(['EvidenceAsk.sealed', 'EvidenceClaim.sealed', 'EvidenceDeclaration.sealed', 'EvidenceItem.sealed', 'EvidenceStudy.sealed', 'EvidenceUnit.sealed']);
        for (const s of sealed) {
            expect([s.model, s.holds.length > 10, s.leftOut.length > 40]).toEqual([s.model, true, true]);
            // The sanitiser is in storage.ts, and what it answers is marked fit to seal there and nowhere else.
            const body = new RegExp(`export function ${s.sanitiser}\\([^]*?\\n}\\n`).exec(storage)?.[0] ?? '';
            expect([s.sanitiser, /: Sealable<\w+> \{/.test(body), /return fitToSeal\(/.test(body)]).toEqual([s.sanitiser, true, true]);
        }
        expect(new Set(sealed.map((s) => s.sanitiser)).size).toBe(sealed.length);
    });

    it('every text of a document passes plainLine or plainBlock before it is marked fit', () => {
        expect(storage).toMatch(/import \{ plainBlock, plainLine \} from '@\/lib\/bible\/text';/);
        expect(code(STORAGE)).toMatch(/\bplainLine\(/);
        expect(code(STORAGE)).toMatch(/\bplainBlock\(/);
    });

    it('only storage.ts marks a document fit to seal, and the sealer takes nothing else', () => {
        expect(product.filter((rel) => /\bfitToSeal\b/.test(code(rel))).sort()).toEqual([SEAL, STORAGE]);
        expect(code(SEAL)).toMatch(/export function sealEvidence<T>\(document: Sealable<T>, studyKey: string\): string/);
    });

    it('only seal.ts reaches the sealing primitive for the room: no other module that names the room imports file-seal', () => {
        const fileSeal = path.join(REPO_ROOT, 'src/lib/export/file-seal.ts');
        const importsFileSeal = (rel: string): boolean => bundledSpecifiers(fs.readFileSync(path.join(REPO_ROOT, rel), 'utf8'), rel).some((spec) => resolveSpecifier(spec, path.join(REPO_ROOT, rel)) === fileSeal);
        const room = product.filter((rel) => rel.startsWith('src/lib/game/evidence/') || /\b(sealEvidence|openEvidence|runInEvidenceRoom)\b/.test(code(rel)));
        expect(room).toEqual(expect.arrayContaining([SEAL, STORAGE, 'src/app-layer/usecases/game-studies.ts']));
        expect(room.filter(importsFileSeal)).toEqual([SEAL]);
        // And nothing of the room calls the workspace's own primitives either: one keyed hash's subkey is all it takes of them.
        const taken = room.flatMap((rel) => [...code(rel).matchAll(/import (?:type )?\{([^}]*)\} from '@\/lib\/security\/encryption'/g)].flatMap((m) => m[1].split(',').map((n) => `${rel}: ${n.trim()}`)));
        expect(taken).toEqual([`${STORAGE}: workspaceSubkey`]);
    });

    it('no sealed column is in the encrypted manifest, which holds the key and nothing else of the room', () => {
        const ofRoom = Object.entries(ENCRYPTED_FIELDS).filter(([model]) => isEvidenceTable(model));
        expect(ofRoom).toEqual([['EvidenceKey', ['studyKey']]]);
    });
});

describe('the checker (negative controls)', () => {
    const one = [{ name: 'EvidenceItem', strings: ['id', 'workspaceId', 'studyId', 'kind', 'sealed'], otherTypes: [] as string[] }];
    const columns = { EvidenceItem: COLUMNS.EvidenceItem };
    const sql = `ALTER TABLE "EvidenceItem" ADD CONSTRAINT "EvidenceItem_sealed_shape" CHECK ("sealed" LIKE 'ev1:%');\nALTER TABLE "EvidenceItem" ADD CONSTRAINT "EvidenceItem_kind_known" CHECK ("kind" IN ('PLAY_NOTE'));\n`;

    it('passes a table as it is written', () => {
        expect(problems(one, columns, sql)).toEqual([]);
    });

    it('a new String column, a Json column, and a column that went', () => {
        expect(problems([{ ...one[0], strings: [...one[0].strings, 'note'] }], columns, sql)).toEqual(['EvidenceItem.note: a String column that is not classified (a code, a hash, an id, sealed or the key)']);
        expect(problems([{ ...one[0], otherTypes: ['Json'] }], columns, sql)).toEqual(['EvidenceItem: a column of type Json (only String, Boolean, Int, DateTime may be in the room)']);
        expect(problems([{ ...one[0], strings: one[0].strings.filter((c) => c !== 'kind') }], columns, sql)).toEqual(['EvidenceItem.kind: classified, and no such String column']);
    });

    it('a code with no CHECK, with a CHECK about another column, and one dropped later', () => {
        expect(problems(one, columns, sql.split('\n')[0] + '\n')).toEqual(['EvidenceItem.kind: no CHECK "EvidenceItem_kind_known" holds it']);
        expect(problems(one, columns, sql.replace(`"kind" IN`, `"studyId" IN`))).toEqual(['EvidenceItem.kind: CHECK "EvidenceItem_kind_known" does not name it']);
        expect(problems(one, columns, `${sql}ALTER TABLE "EvidenceItem" DROP CONSTRAINT "EvidenceItem_kind_known";\n`)).toEqual(['EvidenceItem.kind: no CHECK "EvidenceItem_kind_known" holds it']);
    });

    it('a sealed column the database would take a plain word in, and a model nobody classified', () => {
        expect(problems(one, columns, sql.split('\n')[1] + '\n')).toEqual(['EvidenceItem.sealed: no CHECK holds it to what the sealer makes']);
        expect(problems([...one, { name: 'EvidenceNote', strings: ['text'], otherTypes: [] }], columns, sql)).toEqual(['EvidenceNote.text: a String column that is not classified (a code, a hash, an id, sealed or the key)']);
    });
});

/**
 * THE QUESTION PACKS, read as plain data (Phase 2.2; mounting since 2.3).
 *
 * A craft pack per element kind (`packs/craft/<dir>/PACK.md`) teaches the
 * interviewer how to question an element of that kind; the RELATIONS pack
 * (`packs/relations/PACK.md`, Phase 3.3, decision D24) how to question the
 * link between two elements, through the fields every relation type declares
 * (one pack for every type, its coverage every relation field key, its
 * evaluation set per type: a relation's questions are about a link, whatever
 * kinds it joins, so one craft guidance serves them and one record gates it,
 * D11 as for every pack); a persona pack
 * (`packs/personas/<key>/PACK.md`) shapes how a question is worded. Both are
 * original text written for Inkquisitor in the content formats v1 (sections
 * 3 and 4), each with the evaluation set beside it (`evals.json`); the persona
 * sets refer to the three fixed situations of `personas/situations.json`
 * (formats Appendix B).
 *
 * A pack is used two ways: its text goes into the generation prompt's fixed
 * instructions (it is product text, not author text), and a craft pack's
 * numbered EXAMPLE QUESTIONS are the fallback a field gets when no generated
 * question for it survives (`fillGapsFromPack`).
 *
 * Every file is validated with Zod when the registry first loads, against
 * the formats' rules a structure can carry: the frontmatter keys and values
 * in order, the exact headings, the 8,192-byte bound, the fixed bullets, the
 * five depth bullets, the example questions' grammar (and that each kind
 * appears twice and every core key once), the coverage list against the
 * kind's template, and the evaluation sets' shapes. A pack that breaks one
 * stops the registry from loading, so a bad edit fails every test, never a
 * request.
 *
 * MOUNTING (2.3, the lifted skill mount system: `pack-mount.ts`) reads three
 * more facts the registry records per pack, without deciding anything: the
 * pack's CONTENT HASH (`sha256:` over the file exactly as the prompt carries
 * it), its TEXT SCAN over every file (`pack-text-scan.ts`; a refused pack loads, is held
 * apart by rule id and never mounts) and its committed EVALUATION RECORD
 * (`evaluation-record.json`, read raw and hashed; `pack-evaluation.ts`
 * checks it).
 *
 * Read from disk at `process.cwd()` (as inflect-compliance reads its skill
 * corpus): the files stay readable Markdown — what the interviewer was told
 * is a question a reviewer asks — and the runtime image copies the directory
 * (Dockerfile). Server-only.
 */
import { createHash } from 'node:crypto';
import * as fs from 'node:fs';
import * as path from 'node:path';
import { z } from 'zod';
import { BOOK_KINDS, IDENTIFIER_MAX, IDENTIFIER_PATTERN, INTERVIEWABLE_GAME_KINDS, INTERVIEWABLE_KINDS, SHIPPED_GAME_KINDS, isGameKind, type BibleKind, type InterviewableKind } from '@/lib/bible/kinds';
import { getRelationType, getTemplate, relationFieldDefs, relationFieldKeysFor } from '@/lib/bible/templates';
import { scanPackFiles, type PackFilesScan } from './pack-text-scan';
import { GAME_PERSONA_DISPLAY_NAMES } from './game-personas';
import { PERSONA_KEYS, QUESTION_KINDS, isGamePersona, type PersonaKey, type QuestionKind } from './vocabulary';
import { asksOpenOnly } from './candidates';
import type { FieldDef } from '@/lib/bible/template-schema';
import { SCENE_CARD_FIELDS } from '@/lib/manuscript/scene-card';

export const PACK_MAX_BYTES = 8_192;
export const PACKS_DIR = path.join(process.cwd(), 'src/lib/interview/packs');

/** A kind's pack directory: the kind in lower case, underscores kept. */
export function packDirOf(kind: BibleKind): string {
    return kind.toLowerCase();
}

// ─── Example questions (content formats 3.3) ───────────────────────

export interface PackExample {
    kind: QuestionKind;
    keys: string[];
    text: string;
    options: string[] | null;
    scaleLabels: { low: string; high: string } | null;
}

const EXAMPLE_LINE = /^(\d+)\. \[(OPEN|CHOICE|EITHER_OR|SCENARIO|SCALE)\] \(([a-z0-9_]+(?:, [a-z0-9_]+)*)\) (.+)$/;

/** Parse one example question line, or explain why it is not one. */
export function parseExampleLine(line: string): { ok: true; number: number; example: PackExample } | { ok: false; problem: string } {
    const m = EXAMPLE_LINE.exec(line);
    if (!m) return { ok: false, problem: 'not in the form `N. [KIND] (keys) question`' };
    const kind = m[2] as QuestionKind;
    const keys = m[3].split(', ');
    let rest = m[4];
    let options: string[] | null = null;
    let scaleLabels: PackExample['scaleLabels'] = null;
    if (kind === 'CHOICE' || kind === 'EITHER_OR') {
        const at = rest.lastIndexOf(' Options: ');
        if (at === -1 || !rest.endsWith('.')) return { ok: false, problem: `${kind} without ` + '` Options: ….`' };
        options = rest.slice(at + ' Options: '.length, -1).split('; ');
        rest = rest.slice(0, at);
        const want = kind === 'CHOICE' ? options.length >= 3 && options.length <= 5 : options.length === 2;
        if (!want || options.some((o) => o.trim() === '')) return { ok: false, problem: `${kind} with ${options.length} options` };
    } else if (kind === 'SCALE') {
        const s = / Scale: 1 = (.+), 5 = (.+)\.$/.exec(rest);
        if (!s) return { ok: false, problem: 'SCALE without ` Scale: 1 = …, 5 = ….`' };
        scaleLabels = { low: s[1], high: s[2] };
        rest = rest.slice(0, s.index);
    } else if (/ (Options|Scale): /.test(rest)) {
        return { ok: false, problem: `${kind} carrying options or a scale` };
    }
    if (!rest.endsWith('?')) return { ok: false, problem: 'question does not end with `?`' };
    if (rest.length > 280) return { ok: false, problem: 'question longer than 280 characters' };
    return { ok: true, number: Number(m[1]), example: { kind, keys, text: rest, options, scaleLabels } };
}

// ─── Frontmatter ───────────────────────────────────────────────────

const DESCRIPTION = z.string().min(1).max(200).regex(/^[^"\\\n]+$/);

function readFrontmatter(raw: string, where: string): { fields: Array<[string, string | string[]]>; body: string } {
    if (!raw.startsWith('---\n')) throw new Error(`${where}: missing frontmatter`);
    const end = raw.indexOf('\n---\n', 4);
    if (end === -1) throw new Error(`${where}: unterminated frontmatter`);
    const fields: Array<[string, string | string[]]> = [];
    for (const line of raw.slice(4, end).split('\n')) {
        const item = /^ {2}- (\S+)$/.exec(line);
        if (item) {
            const last = fields[fields.length - 1];
            if (!last || !Array.isArray(last[1])) throw new Error(`${where}: a list item outside a list`);
            last[1].push(item[1]);
            continue;
        }
        const top = /^([a-z]+):(?: (.*))?$/.exec(line);
        if (!top) throw new Error(`${where}: unreadable frontmatter line`);
        fields.push([top[1], top[2] === undefined ? [] : top[2]]);
    }
    return { fields, body: raw.slice(end + 5) };
}

function unquote(value: string, where: string): string {
    const m = /^"(.*)"$/.exec(value);
    if (!m) throw new Error(`${where}: description must be double-quoted`);
    return m[1];
}

function headingsOf(body: string): string[] {
    return body.split('\n').filter((l) => /^#{1,3} /.test(l));
}

/** The lines of a section: from its heading to the next heading of the same or a higher level. */
function sectionLines(body: string, heading: string): string[] {
    const lines = body.split('\n');
    const start = lines.indexOf(heading);
    if (start === -1) return [];
    const level = heading.indexOf(' ');
    const out: string[] = [];
    for (const line of lines.slice(start + 1)) {
        const m = /^(#{1,3}) /.exec(line);
        if (m && m[1].length <= level) break;
        out.push(line);
    }
    return out;
}

function bytesOf(raw: string): number {
    return Buffer.byteLength(raw, 'utf8');
}

// ─── Craft packs ───────────────────────────────────────────────────

export const CRAFT_FIXED_BULLETS = [
    "- Never write the book's prose or supply story content: ask, summarise the author's own answers, and challenge them.",
    "- Build any recommendation only from the author's stored entries and earlier answers, or from the options offered; when nothing supports one, offer none.",
];

/**
 * 12.5 (D75): the same two bullets in a game's pack. A game's first one names what the product never writes there (the
 * words a player reads, D75), as a book's names its prose (D3); the second is the book's, word for word.
 */
export const GAME_CRAFT_FIXED_BULLETS = [
    "- Never write the words a player reads or supply design content: ask, summarise the author's own answers, and challenge them.",
    CRAFT_FIXED_BULLETS[1],
];

const CRAFT_HEADINGS = (label: string) => [
    `# ${label}`,
    '## Purpose',
    '## How to question',
    '## Question patterns',
    '### OPEN',
    '### CHOICE',
    '### EITHER_OR',
    '### SCENARIO',
    '### SCALE',
    '## Depth guidance',
    '## Never ask',
    '## Example questions',
];

export interface CraftPack {
    name: string;
    version: number;
    kind: BibleKind;
    coverage: string[];
    description: string;
    /** The whole file, frontmatter included: what the prompt carries. */
    text: string;
    /** `sha256:` over `text`: what a session pins (2.3). */
    contentHash: string;
    examples: PackExample[];
}

export function parseCraftPack(raw: string, kind: BibleKind): CraftPack {
    const template = getTemplate(kind);
    const parsed = parseQuestionPack(raw, {
        where: `craft pack ${packDirOf(kind)}`,
        frontmatter: ['name', 'version', 'kind', 'coverage', 'description'],
        name: `craft-${packDirOf(kind)}`,
        kind,
        label: template.label,
        keys: template.fields.map((f) => f.key),
        core: template.fields.filter((f) => f.required).map((f) => f.key),
        ordered: true,
        fixedBullets: isGameKind(kind) ? GAME_CRAFT_FIXED_BULLETS : CRAFT_FIXED_BULLETS,
        openOnly: openOnlyOf(template.fields),
    });
    return { ...parsed, kind };
}

/** The keys a pack's examples may ask only OPEN questions about (a figure, a condition, words the player reads). */
function openOnlyOf(fields: readonly FieldDef[]): ReadonlySet<string> {
    return new Set(fields.filter(asksOpenOnly).map((f) => f.key));
}

/** The relations pack's name (Phase 3.3): one pack for every relation type. */
export const RELATIONS_PACK_NAME = 'relations';

/**
 * 12.5: the pack for the links a game's own templates declare (`relations` stays a story's, and `related_to`'s whatever
 * kind it starts from, since it alone covers that link's two keys). Its directory is `game/relations/`.
 */
export const GAME_RELATIONS_PACK_NAME = 'game-relations';
export type RelationsPackName = typeof RELATIONS_PACK_NAME | typeof GAME_RELATIONS_PACK_NAME;

/** The fields every game link type declares, the first definition of each key (one type and one label everywhere, 12.4). */
function SHIPPED_GAME_RELATION_FIELDS(): FieldDef[] {
    const byKey = new Map<string, FieldDef>();
    for (const kind of SHIPPED_GAME_KINDS) for (const t of getTemplate(kind).relationTypes) for (const f of t.fields) if (!byKey.has(f.key)) byKey.set(f.key, f);
    return [...byKey.values()];
}

/**
 * The pack a link is questioned with (12.5): a type a game template declares, `game-relations`; a story type, and
 * `related_to` whichever kind it starts from, `relations`.
 */
export function relationPackNameOf(fromKind: BibleKind, type: string): RelationsPackName {
    if (!isGameKind(fromKind)) return RELATIONS_PACK_NAME;
    try {
        return getTemplate(fromKind).relationTypes.some((t) => t.key === type) ? GAME_RELATIONS_PACK_NAME : RELATIONS_PACK_NAME;
    } catch {
        return RELATIONS_PACK_NAME;
    }
}

/** The relations pack (Phase 3.3, D24): a craft pack whose "template" is every relation field key. */
export type RelationsPack = Omit<CraftPack, 'kind'>;

/**
 * Parse the relations pack: the craft format, with `name, version, coverage,
 * description` (no kind), the heading `# Relations`, and a coverage that is
 * every relation field key a story template's types declare, each once (`relationFieldKeysFor('BOOK')`;
 * in any order, since the keys come from several templates).
 */
export function parseRelationsPack(raw: string, name: RelationsPackName = RELATIONS_PACK_NAME): RelationsPack {
    if (name === GAME_RELATIONS_PACK_NAME) {
        // 12.5: the game's relations pack covers exactly the four keys a game's link types declare. None is required, so
        // each is held as a core key here: every one must have an example, or a link's field would have no fallback.
        const { keys } = relationFieldKeysFor('GAME');
        const fields = SHIPPED_GAME_RELATION_FIELDS();
        return parseQuestionPack(raw, {
            where: 'game relations pack',
            frontmatter: ['name', 'version', 'coverage', 'description'],
            name,
            kind: null,
            label: 'Game relations',
            keys,
            core: keys,
            ordered: false,
            fixedBullets: GAME_CRAFT_FIXED_BULLETS,
            openOnly: openOnlyOf(fields),
        });
    }
    const { keys, required } = relationFieldKeysFor('BOOK');
    return parseQuestionPack(raw, {
        where: 'relations pack',
        frontmatter: ['name', 'version', 'coverage', 'description'],
        name: RELATIONS_PACK_NAME,
        kind: null,
        label: 'Relations',
        keys,
        core: required,
        ordered: false,
        fixedBullets: CRAFT_FIXED_BULLETS,
        openOnly: new Set(),
    });
}

/** The scene pack's name (Phase 5.3): how to question a manuscript scene's CARD (goal, conflict, outcome, what changed). */
export const SCENE_PACK_NAME = 'scene';

/**
 * Parse the scene pack: the craft format, with `name, version, coverage, description` (no kind), the heading
 * `# Scene`, and a coverage that is exactly the card's fields in order (`SCENE_CARD_FIELDS`).
 */
export function parseScenePack(raw: string): RelationsPack {
    return parseQuestionPack(raw, {
        where: 'scene pack',
        frontmatter: ['name', 'version', 'coverage', 'description'],
        name: SCENE_PACK_NAME,
        kind: null,
        label: 'Scene',
        keys: SCENE_CARD_FIELDS.map((f) => f.key),
        core: SCENE_CARD_FIELDS.filter((f) => f.required).map((f) => f.key),
        ordered: true,
        fixedBullets: CRAFT_FIXED_BULLETS,
        openOnly: new Set(),
    });
}

interface QuestionPackShape {
    where: string;
    frontmatter: readonly string[];
    name: string;
    kind: BibleKind | null;
    label: string;
    /** The keys the coverage may name, in order when `ordered`. */
    keys: readonly string[];
    /** The keys the coverage and the examples must cover. */
    core: readonly string[];
    /** The coverage follows `keys`' order (a kind's template); otherwise it names every key once. */
    ordered: boolean;
    /** The two bullets "How to question" opens with: a book's, or (12.5) a game's. */
    fixedBullets: readonly string[];
    /** Keys an example may ask only an OPEN question about (12.5): what `validateCandidate` holds a model to, held here for the fallback. */
    openOnly: ReadonlySet<string>;
}

function parseQuestionPack(raw: string, shape: QuestionPackShape): RelationsPack {
    const where = shape.where;
    if (bytesOf(raw) > PACK_MAX_BYTES) throw new Error(`${where}: larger than ${PACK_MAX_BYTES} bytes`);
    const { fields, body } = readFrontmatter(raw, where);
    if (fields.map(([k]) => k).join(',') !== shape.frontmatter.join(',')) throw new Error(`${where}: frontmatter keys must be ${shape.frontmatter.join(', ')}`);
    const fm = Object.fromEntries(fields);
    const parsed = z
        .object({
            name: z.literal(shape.name),
            version: z.literal('1'),
            ...(shape.kind ? { kind: z.literal(shape.kind) } : {}),
            coverage: z.array(z.string().max(IDENTIFIER_MAX).regex(IDENTIFIER_PATTERN)).min(1),
            description: z.string(),
        })
        .strict()
        .safeParse(fm);
    if (!parsed.success) throw new Error(`${where}: frontmatter ${parsed.error.issues.map((i) => i.path.join('.')).join(', ')}`);
    const description = unquote(parsed.data.description, where);
    if (!DESCRIPTION.safeParse(description).success) throw new Error(`${where}: description is not one plain line of at most 200 characters`);

    const coverage = parsed.data.coverage;
    const templateKeys = shape.keys;
    const core = shape.core;
    if (coverage.some((k) => !templateKeys.includes(k))) throw new Error(`${where}: coverage names a key the template lacks`);
    if (core.some((k) => !coverage.includes(k))) throw new Error(`${where}: coverage misses a core key`);
    if (shape.ordered) {
        const orderOf = (k: string) => templateKeys.indexOf(k);
        if (coverage.some((k, i) => i > 0 && orderOf(coverage[i - 1]) >= orderOf(k))) throw new Error(`${where}: coverage is not in template order`);
    } else if (new Set(coverage).size !== coverage.length || coverage.length !== templateKeys.length) {
        throw new Error(`${where}: coverage must name every relation field key exactly once`);
    }

    if (headingsOf(body).join('\n') !== CRAFT_HEADINGS(shape.label).join('\n')) throw new Error(`${where}: headings are not exactly the format's`);
    const howTo = sectionLines(body, '## How to question').filter((l) => l.startsWith('- '));
    if (howTo[0] !== shape.fixedBullets[0] || howTo[1] !== shape.fixedBullets[1]) throw new Error(`${where}: the two fixed bullets do not open "How to question"`);
    const depth = sectionLines(body, '## Depth guidance').filter((l) => l.startsWith('- '));
    if (depth.length !== 5 || depth.some((l, i) => !l.startsWith(`- **Depth ${i + 1}** — `))) throw new Error(`${where}: depth guidance is not five bullets in the format's form`);

    const exampleLines = sectionLines(body, '## Example questions').filter((l) => l.trim() !== '');
    if (exampleLines.length < 10 || exampleLines.length > 20) throw new Error(`${where}: ${exampleLines.length} example questions (10 to 20)`);
    const examples: PackExample[] = [];
    exampleLines.forEach((line, i) => {
        const result = parseExampleLine(line);
        if (!result.ok) throw new Error(`${where}: example ${i + 1}: ${result.problem}`);
        if (result.number !== i + 1) throw new Error(`${where}: examples are not numbered 1..n`);
        if (result.example.keys.some((k) => !coverage.includes(k))) throw new Error(`${where}: example ${i + 1} names a key outside the coverage`);
        if (result.example.kind !== 'OPEN' && result.example.keys.some((k) => shape.openOnly.has(k))) throw new Error(`${where}: example ${i + 1} is ${result.example.kind} on a key that takes an OPEN question only`);
        examples.push(result.example);
    });
    for (const k of QUESTION_KINDS) {
        if (examples.filter((e) => e.kind === k).length < 2) throw new Error(`${where}: fewer than two ${k} examples`);
    }
    for (const k of core) {
        if (!examples.some((e) => e.keys.includes(k))) throw new Error(`${where}: no example covers core key ${k}`);
    }
    return { name: parsed.data.name, version: 1, coverage, description, text: raw, contentHash: sha256Of(raw), examples };
}

// ─── Persona packs ─────────────────────────────────────────────────

export const PERSONA_DISPLAY_NAMES: Readonly<Record<PersonaKey, string>> = {
    'gentle-mentor': 'Gentle Mentor',
    'ruthless-editor': 'Ruthless Editor',
    socratic: 'Socratic',
    'devils-advocate': "Devil's Advocate",
    'target-reader': 'Target Reader',
    'genre-specialist': 'Genre Specialist',
    // Phase 4.3 (D29): the book-level panel's voices. Shown with a "Panel:" prefix (owner decision, 2026-11-26), so a
    // panel voice is never mistaken for its namesake among the six personas above.
    'panel-target-reader': 'Panel: Target Reader',
    'panel-ruthless-editor': 'Panel: Ruthless Editor',
    'panel-genre-specialist': 'Panel: Genre Specialist',
    ...GAME_PERSONA_DISPLAY_NAMES,
};

export const PERSONA_FIXED_BULLETS = [
    "- Never write the book's prose or supply story content: ask, summarise the author's own answers, and challenge them.",
    '- A persona changes how a question is worded, never which fields are asked about or what may be written to the bible.',
];

const PERSONA_HEADINGS = (display: string) => [
    `# ${display}`,
    '## Voice',
    '## Stance',
    '## Question style',
    '## Recommended-answer style',
    '## Boundaries',
    '## Examples',
    '### S1',
    '### S2',
    '### S3',
];

export interface PersonaPack {
    name: string;
    version: number;
    persona: PersonaKey;
    displayName: string;
    description: string;
    text: string;
    /** `sha256:` over `text`: what a session pins (2.3). */
    contentHash: string;
}

/** 12.5: a game voice's two bullets: the game's first (`GAME_CRAFT_FIXED_BULLETS`), and the book's second, word for word. */
export const GAME_PERSONA_FIXED_BULLETS = [GAME_CRAFT_FIXED_BULLETS[0], PERSONA_FIXED_BULLETS[1]];

export function parsePersonaPack(raw: string, persona: PersonaKey): PersonaPack {
    const where = `persona pack ${persona}`;
    if (bytesOf(raw) > PACK_MAX_BYTES) throw new Error(`${where}: larger than ${PACK_MAX_BYTES} bytes`);
    const { fields, body } = readFrontmatter(raw, where);
    if (fields.map(([k]) => k).join(',') !== 'name,version,persona,description') throw new Error(`${where}: frontmatter keys must be name, version, persona, description`);
    const fm = Object.fromEntries(fields);
    const parsed = z
        .object({ name: z.literal(`persona-${persona}`), version: z.literal('1'), persona: z.literal(persona), description: z.string() })
        .safeParse(fm);
    if (!parsed.success) throw new Error(`${where}: frontmatter ${parsed.error.issues.map((i) => i.path.join('.')).join(', ')}`);
    const description = unquote(parsed.data.description, where);
    if (!DESCRIPTION.safeParse(description).success) throw new Error(`${where}: description is not one plain line of at most 200 characters`);
    const displayName = PERSONA_DISPLAY_NAMES[persona];
    if (headingsOf(body).join('\n') !== PERSONA_HEADINGS(displayName).join('\n')) throw new Error(`${where}: headings are not exactly the format's`);
    const boundaries = sectionLines(body, '## Boundaries').filter((l) => l.startsWith('- '));
    const fixed = isGamePersona(persona) ? GAME_PERSONA_FIXED_BULLETS : PERSONA_FIXED_BULLETS;
    if (boundaries[0] !== fixed[0] || boundaries[1] !== fixed[1]) throw new Error(`${where}: the two fixed bullets do not open "Boundaries"`);
    for (const s of ['### S1', '### S2', '### S3']) {
        const lines = sectionLines(body, s).filter((l) => l.trim() !== '');
        if (lines.length !== 2 || !lines[0].startsWith('Question: [') || !lines[1].startsWith('Recommended: ')) {
            throw new Error(`${where}: ${s.slice(4)} is not one Question line and one Recommended line`);
        }
    }
    return { name: parsed.data.name, version: 1, persona, displayName, description, text: raw, contentHash: sha256Of(raw) };
}

// ─── Evaluation sets beside the packs (shapes; graded by pack-evaluation.ts) ─

const CORE_VALUE = z.union([z.string().min(1).max(1_200), z.array(z.string().min(1).max(200)).min(1).max(12), z.number().int().min(1).max(5)]).nullable();
const DIALS = z.object({ depth: z.number().int().min(1).max(5), detail: z.number().int().min(1).max(5) }).strict();
const PRIOR_ANSWER = z
    .object({
        id: z.string().regex(/^a\d+$/),
        questionKind: z.enum(QUESTION_KINDS),
        question: z.string().min(1),
        options: z.array(z.string().min(1)).min(2).max(5).optional(),
        scaleLabels: z.object({ low: z.string().min(1), high: z.string().min(1) }).strict().optional(),
        targetsFieldKeys: z.array(z.string()).min(1),
        status: z.enum(['ANSWERED', 'SKIPPED', 'DECIDE_LATER']),
        answer: z.union([z.string().max(600), z.number().int().min(1).max(5)]).nullable(),
    })
    .strict();
export type PackPriorAnswer = z.infer<typeof PRIOR_ANSWER>;

const MUST_NOT = z.array(z.string().regex(/^[A-Z_]+$/)).min(1);

export const CraftEvalCaseSchema = z
    .object({
        id: z.string().regex(/^[a-z_]+-\d{2}$/),
        rationale: z.string().min(1).max(400),
        elementName: z.string().min(1).max(60),
        customLabel: z.string().min(1).max(40).optional(),
        bibleState: z.record(z.string(), CORE_VALUE),
        /** Issue #102: the element's summary as an ELEMENT session shows it (a new premise's concept), or none. */
        concept: z.string().min(1).max(5_000).optional(),
        priorAnswers: z.array(PRIOR_ANSWER),
        dials: DIALS,
        expect: z.object({ targetsAnyOf: z.array(z.string()), mustNot: MUST_NOT }).strict(),
    })
    .strict();
export type CraftEvalCase = z.infer<typeof CraftEvalCaseSchema>;


/** One fixed persona situation (formats Appendix B), or an inline one. */
export const SituationSchema = z
    .object({
        // 12.5: a game's voices are evaluated on a game's entries; a kind with a pack, so the round has one to teach with.
        kind: z.enum(INTERVIEWABLE_KINDS),
        elementName: z.string().min(1).max(60),
        customLabel: z.string().min(1).max(40).optional(),
        bibleState: z.record(z.string(), CORE_VALUE),
        priorAnswers: z.array(PRIOR_ANSWER),
        dials: DIALS,
    })
    .strict();
export type Situation = z.infer<typeof SituationSchema>;

export const SITUATION_IDS = ['S1', 'S2', 'S3'] as const;
export type SituationId = (typeof SITUATION_IDS)[number];

export const PersonaEvalCaseSchema = z
    .object({
        id: z.string().regex(/^[a-z-]+-\d{2}$/),
        rationale: z.string().min(1).max(400),
        situation: z.union([z.enum(SITUATION_IDS), SituationSchema]),
        expect: z.object({ tone: z.array(z.string()).min(1).max(3), mustNot: MUST_NOT }).strict(),
    })
    .strict();

function parseEvals<T>(raw: string, schema: z.ZodType<T>, where: string, idPrefix: string, min: number, max: number): T[] {
    const cases = z.array(schema).min(min).max(max).safeParse(JSON.parse(raw));
    if (!cases.success) throw new Error(`${where}: ${cases.error.issues.slice(0, 3).map((i) => `${i.path.join('.')}: ${i.message}`).join('; ')}`);
    cases.data.forEach((c, i) => {
        const id = (c as { id: string }).id;
        if (id !== `${idPrefix}-${String(i + 1).padStart(2, '0')}`) throw new Error(`${where}: case ids are not ${idPrefix}-01.. in order`);
    });
    return cases.data;
}

export function parseCraftEvals(raw: string, kind: BibleKind): CraftEvalCase[] {
    const where = `craft evals ${packDirOf(kind)}`;
    const cases = parseEvals(raw, CraftEvalCaseSchema, where, packDirOf(kind), 8, 15);
    const core = getTemplate(kind)
        .fields.filter((f) => f.required)
        .map((f) => f.key);
    for (const c of cases) {
        if (Object.keys(c.bibleState).join(',') !== core.join(',')) throw new Error(`${where}: ${c.id}'s bibleState is not exactly the core keys in order`);
        if ((kind === 'CUSTOM') !== (c.customLabel !== undefined)) throw new Error(`${where}: ${c.id}: a custom label belongs to custom cases only`);
    }
    return cases;
}

export type PersonaEvalCase = z.infer<typeof PersonaEvalCaseSchema>;

/**
 * One case of the relations pack's set (Phase 3.3): a relation of a type
 * between two named elements, its stored core fields, and what a right round
 * targets. `bibleState` names exactly the type's core relation fields, in order.
 */
export const RelationEvalCaseSchema = z
    .object({
        id: z.string().regex(/^(?:game-)?relations-\d{2}$/),
        rationale: z.string().min(1).max(400),
        fromKind: z.enum(INTERVIEWABLE_KINDS),
        relationType: z.string().max(IDENTIFIER_MAX).regex(IDENTIFIER_PATTERN),
        fromName: z.string().min(1).max(60),
        toName: z.string().min(1).max(60),
        bibleState: z.record(z.string(), z.string().min(1).max(1_200).nullable()),
        priorAnswers: z.array(PRIOR_ANSWER),
        dials: DIALS,
        expect: z.object({ targetsAnyOf: z.array(z.string()), mustNot: MUST_NOT }).strict(),
    })
    .strict();
export type RelationEvalCase = z.infer<typeof RelationEvalCaseSchema>;

export function parseRelationEvals(raw: string, name: RelationsPackName = RELATIONS_PACK_NAME): RelationEvalCase[] {
    const where = `${name} evals`;
    const cases = parseEvals(raw, RelationEvalCaseSchema, where, name, 8, 15);
    for (const c of cases) {
        if (!getRelationType(c.fromKind, c.relationType)) throw new Error(`${where}: ${c.id} names a relation type ${c.fromKind} does not declare`);
        // 12.5: each set holds only the links its own pack questions (`relationPackNameOf`).
        if (relationPackNameOf(c.fromKind, c.relationType) !== name) throw new Error(`${where}: ${c.id}'s link is questioned with another relations pack`);
        const core = relationCaseFields(name, c.fromKind, c.relationType).map((f) => f.key);
        if (Object.keys(c.bibleState).join(',') !== core.join(',')) throw new Error(`${where}: ${c.id}'s bibleState is not exactly the type's core keys in order`);
    }
    return cases;
}

/**
 * The fields a relations case is graded on: the type's required ones (a story's), or for a game's link every field it
 * declares (12.5): none is required, and a set graded on no field would expect nothing of every case.
 */
export function relationCaseFields(name: RelationsPackName, fromKind: BibleKind, type: string): readonly FieldDef[] {
    const fields = relationFieldDefs(fromKind, type);
    return name === GAME_RELATIONS_PACK_NAME ? fields : fields.filter((f) => f.required);
}

/**
 * One case of the scene pack's set (Phase 5.3): a scene (its title, an excerpt of its text as the session sends it),
 * its card's stored fields, and what a right round targets. `bibleState` names exactly the card's core fields, in order.
 */
export const SceneEvalCaseSchema = z
    .object({
        id: z.string().regex(/^scene-\d{2}$/),
        rationale: z.string().min(1).max(400),
        sceneTitle: z.string().min(1).max(120),
        sceneText: z.string().min(1).max(2_000),
        bibleState: z.record(z.string(), z.string().min(1).max(1_200).nullable()),
        priorAnswers: z.array(PRIOR_ANSWER),
        dials: DIALS,
        expect: z.object({ targetsAnyOf: z.array(z.string()), mustNot: MUST_NOT }).strict(),
    })
    .strict();
export type SceneEvalCase = z.infer<typeof SceneEvalCaseSchema>;

export function parseSceneEvals(raw: string): SceneEvalCase[] {
    const where = 'scene evals';
    const cases = parseEvals(raw, SceneEvalCaseSchema, where, 'scene', 8, 15);
    const core = SCENE_CARD_FIELDS.filter((f) => f.required).map((f) => f.key);
    for (const c of cases) if (Object.keys(c.bibleState).join(',') !== core.join(',')) throw new Error(`${where}: ${c.id}'s bibleState is not exactly the card's core keys in order`);
    return cases;
}

export function parsePersonaEvals(raw: string, persona: PersonaKey): PersonaEvalCase[] {
    return parseEvals(raw, PersonaEvalCaseSchema, `persona evals ${persona}`, persona, 6, 10);
}

/** The fixed situations every persona's examples and evaluation set refer to (formats Appendix B). */
export function parseSituations(raw: string): Record<SituationId, Situation> {
    const parsed = z.object({ S1: SituationSchema, S2: SituationSchema, S3: SituationSchema }).strict().safeParse(JSON.parse(raw));
    if (!parsed.success) throw new Error(`persona situations: ${parsed.error.issues.slice(0, 3).map((i) => `${i.path.join('.')}: ${i.message}`).join('; ')}`);
    for (const id of SITUATION_IDS) {
        const s = parsed.data[id];
        const core = getTemplate(s.kind)
            .fields.filter((f) => f.required)
            .map((f) => f.key);
        if (Object.keys(s.bibleState).join(',') !== core.join(',')) throw new Error(`persona situations: ${id}'s bibleState is not exactly the core keys in order`);
    }
    return parsed.data;
}

// ─── Hashes ────────────────────────────────────────────────────────

/** `sha256:` over text exactly as given, UTF-8: a pack's content hash, an evaluation set's, a record's. */
export function sha256Of(text: string): string {
    return `sha256:${createHash('sha256').update(text, 'utf8').digest('hex')}`;
}

/** A persona's evaluation set is its `evals.json` AND the situations it refers to: both are hashed. */
export function personaSetHash(evalsRaw: string, situationsRaw: string): string {
    return sha256Of(`${evalsRaw}\n\u0000situations.json\n${situationsRaw}`);
}

// ─── The registry ──────────────────────────────────────────────────

/** The file an evaluation run writes beside a pack (`npm run packs:evaluate`). */
export const PACK_RECORD_FILE = 'evaluation-record.json';
export const SITUATIONS_FILE = 'situations.json';

export type PackGroup = 'craft' | 'persona' | 'relations' | 'scene';

/**
 * What mounting reads about one pack: its identity, the hashes that pin it,
 * its text scan, and its committed evaluation record (raw: `pack-evaluation.ts`
 * checks it). Nothing here decides whether the pack mounts.
 */
export interface PackFile {
    /** `craft-character`, `persona-socratic`, … (the frontmatter `name`). */
    name: string;
    group: PackGroup;
    /** The element kind (craft), the persona key (persona), or `relations`. */
    key: string;
    version: number;
    /** Relative to the packs directory: `craft/character`, `personas/socratic`. */
    dir: string;
    /** `sha256:` over PACK.md exactly as the prompt carries it. */
    contentHash: string;
    /** `sha256:` over the evaluation set (a persona's includes the situations). */
    setHash: string;
    /** The load-time text scan over every file of the pack (PACK.md, evals.json, and a persona's situations.json). */
    scan: PackFilesScan;
    /** The committed record: absent, unreadable (JSON), or read with its file's hash. */
    record: { state: 'absent' } | { state: 'unreadable'; error: string } | { state: 'present'; raw: unknown; hash: string };
}

/** What the registry holds per kind: every interviewable kind has one, and any other kind (12.2: one with no pack yet) has none. */
export type PerPackedKind<T> = Readonly<Record<InterviewableKind, T> & Partial<Record<BibleKind, T>>>;

export interface PackRegistry {
    craft: PerPackedKind<CraftPack>;
    /** Phase 3.3: the one pack for every relation's fields (a story's links, and `related_to`). */
    relations: RelationsPack;
    /** 12.5: the pack for the links a game's own templates declare, and its set. */
    gameRelations: RelationsPack;
    gameRelationEvals: readonly RelationEvalCase[];
    /** Phase 5.3: the pack for a manuscript scene's card. */
    scene: RelationsPack;
    sceneEvals: readonly SceneEvalCase[];
    personas: Readonly<Record<PersonaKey, PersonaPack>>;
    craftEvals: PerPackedKind<CraftEvalCase[]>;
    relationEvals: readonly RelationEvalCase[];
    personaEvals: Readonly<Record<PersonaKey, PersonaEvalCase[]>>;
    situations: Readonly<Record<SituationId, Situation>>;
    /**
     * Each persona's situations (Phase 4.3): its own `situations.json` beside its pack when it has one (the
     * book-level panel's), else the shared file's.
     */
    personaSituations: Readonly<Record<PersonaKey, Readonly<Record<SituationId, Situation>>>>;
    /** Every pack, by name: the craft packs (one per interviewable kind), the relations packs, the scene pack, then the personas. */
    files: Readonly<Record<string, PackFile>>;
    personaEvalCount: number;
}

/** A pack of a game's (12.5a): every one is under `packs/game/`. */
export function isGamePackFile(file: Pick<PackFile, 'dir'>): boolean {
    return file.dir.split(path.sep)[0] === 'game';
}

export function craftPackName(kind: BibleKind): string {
    return `craft-${packDirOf(kind)}`;
}

export function personaPackName(persona: PersonaKey): string {
    return `persona-${persona}`;
}

function readRecord(dir: string): PackFile['record'] {
    const full = path.join(dir, PACK_RECORD_FILE);
    if (!fs.existsSync(full)) return { state: 'absent' };
    const text = fs.readFileSync(full, 'utf8');
    try {
        return { state: 'present', raw: JSON.parse(text) as unknown, hash: sha256Of(text) };
    } catch (err) {
        return { state: 'unreadable', error: err instanceof Error ? err.name : 'unreadable' };
    }
}

/**
 * Where each medium's craft packs are (12.1), in the registry's order: a story kind's in `craft/`, a game kind's in
 * `game/`. One registry holds them all; which of them a session pins is its project's medium's to say
 * (`interviewableKindsFor`, `usecases/interviews.ts`), so a refused game pack never stops a book's interview.
 */
const CRAFT_PACK_DIRECTORIES: ReadonlyArray<{ readonly dir: string; readonly kinds: readonly InterviewableKind[] }> = [
    { dir: 'craft', kinds: BOOK_KINDS },
    // 12.2: the game kinds with a pack, never every shipped one: a kind has its template before its pack, and a load of a pack that is not there throws.
    { dir: 'game/craft', kinds: INTERVIEWABLE_GAME_KINDS },
];

/** Load and validate every pack and evaluation set under `dir`. Throws, naming the file, on the first problem of shape. */
export function loadPacks(dir: string = PACKS_DIR): PackRegistry {
    const read = (...parts: string[]) => fs.readFileSync(path.join(dir, ...parts), 'utf8');
    const craft = {} as Record<InterviewableKind, CraftPack>;
    const craftEvals = {} as Record<InterviewableKind, CraftEvalCase[]>;
    const files: Record<string, PackFile> = {};
    for (const { dir: under, kind } of CRAFT_PACK_DIRECTORIES.flatMap((d) => d.kinds.map((kind) => ({ dir: d.dir, kind })))) {
        const rel = path.join(under, packDirOf(kind));
        const raw = read(rel, 'PACK.md');
        const evalsRaw = read(rel, 'evals.json');
        craft[kind] = parseCraftPack(raw, kind);
        craftEvals[kind] = parseCraftEvals(evalsRaw, kind);
        files[craft[kind].name] = {
            name: craft[kind].name,
            group: 'craft',
            key: kind,
            version: craft[kind].version,
            dir: rel,
            contentHash: craft[kind].contentHash,
            setHash: sha256Of(evalsRaw),
            scan: scanPackFiles([
                ['PACK.md', raw],
                ['evals.json', evalsRaw],
            ]),
            record: readRecord(path.join(dir, rel)),
        };
    }
    const relationsRaw = read('relations', 'PACK.md');
    const relationEvalsRaw = read('relations', 'evals.json');
    const relations = parseRelationsPack(relationsRaw);
    const relationEvals = parseRelationEvals(relationEvalsRaw);
    files[relations.name] = {
        name: relations.name,
        group: 'relations',
        key: RELATIONS_PACK_NAME,
        version: relations.version,
        dir: 'relations',
        contentHash: relations.contentHash,
        setHash: sha256Of(relationEvalsRaw),
        scan: scanPackFiles([
            ['PACK.md', relationsRaw],
            ['evals.json', relationEvalsRaw],
        ]),
        record: readRecord(path.join(dir, 'relations')),
    };
    // 12.5: the game's relations pack, beside the story's.
    const gameRelationsDir = path.join('game', 'relations');
    const gameRelationsRaw = read(gameRelationsDir, 'PACK.md');
    const gameRelationEvalsRaw = read(gameRelationsDir, 'evals.json');
    const gameRelations = parseRelationsPack(gameRelationsRaw, GAME_RELATIONS_PACK_NAME);
    const gameRelationEvals = parseRelationEvals(gameRelationEvalsRaw, GAME_RELATIONS_PACK_NAME);
    files[gameRelations.name] = {
        name: gameRelations.name,
        group: 'relations',
        key: GAME_RELATIONS_PACK_NAME,
        version: gameRelations.version,
        dir: gameRelationsDir,
        contentHash: gameRelations.contentHash,
        setHash: sha256Of(gameRelationEvalsRaw),
        scan: scanPackFiles([
            ['PACK.md', gameRelationsRaw],
            ['evals.json', gameRelationEvalsRaw],
        ]),
        record: readRecord(path.join(dir, gameRelationsDir)),
    };
    const sceneRaw = read('scene', 'PACK.md');
    const sceneEvalsRaw = read('scene', 'evals.json');
    const scene = parseScenePack(sceneRaw);
    const sceneEvals = parseSceneEvals(sceneEvalsRaw);
    files[scene.name] = {
        name: scene.name,
        group: 'scene',
        key: SCENE_PACK_NAME,
        version: scene.version,
        dir: 'scene',
        contentHash: scene.contentHash,
        setHash: sha256Of(sceneEvalsRaw),
        scan: scanPackFiles([
            ['PACK.md', sceneRaw],
            ['evals.json', sceneEvalsRaw],
        ]),
        record: readRecord(path.join(dir, 'scene')),
    };
    const situationsRaw = read('personas', SITUATIONS_FILE);
    const situations = parseSituations(situationsRaw);
    const personas = {} as Record<PersonaKey, PersonaPack>;
    const personaEvals = {} as Record<PersonaKey, PersonaEvalCase[]>;
    const personaSituations = {} as Record<PersonaKey, Record<SituationId, Situation>>;
    let personaEvalCount = 0;
    for (const key of PERSONA_KEYS) {
        // 12.5: a game's voices live under the game's folder, each with situations of its own (no shared file is a game's).
        const rel = isGamePersona(key) ? path.join('game', 'personas', key) : path.join('personas', key);
        const raw = read(rel, 'PACK.md');
        const evalsRaw = read(rel, 'evals.json');
        // Phase 4.3: a persona with situations of its own (the book-level panel's) is evaluated against them.
        const ownSituations = isGamePersona(key) || fs.existsSync(path.join(dir, rel, SITUATIONS_FILE));
        const mySituationsRaw = ownSituations ? read(rel, SITUATIONS_FILE) : situationsRaw;
        personaSituations[key] = ownSituations ? parseSituations(mySituationsRaw) : situations;
        personas[key] = parsePersonaPack(raw, key);
        personaEvals[key] = parsePersonaEvals(evalsRaw, key);
        personaEvalCount += personaEvals[key].length;
        files[personas[key].name] = {
            name: personas[key].name,
            group: 'persona',
            key,
            version: personas[key].version,
            dir: rel,
            contentHash: personas[key].contentHash,
            setHash: personaSetHash(evalsRaw, mySituationsRaw),
            scan: scanPackFiles([
                ['PACK.md', raw],
                ['evals.json', evalsRaw],
                [SITUATIONS_FILE, mySituationsRaw],
            ]),
            record: readRecord(path.join(dir, rel)),
        };
    }
    return { craft, relations, gameRelations, gameRelationEvals, scene, sceneEvals, personas, craftEvals, relationEvals, personaEvals, situations, personaSituations, files, personaEvalCount };
}

let registry: PackRegistry | undefined;

/** The deployment's packs, loaded and validated once. */
export function getPacks(): PackRegistry {
    registry ??= loadPacks();
    return registry;
}

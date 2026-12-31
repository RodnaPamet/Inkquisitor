/**
 * What a model may not write into the pattern work (Phase 8.1; D61, hazards 3, 5 and 10): `label-refusals.ts`. A
 * gloss, a label or a definition is held to six families in order (a shown tag, a framework name, a method's stage or
 * beat label, a translator's function name, a scholarly term outside a gloss, an index number), and a refusal names its
 * family and entry, never the text's words. Here:
 *   A. the framework names product code applies are the launch's own, both ways (`framework-names.ts` against
 *      `tests/helpers/banned-framework-terms.ts`: name, pattern source, flags and order), but for the one difference
 *      D107 allows, the `ordinary` flag on exactly Machinations, and the comparison is shown to catch each kind of drift;
 *   B. the fold is the framework-name scan's;
 *   C. a text naming a framework is refused exactly when the scan finds the name, in every place;
 *   D. the eight scholarly terms are refused in a label and a definition, in their spellings, and allowed in a gloss;
 *   E. each is credited, or recorded as a term no scholar coined with the studies where it is used, in
 *      `docs/patterns/scholarly-terms.md`, both ways, under the part its entry's status names (D95); a detail its
 *      sources dispute is given both ways and left open; and the doc is never published;
 *   F. single common words stay usable (review finding 3), Harmon's eight steps among them;
 *   G. nothing of 8.0's list was lost in the move to the product module;
 *   H. phrases are bounded by words and read through separators and plurals;
 *   I. a shown tag is refused first, and blanked so the index shapes never read it as a motif number; a tag carries up
 *      to six digits, and the shown set refuses (throws on) anything that is not a tag;
 *   J. the index-number shapes;
 *   K. the gloss strictness switch, under both values, with AS_NAMED the one in force: a quote leaves alone only the
 *      matches it makes itself, a phrase is read as quoted through closing punctuation and the German marks, and a
 *      framework name that is an ordinary word as well counts in a gloss only written as a name (D107), read at exactly
 *      the places its own pattern finds it;
 *   L. a refusal carries no words of the text;
 *   M. the bound on what is read.
 * Each detector is shown to catch what it is for, so a rule turned off fails here.
 */
import * as fs from 'node:fs';
import * as path from 'node:path';
import { isPatternReviewedPath } from '@/lib/launch/repo-facts';
import { PATTERN_FRAMEWORK_NAMES } from '@/lib/patterns/framework-names';
import {
    canonicalTag,
    FAMILY_RULES,
    foldForLabels,
    GLOSS_STRICTNESS,
    INDEX_NUMBER_SHAPES,
    LABEL_FIELDS,
    LABEL_REFUSAL_FAMILIES,
    LABEL_TEXT_MAX_CHARS,
    labelRefusalsIn,
    labelRefusalsUnder,
    NOT_REFUSED,
    PHRASE_REFUSALS,
    PROMPT_TAG_ENTRY,
    SCHOLARLY_TERMS,
    SCHOLARLY_TERMS_DOC,
    scholarlyAnchor,
    tagSet,
    type LabelField,
    type LabelRefusal,
    type LabelRefusalOptions,
    type PhraseRefusal,
} from '@/lib/patterns/label-refusals';
import { FRAMEWORK_NAMES, foldForScan, frameworkNamesIn } from '../../helpers/banned-framework-terms';

/** The repository's root: this file is three directories below it. */
const ROOT = path.join(__dirname, '..', '..', '..');
const readRepo = (relative: string) => fs.readFileSync(path.join(ROOT, relative), 'utf8');

/** No tag shown, no quote. */
const NONE: LabelRefusalOptions = { shownTags: new Set<string>() };

const refusals = (text: string, place: LabelField, opts: LabelRefusalOptions = NONE): LabelRefusal[] => labelRefusalsIn(text, place, opts);
const entries = (text: string, place: LabelField, opts: LabelRefusalOptions = NONE): string[] => refusals(text, place, opts).map((h) => h.entry);
const families = (text: string, place: LabelField, opts: LabelRefusalOptions = NONE): string[] => refusals(text, place, opts).map((h) => h.family);

const scholarlyEntries = PHRASE_REFUSALS.filter((p): p is Extract<PhraseRefusal, { family: 'SCHOLARLY_TERM' }> => p.family === 'SCHOLARLY_TERM');
const stageAndTranslator = PHRASE_REFUSALS.filter((p): p is Extract<PhraseRefusal, { family: 'STAGE_NAME' | 'TRANSLATOR_TERM' }> => p.family !== 'SCHOLARLY_TERM');

// ─── A. The framework names are the launch's ───────────────────────────────────────────────────────────────────────

interface NameAndPattern {
    readonly name: string;
    readonly pattern: RegExp;
    readonly ordinary?: true;
}

/**
 * The one difference the copy may carry (D107, the owner: "Ordinary words only as named"): the names flagged
 * `ordinary`, exactly these. The launch's list carries no such flag, since its scan reads our own wording and refuses
 * the word however written.
 */
const ORDINARY_FRAMEWORK_NAMES: readonly string[] = ['Machinations'];

/**
 * How a copy of the names differs from the launch's list: a name missing, one extra or twice, a pattern changed, the
 * order changed, or an `ordinary` flag planted on a name D107 does not name, or missing from one it does.
 */
function sameFrameworkNames(copy: readonly NameAndPattern[], launch: readonly NameAndPattern[]): string[] {
    const out: string[] = [];
    for (const e of copy) {
        const named = ORDINARY_FRAMEWORK_NAMES.includes(e.name);
        if (e.ordinary === true && !named) out.push(`ordinary flag planted: ${e.name}`);
        if (e.ordinary !== true && named) out.push(`ordinary flag missing: ${e.name}`);
    }
    const copyNames = copy.map((e) => e.name);
    const launchNames = launch.map((e) => e.name);
    for (const n of launchNames) if (!copyNames.includes(n)) out.push(`missing: ${n}`);
    for (const n of copyNames) if (!launchNames.includes(n)) out.push(`extra: ${n}`);
    for (const n of new Set(copyNames)) if (copyNames.filter((x) => x === n).length > 1) out.push(`twice: ${n}`);
    for (const e of copy) {
        const l = launch.find((x) => x.name === e.name);
        if (l === undefined) continue;
        if (l.pattern.source !== e.pattern.source) out.push(`pattern source changed: ${e.name}`);
        if (l.pattern.flags !== e.pattern.flags) out.push(`pattern flags changed: ${e.name}`);
    }
    const shared = (names: readonly string[], other: readonly string[]) => names.filter((n) => other.includes(n));
    if (shared(copyNames, launchNames).join('\u0000') !== shared(launchNames, copyNames).join('\u0000')) out.push('order changed');
    return out;
}

describe('A. the framework names product code applies are the launch’s own, both ways', () => {
    it('the copy is the launch’s list: every name, its pattern’s source and flags, in its order', () => {
        expect(FRAMEWORK_NAMES.length).toBe(29);
        expect(sameFrameworkNames(PATTERN_FRAMEWORK_NAMES, FRAMEWORK_NAMES)).toEqual([]);
    });

    it('the one difference allowed is D107’s ordinary flag, on exactly the names it lists, and the launch’s list carries none', () => {
        expect(PATTERN_FRAMEWORK_NAMES.filter((e) => e.ordinary === true).map((e) => e.name)).toEqual([...ORDINARY_FRAMEWORK_NAMES]);
        expect(FRAMEWORK_NAMES.filter((e) => 'ordinary' in e)).toEqual([]);
        // Each name D107 lists is one of the launch's names: the allowed difference names nothing else.
        for (const n of ORDINARY_FRAMEWORK_NAMES) expect(FRAMEWORK_NAMES.map((e) => e.name)).toContain(n);
        // The copy holds no member but a name, a pattern and that flag.
        for (const e of PATTERN_FRAMEWORK_NAMES) expect([e.name, Object.keys(e).filter((k) => !['name', 'pattern', 'ordinary'].includes(k))]).toEqual([e.name, []]);
    });

    it('the comparison catches each kind of drift', () => {
        const copy = [...PATTERN_FRAMEWORK_NAMES];
        expect(sameFrameworkNames(copy.slice(1), FRAMEWORK_NAMES)).toEqual([`missing: ${FRAMEWORK_NAMES[0].name}`]);
        expect(sameFrameworkNames([...copy, { name: 'A Planted Method', pattern: /\bplanted/u }], FRAMEWORK_NAMES)).toEqual(['extra: A Planted Method']);
        // A name twice is reported as such, and its second place moves the order too.
        expect(sameFrameworkNames([...copy, copy[3]], FRAMEWORK_NAMES)).toEqual([`twice: ${copy[3].name}`, 'order changed']);
        const flagged = copy.map((e, i) => (i === 2 ? { name: e.name, pattern: new RegExp(e.pattern.source, 'iu') } : e));
        expect(sameFrameworkNames(flagged, FRAMEWORK_NAMES)).toEqual([`pattern flags changed: ${copy[2].name}`]);
        const widened = copy.map((e, i) => (i === 4 ? { name: e.name, pattern: new RegExp(`${e.pattern.source}|planted`, 'u') } : e));
        expect(sameFrameworkNames(widened, FRAMEWORK_NAMES)).toEqual([`pattern source changed: ${copy[4].name}`]);
        const swapped = [copy[1], copy[0], ...copy.slice(2)];
        expect(sameFrameworkNames(swapped, FRAMEWORK_NAMES)).toEqual(['order changed']);
        // D107's flag planted on another name, or taken off the one it names, is drift too.
        const planted = copy.map((e, i): NameAndPattern => (i === 0 ? { ...e, ordinary: true } : e));
        expect(sameFrameworkNames(planted, FRAMEWORK_NAMES)).toEqual([`ordinary flag planted: ${copy[0].name}`]);
        const unflagged = copy.map((e): NameAndPattern => (e.ordinary === true ? { name: e.name, pattern: e.pattern } : e));
        expect(sameFrameworkNames(unflagged, FRAMEWORK_NAMES)).toEqual(['ordinary flag missing: Machinations']);
    });

    it('the copy is not pattern wording (the scan would read every name), and the refusal list is', () => {
        expect(isPatternReviewedPath('src/lib/patterns/framework-names.ts')).toBe(false);
        expect(isPatternReviewedPath('src/lib/patterns/label-refusals.ts')).toBe(true);
    });
});

// ─── B. The fold ────────────────────────────────────────────────────────────────────────────────────────────────────

describe('B. the fold is the framework-name scan’s', () => {
    it.each(['Save the Cat™', 'Writer’s Journey', 'Sávé thé Cât', 'Story\u00ADGrid', 'Story\u200BGrid', '\uFEFFMINTO', 'ΚΑΤΆΒΑΣΙΣ', 'ﬁrst threshold', 'Ｆ８１', 'Rahmenerzählung', 'Ὀδυσσεύς'])('%s', (text) => {
        expect(foldForLabels(text)).toBe(foldForScan(text));
    });
});

// ─── C. Framework names in a model's text ───────────────────────────────────────────────────────────────────────────

/** A name in the variants a model might write it: as written, upper case, with a trademark sign, a curly or no apostrophe, hyphens. */
const variantsOf = (name: string): string[] => [name, name.toUpperCase(), `${name}™`, name.replace(/['’]/g, '’'), name.replace(/['’]/g, ''), name.replace(/ /g, '-')];

describe('C. a model’s text naming a framework is refused exactly when the scan finds the name', () => {
    it.each(FRAMEWORK_NAMES.map((f) => [f.name] as const))('%s, in each variant and each place', (name) => {
        for (const v of variantsOf(name)) {
            const scan = frameworkNamesIn(v).some((h) => h.name === name);
            for (const place of LABEL_FIELDS) {
                const refused = refusals(v, place).some((h) => h.family === 'FRAMEWORK_NAME' && h.entry === name);
                expect([v, place, refused]).toEqual([v, place, scan]);
            }
        }
        // As its owner writes it, the name is refused everywhere: the comparison above is never vacuous.
        for (const place of LABEL_FIELDS) expect(refusals(name, place)).toContainEqual({ family: 'FRAMEWORK_NAME', entry: name });
    });

    it('the scan’s own near misses are no framework name here either', () => {
        for (const t of ['the heroine journeys home', 'a TV trope', 'climbed 22 steps to the door', 'the writer’s journal']) {
            expect([t, families(t, 'label').filter((f) => f === 'FRAMEWORK_NAME')]).toEqual([t, []]);
        }
    });

    it('D110: Bartle ends where its word ends, in every place, so a gloss may write a pear', () => {
        const BARTLE = 'Bartle’s player types';
        // A lowercase gloss about a pear, a scrivener or a fair is kept whole: Bartle is no ordinary word (D107), so it
        // would count in a gloss however written, and these words were refused as the surname before D110.
        for (const t of ['he eats a ripe bartlett pear', 'bartleby will not copy the letter', 'they meet at the bartlemas fair']) {
            expect([t, refusals(t, 'gloss')]).toEqual([t, []]);
            for (const place of LABEL_FIELDS) expect([t, place, entries(t, place)]).toEqual([t, place, []]);
        }
        // The name, its possessive under each apostrophe or none, and "Bartle types" are still refused everywhere.
        for (const t of ["Bartle's player types", 'Bartle’s player types', 'Bartleʼs player types', 'Bartle`s player types', 'Bartles player types', "bartle's taxonomy", 'the Bartle types']) {
            for (const place of LABEL_FIELDS) expect([t, place, entries(t, place)]).toEqual([t, place, [BARTLE]]);
        }
        // What matches is the surname alone, the possessive read ahead of it: a quote naming Bartle still leaves a gloss's
        // "Bartle's" alone (one match, one key), as it did before D110.
        const quoted: LabelRefusalOptions = { shownTags: new Set(), heldBySource: 'Bartle draws his sword' };
        expect(entries("Bartle's sword is drawn", 'gloss', quoted)).toEqual([]);
        expect(entries("Bartle's sword is drawn", 'gloss')).toEqual([BARTLE]);
    });

    it('an invisible character or a direction control does not hide a name or a phrase', () => {
        expect(entries('Story\u200EGrid', 'label')).toContain('Story Grid');
        expect(entries('call\u202Eto adventure', 'label')).toContain('stage.call-to-adventure');
        expect(entries('road\u2066 of trials', 'definition')).toContain('stage.road-of-trials');
    });
});

// ─── D. Scholarly terms ─────────────────────────────────────────────────────────────────────────────────────────────

describe('D. the scholarly terms are refused in a label and a definition, and allowed in a gloss (D61)', () => {
    it('are D61’s eight, in D61’s order, one entry each, its anchor its term’s', () => {
        expect([...SCHOLARLY_TERMS]).toEqual(['katabasis', 'nekyia', 'nostos', 'xenia', 'contrapasso', 'type-scene', 'ring composition', 'frame tale']);
        expect(scholarlyEntries.map((e) => e.term)).toEqual([...SCHOLARLY_TERMS]);
        for (const e of scholarlyEntries) {
            expect([e.term, e.credit.anchor, e.id]).toEqual([e.term, scholarlyAnchor(e.term), `scholarly.${scholarlyAnchor(e.term)}`]);
            expect(e.reason).toContain(`${SCHOLARLY_TERMS_DOC}#${e.credit.anchor}`);
        }
        expect(FAMILY_RULES.SCHOLARLY_TERM.refusedIn).toEqual(['label', 'definition']);
    });

    it.each(scholarlyEntries.flatMap((e) => e.forms.map((f) => [f, e.id] as const)))('%s is refused as %s in a label and a definition, and not in a gloss', (form, id) => {
        expect(refusals(form, 'label')).toEqual([{ family: 'SCHOLARLY_TERM', entry: id }]);
        expect(refusals(form, 'definition')).toEqual([{ family: 'SCHOLARLY_TERM', entry: id }]);
        expect(refusals(form, 'gloss')).toEqual([]);
        // A gloss may use one under either strictness: the term is never refused there.
        expect(labelRefusalsUnder('STRICT', form, 'gloss', NONE)).toEqual([]);
    });

    it('refuses the terms in the spellings a model writes them', () => {
        const cases: ReadonlyArray<readonly [string, string]> = [
            ['A Katábasis of sorts.', 'scholarly.katabasis'],
            ['ΝΈΚΥΙΑ', 'scholarly.nekyia'],
            ['the nostoi', 'scholarly.nostos'],
            ['Type-Scenes', 'scholarly.type-scene'],
            ['typescene', 'scholarly.type-scene'],
            ['Ring-Compositions', 'scholarly.ring-composition'],
            ['frame-tales', 'scholarly.frame-tale'],
            ['a frame story', 'scholarly.frame-tale'],
            ['contrappasso', 'scholarly.contrapasso'],
            ['Rahmenerzählung', 'scholarly.frame-tale'],
        ];
        for (const [text, id] of cases) expect([text, entries(text, 'label')]).toEqual([text, [id]]);
    });

    it('leaves the words that only look like one', () => {
        for (const t of ['nostalgia', 'a xenial host', 'framework', 'ring road composition', 'a typical scene', 'a homecoming']) expect([t, refusals(t, 'label')]).toEqual([t, []]);
    });
});

// ─── E. The doc and the list, both ways ─────────────────────────────────────────────────────────────────────────────

type Part = 'CREDITED' | 'UNCOINED';

interface DocSection {
    readonly term: string;
    readonly slug: string;
    readonly part: Part;
    readonly body: string;
}

/** The `##` headings that hold the sections, and the part each is. */
const PARTS: Readonly<Record<string, Part>> = { Credited: 'CREDITED', 'Recorded as uncoined': 'UNCOINED' };

/** The fields each part's section must hold. */
const REQUIRED_FIELDS: Readonly<Record<Part, readonly string[]>> = {
    CREDITED: ['Credited to', 'Works', 'Checked'],
    UNCOINED: ['What the sources say', 'Studies where it is used', 'Checked', 'Decided'],
};

/** The anchor GitHub gives a heading: lower case, spaces to hyphens, anything outside [a-z0-9-] dropped. */
const githubSlug = (heading: string): string => heading.toLowerCase().replace(/ /g, '-').replace(/[^a-z0-9-]/g, '');

/** Every `### <term>` section of the doc, in the part its `##` heading names; a `###` outside both parts is a problem. */
function scholarlySections(markdown: string): { sections: DocSection[]; problems: string[] } {
    const sections: DocSection[] = [];
    const problems: string[] = [];
    let part: Part | null = null;
    let open: { term: string; part: Part; lines: string[] } | null = null;
    const close = () => {
        if (open !== null) sections.push({ term: open.term, slug: githubSlug(open.term), part: open.part, body: open.lines.join('\n') });
        open = null;
    };
    for (const line of markdown.split('\n')) {
        const h2 = /^## (.+)$/.exec(line);
        const h3 = /^### (.+)$/.exec(line);
        if (h2 !== null) {
            close();
            part = PARTS[h2[1].trim()] ?? null;
        } else if (h3 !== null) {
            close();
            if (part === null) problems.push(`"### ${h3[1].trim()}" stands outside "## Credited" and "## Recorded as uncoined"`);
            else open = { term: h3[1].trim(), part, lines: [] };
        } else if (open !== null) {
            (open as { lines: string[] }).lines.push(line);
        }
    }
    close();
    return { sections, problems };
}

/** A section's fields: each `**Name:**` that opens a line, and the text up to the next one. */
function fieldsOf(body: string): Map<string, string> {
    const fields = new Map<string, string>();
    const starts = [...body.matchAll(/^\*\*([^*\n]+):\*\*/gm)];
    starts.forEach((m, i) => {
        const from = (m.index ?? 0) + m[0].length;
        const to = i + 1 < starts.length ? (starts[i + 1].index ?? body.length) : body.length;
        fields.set(m[1], body.slice(from, to).trim());
    });
    return fields;
}

/** A field's list items, each with the indented lines that continue it. */
function listItems(field: string): string[] {
    const items: string[] = [];
    for (const line of field.split('\n')) {
        if (line.startsWith('- ')) items.push(line.slice(2));
        else if (/^\s+\S/.test(line) && items.length > 0) items[items.length - 1] += ` ${line.trim()}`;
    }
    return items;
}

const YEAR = /\b(1[5-9]\d\d|20\d\d)\b/;
/** An italic title (one asterisk on each side) or a quoted one. */
const TITLE = /(?:^|[^*])\*[^*\s][^*]*\*(?!\*)|“[^”]+”|"[^"]+"/;
const URL = /https:\/\/\S+/;

/** Why a section does not hold what its part asks of it, or nothing. */
function sectionProblems(s: DocSection): string[] {
    const fields = fieldsOf(s.body);
    const out = REQUIRED_FIELDS[s.part].filter((f) => !(fields.get(f) ?? '').length).map((f) => `${s.slug}: no **${f}:**`);
    if (out.length > 0) return out;
    const works = listItems(fields.get(s.part === 'CREDITED' ? 'Works' : 'Studies where it is used') ?? '');
    if (works.length === 0) out.push(`${s.slug}: names no work`);
    if (!works.some((w) => YEAR.test(w))) out.push(`${s.slug}: no work carries a year`);
    // A study named for an uncoined term is what a reader checks in place of a credit, so each carries its year.
    if (s.part === 'UNCOINED') for (const w of works) if (!YEAR.test(w)) out.push(`${s.slug}: a study without its year: ${w.slice(0, 40)}`);
    for (const w of works) if (!TITLE.test(w)) out.push(`${s.slug}: a work without an italic or quoted title: ${w.slice(0, 40)}`);
    if (!URL.test(fields.get('Checked') ?? '')) out.push(`${s.slug}: **Checked:** names no https address`);
    return out;
}

/** How the doc and the list disagree: a term without a section, a section without a term, a section under the wrong part, a section that is incomplete. */
function docAgainstList(markdown: string, list: ReadonlyArray<{ readonly credit: { readonly status: Part; readonly anchor: string } }>): string[] {
    const { sections, problems } = scholarlySections(markdown);
    const out = [...problems];
    const slugs = sections.map((s) => s.slug);
    for (const e of list) if (!slugs.includes(e.credit.anchor)) out.push(`${e.credit.anchor}: refused, with no section in the doc`);
    for (const s of sections) {
        const e = list.find((x) => x.credit.anchor === s.slug);
        if (e === undefined) {
            out.push(`${s.slug}: a section for a term the list does not refuse`);
            continue;
        }
        if (e.credit.status !== s.part) out.push(`${s.slug}: under ${s.part}, but its entry says ${e.credit.status}`);
        out.push(...sectionProblems(s));
    }
    for (const slug of new Set(slugs)) if (slugs.filter((x) => x === slug).length > 1) out.push(`${slug}: two sections`);
    return out;
}

describe('E. every refused scholarly term is credited, or recorded as uncoined with its studies, in the doc, and no other (D61)', () => {
    const doc = readRepo(SCHOLARLY_TERMS_DOC);

    it('the doc and the list agree, both ways, each section complete and under the part its entry names', () => {
        const { sections } = scholarlySections(doc);
        expect(sections.map((s) => s.slug).sort()).toEqual(scholarlyEntries.map((e) => e.credit.anchor).sort());
        expect(docAgainstList(doc, scholarlyEntries)).toEqual([]);
        // D95: three credited, five recorded as uncoined.
        expect(scholarlyEntries.filter((e) => e.credit.status === 'CREDITED').map((e) => e.term)).toEqual(['contrapasso', 'type-scene', 'ring composition']);
        expect(scholarlyEntries.filter((e) => e.credit.status === 'UNCOINED').map((e) => e.term)).toEqual(['katabasis', 'nekyia', 'nostos', 'xenia', 'frame tale']);
    });

    it('catches a section missing, one extra, one under the wrong part, one incomplete, and one outside both parts', () => {
        const cut = (text: string, term: string): string => {
            const from = text.indexOf(`### ${term}\n`);
            const to = text.indexOf('\n### ', from + 1);
            return to < 0 ? text.slice(0, from) : text.slice(0, from) + text.slice(to + 1);
        };
        const sectionOf = (term: string): string => {
            const from = doc.indexOf(`### ${term}\n`);
            const nextH3 = doc.indexOf('\n### ', from + 1);
            const nextH2 = doc.indexOf('\n## ', from + 1);
            const ends = [nextH3, nextH2].filter((i) => i > 0);
            return doc.slice(from, ends.length > 0 ? Math.min(...ends) + 1 : doc.length);
        };
        expect(docAgainstList(cut(doc, 'nostos'), scholarlyEntries)).toEqual(['nostos: refused, with no section in the doc']);
        const extra = `${doc}\n### anagnorisis\n\n**What the sources say:** planted.\n`;
        expect(docAgainstList(extra, scholarlyEntries)).toContain('anagnorisis: a section for a term the list does not refuse');
        const moved = `${cut(doc, 'type-scene')}\n${sectionOf('type-scene')}`;
        expect(docAgainstList(moved, scholarlyEntries)).toContain('type-scene: under UNCOINED, but its entry says CREDITED');
        const unchecked = doc.replace(sectionOf('ring composition'), sectionOf('ring composition').replace('**Checked:**', '**Seen:**'));
        expect(docAgainstList(unchecked, scholarlyEntries)).toEqual(['ring-composition: no **Checked:**']);
        const undecided = doc.replace(sectionOf('xenia'), sectionOf('xenia').replace('**Decided:**', '**Asked:**'));
        expect(docAgainstList(undecided, scholarlyEntries)).toEqual(['xenia: no **Decided:**']);
        const yearless = doc.replace('(New Haven and London: Yale University Press, 1978)', '(New Haven and London: Yale University Press)');
        expect(docAgainstList(yearless, scholarlyEntries)).toEqual(expect.arrayContaining(['nostos: no work carries a year']));
        const outside = `### katabasis\n\n${doc}`;
        expect(docAgainstList(outside, scholarlyEntries)).toContain('"### katabasis" stands outside "## Credited" and "## Recorded as uncoined"');
    });

    it('a detail its sources dispute is given every way they give it, and left open, never stated as settled', () => {
        /** The study, its sources' values, and what its Left open must name. */
        const disputed: ReadonlyArray<{ readonly slug: string; readonly study: string; readonly values: readonly string[]; readonly open: readonly string[] }> = [
            // Louden's chapter: Cambridge Core numbers it 9, the German Archaeological Institute's catalogue 10.
            { slug: 'katabasis', study: 'Louden', values: ['9', '10'], open: ['Louden', '9', '10'] },
        ];
        const { sections } = scholarlySections(doc);
        /** A value as a whole token: never part of a longer number ("9" is not read in "1979"). */
        const escaped = (v: string) => v.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
        const token = (v: string) => new RegExp(`(?<!\\p{N})${escaped(v)}(?!\\p{N})`, 'u');
        for (const d of disputed) {
            const s = sections.find((x) => x.slug === d.slug);
            const fields = fieldsOf(s?.body ?? '');
            const study = listItems(fields.get(s?.part === 'CREDITED' ? 'Works' : 'Studies where it is used') ?? '').find((w) => w.includes(d.study)) ?? '';
            for (const v of d.values) expect([d.slug, d.study, v, token(v).test(study)]).toEqual([d.slug, d.study, v, true]);
            const open = fields.get('Left open') ?? '';
            for (const v of d.open) expect([d.slug, 'Left open', v, token(v).test(open)]).toEqual([d.slug, 'Left open', v, true]);
        }
        // Where the study is named again, it is cited by its title alone, with no chapter number, and left open there too.
        const nekyia = fieldsOf(sections.find((x) => x.slug === 'nekyia')?.body ?? '');
        const louden = listItems(nekyia.get('Studies where it is used') ?? '').find((w) => w.includes('Louden')) ?? '';
        expect([louden.includes('“') || louden.includes('"'), /chapter\s+\d/u.test(louden)]).toEqual([true, false]);
        expect(nekyia.get('Left open') ?? '').toContain('Louden');
    });

    it('states no detail of a study that no checked source gives: the frame tale’s Kanzog entry', () => {
        const { sections } = scholarlySections(doc);
        const frame = sections.find((x) => x.slug === 'frame-tale');
        const fields = fieldsOf(frame?.body ?? '');
        const study = listItems(fields.get('Studies where it is used') ?? '').find((w) => w.includes('Kanzog')) ?? '';
        // The study carries the date the citing source gives, and names that source.
        expect([/(?<!\p{N})1977(?!\p{N})/u.test(study), study.includes('Gründler')]).toEqual([true, true]);
        // No fascicle year and no page range that no source named: not in the study, nor anywhere in the section.
        for (const unsourced of ['1966', '1968', '321']) {
            expect([unsourced, (frame?.body ?? '').includes(unsourced)]).toEqual([unsourced, false]);
        }
        // Where the entry was printed is left open, and the one volume record reached is said to be the first
        // edition's, so it is never read as showing the 1977 volume.
        const open = (fields.get('Left open') ?? '').replace(/\s+/gu, ' ');
        for (const phrase of ['Kanzog', 'Rahmenerzählung', 'Zwischenakt', 'FIRST edition', '1929', 'does not show a volume of 1977', 'pages']) {
            expect([phrase, open.includes(phrase)]).toEqual([phrase, true]);
        }
        expect(open).toContain('second edition\'s third volume, "P–Sk"');
    });

    it('is a developer doc the help site never publishes', () => {
        expect(fs.existsSync(path.join(ROOT, SCHOLARLY_TERMS_DOC))).toBe(true);
        expect(SCHOLARLY_TERMS_DOC.startsWith('docs/user/')).toBe(false);
        const strings: string[] = [];
        const walk = (v: unknown) => {
            if (typeof v === 'string') strings.push(v);
            else if (Array.isArray(v)) v.forEach(walk);
            else if (v !== null && typeof v === 'object') Object.values(v).forEach(walk);
        };
        walk(JSON.parse(readRepo('site/manifest.json')));
        expect(strings.filter((s) => s.startsWith('docs/'))).not.toHaveLength(0);
        expect(strings.filter((s) => s.startsWith('docs/patterns'))).toEqual([]);
    });
});

// ─── F. Single common words stay usable ─────────────────────────────────────────────────────────────────────────────

describe('F. single common words stay usable (review finding 3)', () => {
    const wordsOf = (form: string) => foldForLabels(form).split(/[\s\-_.,;:/‐-―]+/u).filter((w) => w !== '');

    it('every stage and translator form is two words or more; a single-word form is a scholarly term’s', () => {
        for (const p of stageAndTranslator) for (const f of p.forms) expect([p.id, f, wordsOf(f).length >= 2]).toEqual([p.id, f, true]);
        const single = PHRASE_REFUSALS.flatMap((p) => p.forms.filter((f) => wordsOf(f).length < 2).map(() => p.family));
        expect(new Set(single)).toEqual(new Set(['SCHOLARLY_TERM']));
    });

    it('every word left usable gives no hit in any place, and none is a form of an entry', () => {
        const forms = new Set(PHRASE_REFUSALS.flatMap((p) => p.forms.map(foldForLabels)));
        for (const k of NOT_REFUSED) {
            for (const place of LABEL_FIELDS) expect([k.words, place, refusals(k.words, place)]).toEqual([k.words, place, []]);
            expect([k.words, forms.has(foldForLabels(k.words))]).toEqual([k.words, false]);
            expect([k.words, k.source.length > 10, k.reason.length > 20]).toEqual([k.words, true, true]);
        }
        expect(new Set(NOT_REFUSED.map((k) => k.words)).size).toBe(NOT_REFUSED.length);
    });

    it('Harmon’s eight steps are each kept, none refused (D94)', () => {
        const steps = ['you', 'need', 'go', 'search', 'find', 'take', 'return', 'change'];
        for (const s of steps) {
            const k = NOT_REFUSED.find((x) => x.words === s);
            expect([s, k?.source.includes('Harmon’s eight steps')]).toEqual([s, true]);
        }
    });

    it('the two single words 8.0 refused leave the model list, and are kept with why', () => {
        for (const w of ['counteraction', 'liquidation']) {
            expect(NOT_REFUSED.map((k) => k.words)).toContain(w);
            expect(refusals(`a ${w} at last`, 'label')).toEqual([]);
        }
        // The multi-word name that holds one of them is still refused.
        expect(entries('the beginning counteraction', 'label')).toEqual(['translator.beginning-counteraction']);
    });
});

// ─── G. Nothing was lost in the move ────────────────────────────────────────────────────────────────────────────────

/** 8.0's `REFUSED_PHRASES` (tests/unit/patterns/vocabulary.test.ts, as 8.0 held them), kept here as a fixture. */
const PHRASES_OF_8_0: readonly string[] = [
    'call to adventure',
    'refusal of the call',
    'supernatural aid',
    'first threshold',
    'belly of the whale',
    'road of trials',
    'meeting with the goddess',
    'woman as temptress',
    'atonement with the father',
    'ultimate boon',
    'refusal of the return',
    'magic flight',
    'rescue from without',
    'return threshold',
    'master of two worlds',
    'master of the two worlds',
    'freedom to live',
    'ordinary world',
    'meeting with the mentor',
    'meeting the mentor',
    'tests, allies and enemies',
    'inmost cave',
    'the road back',
    'return with the elixir',
    'opening image',
    'theme stated',
    'break into two',
    'b story',
    'fun and games',
    'bad guys close in',
    'all is lost',
    'dark night of the soul',
    'break into three',
    'final image',
    'overcoming the monster',
    'rags to riches',
    'voyage and return',
    'violation of interdiction',
    'unrecognized arrival',
    'unrecognised arrival',
    'difficult task',
    'magical agent',
    'function of the donor',
    'spatial transference',
    'beginning counteraction',
    'counteraction',
    'unfounded claims',
    'liquidation',
    'katabasis',
    'nekyia',
    'nekuia',
    'nostos',
    'xenia',
    'contrapasso',
    'type-scene',
    'type scene',
    'ring composition',
    'frame tale',
    'monomyth',
];

describe('G. every phrase 8.0 refused is still refused in a label, but the two single words finding 3 keeps', () => {
    it.each(PHRASES_OF_8_0.map((p) => [p] as const))('%s', (phrase) => {
        if (phrase === 'monomyth') expect(refusals(phrase, 'label')).toEqual([{ family: 'FRAMEWORK_NAME', entry: 'Monomyth' }]);
        else if (phrase === 'counteraction' || phrase === 'liquidation') expect(refusals(phrase, 'label')).toEqual([]);
        else expect(refusals(phrase, 'label')).toHaveLength(1);
    });

    it('8.0’s own checks hold against the product list', () => {
        expect(entries('Answer the Call to Adventure, then the Road of Trials.', 'label')).toEqual(['stage.call-to-adventure', 'stage.road-of-trials']);
        expect(entries('A Katábasis of sorts.', 'label')).toEqual(['scholarly.katabasis']);
        for (const t of ['ATU 425A', 'motif F81.1', 'motif F81', 'Q580 punishment', 'a descent (F81)']) expect([t, families(t, 'label')]).toEqual([t, ['INDEX_NUMBER']]);
        for (const t of ['Inf. 3.1-21', 'Butler XI ¶2', 'A traveller leaves.']) expect([t, refusals(t, 'label')]).toEqual([t, []]);
    });
});

// ─── H. Words and separators ────────────────────────────────────────────────────────────────────────────────────────

describe('H. a phrase is bounded by words, and read through separators and plurals', () => {
    const cases: ReadonlyArray<readonly [string, LabelField, readonly string[]]> = [
        ['a web story', 'label', []],
        ['the B-story', 'label', ['stage.b-story']],
        ['B story', 'label', ['stage.b-story']],
        ['Tests, Allies and Enemies', 'label', ['stage.tests-allies-and-enemies']],
        ['tests, allies, enemies', 'label', ['stage.tests-allies-and-enemies']],
        ['tests/allies/enemies', 'definition', ['stage.tests-allies-and-enemies']],
        ['two difficult tasks', 'label', ['translator.difficult-task']],
        ['difficult_task', 'label', ['translator.difficult-task']],
        ['a supernatural aide', 'label', []],
        ['the inmost caves', 'label', ['stage.inmost-cave']],
        ['the innermost cave', 'label', []],
        ['the master of two worlds', 'label', ['stage.master-of-the-two-worlds']],
    ];
    it.each(cases)('%s (%s)', (text, place, expected) => {
        expect(entries(text, place)).toEqual([...expected]);
    });
});

// ─── I. Tags ────────────────────────────────────────────────────────────────────────────────────────────────────────

describe('I. a shown tag is refused by its own family, first, and blanked before the index shapes read the text', () => {
    const shown = { shownTags: tagSet(['E1', 'E3']) };

    it('refuses a shown tag as a tag, and no index number with it', () => {
        expect(refusals('E3 greets E1', 'gloss', shown)).toEqual([{ family: 'PROMPT_TAG', entry: PROMPT_TAG_ENTRY }]);
        expect(refusals('e03 waits', 'label', { shownTags: tagSet(['E3']) })).toEqual([{ family: 'PROMPT_TAG', entry: PROMPT_TAG_ENTRY }]);
        expect(refusals('O12 then O13', 'definition', { shownTags: tagSet(['O12', 'O13']) })).toEqual([{ family: 'PROMPT_TAG', entry: PROMPT_TAG_ENTRY }]);
        expect(refusals('the stranger, N2, waits', 'gloss', { shownTags: tagSet(['N2']) })).toEqual([{ family: 'PROMPT_TAG', entry: PROMPT_TAG_ENTRY }]);
        expect(refusals('Ｅ３ greets E\u20601', 'gloss', shown)).toEqual([{ family: 'PROMPT_TAG', entry: PROMPT_TAG_ENTRY }]);
    });

    it('a tag not shown is read as what it looks like, so blanking is what keeps a shown tag from reading as a motif number', () => {
        expect(refusals('E3 greets E1', 'gloss', NONE)).toEqual([{ family: 'INDEX_NUMBER', entry: 'index.motif' }]);
        expect(labelRefusalsUnder('AS_NAMED', 'E3 greets E1', 'gloss', { shownTags: new Set() })).toEqual([{ family: 'INDEX_NUMBER', entry: 'index.motif' }]);
        // One tag shown and one not: the shown one is a tag, the other still an index number.
        expect(refusals('E3 greets E9', 'gloss', shown)).toEqual([
            { family: 'PROMPT_TAG', entry: PROMPT_TAG_ENTRY },
            { family: 'INDEX_NUMBER', entry: 'index.motif' },
        ]);
    });

    it('a quote never exempts a shown tag', () => {
        expect(refusals('the deck E3', 'gloss', { shownTags: tagSet(['E3']), heldBySource: 'Deck E3' })).toEqual([{ family: 'PROMPT_TAG', entry: PROMPT_TAG_ENTRY }]);
    });

    it('a shown set in any spelling is read in its canonical form, and only a tag is one', () => {
        expect([...tagSet(['e03', 'O12', 'n2', 'O0104233'])]).toEqual(['E3', 'O12', 'N2', 'O104233']);
        expect(refusals('E3 waits', 'label', { shownTags: new Set(['e03']) })).toEqual([{ family: 'PROMPT_TAG', entry: PROMPT_TAG_ENTRY }]);
        expect([canonicalTag('e03'), canonicalTag('x'), canonicalTag('E'), canonicalTag('EE3'), canonicalTag('E12345'), canonicalTag('O104233'), canonicalTag('O1042330')]).toEqual([
            'E3',
            null,
            null,
            null,
            'E12345',
            'O104233',
            null,
        ]);
    });

    it('an occurrence tag of six digits, as the abstraction step mints, is a tag: shown, it is refused as one', () => {
        expect(refusals('O104233 then O12', 'definition', { shownTags: tagSet(['O104233', 'O12']) })).toEqual([{ family: 'PROMPT_TAG', entry: PROMPT_TAG_ENTRY }]);
        expect(refusals('as O104233 shows', 'gloss', { shownTags: tagSet(['O104233']) })).toEqual([{ family: 'PROMPT_TAG', entry: PROMPT_TAG_ENTRY }]);
        expect(refusals('as o0104233 shows', 'label', { shownTags: tagSet(['O104233']) })).toEqual([{ family: 'PROMPT_TAG', entry: PROMPT_TAG_ENTRY }]);
        // Not shown, it is no index number either: only a shown tag is a tag.
        expect(refusals('as O104233 shows', 'gloss', NONE)).toEqual([]);
    });

    it('a shown set holding anything that is not a tag throws, naming no text, rather than dropping it unrefused', () => {
        for (const bad of ['not a tag', 'EE3', '', 'E', 'E1234567', 'ZQXMARKER']) {
            expect(() => tagSet(['E3', bad])).toThrow(RangeError);
            expect(() => labelRefusalsIn('E3 waits', 'label', { shownTags: new Set(['E3', bad]) })).toThrow(RangeError);
        }
        try {
            tagSet(['ZQXMARKER']);
            throw new Error('tagSet accepted a malformed tag');
        } catch (e) {
            expect(e).toBeInstanceOf(RangeError);
            expect((e as Error).message).not.toContain('ZQXMARKER');
        }
    });
});

// ─── J. Index numbers ───────────────────────────────────────────────────────────────────────────────────────────────

describe('J. the index-number shapes', () => {
    it('are the five named, in order', () => {
        expect(INDEX_NUMBER_SHAPES.map((s) => s.id)).toEqual(['index.tale-type', 'index.motif', 'index.tale-type-word', 'index.motif-word', 'index.index-name']);
        for (const s of INDEX_NUMBER_SHAPES) expect(s.pattern.flags.includes('g')).toBe(false);
    });

    it.each([
        ['AaTh 1525', 'index.tale-type'],
        ['ATU-425', 'index.tale-type'],
        ['tale type 425', 'index.tale-type-word'],
        ['Tale-types no. 300', 'index.tale-type-word'],
        ['Ｆ８１', 'index.motif'],
        ['as in F81™', 'index.motif'],
        // Lower case, spaced and worded: the forms a key, or a gloss written in lower case, takes.
        ['atu 425', 'index.tale-type'],
        ['Atu-425', 'index.tale-type'],
        ['aath 1525', 'index.tale-type'],
        ['motif h310', 'index.motif-word'],
        ['Motif H 310', 'index.motif-word'],
        ['motifs no. k2', 'index.motif-word'],
        ['Aarne-Thompson type 425', 'index.index-name'],
        ['aarne thompson 425', 'index.index-name'],
        ['Aarne–Thompson–Uther 425', 'index.index-name'],
        ['Thompson motif index no. 310', 'index.index-name'],
        ['Thompson type 425', 'index.index-name'],
        ['Uther index 425', 'index.index-name'],
        ['Thompson tale type 510A', 'index.index-name'],
        ['Aarne–Thompson 1060*', 'index.index-name'],
        ['aarne thompson number 425', 'index.index-name'],
    ])('%s is %s', (text, id) => {
        expect(entries(text, 'label')).toContain(id);
    });

    it.each(["at 3 o'clock", 'meets at 9', 'Inf. 26.90', 'Purg. 5.28–30', 'Butler IX ¶12', 'a stage of 3 parts', 'm1 waits', 'Thompson waited 3 days', 'Thompson number 4', 'Thompson tales 5', 'Thompson type 4th', 'the motif of 3 brothers', 'batu 5'])(
        '%s is no index number',
        (text) => {
            expect(refusals(text, 'label')).toEqual([]);
        },
    );

    it('every place reads the lower-case and worded shapes: a gloss, a label, a definition, a key read as words', () => {
        for (const place of ['gloss', 'label', 'definition'] as const) {
            for (const text of ['she follows atu 425', 'as motif h310 tells', 'an Aarne-Thompson type 425 tale']) {
                expect([place, text, refusals(text, place).map((h) => h.family)]).toEqual([place, text, ['INDEX_NUMBER']]);
            }
        }
        // A key, read with its underscores as spaces, as the abstraction's validator reads one.
        expect(entries('atu_425'.replace(/_/g, ' '), 'label')).toEqual(['index.tale-type']);
        expect(entries('motif_h310'.replace(/_/g, ' '), 'label')).toEqual(['index.motif-word']);
    });
});

// ─── K. The gloss strictness switch ─────────────────────────────────────────────────────────────────────────────────

describe('K. the gloss strictness switch (D93: AS_NAMED)', () => {
    it('AS_NAMED is in force, and labelRefusalsIn reads it', () => {
        expect(GLOSS_STRICTNESS).toBe('AS_NAMED');
        expect(refusals('on the road back to the ship', 'gloss')).toEqual([]);
        expect(refusals('climbs K2 at dawn', 'gloss', { shownTags: new Set(), heldBySource: 'the slopes of K2' })).toEqual([]);
    });

    const q = (heldBySource: string): LabelRefusalOptions => ({ shownTags: new Set(), heldBySource });
    const rows: ReadonlyArray<readonly [string, LabelField, LabelRefusalOptions, readonly string[], readonly string[]]> = [
        // text, place, options, AS_NAMED, STRICT
        ['a snowflake settles on the oar', 'gloss', q('and the snowflake fell on the oar'), [], ['Snowflake Method']],
        ['a snowflake settles on the oar', 'gloss', NONE, ['Snowflake Method'], ['Snowflake Method']],
        ['climbs K2 at dawn', 'gloss', q('K2'), [], ['index.motif']],
        ['climbs K2 at dawn', 'gloss', NONE, ['index.motif'], ['index.motif']],
        ['on the road back to the ship', 'gloss', NONE, [], ['stage.the-road-back']],
        ['on The Road Back', 'gloss', NONE, ['stage.the-road-back'], ['stage.the-road-back']],
        ['“the road back”', 'gloss', NONE, ['stage.the-road-back'], ['stage.the-road-back']],
        ['ALL IS LOST', 'gloss', NONE, ['stage.all-is-lost'], ['stage.all-is-lost']],
        ['All is lost, he says.', 'gloss', NONE, [], ['stage.all-is-lost']],
        ['a difficult task is set', 'gloss', NONE, [], ['translator.difficult-task']],
        ['A Difficult Task', 'gloss', NONE, ['translator.difficult-task'], ['translator.difficult-task']],
        ['she sets him a difficult task', 'gloss', q('a difficult task'), [], ['translator.difficult-task']],
        // A distinctive phrase is no ordinary English: it counts however it is written, unless the quote says it.
        ['the road of trials begins', 'gloss', NONE, ['stage.road-of-trials'], ['stage.road-of-trials']],
        ['the road of trials begins', 'gloss', q('the road of trials'), [], ['stage.road-of-trials']],
        // A quote leaves alone only the matches it makes itself: one of an entry's names in the quote never lets the
        // gloss write another, either way round, and a gloss that writes a held name and another is refused.
        ['as Dan Harmon drew it', 'gloss', q('round the story circle'), ["Dan Harmon's Story Circle"], ["Dan Harmon's Story Circle"]],
        ['round the story circle', 'gloss', q('as Dan Harmon drew it'), ["Dan Harmon's Story Circle"], ["Dan Harmon's Story Circle"]],
        ['the story circle, as Dan Harmon drew it', 'gloss', q('round the story circle'), ["Dan Harmon's Story Circle"], ["Dan Harmon's Story Circle"]],
        ['the 22 story steps', 'gloss', q('as Truby said'), ["Truby's 22 Steps"], ["Truby's 22 Steps"]],
        // The same name written with other separators, case or apostrophes is the same match, and is left alone.
        ['round the story-circle', 'gloss', q('round the Story Circle'), [], ["Dan Harmon's Story Circle"]],
        ['the story circle and the story_circle', 'gloss', q('the storycircle'), [], ["Dan Harmon's Story Circle"]],
        ["the writer's journey", 'gloss', q('The Writer’s Journey'), [], ["The Writer's Journey"]],
        // Quoted with closing punctuation inside the marks, or in the German marks, an ordinary phrase reads as a name.
        ['“the road back.”', 'gloss', NONE, ['stage.the-road-back'], ['stage.the-road-back']],
        ['“The road back,” he said', 'gloss', NONE, ['stage.the-road-back'], ['stage.the-road-back']],
        ['“the road back?!”', 'gloss', NONE, ['stage.the-road-back'], ['stage.the-road-back']],
        ['„the road back“', 'gloss', NONE, ['stage.the-road-back'], ['stage.the-road-back']],
        ['„the road back.“', 'gloss', NONE, ['stage.the-road-back'], ['stage.the-road-back']],
        ['‚the road back‘', 'gloss', NONE, ['stage.the-road-back'], ['stage.the-road-back']],
        ['der „difficult task“, sagte er', 'gloss', NONE, ['translator.difficult-task'], ['translator.difficult-task']],
        // A quotation that holds the phrase among other words is speech, and punctuation after an unquoted phrase is none.
        ['“Go on the road back,” he said', 'gloss', NONE, [], ['stage.the-road-back']],
        ['on the road back. “Yes.”', 'gloss', NONE, [], ['stage.the-road-back']],
        ['on the road back…', 'gloss', NONE, [], ['stage.the-road-back']],
        // A label and a definition are held strictly under both values: no name test, no quote.
        ['the road back', 'label', NONE, ['stage.the-road-back'], ['stage.the-road-back']],
        ['as Dan Harmon drew it', 'definition', q('as Dan Harmon drew it'), ["Dan Harmon's Story Circle"], ["Dan Harmon's Story Circle"]],
        ['a difficult task is set', 'definition', q('a difficult task'), ['translator.difficult-task'], ['translator.difficult-task']],
        ['climbs K2 at dawn', 'label', q('K2'), ['index.motif'], ['index.motif']],
    ];
    it.each(rows)('%s (%s)', (text, place, opts, asNamed, strict) => {
        expect(labelRefusalsUnder('AS_NAMED', text, place, opts).map((h) => h.entry)).toEqual([...asNamed]);
        expect(labelRefusalsUnder('STRICT', text, place, opts).map((h) => h.entry)).toEqual([...strict]);
    });

    it('a label and a definition read the same under both values, for every entry’s every form', () => {
        for (const p of PHRASE_REFUSALS) {
            for (const f of p.forms) {
                for (const place of ['label', 'definition'] as const) {
                    for (const opts of [NONE, q(f)]) expect(labelRefusalsUnder('AS_NAMED', f, place, opts)).toEqual(labelRefusalsUnder('STRICT', f, place, opts));
                }
            }
        }
    });

    it('D107: a framework name that is an ordinary word counts in a gloss only written as a name, capitalised or quoted', () => {
        // In plain English, describing a passage, it is kept.
        expect(entries('The suitors\' machinations against Telemachus go on.', 'gloss')).toEqual([]);
        expect(entries('the machinations of the suitors', 'gloss')).toEqual([]);
        // Written as the framework's name, it is refused: quoted (straight or curly marks, closing punctuation inside),
        // in Title Case, in capitals, or capitalised where a text opens with it (the owner's "capitalised").
        for (const named of ['The suitors\' "machinations" go on.', 'the suitors’ “machinations,” as they say', 'The suitors\' Machinations go on.', 'their MACHINATIONS', 'Machinations fill the hall.']) {
            expect([named, entries(named, 'gloss')]).toEqual([named, ['Machinations']]);
        }
        // In a label and a definition it is refused however written, as D93 holds an ordinary phrase there.
        for (const place of ['label', 'definition'] as const) {
            expect([place, entries('the suitors’ machinations', place)]).toEqual([place, ['Machinations']]);
            expect(labelRefusalsUnder('AS_NAMED', 'machinations', place, NONE)).toEqual(labelRefusalsUnder('STRICT', 'machinations', place, NONE));
        }
        // STRICT holds a gloss as a label is held: refused however written.
        expect(labelRefusalsUnder('STRICT', 'the suitors’ machinations', 'gloss', NONE).map((h) => h.entry)).toEqual(['Machinations']);
        // The quote still exempts a name it writes itself.
        expect(entries('Their Machinations go on.', 'gloss', { shownTags: new Set(), heldBySource: 'their Machinations' })).toEqual([]);
        // Every other framework name still counts in a gloss however written (none is ordinary).
        expect(entries('a snowflake settles on the oar', 'gloss')).toEqual(['Snowflake Method']);
        expect(entries('the octalysis of the feast', 'gloss')).toEqual(['Octalysis']);
    });

    it('D107: "written as a name" reads the matches the name’s own pattern finds, so a capitalised name glued to a letter outside ASCII counts', () => {
        // The launch's pattern bounds the name by an ASCII word boundary, so a Greek letter or a kana before it is one.
        // The reading of "written as a name" once had a boundary of its own (no letter of any script), found no such
        // match, and dropped these as plain English.
        for (const glued of ['αMachinations', 'のMachinations', 'Ωμέγα αMachinations go on.']) expect([glued, entries(glued, 'gloss')]).toEqual([glued, ['Machinations']]);
        // A quoted phrase that opens with the name, the quotation closing later, is refused by its capital.
        expect(entries('The suitors: “Machinations fill the hall.”', 'gloss')).toEqual(['Machinations']);
        expect(entries('the "Machinations fill" of the hall', 'gloss')).toEqual(['Machinations']);
        // A capitalised occurrence opening a later sentence mid-gloss counts (a sentence's first word included) ...
        expect(entries('The suitors plot in the hall. Machinations fill the house.', 'gloss')).toEqual(['Machinations']);
        // ... and the same word in plain English there does not.
        expect(entries('The suitors plot in the hall; their machinations fill the house.', 'gloss')).toEqual([]);
    });

    it('D107, each edge decided by D93’s rule (quotation marks are its opening quotes, a backtick none; a capital is the first letter’s)', () => {
        const cases: ReadonlyArray<readonly [string, readonly string[], string]> = [
            ['αmachinations', [], 'glued to a Greek letter and found, but in lower case and unquoted: plain English'],
            ['_Machinations', [], 'glued to an underscore: the pattern does not find it, so it counts nowhere, a label included'],
            ['mACHINATIONS', [], 'its first letter in lower case, unquoted: not written as a name'],
            ['`machinations`', [], 'a backtick is no quotation mark'],
            ['MACHINATIONS', ['Machinations'], 'its first letter a capital'],
            ['"machinations"', ['Machinations'], 'in quotation marks'],
        ];
        for (const [text, gloss, why] of cases) expect([text, why, entries(text, 'gloss')]).toEqual([text, why, [...gloss]]);
        // In a label each one the pattern finds is refused however written; the underscore form is found by none.
        for (const [text] of cases) expect([text, entries(text, 'label')]).toEqual([text, text === '_Machinations' ? [] : ['Machinations']]);
    });

    it('D107, one definition of where the name stands: a capitalised name counts in a gloss exactly where a label finds it', () => {
        for (const before of ['', ' ', 'α', 'の', 'ß', 'é', '-', '‐', '"', '“', '(', '\u00A0', '_', '1', 'a', 'Z']) {
            const text = `${before}Machinations go on`;
            expect([text, entries(text, 'gloss')]).toEqual([text, entries(text, 'label')]);
        }
        // Both sides of the agreement are real: some of those are found, some are not.
        expect(entries('αMachinations go on', 'label')).toEqual(['Machinations']);
        expect(entries('aMachinations go on', 'label')).toEqual([]);
    });

    it('an ordinary phrase’s plural is read inside its quotation marks (the match’s named groups: before, phrase, plural)', () => {
        // The closing mark stands after the plural: the end of the match must count it, or the quotation never closes.
        expect(families('their “ordinary worlds” fade', 'gloss')).toEqual(['STAGE_NAME']);
        expect(families('their "ordinary worlds," they said', 'gloss')).toEqual(['STAGE_NAME']);
        expect(families('their ordinary worlds fade', 'gloss')).toEqual([]);
    });

    it('D107 leaves the launch’s own scan as it was: our own wording may not write the ordinary word, however written', () => {
        for (const t of ['the suitors’ machinations', 'Machinations', '“machinations”']) expect([t, frameworkNamesIn(t).map((h) => h.name)]).toEqual([t, ['Machinations']]);
    });

    it('an ordinary phrase in a gloss counts only written as a name; every ordinary entry is shown so', () => {
        for (const p of stageAndTranslator.filter((x) => x.ordinary)) {
            const f = p.forms[0];
            const title = f.replace(/\b\p{L}/gu, (c) => c.toUpperCase());
            expect([f, entries(`and then ${f} comes`, 'gloss')]).toEqual([f, []]);
            expect([f, entries(`and then ${f}, it comes`, 'gloss')]).toEqual([f, []]);
            for (const quoted of [`“${f}”`, `“${f},”`, `„${f}“`, `‚${f}.‘`, `"${f}!"`]) expect([f, quoted, entries(`and then ${quoted} comes`, 'gloss')]).toEqual([f, quoted, [p.id]]);
            expect([f, entries(`and then ${title} comes`, 'gloss')]).toEqual([f, [p.id]]);
        }
    });
});

// ─── L. No words of the text ────────────────────────────────────────────────────────────────────────────────────────

describe('L. a refusal carries no words of the text', () => {
    const known = new Set<string>([...PHRASE_REFUSALS.map((p) => p.id), ...INDEX_NUMBER_SHAPES.map((s) => s.id), PROMPT_TAG_ENTRY, ...FRAMEWORK_NAMES.map((f) => f.name)]);

    it('every hit is a family and a known entry, and nothing else', () => {
        const texts = ['ZQXMARKER call to adventure', 'ZQXMARKER Save the Cat', 'ZQXMARKER katabasis', 'ZQXMARKER F81 E3', 'ZQXMARKER tale type 300'];
        for (const t of texts) {
            for (const place of LABEL_FIELDS) {
                const hits = refusals(t, place, { shownTags: tagSet(['E3']), heldBySource: 'ZQXMARKER' });
                for (const h of hits) {
                    expect(Object.keys(h).sort()).toEqual(['entry', 'family']);
                    expect(LABEL_REFUSAL_FAMILIES).toContain(h.family);
                    expect(known.has(h.entry)).toBe(true);
                }
                expect(JSON.stringify(hits)).not.toContain('ZQXMARKER');
            }
        }
    });

    it('every entry id is unique and shaped as its family names it, and each family is refused where its rule says', () => {
        const ids = PHRASE_REFUSALS.map((p) => p.id);
        expect(new Set(ids).size).toBe(ids.length);
        for (const p of PHRASE_REFUSALS) {
            const prefix = { STAGE_NAME: 'stage', TRANSLATOR_TERM: 'translator', SCHOLARLY_TERM: 'scholarly' }[p.family];
            expect(p.id).toMatch(new RegExp(`^${prefix}\\.[a-z0-9]+(?:-[a-z0-9]+)*$`));
            expect([p.id, p.source.length > 10, p.reason.length > 20]).toEqual([p.id, true, true]);
        }
        for (const f of LABEL_REFUSAL_FAMILIES) expect([f, FAMILY_RULES[f].refusedIn]).toEqual([f, f === 'SCHOLARLY_TERM' ? ['label', 'definition'] : [...LABEL_FIELDS]]);
    });

    it('reports the families in their order, each entry once', () => {
        const text = 'E3, Save the Cat, the road of trials, a magical agent, katabasis, ATU 425 and the road of trials again';
        expect(refusals(text, 'label', { shownTags: tagSet(['E3']) })).toEqual([
            { family: 'PROMPT_TAG', entry: PROMPT_TAG_ENTRY },
            { family: 'FRAMEWORK_NAME', entry: 'Save the Cat' },
            { family: 'STAGE_NAME', entry: 'stage.road-of-trials' },
            { family: 'TRANSLATOR_TERM', entry: 'translator.magical-agent' },
            { family: 'SCHOLARLY_TERM', entry: 'scholarly.katabasis' },
            { family: 'INDEX_NUMBER', entry: 'index.tale-type' },
        ]);
    });
});

// ─── M. Bounds ──────────────────────────────────────────────────────────────────────────────────────────────────────

describe('M. what is read is bounded', () => {
    it('a text or a quote past the bound is a programming error', () => {
        expect(() => refusals('a'.repeat(LABEL_TEXT_MAX_CHARS + 1), 'gloss')).toThrow(RangeError);
        expect(() => refusals('a gloss', 'gloss', { shownTags: new Set(), heldBySource: 'a'.repeat(LABEL_TEXT_MAX_CHARS + 1) })).toThrow(RangeError);
        expect(refusals('a'.repeat(LABEL_TEXT_MAX_CHARS), 'label')).toEqual([]);
    });
});

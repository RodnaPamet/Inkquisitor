/**
 * The bible's Markdown bundle (src/lib/bible/bundle-format.ts, Phase 1.3):
 * the files a bible becomes, that they are a function of the bible alone,
 * that each element file's frontmatter reads back as exactly what was
 * written, and that the YAML reader refuses what it must.
 */
/**
 * The YAML library, passed through but watched (audit A-106: count the work, never time it): the options the reader
 * hands the parser, and whether the reader is inside its own visit (where its duplicate-key check runs).
 */
jest.mock('yaml', () => {
    const actual = jest.requireActual<typeof import('yaml')>('yaml');
    const watch = { inVisit: 0 };
    const visit = Object.assign(
        jest.fn((...args: Parameters<typeof actual.visit>) => {
            watch.inVisit += 1;
            try {
                return actual.visit(...args);
            } finally {
                watch.inVisit -= 1;
            }
        }),
        actual.visit,
    );
    return { ...actual, parseDocument: jest.fn((...args: Parameters<typeof actual.parseDocument>) => actual.parseDocument(...args)), visit, __watch: watch };
});
import { Document, parseDocument } from 'yaml';
import {
    bundleFiles,
    decodeUtf8,
    elementFrontmatter,
    FrontmatterError,
    frontmatterOf,
    parseYamlFrontmatter,
    richTextLines,
    type BibleBundle,
    materialOfPath,
    markdownText,
} from '@/lib/bible/bundle-format';
import { BIBLE_KINDS } from '@/lib/bible/kinds';
import { getTemplate } from '@/lib/bible/templates';
import { sampleBundle } from '../../helpers/bible-bundle-fixture';

const read = (text: string) => parseYamlFrontmatter(frontmatterOf(decodeUtf8(new TextEncoder().encode(text))));

function refusal(fn: () => unknown): string {
    try {
        fn();
    } catch (err) {
        if (err instanceof FrontmatterError) return err.reason;
        throw err;
    }
    throw new Error('accepted');
}

describe('bundleFiles', () => {
    it('writes a manifest, book.md, an index per kind with entries and a file per element, in path order', () => {
        const files = bundleFiles(sampleBundle());
        expect([...files.keys()]).toEqual([
            'book.md',
            'character/_index.md',
            'character/mara-vell.md',
            'character/tam-vell.md',
            'custom/_index.md',
            'custom/tide-tables.md',
            'faction/_index.md',
            'faction/salt-guild.md',
            'manifest.json',
        ]);
        const manifest = JSON.parse(files.get('manifest.json')!) as { format: string; version: number; templateFields: Record<string, string[]> };
        expect(manifest).toMatchObject({ format: 'inkquisitor-bible', version: 1 });
        // Every kind's template keys as the writer knew them, in template order:
        // an import clears only these when a file leaves one out.
        expect(Object.keys(manifest.templateFields)).toEqual(BIBLE_KINDS.map((k) => k.toLowerCase()));
        for (const kind of BIBLE_KINDS) expect(manifest.templateFields[kind.toLowerCase()]).toEqual(getTemplate(kind).fields.map((f) => f.key));
        expect(files.get('character/_index.md')).toContain('- [Mara Vell](mara-vell.md): Draft');
        // Export-only directories are always declared (6.H-a), so a bundle with materials and one without share a manifest.
        expect((manifest as unknown as { exportOnly: string[] }).exportOnly).toEqual(['materials/']);
    });

    it('writes each material for reading, export-only, in its paragraphs (keywords as a list); none adds no file (6.H-a, #91)', () => {
        const without = bundleFiles(sampleBundle());
        expect([...without.keys()].some((k) => k.startsWith('materials/'))).toBe(false);
        const withMaterials = bundleFiles({
            ...sampleBundle(),
            materials: [
                { kind: 'SYNOPSIS', versionNumber: 3, items: [{ text: 'Mara crosses.', para: true }, { text: 'She pays.', para: false }, { text: 'She lands.', para: true }] },
                { kind: 'KEYWORDS', versionNumber: 1, items: [{ text: 'ferry fantasy', para: true }, { text: 'drowned country', para: false }] },
                { kind: 'AUTHOR_BIO', versionNumber: 2, items: [{ text: 'M. R. Vell keeps a boat.', para: true }] },
            ],
        });
        expect([...withMaterials.keys()].filter((k) => k.startsWith('materials/'))).toEqual(['materials/author-bio.md', 'materials/keywords.md', 'materials/synopsis.md']);
        expect(withMaterials.get('materials/synopsis.md')).toBe('# Synopsis\n\n_Version 3. A draft from your answers: read every sentence before you use it. This file is for reading; an import does not read it._\n\nMara crosses. She pays.\n\nShe lands.\n');
        expect(withMaterials.get('materials/keywords.md')).toContain('\n- ferry fantasy\n- drowned country\n');
        // Every other file is unchanged by the materials.
        for (const [name, body] of without) expect(withMaterials.get(name)).toBe(body);
        expect(materialOfPath('materials/synopsis.md')).toBe('SYNOPSIS');
        expect(materialOfPath('materials/notes.md')).toBeNull();
        expect(materialOfPath('materials/synopsis.md.bak')).toBeNull();
    });

    it('is a function of the bible alone: the same files for the same bible, whatever order the elements and relations come in', () => {
        const a = bundleFiles(sampleBundle());
        const shuffled: BibleBundle = sampleBundle();
        const elements = [...shuffled.elements].reverse().map((e) => ({ ...e, relations: [...e.relations].reverse() }));
        const b = bundleFiles({ ...shuffled, elements });
        expect([...b]).toEqual([...a]);
    });

    it('an element file’s frontmatter reads back as what was written: types, rich text and lists kept exactly', () => {
        const bundle = sampleBundle();
        const files = bundleFiles(bundle);
        const mara = bundle.elements.find((e) => e.slug === 'mara-vell')!;
        const fm = read(files.get('character/mara-vell.md')!);
        expect(fm).toEqual(elementFrontmatter(mara));
        expect(fm).toMatchObject({
            kind: 'CHARACTER',
            slug: 'mara-vell',
            summary: 'A ferrywoman.\n\nShe owes the guild & fears the "water".',
            fields: { agency: 3, defining_traits: ['stubborn', 'dry-witted', '#first'], speaking_voice: mara.fields.get('speaking_voice') },
            relations: [
                { type: 'member_of', to: 'salt-guild', note: 'Reluctantly' },
                { type: 'sibling_of', to: 'tam-vell' },
            ],
        });
        // Field keys follow the template order, not the map's.
        expect(Object.keys((fm as { fields: object }).fields)).toEqual(['role', 'prominence', 'defining_traits', 'speaking_voice', 'agency']);
    });

    it('omits what is empty, carries a custom label only on a CUSTOM element, and reads relations from both ends in the bodies', () => {
        const files = bundleFiles(sampleBundle());
        const tam = files.get('character/tam-vell.md')!;
        expect(read(tam)).toEqual({ kind: 'CHARACTER', name: 'Tam Vell', slug: 'tam-vell', status: 'SETTLED' });
        expect(tam).toContain('- sibling of [Mara Vell](../character/mara-vell.md)');
        expect(files.get('faction/salt-guild.md')).toContain('- has member [Mara Vell](../character/mara-vell.md): Reluctantly');
        expect(read(files.get('custom/tide-tables.md')!)).toMatchObject({ customLabel: 'Almanac' });
        expect(files.get('character/mara-vell.md')).toContain('## Speaking voice\n\nShort clipped sentences & no small talk.\n- never swears');
        expect(files.get('character/mara-vell.md')).toContain('## Drive to act\n\n3 of 5 (Mostly reacts to events to Mostly forces events)');
    });

    it('puts the book’s details in book.md’s frontmatter', () => {
        expect(read(bundleFiles(sampleBundle()).get('book.md')!)).toEqual({
            title: 'The Salt Roads',
            logline: 'A ferrywoman crosses a drowned country.\n\nShe carries a debt.',
            genre: 'Fantasy',
            targetLength: 90_000,
            stage: 'PLANNING',
        });
    });

    it('carries the pen name (6.2) in book.md only when the book has one', () => {
        const withPen = sampleBundle();
        withPen.book = { ...withPen.book, penName: 'M. R. Vell' };
        const files = bundleFiles(withPen);
        expect(read(files.get('book.md')!)).toMatchObject({ penName: 'M. R. Vell' });
        expect(files.get('book.md')).toContain('By M. R. Vell');
        expect(read(bundleFiles(sampleBundle()).get('book.md')!)).not.toHaveProperty('penName');
    });
});

describe('the generated Markdown bodies (#55 item 1)', () => {
    /** A body: what follows a file's frontmatter (the whole file when it has none). */
    const bodyOf = (text: string) => (text.startsWith('---\n') ? text.slice(text.indexOf('\n---\n', 4) + 5) : text);
    const TAG = '<img src=x onerror=alert(1)';
    const LINK = '[click](javascript:alert(1))';

    it('writes `<`, `[` and `]` of a value as character references: no tag or link a viewer would render, the frontmatter untouched', () => {
        const bundle = sampleBundle();
        bundle.book = { ...bundle.book, title: `Salt ${TAG}`, logline: `A crossing ${LINK}`, penName: `M. ${TAG}` };
        const mara = bundle.elements.find((e) => e.slug === 'mara-vell')!;
        const guild = bundle.elements.find((e) => e.slug === 'salt-guild')!;
        const marked = {
            ...mara,
            name: `Mara ${LINK}`,
            summary: `She hides a note: ${TAG} and later > closes it.`,
            fields: new Map([...mara.fields, ['role', `Lead ${TAG}`], ['defining_traits', [`stubborn ${LINK}`, 'x] (javascript:alert(2))']]]),
            relations: [{ type: 'member_of', to: 'salt-guild', note: `Reluctantly ${TAG}` }],
        };
        const files = bundleFiles({
            ...bundle,
            elements: [guild, marked, ...bundle.elements.filter((e) => e !== mara && e !== guild)],
            materials: [{ kind: 'SYNOPSIS', versionNumber: 1, items: [{ text: `Mara crosses ${TAG} >`, para: true }] }],
        });
        for (const [name, text] of files) {
            if (name === 'manifest.json') continue;
            const body = bodyOf(text);
            expect(body).not.toContain('<');
            expect(body).not.toContain('](javascript');
            expect(body).not.toContain('[click]');
        }
        const maraFile = files.get('character/mara-vell.md')!;
        expect(bodyOf(maraFile)).toContain('She hides a note: &lt;img src=x onerror=alert(1) and later > closes it.');
        expect(bodyOf(maraFile)).toContain('# Mara &#91;click&#93;(javascript:alert(1))');
        // The link the body itself makes around another element's name keeps its brackets; the name inside is escaped.
        expect(bodyOf(files.get('faction/salt-guild.md')!)).toContain('- has member [Mara &#91;click&#93;(javascript:alert(1))](../character/mara-vell.md): Reluctantly &lt;img');
        expect(files.get('character/_index.md')).toContain('- [Mara &#91;click&#93;(javascript:alert(1))](mara-vell.md): Draft');
        // The frontmatter is the data: it reads back as exactly what was stored.
        expect(read(maraFile)).toEqual(elementFrontmatter(marked));
        expect(read(maraFile)).toMatchObject({ name: `Mara ${LINK}`, summary: `She hides a note: ${TAG} and later > closes it.` });
        expect(read(files.get('book.md')!)).toMatchObject({ title: `Salt ${TAG}`, logline: `A crossing ${LINK}`, penName: `M. ${TAG}` });
    });

    it('leaves text without those characters byte for byte as before', () => {
        expect(markdownText('A ferrywoman & her "water" — 4 > 3, a\\b')).toBe('A ferrywoman & her "water" — 4 > 3, a\\b');
        expect(markdownText('<[]>')).toBe('&lt;&#91;&#93;>');
    });
});

describe('reading frontmatter', () => {
    it('accepts a byte-order mark and CRLF line ends (a file edited on Windows)', () => {
        expect(read('﻿---\r\nname: Mara\r\nkind: CHARACTER\r\n---\r\n\r\nbody')).toEqual({ name: 'Mara', kind: 'CHARACTER' });
    });

    it('refuses a file without a frontmatter block, and bytes that are not UTF-8', () => {
        expect(refusal(() => read('# Just Markdown\n'))).toBe('FRONTMATTER_MISSING');
        expect(refusal(() => read('---\nname: x\n'))).toBe('FRONTMATTER_MISSING');
        expect(refusal(() => decodeUtf8(new Uint8Array([0x2d, 0xff, 0xfe])))).toBe('NOT_UTF8');
    });

    it('refuses any alias, so the billion-laughs expansion never starts', () => {
        expect(refusal(() => parseYamlFrontmatter('a: &x [1, 2]\nb: *x\n'))).toBe('YAML_ALIAS');
        const laughs = ['a: &a ["lol","lol","lol","lol","lol","lol","lol","lol","lol"]'];
        for (let i = 1; i < 10; i++) {
            const prev = String.fromCharCode(96 + i);
            const next = String.fromCharCode(97 + i);
            laughs.push(`${next}: &${next} [${Array(9).fill(`*${prev}`).join(',')}]`);
        }
        // Counted, never timed (A-106): the document is never turned into values, so no alias is ever expanded.
        const toJS = jest.spyOn(Document.prototype, 'toJS');
        try {
            expect(refusal(() => parseYamlFrontmatter(laughs.join('\n')))).toBe('YAML_ALIAS');
            expect(toJS).not.toHaveBeenCalled();
        } finally {
            toJS.mockRestore();
        }
    });

    it.each([['a: !!binary aGk=\n'], ['a: !custom x\n'], ['a: !!str 3\n'], ['a: !!js/function "x"\n']])('refuses an explicit tag: %s', (yaml) => {
        expect(['YAML_TAG', 'YAML_INVALID']).toContain(refusal(() => parseYamlFrontmatter(yaml)));
    });

    it('refuses a duplicate key and broken YAML', () => {
        expect(refusal(() => parseYamlFrontmatter('a: 1\na: 2\n'))).toBe('YAML_INVALID');
        expect(refusal(() => parseYamlFrontmatter('a:\n  b: 1\n  c: 2\n  b: 3\n'))).toBe('YAML_INVALID');
        expect(refusal(() => parseYamlFrontmatter('a: [{x: 1, x: 2}]\n'))).toBe('YAML_INVALID');
        expect(refusal(() => parseYamlFrontmatter('? [1]\n: 2\n'))).toBe('YAML_INVALID');
        expect(refusal(() => parseYamlFrontmatter('a: [1, 2\n'))).toBe('YAML_INVALID');
        // A number and a string that print alike are one key of the object they become: refused, never collapsed.
        expect(refusal(() => parseYamlFrontmatter('1: a\n"1": b\n'))).toBe('YAML_INVALID');
    });

    it('reads a huge mapping in linear time, a duplicate at its end still refused (1.H: the library check was quadratic)', () => {
        const mapping = (n: number): string[] => Array.from({ length: n }, (_, i) => `k${i}: [a, {x: 1}]`);

        // Correctness, untimed: every key read, and a duplicate at the very end refused.
        const keys = mapping(20_000);
        expect(Object.keys(parseYamlFrontmatter(keys.join('\n')) as object)).toHaveLength(20_000);
        expect(refusal(() => parseYamlFrontmatter([...keys, 'k7: again'].join('\n')))).toBe('YAML_INVALID');

        // Counted, never timed (A-106; it once rested on a ratio of timings, which read 8.05 on a loaded CI runner).
        // The library's own duplicate check compares every key with every other (`uniqueKeys`, ~4.9 s at 20,000
        // keys): it is handed `false`. The reader's check makes one set lookup per key — each mapping's keys, the
        // outer one's and the inner `{x: 1}`'s — so eight times the keys is exactly eight times the lookups.
        const watch = jest.requireMock<{ __watch: { inVisit: number } }>('yaml').__watch;
        const realHas = Set.prototype.has;
        const lookups = (text: string): number => {
            let n = 0;
            const has = jest.spyOn(Set.prototype, 'has').mockImplementation(function (this: Set<unknown>, value: unknown) {
                if (watch.inVisit > 0) n += 1;
                return realHas.call(this, value);
            });
            try {
                parseYamlFrontmatter(text);
            } finally {
                has.mockRestore();
            }
            return n;
        };
        const small = lookups(mapping(2_500).join('\n'));
        const large = lookups(mapping(20_000).join('\n'));
        expect(small).toBe(2 * 2_500);
        expect(large).toBe(8 * small);
        expect(jest.mocked(parseDocument).mock.calls.at(-1)?.[1]).toMatchObject({ uniqueKeys: false });
    });

    it('reads plain values with the core schema: no YAML 1.1 surprises', () => {
        expect(parseYamlFrontmatter('a: yes\nb: 012\nc: null\nd: "3"\n')).toEqual({ a: 'yes', b: 12, c: null, d: '3' });
    });
});

describe('richTextLines', () => {
    it('reduces rich text to its text, a line per block', () => {
        expect(richTextLines('<h2>Voice</h2><p>a &amp; <em>c</em></p><ul><li><p>x</p></li><li><p>y</p></li></ul>')).toEqual(['Voice', 'a & c', '- x', '- y']);
    });

    it('never puts markup into the readable body, even text that spells a tag (the frontmatter keeps it exactly)', () => {
        expect(richTextLines('<p>a &lt;script&gt;x&lt;/script&gt; b</p>').join(' ')).not.toMatch(/<|>/);
    });
});

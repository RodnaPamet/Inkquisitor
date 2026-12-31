/**
 * A game's design document (12.9, D74): one model, three forms. Every kind has a section, an empty section says "Not
 * written yet" in all three, all three hold the same entries, the same game gives the same Markdown and Word bytes, and
 * nothing that draws it reaches a model (D3, D75: the words are the author's).
 */
import path from 'node:path';
import { readZip } from '@/lib/archive/zip';
import { STORED_KINDS } from '@/lib/bible/kinds';
import { designDocumentDocx } from '@/lib/game/document/docx';
import { DOCUMENT_SECTION_IDS, DOCUMENT_WORDS } from '@/lib/game/document/headings';
import { designDocumentMarkdown } from '@/lib/game/document/markdown';
import { buildDesignDocument, documentEntryIds, SECTION_OF } from '@/lib/game/document/model';
import { designDocumentPdf } from '@/lib/game/document/pdf';
import type { GameSnapshot } from '@/lib/game/snapshot';
import { bundledSpecifiers, reachFrom, resolveSpecifier } from '../../../helpers/client-import-graph';
import { EXAMPLE_GAME, everyKindGame, HALL, HOOK } from '../../../helpers/game-spec';
import { pdfText } from '../../../helpers/pdf-text';
import { GIT_POPULATION } from '../../../helpers/population';
import { firstPartyModules, REPO_ROOT } from '../../../helpers/repo-files';

const AT = new Date('2026-12-30T00:00:00.000Z');
const LIMITS = { maxEntries: 64, maxEntryBytes: 8 * 1024 * 1024, maxTotalBytes: 16 * 1024 * 1024, maxRatio: 400 };
const squeeze = (s: string) => s.replace(/\s+/g, ' ').trim();

const XML_ENTITIES: Readonly<Record<string, string>> = { lt: '<', gt: '>', quot: '"', apos: "'", amp: '&' };
/** A DOCX body's words: each paragraph's runs (`<w:t>`) joined, one paragraph a line, the XML entities decoded in one pass. */
function docxWords(xml: string): string {
    return [...xml.matchAll(/<w:p[ >][\s\S]*?<\/w:p>/g)]
        .map((p) => [...p[0].matchAll(/<w:t(?: [^>]*)?>([^<]*)<\/w:t>/g)].map((r) => r[1]).join(''))
        .join('\n')
        .replace(/&(lt|gt|quot|apos|amp);/g, (_, name: string) => XML_ENTITIES[name]);
}

async function threeForms(game: GameSnapshot): Promise<{ markdown: string; docx: string; pdf: string }> {
    const model = buildDesignDocument(game);
    const docx = readZip(await designDocumentDocx(model, { at: AT }), LIMITS);
    const xml = Buffer.from(docx.get('word/document.xml')!).toString('utf8');
    const words = docxWords(xml);
    return { markdown: designDocumentMarkdown(model), docx: words, pdf: pdfText(await designDocumentPdf(model, { generatedAt: '2026-12-30' })) };
}

describe('the sections', () => {
    it('every kind the database can hold has one, so no entry of a kind added later goes unprinted', () => {
        expect(Object.keys(SECTION_OF).sort()).toEqual([...STORED_KINDS].sort());
        for (const section of Object.values(SECTION_OF)) expect(DOCUMENT_SECTION_IDS).toContain(section);
    });

    it('are always all there, in one order, the last one what is still open', () => {
        for (const game of [EXAMPLE_GAME, everyKindGame(), { ...EXAMPLE_GAME, entries: [], links: [] }]) {
            expect(buildDesignDocument(game).sections.map((s) => s.id)).toEqual([...DOCUMENT_SECTION_IDS]);
        }
    });

    it('a game with one entry of every kind prints each entry once, in its kind\'s section', () => {
        const game = everyKindGame();
        const model = buildDesignDocument(game);
        expect(documentEntryIds(model).sort()).toEqual(game.entries.map((e) => e.id).sort());
        for (const section of model.sections) for (const e of section.entries) expect(SECTION_OF[game.entries.find((x) => x.id === e.id)!.kind]).toBe(section.id);
    });
});

describe('the three forms', () => {
    it('an empty section says "Not written yet" in each, under the same headings', async () => {
        const model = buildDesignDocument(EXAMPLE_GAME);
        const empty = model.sections.filter((s) => s.entries.length === 0 && s.open.length === 0);
        expect(empty.length).toBeGreaterThan(0);
        const forms = await threeForms(EXAMPLE_GAME);
        const count = (text: string) => text.split(DOCUMENT_WORDS.notWritten).length - 1;
        expect([count(forms.markdown), count(forms.docx), count(squeeze(forms.pdf))]).toEqual([empty.length, empty.length, empty.length]);
        for (const text of Object.values(forms)) for (const id of DOCUMENT_SECTION_IDS) expect(squeeze(text)).toContain(DOCUMENT_WORDS.headings[id]);
    });

    it('all three hold the same entries, their figures and what their links need, by name', async () => {
        const forms = await threeForms(EXAMPLE_GAME);
        for (const [form, raw] of Object.entries(forms)) {
            const text = squeeze(raw);
            for (const e of EXAMPLE_GAME.entries) expect([form, text.includes(e.name)]).toEqual([form, true]);
            expect([form, text.includes('The Drowned City'), text.includes(DOCUMENT_WORDS.subtitle)]).toEqual([form, true, true]);
            // A figure with its unit, and a condition in words with names read from this game: never an id.
            expect([form, text.includes('2.5 kilograms')]).toEqual([form, true]);
            expect([form, text.includes('Grapple Hook') && text.includes('Long Breath')]).toEqual([form, true]);
            expect([form, text.includes(HOOK), text.includes(HALL)]).toEqual([form, false, false]);
        }
    });

    it('every kind, every field: nothing throws, and each entry is in each form', async () => {
        const game = everyKindGame('zebra');
        const forms = await threeForms(game);
        for (const [form, raw] of Object.entries(forms)) {
            const text = squeeze(raw);
            expect([form, game.entries.filter((e) => !text.includes(e.name)).map((e) => e.name)]).toEqual([form, []]);
            // Markup an author typed into a line is text, never markup of ours.
            expect([form, text.includes('<b>marks</b>') || text.includes('marks')]).toEqual([form, true]);
        }
        // Never a script tag, and the author's '<b>marks</b>' never followed by a heading of ours on the next line.
        expect(forms.markdown.includes('<script')).toBe(false);
        expect(forms.markdown.split('<b>marks</b>').slice(1).some((after) => /^\s*\n#/.test(after))).toBe(false);
    });

    it('what an author typed is never read as Markdown: an entity stays its letters, a numbered opening stays a sentence', async () => {
        const first = EXAMPLE_GAME.entries[0]!;
        const hostile: GameSnapshot = {
            ...EXAMPLE_GAME,
            title: '2049. &amp; after',
            entries: EXAMPLE_GAME.entries.map((e) => (e.id === first.id ? { ...e, name: '&copy; Vault &#35;1', summary: '1984. The war began.\n7) and it never ended &lt;b&gt;' } : e)),
        };
        const forms = await threeForms(hostile);
        // Each is escaped where a reader of Markdown would otherwise take it for an entity or the start of a list.
        expect(forms.markdown).toContain('# 2049\\. \\&amp; after');
        // A numeric one is broken by the escape of its `#`, which is the same thing said another way.
        expect(forms.markdown).toContain('### \\&copy; Vault &\\#35;1');
        expect(forms.markdown).toContain('\n1984\\. The war began.\n');
        expect(forms.markdown).toContain('\n7\\) and it never ended \\&lt;b\\&gt;\n');
        // No line of the author's is left as an entity or as a list's first item.
        expect(forms.markdown.split('\n').filter((l) => /^\d+[.)] /.test(l) || /(^|[^\\])&#?[0-9A-Za-z]+;/.test(l))).toEqual([]);
        // The other two forms print the same letters, as they were typed.
        for (const text of [forms.docx, squeeze(forms.pdf)]) {
            expect(text).toContain('&copy; Vault &#35;1');
            expect(text).toContain('1984. The war began.');
            expect(text).toContain('7) and it never ended &lt;b&gt;');
        }
    });

    it('the same game gives the same Markdown and the same Word bytes, whatever order it was read in', async () => {
        const shuffled: GameSnapshot = { ...EXAMPLE_GAME, entries: [...EXAMPLE_GAME.entries].reverse(), links: [...EXAMPLE_GAME.links].reverse() };
        const [a, b] = [buildDesignDocument(EXAMPLE_GAME), buildDesignDocument(shuffled)];
        expect(designDocumentMarkdown(b)).toBe(designDocumentMarkdown(a));
        expect(Buffer.from(await designDocumentDocx(b, { at: AT })).equals(Buffer.from(await designDocumentDocx(a, { at: AT })))).toBe(true);
    });

    it('what is still open names the entry, what is not written, and a need that names something deleted', () => {
        const broken: GameSnapshot = {
            ...EXAMPLE_GAME,
            links: EXAMPLE_GAME.links.map((l) => (l.type === 'leads_to' ? { ...l, fields: { ...l.fields, needs: { all: [{ is: 'HAS' as const, id: 'ckgone0000000000000000001', atLeast: 1 }] } } } : l)),
        };
        const open = buildDesignDocument(broken).sections.find((s) => s.id === 'STILL_OPEN')!.open;
        expect(open.length).toBeGreaterThan(0);
        const text = designDocumentMarkdown(buildDesignDocument(broken));
        expect(text).toContain(DOCUMENT_WORDS.open.broken);
        expect(text).toContain(DOCUMENT_WORDS.open.emptyFields);
    });
});

describe('no model takes part (D3, D75)', () => {
    const CORE = ['src/lib/ai/providers/anthropic.ts', 'src/lib/ai/providers/registry.ts', 'src/lib/ai/call-structured.ts', 'src/lib/ai/server-tool-loop.ts', 'src/lib/ai/model-stub.ts', 'src/app-layer/usecases/model-calls.ts'].map((f) => path.join(REPO_ROOT, f));

    it('nothing the document, the checklist or the milestones import reaches a model module', () => {
        const core = new Set(CORE);
        const models = new Set([
            ...CORE,
            ...firstPartyModules(GIT_POPULATION.files).filter((f) => bundledSpecifiers(GIT_POPULATION.textOf(f), f).some((spec) => { const t = resolveSpecifier(spec, f); return t !== null && core.has(t); })),
        ]);
        const roots = [
            ...['headings', 'model', 'markdown', 'docx', 'pdf'].map((f) => `src/lib/game/document/${f}.ts`),
            ...['checklist', 'read-model', 'milestone-changes', 'storage', 'vocabulary'].map((f) => `src/lib/game/readiness/${f}.ts`),
            'src/app-layer/usecases/game-readiness.ts',
            'src/app-layer/usecases/game-milestones.ts',
        ].map((f) => path.join(REPO_ROOT, f));
        const reach = reachFrom(roots);
        expect(roots.every((r) => reach.reached.has(r))).toBe(true);
        expect([...reach.reached.keys()].filter((f) => models.has(f)).map((f) => reach.via(f))).toEqual([]);
        // The check can fail: the question engine's seam is a model module, and is found from its own root.
        const seam = path.join(REPO_ROOT, 'src/lib/interview/model-seam.ts');
        expect([...reachFrom([seam]).reached.keys()].some((f) => models.has(f))).toBe(true);
    });
});

/**
 * THE USEFULNESS CORPUS, read as the product reads a scene (Phase 5.H-b, roadmap 5.H item 3, D36). Pure: it is handed
 * each book's text and its manifest entry (`tests/fixtures/prose-corpus/`), and never reads a file itself, so the unit
 * test and the sampling script (`scripts/prose-usefulness.ts`) read the same scenes.
 *
 * A book's text is paragraphs separated by a blank line, `_underscores_` marking italics (Project Gutenberg's own
 * mark). Each book is cut into SCENES of about `CORPUS_SCENE_WORDS` words at paragraph boundaries, each written as the
 * editor stores a scene (TipTap HTML: `<p>`, `<em>`) and read back through 5.2's `sceneProseText` — the very text,
 * italic runs and offsets a real check reads. The book's word baseline is built from all of its scenes, as the worker
 * builds a book's. Each book's style sheet is compiled from its manifest's fields by the product's own compiler.
 *
 * The texts are public domain (docs/prose-check-corpus.md); nothing here is author text.
 */
import { buildBaseline } from '../baseline';
import { runProseChecks, type EngineFinding } from '../engine';
import { sceneProseText } from '../scene-text';
import { compileStyleSheet, type CompiledStyleSheet } from '../style-sheet';
import type { WordBaseline } from '../rules/types';
import type { FieldValue } from '@/lib/bible/field-values';

/** Words a corpus scene holds, about (a scene is cut at the paragraph that passes it). */
export const CORPUS_SCENE_WORDS = 2_500;

export interface CorpusBookEntry {
    id: string;
    title: string;
    author: string;
    published: number;
    genre: string;
    ebook: number;
    sheet: Readonly<Record<string, FieldValue>>;
    characters: readonly string[];
}

export interface CorpusManifest {
    books: readonly CorpusBookEntry[];
}

export interface CorpusScene {
    /** `<bookId>#<n>`, n from 1. */
    id: string;
    bookId: string;
    /** The scene as the editor would store it. */
    html: string;
    /** What the checks read (`sceneProseText`). */
    text: string;
    italics: Array<{ start: number; end: number }>;
}

export interface CorpusBook {
    entry: CorpusBookEntry;
    sheet: CompiledStyleSheet;
    characters: Array<{ id: string; name: string }>;
    scenes: CorpusScene[];
    baseline: WordBaseline;
}

const escapeHtml = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

/** One paragraph as TipTap stores it: `_x_` becomes `<em>x</em>` (an unmatched underscore is kept as text). */
export function paragraphHtml(paragraph: string): string {
    const parts = paragraph.split('_');
    if (parts.length % 2 === 0) return `<p>${escapeHtml(paragraph)}</p>`;
    return `<p>${parts.map((p, i) => (i % 2 === 1 ? `<em>${escapeHtml(p)}</em>` : escapeHtml(p))).join('')}</p>`;
}

/** A book's text cut into scenes of about `CORPUS_SCENE_WORDS` words, each read as a check reads it. */
export function corpusScenes(bookId: string, text: string, sceneWords = CORPUS_SCENE_WORDS, idPrefix = bookId): CorpusScene[] {
    const paragraphs = text.split(/\n\s*\n/).map((p) => p.trim()).filter((p) => p.length > 0);
    const scenes: CorpusScene[] = [];
    let current: string[] = [];
    let words = 0;
    const flush = () => {
        if (current.length === 0) return;
        const html = current.map(paragraphHtml).join('');
        const read = sceneProseText(html);
        scenes.push({ id: `${idPrefix}#${scenes.length + 1}`, bookId, html, text: read.text, italics: read.italics });
        current = [];
        words = 0;
    };
    for (const p of paragraphs) {
        current.push(p);
        words += p.split(/\s+/).length;
        if (words >= sceneWords) flush();
    }
    flush();
    return scenes;
}

export function corpusBook(entry: CorpusBookEntry, text: string): CorpusBook {
    const scenes = corpusScenes(entry.id, text);
    return {
        entry,
        sheet: compileStyleSheet(`corpus-${entry.id}`, entry.sheet),
        characters: entry.characters.map((name, i) => ({ id: `${entry.id}-c${i + 1}`, name })),
        scenes,
        baseline: buildBaseline(scenes.map((s) => s.text)),
    };
}

/**
 * The HELD-OUT excerpt of a book (5.H-b review): the text after the main excerpt, which neither the retune nor the
 * rubric saw. Its scenes are `<bookId>/held-out#n`; its word baseline is the whole book as read (both excerpts), as the
 * worker builds a book's from every scene.
 */
export function heldOutBook(entry: CorpusBookEntry, mainText: string, heldOutText: string): CorpusBook {
    const main = corpusScenes(entry.id, mainText);
    const scenes = corpusScenes(entry.id, heldOutText, CORPUS_SCENE_WORDS, `${entry.id}/held-out`);
    return {
        entry,
        sheet: compileStyleSheet(`corpus-${entry.id}`, entry.sheet),
        characters: entry.characters.map((name, i) => ({ id: `${entry.id}-c${i + 1}`, name })),
        scenes,
        baseline: buildBaseline([...main, ...scenes].map((s) => s.text)),
    };
}

/** A finding of the corpus: where it is, what it says, and the sentence it is in (public-domain text). */
export interface CorpusFinding {
    /** `<sceneId>:<ruleId>:<start>:<end>` — stable for a corpus and a rule's output. */
    key: string;
    sceneId: string;
    bookId: string;
    ruleId: EngineFinding['ruleId'];
    start: number;
    end: number;
    /** The text at the finding's range. */
    matched: string;
    params: EngineFinding['params'];
    suggestion: EngineFinding['suggestion'];
}

/**
 * Every finding the CURRENT rules raise over the corpus, the inclusive-language check included (it is opt-in for a
 * book; its usefulness is measured all the same). Ordered by book, scene and position.
 */
export function corpusFindings(books: readonly CorpusBook[], opts: { alexEnabled?: boolean } = {}): CorpusFinding[] {
    const out: CorpusFinding[] = [];
    for (const book of books) {
        for (const scene of book.scenes) {
            const result = runProseChecks({
                text: scene.text,
                italics: scene.italics,
                sheet: book.sheet,
                alexEnabled: opts.alexEnabled ?? true,
                characters: book.characters,
                baseline: book.baseline,
                sentenceKey: () => '',
            });
            for (const f of result.findings) {
                out.push({
                    key: `${scene.id}:${f.ruleId}:${f.start}:${f.end}`,
                    sceneId: scene.id,
                    bookId: book.entry.id,
                    ruleId: f.ruleId,
                    start: f.start,
                    end: f.end,
                    matched: scene.text.slice(f.start, f.end),
                    params: f.params,
                    suggestion: f.suggestion,
                });
            }
        }
    }
    return out;
}

/** The sentence-ish context of a range: the line it is in, cut to `max` characters around it (public-domain text). */
export function contextOf(text: string, start: number, end: number, max = 320): { before: string; matched: string; after: string } {
    const lineStart = text.lastIndexOf('\n', start - 1) + 1;
    const lineEndAt = text.indexOf('\n', end);
    const lineEnd = lineEndAt === -1 ? text.length : lineEndAt;
    const room = Math.max(0, max - (end - start));
    const from = Math.max(lineStart, start - Math.floor(room / 2));
    const to = Math.min(lineEnd, end + Math.ceil(room / 2));
    return { before: text.slice(from, start), matched: text.slice(start, end), after: text.slice(end, to) };
}

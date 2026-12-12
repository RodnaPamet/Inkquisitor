/**
 * The manuscript as (X)HTML, for the EPUB's chapters and the print interior (Phase 6.2). Server-only.
 *
 * ESCAPING: the author's text reaches the markup only through `escapeHtml` — every `&`, `<`, `>`, `"` and `'`
 * escaped — after characters XML 1.0 cannot carry are dropped. The blocks come from `sceneBlocks`, a real parser over
 * the stored HTML (itself sanitised to the prose allowlist at every save), and this module writes only its own
 * element names around escaped text: p, blockquote, br, strong, em, u, s, and the scene break. So no tag, attribute
 * or entity the author typed can reach either document as markup, whatever the stored text holds.
 *
 * DIRECTION (6.H-b, D42): a paragraph or heading whose first strong character is right-to-left (Arabic, Hebrew and
 * their kin) carries `dir="rtl"`, decided here from the text alone, so every reading system and Chromium set it right
 * to left — an explicit attribute rather than `dir="auto"`, which not every reading system honours. Left-to-right text
 * carries no attribute; numbers and punctuation inside either kind follow the Unicode bidirectional algorithm.
 */
import type { SceneBlock, SceneRun } from '@/lib/manuscript/scene-blocks';
import { listNumbers, manuscriptItems, sceneBody, type ManuscriptPayload } from './book-model';
import { stripXmlInvalid } from './manuscript-files';

const ESCAPES: Readonly<Record<string, string>> = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };

/** Text as HTML/XHTML character data or an attribute value. */
export function escapeHtml(text: string): string {
    return stripXmlInvalid(text).replace(/[&<>"']/g, (c) => ESCAPES[c]);
}

/** A letter of a right-to-left script (the strong RTL characters the books here can hold). */
const RTL_LETTER = /[\p{Script=Arabic}\p{Script=Hebrew}\p{Script=Syriac}\p{Script=Thaana}\p{Script=Nko}\p{Script=Samaritan}\p{Script=Mandaic}\p{Script=Adlam}\p{Script=Hanifi_Rohingya}]/u;
const LETTER = /\p{L}/u;

/**
 * The directional marks, which are strong characters with no letter (issue #96): RIGHT-TO-LEFT MARK and ARABIC
 * LETTER MARK read right to left, LEFT-TO-RIGHT MARK left to right. An author types one to set a paragraph's
 * direction when its first letter would set it wrong (a Hebrew sentence opening with a Latin name).
 */
const RTL_MARKS = new Set(['\u200F', '\u061C']);
const LTR_MARK = '\u200E';

/**
 * Whether `text` reads right to left: its first strong character — a letter, or a directional mark — is of a
 * right-to-left script or is a right-to-left mark (the Unicode bidirectional algorithm's first-strong rule, P2–P3,
 * over the characters a book holds).
 */
export function isRightToLeft(text: string): boolean {
    for (const ch of text) {
        if (RTL_MARKS.has(ch)) return true;
        if (ch === LTR_MARK) return false;
        if (!LETTER.test(ch)) continue;
        return RTL_LETTER.test(ch);
    }
    return false;
}

/** ` dir="rtl"` for right-to-left text, nothing otherwise (left to right is every document's default). */
export function dirAttr(text: string): string {
    return isRightToLeft(text) ? ' dir="rtl"' : '';
}

const runsText = (runs: readonly SceneRun[]): string => runs.map((r) => r.text).join('');

function runHtml(run: SceneRun): string {
    let html = run.text.split('\n').map(escapeHtml).join('<br/>');
    if (run.strike) html = `<s>${html}</s>`;
    if (run.underline) html = `<u>${html}</u>`;
    if (run.italic) html = `<em>${html}</em>`;
    if (run.bold) html = `<strong>${html}</strong>`;
    return html;
}

const runsHtml = (runs: readonly SceneRun[]): string => runs.map(runHtml).join('');

export const SCENE_BREAK_HTML = '<p class="scene-break" aria-label="Scene break">* * *</p>';

/** One scene's blocks as HTML. The first paragraph after a heading or a break is set flush (the `first` class). */
export function blocksHtml(blocks: readonly SceneBlock[]): string {
    const numbers = listNumbers(blocks);
    let flush = true;
    return blocks
        .map((b, i) => {
            const cls = flush ? ' class="first"' : '';
            const dir = dirAttr(runsText(b.runs));
            flush = false;
            switch (b.kind) {
                case 'rule':
                    flush = true;
                    return SCENE_BREAK_HTML;
                case 'quote':
                    return `<blockquote${dir}><p>${runsHtml(b.runs)}</p></blockquote>`;
                case 'bullet':
                    return `<p class="item"${dir}>• ${runsHtml(b.runs)}</p>`;
                case 'number':
                    return `<p class="item"${dir}>${numbers[i]}. ${runsHtml(b.runs)}</p>`;
                default:
                    return `<p${cls}${dir}>${runsHtml(b.runs)}</p>`;
            }
        })
        .join('\n');
}

/** A chapter's scenes, parted by scene breaks (empty scenes left out). */
export function scenesHtml(scenes: readonly SceneBlock[][]): string {
    return scenes
        .map(sceneBody)
        .filter((s) => s.length > 0)
        .map(blocksHtml)
        .join(`\n${SCENE_BREAK_HTML}\n`);
}

export interface HtmlSection {
    kind: 'part' | 'chapter';
    title: string;
    /** The section's body (escaped HTML), without its heading. */
    body: string;
}

/**
 * Every character the manuscript's documents set: the title, the byline, each heading and every run, and the fixed
 * text the writers add (scene breaks, list marks, list numbers, the contents' title). What the fallback fonts plan
 * from (`planFonts`), so a face is embedded for exactly what a reader will be shown.
 */
export function manuscriptText(m: ManuscriptPayload): string {
    const pieces: string[] = [m.bookTitle, m.byline ?? '', '* * * • 0123456789. Contents'];
    for (const item of manuscriptItems(m)) {
        pieces.push(item.title);
        if (item.kind === 'chapter') for (const blocks of item.scenes) for (const b of blocks) pieces.push(runsText(b.runs));
    }
    return stripXmlInvalid(pieces.join('\n'));
}

/** The manuscript as sections in order, each a heading's text and its body's HTML. */
export function manuscriptSections(m: ManuscriptPayload): HtmlSection[] {
    return manuscriptItems(m).map((item) =>
        item.kind === 'part' ? { kind: 'part', title: item.title, body: '' } : { kind: 'chapter', title: item.title, body: scenesHtml(item.scenes) },
    );
}

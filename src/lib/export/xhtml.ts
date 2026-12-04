/**
 * The manuscript as (X)HTML, for the EPUB's chapters and the print interior (Phase 6.2). Server-only.
 *
 * ESCAPING: the author's text reaches the markup only through `escapeHtml` — every `&`, `<`, `>`, `"` and `'`
 * escaped — after characters XML 1.0 cannot carry are dropped. The blocks come from `sceneBlocks`, a real parser over
 * the stored HTML (itself sanitised to the prose allowlist at every save), and this module writes only its own
 * element names around escaped text: p, blockquote, br, strong, em, u, s, and the scene break. So no tag, attribute
 * or entity the author typed can reach either document as markup, whatever the stored text holds.
 */
import type { SceneBlock, SceneRun } from '@/lib/manuscript/scene-blocks';
import { listNumbers, manuscriptItems, sceneBody, type ManuscriptPayload } from './book-model';
import { stripXmlInvalid } from './manuscript-files';

const ESCAPES: Readonly<Record<string, string>> = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };

/** Text as HTML/XHTML character data or an attribute value. */
export function escapeHtml(text: string): string {
    return stripXmlInvalid(text).replace(/[&<>"']/g, (c) => ESCAPES[c]);
}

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
            flush = false;
            switch (b.kind) {
                case 'rule':
                    flush = true;
                    return SCENE_BREAK_HTML;
                case 'quote':
                    return `<blockquote><p>${runsHtml(b.runs)}</p></blockquote>`;
                case 'bullet':
                    return `<p class="item">• ${runsHtml(b.runs)}</p>`;
                case 'number':
                    return `<p class="item">${numbers[i]}. ${runsHtml(b.runs)}</p>`;
                default:
                    return `<p${cls}>${runsHtml(b.runs)}</p>`;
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

/** The manuscript as sections in order, each a heading's text and its body's HTML. */
export function manuscriptSections(m: ManuscriptPayload): HtmlSection[] {
    return manuscriptItems(m).map((item) =>
        item.kind === 'part' ? { kind: 'part', title: item.title, body: '' } : { kind: 'chapter', title: item.title, body: scenesHtml(item.scenes) },
    );
}

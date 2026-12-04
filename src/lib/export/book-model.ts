/**
 * The recorded version an export is built from (Phase 6.2, D39: "every export is reproducible from a recorded
 * manuscript version"), and the walk every manuscript writer shares.
 *
 * A MANUSCRIPT payload is the book's live manuscript in manuscript order — parts, chapters, scenes as blocks of styled
 * runs (`sceneBlocks`, a real parser over the stored, sanitised HTML) — plus the title, the byline and the totals. A
 * deleted (soft) scene, chapter or part is never in it: the outline read leaves them out. The payload is what the
 * snapshot row stores (encrypted) and what every writer reads, so a rebuild from the row builds the same file.
 *
 * WHAT A WRITER SHOWS, the same in the DOCX, the EPUB and the print interior: a part's title (unless the manuscript is
 * one untitled part), each chapter under its title ("Chapter N" when untitled) on a new page, and its scenes'
 * paragraphs, with a scene break between scenes. A scene's TITLE is the author's working label in the outline and
 * is not printed (a book's scenes carry no headings); a rule the author drew inside a scene is a scene break too.
 *
 * Client-safe types; no server import.
 */
import type { ExportManuscript } from './manuscript-files';
import type { SceneBlock } from '@/lib/manuscript/scene-blocks';

export const MANUSCRIPT_PAYLOAD_VERSION = 1;

export interface ManuscriptPayload extends ExportManuscript {
    v: typeof MANUSCRIPT_PAYLOAD_VERSION;
    /** The name on the title page and in the running header (the requester's, or what the author typed). */
    byline: string | null;
    /** Words in the scenes, as stored (each scene's count, summed). */
    words: number;
    /** Live scenes with any text. */
    scenes: number;
}

export type ManuscriptItem =
    | { kind: 'part'; title: string; index: number }
    | { kind: 'chapter'; title: string; number: number; scenes: SceneBlock[][] };

/** The manuscript as the writers lay it out: parts (when there is more than one untitled one) and chapters in order. */
export function manuscriptItems(m: Pick<ExportManuscript, 'parts' | 'singleDefaultPart'>): ManuscriptItem[] {
    const items: ManuscriptItem[] = [];
    let chapterNumber = 0;
    for (const [pi, part] of m.parts.entries()) {
        if (!m.singleDefaultPart) items.push({ kind: 'part', title: part.title ?? `Part ${pi + 1}`, index: pi + 1 });
        for (const chapter of part.chapters) {
            chapterNumber++;
            items.push({ kind: 'chapter', title: chapter.title ?? `Chapter ${chapterNumber}`, number: chapterNumber, scenes: chapter.scenes.map((s) => s.blocks) });
        }
    }
    return items;
}

/** "about 82,000 words": to the nearest thousand past 10,000, the nearest hundred below (the manuscript convention). */
export function approximateWords(words: number): number {
    if (words <= 0) return 0;
    const unit = words >= 10_000 ? 1000 : 100;
    return Math.max(unit, Math.round(words / unit) * unit);
}

/**
 * The byline every export prints (owner decision 2026-12-04): the book's pen name, else the workspace OWNER's account
 * name, else none. Never the requester's name: an EDITOR's export carries the author's.
 */
export function bylineFor(penName: string | null | undefined, ownerName: string | null | undefined): string | null {
    for (const candidate of [penName, ownerName]) {
        const trimmed = candidate?.trim();
        if (trimmed) return trimmed;
    }
    return null;
}

/** The surname for the running header: the byline's last word ("Author" when there is none). */
export function headerSurname(byline: string | null): string {
    const words = (byline ?? '').trim().split(/\s+/).filter(Boolean);
    return words.length > 0 ? words[words.length - 1] : 'Author';
}

/** Number each run of numbered items from 1 (a list's items are consecutive blocks of kind `number`). */
export function listNumbers(blocks: readonly SceneBlock[]): number[] {
    let n = 0;
    return blocks.map((b) => (b.kind === 'number' ? ++n : (n = 0)));
}

/** Trim the scene's blocks: a scene break the author drew at either end of a scene would double the one between scenes. */
export function sceneBody(blocks: readonly SceneBlock[]): SceneBlock[] {
    let start = 0;
    let end = blocks.length;
    while (start < end && blocks[start].kind === 'rule') start++;
    while (end > start && blocks[end - 1].kind === 'rule') end--;
    return blocks.slice(start, end);
}

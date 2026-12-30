/**
 * A STORED SCENE AS ITS PARAGRAPHS (12.9, D75), for a game's ink source: a paragraph, a quoted one and a list item are each
 * one; a rule between them has no words. Marks (bold, italic) are not ink's and are left behind; a line break inside a
 * paragraph stays in it; the words are not touched. Read with the export's own parser (`sceneBlocks`), never a pattern.
 * Server only.
 */
import { sceneBlocks } from '@/lib/manuscript/scene-blocks';
import type { ScriptScene } from './script';

export function sceneParagraphs(html: string): string[] {
    return sceneBlocks(html)
        .filter((block) => block.kind !== 'rule')
        .map((block) => block.runs.map((run) => run.text).join(''))
        .filter((text) => text.trim() !== '');
}

/** One scene of a script, or null when it holds no words: such a scene is in no version. */
export function scriptScene(id: string, beatIds: readonly string[], html: string): ScriptScene | null {
    const paragraphs = sceneParagraphs(html);
    return paragraphs.length === 0 ? null : { id, beatIds: [...beatIds].sort(), paragraphs };
}

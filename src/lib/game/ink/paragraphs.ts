/**
 * A STORED SCENE AS ITS PARAGRAPHS (12.9, D75), for a game's ink source: a paragraph, a quoted one and a list item are each
 * one; a rule between them has no words. Marks (bold, italic) are not ink's and are left behind; a line break inside a
 * paragraph stays in it; the words are not touched. Read with the export's own parser (`sceneBlocks`), never a pattern.
 * Server only.
 *
 * A PARAGRAPH THAT OPENS WITH A MENTION followed at once by a colon (`@Mara: Open up.`, the mention the editor stored as a
 * span naming its element) records that element's id (owner, 2026-12-30: a mention counts as the speaker). The id, never
 * the words `@Mara`: a rename or a name two entries share does not move it. Whether the id is a character this game can
 * speak as is the writer's question (`write.ts`), asked of the recorded game; the words of the line are not changed.
 */
import { sceneBlocks, type SceneBlock } from '@/lib/manuscript/scene-blocks';
import type { ScriptScene } from './script';

interface Paragraph {
    readonly text: string;
    /** The id of the mention that opens it, when a colon follows the mention at once; else null. */
    readonly openingMention: string | null;
}

function openingMentionOf(block: SceneBlock): string | null {
    const [first, ...rest] = block.runs;
    if (first?.mention === undefined) return null;
    return rest.map((run) => run.text).join('').startsWith(':') ? first.mention : null;
}

function paragraphsOf(html: string): Paragraph[] {
    return sceneBlocks(html, { mentions: true })
        .filter((block) => block.kind !== 'rule')
        .map((block) => ({ text: block.runs.map((run) => run.text).join(''), openingMention: openingMentionOf(block) }))
        .filter((p) => p.text.trim() !== '');
}

/** One scene of a script, or null when it holds no words: such a scene is in no version. */
export function scriptScene(id: string, beatIds: readonly string[], html: string): ScriptScene | null {
    const paragraphs = paragraphsOf(html);
    if (paragraphs.length === 0) return null;
    const scene = { id, beatIds: [...beatIds].sort(), paragraphs: paragraphs.map((p) => p.text) };
    // Only a scene that has one carries the list, so a scene with none is recorded as it was before (the same version).
    return paragraphs.some((p) => p.openingMention !== null) ? { ...scene, openingMentions: paragraphs.map((p) => p.openingMention) } : scene;
}

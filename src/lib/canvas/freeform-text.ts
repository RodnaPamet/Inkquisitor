/**
 * The words of a map's sticky notes, as plain text (Phase 7.3, D46 answer 3): a share link made with
 * `includeStickyNotes` lists them under the map, the only reader of the freeform layer's text outside the canvas.
 *
 * It reads ONLY the text of `note` and `text` shapes — their `props.text` (a string) or `props.richText` (the editor's
 * document: the text of every text node, paragraphs on their own lines) — and nothing else of a record: no position,
 * no colour, no id. The layer was sanitised when it was stored (`sanitiseFreeformForStorage`); what comes back is
 * still rendered as React text, never as markup. Pure and client-safe.
 *
 * `freeformIndexTexts` reads more, for the research egress index alone (never shown): every shape's name, label and
 * text, frames and arrows included.
 */

const TEXT_SHAPES = new Set(['note', 'text']);
/** How deep a rich-text document is walked (the stored layer is bounded far below this). */
const RICH_TEXT_DEPTH_MAX = 32;

function richTextOf(node: unknown, depth: number, out: string[]): void {
    if (depth > RICH_TEXT_DEPTH_MAX || typeof node !== 'object' || node === null) return;
    const n = node as { type?: unknown; text?: unknown; content?: unknown };
    if (n.type === 'text' && typeof n.text === 'string') {
        out[out.length - 1] = `${out[out.length - 1] ?? ''}${n.text}`;
        return;
    }
    if (n.type === 'hardBreak') {
        out[out.length - 1] = `${out[out.length - 1] ?? ''}\n`;
        return;
    }
    if (!Array.isArray(n.content)) return;
    const block = n.type === 'paragraph' || n.type === 'heading' || n.type === 'listItem';
    if (block) out.push('');
    for (const child of n.content) richTextOf(child, depth + 1, out);
}

/** A rich-text document's words, a paragraph a line ('' when it holds none). */
function richTextLines(doc: unknown): string {
    const lines: string[] = [''];
    richTextOf(doc, 0, lines);
    return lines
        .map((l) => l.trim())
        .filter((l) => l !== '')
        .join('\n');
}

/** One record's words, or '' when it is not a sticky note or loose text. */
export function freeformRecordText(record: Record<string, unknown>): string {
    if (record.typeName !== 'shape' || typeof record.type !== 'string' || !TEXT_SHAPES.has(record.type)) return '';
    const props = record.props;
    if (typeof props !== 'object' || props === null) return '';
    const p = props as { text?: unknown; richText?: unknown };
    if (typeof p.text === 'string') return p.text.trim();
    return richTextLines(p.richText);
}

/**
 * Every text a record carries, for the research egress index (D9; A-30's residual), whatever the shape: its
 * `props.name` (a frame's title), its `props.text` when a string (an arrow's label; a note's or loose text's words in
 * the older form) and its `props.richText` (the editor's document: a note's, a loose text's, a geo shape's label).
 * The index only: nothing here is shown. The share link reads `freeformRecordText`'s notes alone (D46 answer 3).
 */
export function freeformIndexTexts(record: Record<string, unknown>): string[] {
    if (record.typeName !== 'shape') return [];
    const props = record.props;
    if (typeof props !== 'object' || props === null) return [];
    const p = props as { name?: unknown; text?: unknown; richText?: unknown };
    const out: string[] = [];
    for (const value of [p.name, p.text]) if (typeof value === 'string' && value.trim() !== '') out.push(value.trim());
    const rich = richTextLines(p.richText);
    if (rich !== '') out.push(rich);
    return out;
}

/** The layer's sticky notes and loose text, in stored order, at most `max` (and whether more were left out). */
export function freeformNoteTexts(records: readonly Record<string, unknown>[], max: number): { notes: string[]; truncated: boolean } {
    const notes: string[] = [];
    for (const r of records) {
        const text = freeformRecordText(r);
        if (text === '') continue;
        if (notes.length === max) return { notes, truncated: true };
        notes.push(text);
    }
    return { notes, truncated: false };
}

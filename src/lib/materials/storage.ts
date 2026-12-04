/**
 * The materials' author text as it is STORED (Phase 6.3, D40): an answer, a version's items, a per-agent
 * variant's agent name and personal line. Each is sanitised and bounded here and encrypted by the extension
 * (`src/lib/security/encrypted-fields.ts`); the repositories' callers call these before every write
 * (`tests/guards/encrypted-field-sanitiser-coverage.test.ts`). A version's items are one JSON string: the
 * extension seals strings only.
 */
import { plainBlock, plainLine } from '@/lib/bible/text';
import {
    MATERIAL_ANSWER_MAX_CHARS,
    MATERIAL_ITEM_MAX_CHARS,
    MATERIAL_ITEMS_MAX,
    QUERY_AGENT_NAME_MAX_CHARS,
    QUERY_PERSONAL_LINE_MAX_CHARS,
    type MaterialItem,
    type MaterialKind,
    type MaterialSourceRef,
} from './vocabulary';

/** An answer's text as stored: one item a line for a list question (each line plain), else paragraphs. */
export function sanitiseMaterialAnswerForStorage(text: string, lines: boolean): string {
    const value = lines
        ? text
              .split(/\r\n?|\n/)
              .map((line) => plainLine(line))
              .filter((line) => line !== '')
              .join('\n')
        : plainBlock(text);
    return value.slice(0, MATERIAL_ANSWER_MAX_CHARS);
}

const ITEM_ID = /^s[1-9][0-9]{0,5}$/;
const SOURCE_ID = /^[A-Za-z0-9_-]{1,64}$/;
const BOOK_FIELDS: ReadonlySet<string> = new Set(['title', 'logline', 'genre', 'audience']);

function cleanSources(raw: unknown): MaterialSourceRef[] {
    if (!Array.isArray(raw)) return [];
    const out: MaterialSourceRef[] = [];
    for (const s of raw.slice(0, 12)) {
        const o = s as { type?: unknown; id?: unknown };
        if (typeof o?.id !== 'string') continue;
        if ((o.type === 'ANSWER' || o.type === 'FACT') && SOURCE_ID.test(o.id)) out.push({ type: o.type, id: o.id });
        else if (o.type === 'BOOK' && BOOK_FIELDS.has(o.id)) out.push({ type: 'BOOK', id: o.id as 'title' });
    }
    return out;
}

function cleanItems(raw: readonly unknown[], kind: MaterialKind, clean: (text: string) => string): MaterialItem[] {
    const out: MaterialItem[] = [];
    const seen = new Set<string>();
    for (const value of raw.slice(0, MATERIAL_ITEMS_MAX[kind])) {
        const o = value as Partial<MaterialItem> | null;
        if (!o || typeof o.id !== 'string' || !ITEM_ID.test(o.id) || seen.has(o.id) || typeof o.text !== 'string') continue;
        const text = clean(o.text).slice(0, MATERIAL_ITEM_MAX_CHARS);
        if (text === '') continue;
        seen.add(o.id);
        const author = o.author === true;
        out.push({ id: o.id, text, sources: author ? [] : cleanSources(o.sources), author, para: out.length > 0 && o.para === true, ...(o.flagged === true ? { flagged: true } : {}) });
    }
    return out;
}

/** A version's items as stored: each id, text (one plain line), sources, whose it is. */
export function sanitiseMaterialContentForStorage(kind: MaterialKind, items: readonly MaterialItem[]): string {
    return JSON.stringify({ items: cleanItems(items, kind, (text) => plainLine(text)) });
}

/** A stored version's items (a malformed value reads as none). */
export function decodeMaterialContent(kind: MaterialKind, stored: string): MaterialItem[] {
    try {
        const v = JSON.parse(stored) as { items?: unknown };
        return Array.isArray(v?.items) ? cleanItems(v.items, kind, (t) => t) : [];
    } catch {
        return [];
    }
}

/** A per-agent query letter's agent name (one line) and personal line (paragraphs kept), bounded. */
export function sanitiseQueryVariantForStorage(input: { agentName: string; personalLine: string }): { agentName: string; personalLine: string } {
    return {
        agentName: plainLine(input.agentName).slice(0, QUERY_AGENT_NAME_MAX_CHARS),
        personalLine: plainBlock(input.personalLine).slice(0, QUERY_PERSONAL_LINE_MAX_CHARS),
    };
}

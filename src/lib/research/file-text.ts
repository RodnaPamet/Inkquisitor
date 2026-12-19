/**
 * A research brief's attached file as text (issue #41 item 4; owner decision 2026-12-19).
 *
 * A brief takes plain text and Markdown as it always has, and also PDF, DOCX and EPUB, read by the source library's
 * reader (`parseSource`, Phase 4.0: sniffed from the bytes, the ZIP read bounded, mammoth and the PDF reader in their
 * bounded workers, no OCR). Only the extracted text is kept, as for a text file. The claimed media type only decides
 * which reader is asked: the bytes must sniff as that format, or the file is refused `SOURCE_TYPE`. What is stored is
 * the media type the bytes sniffed as, never the one a client claimed.
 *
 * Client-safe: no Node import, so the Research page can read the type list from here.
 */
import type { SourceFormat } from '@/lib/sources/vocabulary';
import type { DocBlock } from '@/lib/sources/document';

/** A text file's bound, as before (1 MiB); a document may use the route's whole bound, the source library's 20 MB. */
export const TEXT_SOURCE_UPLOAD_MAX_BYTES = 1024 * 1024;

/** The plain-text kinds: decoded as UTF-8 in the request, as before. */
export const TEXT_SOURCE_MEDIA_TYPES = ['text/plain', 'text/markdown'] as const;

/** The document kinds: read by the source library's reader. */
export const DOCUMENT_SOURCE_MEDIA_TYPES = {
    'application/pdf': 'PDF',
    'application/vnd.openxmlformats-officedocument.wordprocessingml.document': 'DOCX',
    'application/epub+zip': 'EPUB',
} as const satisfies Record<string, SourceFormat>;

export type DocumentSourceMediaType = keyof typeof DOCUMENT_SOURCE_MEDIA_TYPES;

/** Every media type a research file may be (the column's CHECK holds the same list). */
export const SOURCE_MEDIA_TYPES = [...TEXT_SOURCE_MEDIA_TYPES, ...(Object.keys(DOCUMENT_SOURCE_MEDIA_TYPES) as DocumentSourceMediaType[])] as const;

/** The file picker's `accept` list. */
export const SOURCE_FILE_ACCEPT = '.txt,.md,.pdf,.docx,.epub,text/plain,text/markdown,' + Object.keys(DOCUMENT_SOURCE_MEDIA_TYPES).join(',');

/** The media type the client sends for a file: by its extension, since browsers leave `type` empty for some of these. */
export function sourceMediaTypeOf(name: string, browserType: string): string {
    const lower = name.toLowerCase();
    if (lower.endsWith('.md') || lower.endsWith('.markdown')) return 'text/markdown';
    if (lower.endsWith('.pdf')) return 'application/pdf';
    if (lower.endsWith('.docx')) return 'application/vnd.openxmlformats-officedocument.wordprocessingml.document';
    if (lower.endsWith('.epub')) return 'application/epub+zip';
    return browserType || 'text/plain';
}

export function isDocumentMediaType(mediaType: string): mediaType is DocumentSourceMediaType {
    return Object.prototype.hasOwnProperty.call(DOCUMENT_SOURCE_MEDIA_TYPES, mediaType);
}

/**
 * The reader's blocks as one text: each heading and paragraph a paragraph of its own, a scene or chapter break a
 * blank line more, so a quote never runs across two blocks (a finding's quote is matched in this text).
 */
export function blocksAsText(blocks: readonly DocBlock[]): string {
    const out: string[] = [];
    for (const block of blocks) {
        if (block.kind === 'break') {
            if (out.length > 0 && out[out.length - 1] !== '') out.push('');
            continue;
        }
        const text = block.text.trim();
        if (text) out.push(text);
    }
    while (out.length > 0 && out[out.length - 1] === '') out.pop();
    return out.join('\n\n');
}

/**
 * What an export stores (Phase 6.2, D39): the object keys of its files and the one piece of text it keeps that is not
 * the author's own words as stored — EPUBCheck's message sentences, which may quote the book (an element's name, a
 * file path built from a title). They are sanitised as plain lines and kept ENCRYPTED (`Export.validationMessages`);
 * only their codes, severities and locations are plain (`Export.validation`), and none reaches a log line.
 */
import { plainLine } from '@/lib/bible/text';

/** At most this many EPUBCheck messages are kept per export (a broken book can produce thousands). */
export const VALIDATION_MESSAGES_KEPT_MAX = 200;
/** A kept sentence is cut to this many characters. */
export const VALIDATION_MESSAGE_MAX_CHARS = 500;

/** EPUBCheck's sentences, sanitised and bounded, as the one JSON array the encrypted column stores. */
export function sanitiseValidationMessages(sentences: readonly string[]): string {
    return JSON.stringify(sentences.slice(0, VALIDATION_MESSAGES_KEPT_MAX).map((s) => plainLine(s).slice(0, VALIDATION_MESSAGE_MAX_CHARS)));
}

/** The stored column read back (an unreadable value reads as no sentences, never a throw on a page). */
export function decodeValidationMessages(stored: string | null): string[] {
    if (!stored) return [];
    try {
        const parsed: unknown = JSON.parse(stored);
        return Array.isArray(parsed) ? parsed.filter((s): s is string => typeof s === 'string') : [];
    } catch {
        return [];
    }
}

/** An id as an object key spells it: a cuid's characters, nothing a path could read as a separator. */
const ID_SHAPE = /^[A-Za-z0-9_-]{1,64}$/;

function checked(id: string, what: string): string {
    if (!ID_SHAPE.test(id)) throw new Error(`exportObjectKey: a ${what} id is required`);
    return id;
}

/** The prefix every export and cover of one book is stored under (the book purge deletes it whole). */
export function bookExportPrefix(workspaceId: string, bookId: string): string {
    return `workspaces/${checked(workspaceId, 'workspace')}/exports/${checked(bookId, 'book')}/`;
}

/** `workspaces/<workspaceId>/exports/<bookId>/<exportId>`: one export's sealed file. */
export function exportObjectKey(workspaceId: string, bookId: string, exportId: string): string {
    return `${bookExportPrefix(workspaceId, bookId)}${checked(exportId, 'export')}`;
}

/** `workspaces/<workspaceId>/exports/<bookId>/covers/<coverId>`: one cover's sealed image. */
export function coverObjectKey(workspaceId: string, bookId: string, coverId: string): string {
    return `${bookExportPrefix(workspaceId, bookId)}covers/${checked(coverId, 'cover')}`;
}

/**
 * The exports' small primitives (Phase 6.2, D39): the sealed file, the signed download, the cover sniff and the store
 * minimums, EPUBCheck's report, the validation sentences' storage, the object keys and the state a stale row reads as.
 */
import { newFileKey, openFile, sealFile, SealedFileError } from '@/lib/export/file-seal';
import { DOWNLOAD_URL_TTL_SECONDS, signDownload, verifyDownload } from '@/lib/export/download-token';
import { sniffCover } from '@/lib/export/cover-image';
import { storesBelowMinimum, STORE_COVER_MINIMUMS } from '@/lib/export/store-cover-minimums';
import { EpubcheckUnavailableError, MESSAGES_KEPT, parseEpubcheckReport } from '@/lib/export/epubcheck';
import { bookExportPrefix, coverObjectKey, decodeValidationMessages, exportObjectKey, sanitiseValidationMessages } from '@/lib/export/storage';
import { effectiveExportState, EXPORT_QUEUED_STALE_MS, EXPORT_RUNNING_STALE_MS, ExportRequestSchema } from '@/lib/export/options';
import { assertWorkspaceKey } from '@/lib/storage';
import { blocksHtml, dirAttr, isRightToLeft } from '@/lib/export/xhtml';
import { sceneBlocks } from '@/lib/manuscript/scene-blocks';
import { storableSceneHtml } from '@/lib/manuscript/scene-html';

beforeAll(() => {
    process.env.DATA_ENCRYPTION_KEY ??= 'unit-test-data-encryption-key-0123456789abcdef';
});

describe('sealed files', () => {
    it('opens only under its own key, and refuses a changed byte', () => {
        const key = newFileKey();
        const plain = Buffer.from('a manuscript');
        const sealed = sealFile(plain, key);
        expect(sealed.includes(plain)).toBe(false);
        expect(openFile(sealed, key).equals(plain)).toBe(true);
        expect(() => openFile(sealed, newFileKey())).toThrow(SealedFileError);
        const tampered = Buffer.from(sealed);
        tampered[tampered.length - 20] ^= 1;
        expect(() => openFile(tampered, key)).toThrow(SealedFileError);
        expect(() => openFile(Buffer.from('nope'), key)).toThrow(SealedFileError);
        expect(sealFile(plain, key).equals(sealed)).toBe(false); // a fresh IV each time
    });
});

describe('signed downloads', () => {
    const now = Date.UTC(2026, 11, 4, 12);
    const claims = { workspaceId: 'ws1', exportId: 'ex1', userId: 'u1', expires: Math.floor(now / 1000) + DOWNLOAD_URL_TTL_SECONDS };

    it('verifies its own signature until it expires, for that user, export and workspace only', () => {
        const sig = signDownload(claims);
        expect(verifyDownload(claims, sig, now)).toBe('OK');
        expect(verifyDownload(claims, sig, now + (DOWNLOAD_URL_TTL_SECONDS + 1) * 1000)).toBe('EXPIRED');
        expect(verifyDownload({ ...claims, userId: 'u2' }, sig, now)).toBe('BAD_SIGNATURE');
        expect(verifyDownload({ ...claims, exportId: 'ex2' }, sig, now)).toBe('BAD_SIGNATURE');
        expect(verifyDownload({ ...claims, workspaceId: 'ws2' }, sig, now)).toBe('BAD_SIGNATURE');
        expect(verifyDownload({ ...claims, expires: claims.expires + 1 }, sig, now)).toBe('BAD_SIGNATURE');
        expect(verifyDownload(claims, sig.slice(0, -1), now)).toBe('BAD_SIGNATURE');
    });

    it('refuses an expiry further out than one TTL even when signed', () => {
        const far = { ...claims, expires: claims.expires + 3600 };
        expect(verifyDownload(far, signDownload(far), now)).toBe('EXPIRED');
    });
});

function png(width: number, height: number): Buffer {
    const b = Buffer.alloc(33);
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]).copy(b, 0);
    b.writeUInt32BE(13, 8);
    b.write('IHDR', 12, 'latin1');
    b.writeUInt32BE(width, 16);
    b.writeUInt32BE(height, 20);
    return b;
}

function jpeg(width: number, height: number): Buffer {
    // SOI, an APP0 segment, SOF0 with the size, EOI.
    const app0 = Buffer.from([0xff, 0xe0, 0x00, 0x10, 0x4a, 0x46, 0x49, 0x46, 0x00, 0x01, 0x01, 0x00, 0x00, 0x01, 0x00, 0x01, 0x00, 0x00]);
    const sof = Buffer.from([0xff, 0xc0, 0x00, 0x11, 0x08, height >> 8, height & 0xff, width >> 8, width & 0xff, 0x03, 1, 0x22, 0, 2, 0x11, 1, 3, 0x11, 1]);
    return Buffer.concat([Buffer.from([0xff, 0xd8]), app0, sof, Buffer.from([0xff, 0xd9])]);
}

describe('cover sniff', () => {
    it('reads a PNG’s and a JPEG’s size from their bytes, whatever the file was called', () => {
        expect(sniffCover(png(1600, 2560))).toEqual({ ok: true, mediaType: 'image/png', width: 1600, height: 2560 });
        expect(sniffCover(jpeg(1400, 2100))).toEqual({ ok: true, mediaType: 'image/jpeg', width: 1400, height: 2100 });
    });

    it('refuses what is not a JPEG or PNG, a truncated header and an absurd size', () => {
        expect(sniffCover(Buffer.from('GIF89a......'))).toEqual({ ok: false, reason: 'COVER_NOT_AN_IMAGE' });
        expect(sniffCover(Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"/>'))).toEqual({ ok: false, reason: 'COVER_NOT_AN_IMAGE' });
        expect(sniffCover(png(1, 1).subarray(0, 20)).ok).toBe(false);
        expect(sniffCover(png(0, 10)).ok).toBe(false);
        expect(sniffCover(png(30_000, 30_000))).toEqual({ ok: false, reason: 'COVER_TOO_LARGE_DIMENSIONS' });
        expect(sniffCover(Buffer.from([0xff, 0xd8, 0xff, 0xd9])).ok).toBe(false);
    });

    it('names each store whose minimum a size misses, from the dated data file', () => {
        expect(storesBelowMinimum(1600, 2560)).toEqual([]);
        expect(storesBelowMinimum(1000, 1600)).toEqual(['APPLE_BOOKS', 'KOBO']);
        expect(storesBelowMinimum(600, 900).sort()).toEqual(STORE_COVER_MINIMUMS.map((m) => m.store).sort());
    });
});

describe('EPUBCheck’s report', () => {
    const report = (messages: unknown[], counts: Partial<Record<'nFatal' | 'nError' | 'nWarning' | 'nUsage', number>>) =>
        JSON.stringify({ checker: { checkerVersion: 'v5.3.0', nFatal: 0, nError: 0, nWarning: 0, nUsage: 0, ...counts }, messages });

    it('passes with no FATAL and no ERROR, keeps ids, severities and locations, the most severe first', () => {
        const r = parseEpubcheckReport(
            report(
                [
                    { ID: 'ACC-001', severity: 'USAGE', message: 'usage', locations: [] },
                    { ID: 'RSC-005', severity: 'ERROR', message: 'Error while parsing file "she said <b>"', locations: [{ path: 'OEBPS/ch1.xhtml', line: 3, column: 9 }] },
                ],
                { nError: 1, nUsage: 1 },
            ),
        );
        expect(r.passed).toBe(false);
        expect(r.version).toBe('v5.3.0');
        expect(r.messages[0]).toEqual({ id: 'RSC-005', severity: 'ERROR', path: 'OEBPS/ch1.xhtml', line: 3, column: 9 });
        expect(r.sentences[0]).toContain('Error while parsing');
        expect(parseEpubcheckReport(report([], {})).passed).toBe(true);
        expect(parseEpubcheckReport(report([{ ID: 'PKG-001', severity: 'WARNING' }], { nWarning: 1 })).passed).toBe(true);
    });

    it('keeps at most MESSAGES_KEPT messages while the counts stay whole, and refuses a report it cannot read', () => {
        const many = Array.from({ length: MESSAGES_KEPT + 50 }, () => ({ ID: 'RSC-012', severity: 'ERROR', message: 'm' }));
        const r = parseEpubcheckReport(report(many, { nError: MESSAGES_KEPT + 50 }));
        expect(r.messages).toHaveLength(MESSAGES_KEPT);
        expect(r.counts.error).toBe(MESSAGES_KEPT + 50);
        expect(() => parseEpubcheckReport('not json')).toThrow(EpubcheckUnavailableError);
        expect(parseEpubcheckReport(report([{ ID: '../../etc', severity: 'NOPE' }], {})).messages[0]).toMatchObject({ id: 'UNKNOWN', severity: 'ERROR' });
    });

    it('stores the sentences as plain text, bounded, and reads them back', () => {
        const stored = sanitiseValidationMessages(['<b>bold</b> sentence', 'x'.repeat(2000)]);
        const back = decodeValidationMessages(stored);
        expect(back[0]).not.toContain('<b>');
        expect(back[0]).toContain('bold');
        expect(back[1].length).toBeLessThanOrEqual(500);
        expect(decodeValidationMessages(null)).toEqual([]);
        expect(decodeValidationMessages('not json')).toEqual([]);
    });
});

describe('object keys', () => {
    it('live under the workspace and the book, and refuse an id a path could read', () => {
        expect(exportObjectKey('ws1', 'bk1', 'ex1')).toBe('workspaces/ws1/exports/bk1/ex1');
        expect(coverObjectKey('ws1', 'bk1', 'cv1')).toBe('workspaces/ws1/exports/bk1/covers/cv1');
        expect(exportObjectKey('ws1', 'bk1', 'ex1').startsWith(bookExportPrefix('ws1', 'bk1'))).toBe(true);
        expect(() => assertWorkspaceKey(exportObjectKey('ws1', 'bk1', 'ex1'), 'ws1')).not.toThrow();
        expect(() => assertWorkspaceKey(exportObjectKey('ws1', 'bk1', 'ex1'), 'ws2')).toThrow();
        expect(() => exportObjectKey('ws1', '../ws2', 'ex1')).toThrow();
        expect(() => coverObjectKey('ws1', 'bk1', 'a/b')).toThrow();
    });
});

describe('export options and state', () => {
    it('accepts each kind with its own options only', () => {
        expect(ExportRequestSchema.safeParse({ kind: 'MANUSCRIPT_DOCX', docxFont: 'COURIER_NEW' }).success).toBe(true);
        expect(ExportRequestSchema.safeParse({ kind: 'PRINT_PDF', trim: '6x9', bookFont: 'EB_GARAMOND' }).success).toBe(true);
        expect(ExportRequestSchema.safeParse({ kind: 'PRINT_PDF', trim: '7x10', bookFont: 'EB_GARAMOND' }).success).toBe(false);
        expect(ExportRequestSchema.safeParse({ kind: 'MANUSCRIPT_DOCX', docxFont: 'COMIC_SANS' }).success).toBe(false);
        expect(ExportRequestSchema.safeParse({ kind: 'SCREENPLAY' }).success).toBe(false);
        // Another kind's option is refused, never stored silently.
        expect(ExportRequestSchema.safeParse({ kind: 'MANUSCRIPT_DOCX', trim: '6x9' }).success).toBe(false);
        expect(ExportRequestSchema.safeParse({ kind: 'BIBLE_MARKDOWN', bookFont: 'EB_GARAMOND' }).success).toBe(false);
    });

    it('reads a row its worker lost as FAILED, and leaves a live one as it is', () => {
        const now = Date.UTC(2026, 11, 4, 12);
        const at = (ms: number) => new Date(now - ms);
        expect(effectiveExportState({ status: 'RUNNING', failureReason: null, startedAt: at(EXPORT_RUNNING_STALE_MS + 1), createdAt: at(EXPORT_RUNNING_STALE_MS + 2) }, now).status).toBe('FAILED');
        expect(effectiveExportState({ status: 'RUNNING', failureReason: null, startedAt: at(1000), createdAt: at(2000) }, now)).toEqual({ status: 'RUNNING', failureReason: null });
        expect(effectiveExportState({ status: 'QUEUED', failureReason: null, startedAt: null, createdAt: at(EXPORT_QUEUED_STALE_MS + 1) }, now).status).toBe('FAILED');
        expect(effectiveExportState({ status: 'READY', failureReason: null, startedAt: at(EXPORT_RUNNING_STALE_MS * 10), createdAt: at(EXPORT_RUNNING_STALE_MS * 10) }, now).status).toBe('READY');
    });
});

describe('right-to-left detection (issue #96: the directional marks are strong characters)', () => {
    const RLM = '‏';
    const LRM = '‎';
    const ALM = '؜';

    it('takes a paragraph’s direction from its first strong character: a letter, or a mark', () => {
        expect(isRightToLeft('שלום')).toBe(true);
        expect(isRightToLeft('“Hello,” 123')).toBe(false);
        // A Hebrew paragraph that opens with a Latin name reads left to right by its first letter, unless the author
        // set its direction with a mark before it.
        expect(isRightToLeft('Dana אמרה שלום')).toBe(false);
        expect(isRightToLeft(`${RLM}Dana אמרה שלום`)).toBe(true);
        expect(isRightToLeft(`${ALM}Dana قالت`)).toBe(true);
        // …and the other way: a mark before an Arabic word makes an English sentence's direction its own.
        expect(isRightToLeft(`${LRM}كتاب is a word`)).toBe(false);
        // A mark after the first letter changes nothing; punctuation and digits before a mark are skipped as before.
        expect(isRightToLeft(`Dana${RLM} אמרה`)).toBe(false);
        expect(isRightToLeft(`“1. ${RLM}Dana”`)).toBe(true);
        // A paragraph whose only strong character is a mark takes its direction from it.
        expect(isRightToLeft(`${RLM}… 42`)).toBe(true);
        expect(isRightToLeft(`${LRM}… 42`)).toBe(false);
        expect(isRightToLeft('… 42')).toBe(false);
    });

    it('carries through to the EPUB and print markup, from a stored scene', () => {
        expect(dirAttr(`${RLM}Dana אמרה`)).toBe(' dir="rtl"');
        expect(dirAttr(`${LRM}שלום`)).toBe('');
        // The mark survives the scene sanitiser (it strips C0 controls and DEL, never a format character).
        const stored = storableSceneHtml(`<p>${RLM}Dana אמרה שלום.</p><p>Dana said hello.</p>`, () => false);
        expect(stored).toContain(RLM);
        const html = blocksHtml(sceneBlocks(stored));
        expect(html).toMatch(/<p[^>]* dir="rtl">‏Dana/);
        expect(html).not.toMatch(/<p[^>]* dir="rtl">Dana said/);
    });
});

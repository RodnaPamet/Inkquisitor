/**
 * The manuscript as an EPUB 3 (Phase 6.2, decision D39: "EPUB 3 with epub-gen-memory, validated by running
 * EPUBCheck"). Server-only. `epub-gen-memory` (MIT, credited in NOTICE) lays out the package — the chapters through
 * its XHTML template, the navigation document and the NCX — under OUR package document template, and this module
 * then writes the archive itself:
 *
 *   NO NETWORK   the library fetches a font or image by URL. Fonts are given as `file://` URLs of the bundled files
 *                (read from disk), the cover as bytes, and no chapter carries an `<img>`: nothing it could fetch.
 *   NO CLOCK     its package template writes the current time and a random identifier; ours writes the recorded
 *                version's time (`dcterms:modified`) and an identifier derived from the version, and the archive is
 *                re-written in name order with fixed entry times and `mimetype` first and stored (OCF), so a rebuild
 *                is byte-identical.
 *   ESCAPING     every chapter is `xhtml.ts`'s markup around escaped text; titles and the byline lose what XML cannot
 *                hold (`stripXmlInvalid`) and pass through the templates' escaping (`<%= %>`).
 *
 * The book font (one of the two bundled OFL families) is embedded, all four faces in both subsets. With a cover the
 * image is the package's `cover-image`; without one the EPUB still opens on a typeset title page (D39), and is marked
 * not store-ready by the caller.
 */
import { pathToFileURL } from 'node:url';
import { EPub } from 'epub-gen-memory';
import { writeZip } from '@/lib/archive/zip';
import type { ManuscriptPayload } from './book-model';
import { bookFontFaces, fontFaceCss, fontFamilyName, fontFilePath } from './fonts';
import type { BookFont } from './options';
import { stripXmlInvalid } from './manuscript-files';
import { escapeHtml, manuscriptSections } from './xhtml';

export interface EpubCover {
    bytes: Uint8Array;
    mediaType: 'image/jpeg' | 'image/png';
}

export interface EpubBuildOptions {
    font: BookFont;
    /** The recorded version's time. */
    at: Date;
    /** The package's unique identifier (`urn:uuid:…`, derived from the version). */
    identifier: string;
    cover: EpubCover | null;
}

/** OUR package document: the library's template wrote the wall clock, a random id and a copyright year. */
const CONTENT_OPF = `<?xml version="1.0" encoding="UTF-8"?>
<package xmlns="http://www.idpf.org/2007/opf" version="3.0" unique-identifier="BookId" xml:lang="<%= lang %>">
  <metadata xmlns:dc="http://purl.org/dc/elements/1.1/">
    <dc:identifier id="BookId"><%= id %></dc:identifier>
    <dc:title><%= title %></dc:title>
    <dc:language><%= lang %></dc:language>
<% if (author.length && author[0]) { %>    <dc:creator id="creator"><%= author[0] %></dc:creator>
<% } %>    <meta property="dcterms:modified"><%= modified %></meta>
<% if (cover) { %>    <meta name="cover" content="image_cover"/>
<% } %>  </metadata>
  <manifest>
    <item id="ncx" href="toc.ncx" media-type="application/x-dtbncx+xml"/>
    <item id="toc" href="toc.xhtml" media-type="application/xhtml+xml" properties="nav"/>
    <item id="css" href="style.css" media-type="text/css"/>
<% if (cover) { %>    <item id="image_cover" href="cover.<%= cover.extension %>" media-type="<%= cover.mediaType %>" properties="cover-image"/>
<% } %><% content.forEach(function (c, i) { %>    <item id="content_<%= i %>" href="<%= c.filename %>" media-type="application/xhtml+xml"/>
<% }) %><% fonts.forEach(function (f, i) { %>    <item id="font_<%= i %>" href="fonts/<%= f.filename %>" media-type="<%= f.mediaType %>"/>
<% }) %>  </manifest>
  <spine toc="ncx">
<% content.forEach(function (c, i) { if (c.beforeToc) { %>    <itemref idref="content_<%= i %>"/>
<% } }) %>    <itemref idref="toc"/>
<% content.forEach(function (c, i) { if (!c.beforeToc) { %>    <itemref idref="content_<%= i %>"/>
<% } }) %>  </spine>
</package>
`;

/**
 * OUR NCX (the EPUB 2 table of contents reading systems still read): the library's numbered `playOrder` from 0, and
 * EPUBCheck refuses a first `playOrder` that is not 1 (RSC-005). Ours numbers from 1; the order is the spine's.
 */
const TOC_NCX = `<?xml version="1.0" encoding="UTF-8"?>
<ncx xmlns="http://www.daisy.org/z3986/2005/ncx/" version="2005-1">
  <head>
    <meta name="dtb:uid" content="<%= id %>"/>
    <meta name="dtb:depth" content="1"/>
    <meta name="dtb:totalPageCount" content="0"/>
    <meta name="dtb:maxPageNumber" content="0"/>
  </head>
  <docTitle><text><%= title %></text></docTitle>
  <navMap>
<% var order = 1; content.forEach(function (c, i) { if (!c.excludeFromToc && c.beforeToc) { %>    <navPoint id="content_<%= i %>" playOrder="<%= order++ %>"><navLabel><text><%= c.title %></text></navLabel><content src="<%= c.filename %>"/></navPoint>
<% } }) %><% content.forEach(function (c, i) { if (!c.excludeFromToc && !c.beforeToc) { %>    <navPoint id="content_<%= i %>" playOrder="<%= order++ %>"><navLabel><text><%= c.title %></text></navLabel><content src="<%= c.filename %>"/></navPoint>
<% } }) %>  </navMap>
</ncx>
`;

/** A chapter document: our heading and body, the book's language, the stylesheet. */
const CHAPTER_XHTML = `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE html>
<html xmlns="http://www.w3.org/1999/xhtml" xmlns:epub="http://www.idpf.org/2007/ops" xml:lang="<%= lang %>" lang="<%= lang %>">
<head>
  <meta charset="UTF-8"/>
  <title><%= title %></title>
  <link rel="stylesheet" type="text/css" href="style.css"/>
</head>
<body>
<%- content %>
</body>
</html>
`;

function stylesheet(font: BookFont): string {
    const family = fontFamilyName(font);
    return `${fontFaceCss(font, (f) => `fonts/${f.file}`)}
body { font-family: "${family}", serif; line-height: 1.45; margin: 0 5%; }
h1, h2 { font-weight: 400; text-align: center; margin: 3em 0 2em; page-break-before: always; break-before: page; }
h1 { font-size: 1.6em; }
h2 { font-size: 1.4em; }
p { margin: 0; text-indent: 1.5em; text-align: justify; }
p.first, p.item, blockquote p { text-indent: 0; }
blockquote { margin: 0.75em 1.5em; }
p.scene-break { text-align: center; text-indent: 0; margin: 1em 0; }
.title-page { text-align: center; margin-top: 30%; }
.title-page .title { font-size: 2em; text-indent: 0; text-align: center; margin-bottom: 1em; }
.title-page .byline { font-size: 1.2em; text-indent: 0; text-align: center; }
nav ol { list-style: none; padding: 0; }
`;
}

interface Chapter {
    title: string;
    content: string;
    filename: string;
    beforeToc?: boolean;
    excludeFromToc?: boolean;
}

function chapters(m: ManuscriptPayload): Chapter[] {
    const title = escapeHtml(m.bookTitle);
    const titlePage: Chapter = {
        title: stripXmlInvalid(m.bookTitle),
        filename: 'title.xhtml',
        beforeToc: true,
        excludeFromToc: true,
        content: `<section class="title-page" epub:type="titlepage"><p class="title">${title}</p>${m.byline ? `<p class="byline">${escapeHtml(m.byline)}</p>` : ''}</section>`,
    };
    const body = manuscriptSections(m).map((s, i): Chapter => ({
        // The templates escape markup (`<%= %>`) but not a character XML cannot hold (U+FFFE, U+FFFF: the sanitiser
        // keeps them), which would leave the package, the NCX and the chapter's <title> not well-formed.
        title: stripXmlInvalid(s.title),
        filename: `section-${String(i + 1).padStart(4, '0')}.xhtml`,
        content: s.kind === 'part' ? `<section epub:type="part"><h1>${escapeHtml(s.title)}</h1></section>` : `<section epub:type="chapter"><h2>${escapeHtml(s.title)}</h2>\n${s.body}</section>`,
    }));
    return [titlePage, ...body];
}

/** The library's EPub, with the identifier set (it draws a random one) and the rendered files read back. */
class RecordedEpub extends EPub {
    constructor(options: ConstructorParameters<typeof EPub>[0], content: ConstructorParameters<typeof EPub>[1], identifier: string) {
        super(options, content);
        this.uuid = identifier;
    }

    async files(): Promise<Map<string, Uint8Array>> {
        await this.render();
        const files = new Map<string, Uint8Array>();
        for (const [name, entry] of Object.entries(this.zip.files)) {
            if (entry.dir) continue;
            files.set(name, await entry.async('uint8array'));
        }
        return files;
    }
}

/** `dcterms:modified`: CCYY-MM-DDThh:mm:ssZ (EPUB 3 asks for exactly this form). */
function modified(at: Date): string {
    return `${at.toISOString().slice(0, 19)}Z`;
}

/** The manuscript as an .epub file's bytes (deterministic for one payload and options). */
export async function manuscriptEpub(m: ManuscriptPayload, opts: EpubBuildOptions): Promise<Uint8Array> {
    const cover = opts.cover;
    const extension = cover?.mediaType === 'image/png' ? 'png' : 'jpg';
    const epub = new RecordedEpub(
        {
            title: stripXmlInvalid(m.bookTitle),
            author: stripXmlInvalid(m.byline ?? ''),
            lang: 'en',
            date: opts.at.toISOString(),
            tocTitle: 'Contents',
            tocInTOC: false,
            numberChaptersInTOC: false,
            prependChapterTitles: false,
            css: stylesheet(opts.font),
            contentOPF: CONTENT_OPF,
            tocNCX: TOC_NCX,
            chapterXHTML: CHAPTER_XHTML,
            fonts: bookFontFaces(opts.font).map((f) => ({ filename: f.file, url: pathToFileURL(fontFilePath(opts.font, f.file)).href })),
            // A File (the library's schema asks `instanceof File`): it reads the name (for the type) and the bytes, and
            // fetches nothing.
            cover: cover ? new File([Buffer.from(cover.bytes)], `cover.${extension}`, { type: cover.mediaType }) : undefined,
            ignoreFailedDownloads: false,
            verbose: false,
            // Extra template data (the package template reads it).
            modified: modified(opts.at),
        } as ConstructorParameters<typeof EPub>[0],
        chapters(m),
        opts.identifier,
    );
    return writeZip(await epub.files(), { firstStored: 'mimetype' });
}

/**
 * The design document as one CommonMark file (12.9). It lays out the model and adds nothing: every word of the author's is
 * escaped for the line it stands in, so nothing they typed is read as markup. The same model gives the same bytes.
 *
 * WHAT ESCAPING SINGLE CHARACTERS DOES NOT REACH (the manuscript's Markdown has the same two, `manuscript-files.ts`): an
 * entity reference (`&copy;` would print ©, `&lt;` a `<`), and a number with a full stop or a bracket where a line or a
 * list item starts (`1984. The war` would begin a list numbered 1984). Both are escaped here. Every line of the
 * author's stands in a paragraph, a heading or a list item of its own, with a blank line round it, so no line of `=`
 * can underline the one before it.
 */
import { unknownKindsLine } from '@/lib/bible/unknown-kinds';
import { markdownText } from '@/lib/export/manuscript-files';
import { DOCUMENT_WORDS as W } from './headings';
import { entryLine, type DocumentModel } from './model';

const ENTITY = /&(?=#?[0-9A-Za-z]+;)/g;
const ORDERED_MARKER = /^(\d{1,9})([.)])(?= |$)/;

const md = (text: string): string => markdownText(text.replace(/\s+/g, ' ').trim()).replace(ENTITY, '\\&').replace(ORDERED_MARKER, '$1\\$2');

export function designDocumentMarkdown(model: DocumentModel): string {
    const out: string[] = [`# ${md(model.title)}`, '', model.subtitle, ''];
    if (model.unknown > 0) out.push(unknownKindsLine(model.unknown), '');
    for (const section of model.sections) {
        out.push(`## ${section.heading}`, '');
        if (section.entries.length === 0 && section.open.length === 0) {
            out.push(W.notWritten, '');
            continue;
        }
        for (const e of section.entries) {
            out.push(`### ${md(e.name)}`, '', md(entryLine(e)), '');
            for (const line of e.summary) out.push(md(line), '');
            for (const f of e.fields) {
                out.push(`**${md(f.label)}**`, '');
                if (f.lines.length > 1) out.push(...f.lines.map((l) => `- ${md(l)}`), '');
                else out.push(...f.lines.map(md), '');
            }
            if (e.links.length > 0) {
                out.push(`**${W.links}**`, '');
                for (const l of e.links) {
                    out.push(`- ${md(l.label)} ${md(l.other)}${l.note !== null ? `: ${md(l.note)}` : ''}`);
                    for (const f of l.fields) out.push(`  - ${md(f.label)}: ${md(f.text)}`);
                }
                out.push('');
            }
        }
        for (const o of section.open) {
            out.push(`### ${md(o.name)}`, '', md(`${o.kindLabel} · ${W.version(o.version)}`), '', ...o.lines.map((l) => `- ${md(l)}`), '');
        }
    }
    return `${out.join('\n').trimEnd()}\n`;
}

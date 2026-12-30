/**
 * The design document as one CommonMark file (12.9). It lays out the model and adds nothing: every word of the author's is
 * escaped for the line it stands in, so nothing they typed is read as markup. The same model gives the same bytes.
 */
import { unknownKindsLine } from '@/lib/bible/unknown-kinds';
import { markdownText } from '@/lib/export/manuscript-files';
import { DOCUMENT_WORDS as W } from './headings';
import { entryLine, type DocumentModel } from './model';

const md = (text: string): string => markdownText(text.replace(/\s+/g, ' ').trim());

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

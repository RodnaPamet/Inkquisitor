/**
 * The spec for a person to read (12.4): Markdown made from the spec OBJECT alone, so it says exactly what the JSON says. A
 * table for each kind that has an entry, then the links, the story entries they point at, and what was left out.
 *
 * AN EMPTY FIELD IS `null` HERE TOO, as code: the author's own word "null" has its backticks escaped and is never code, so
 * the two cannot be taken for each other. Every word of the author's is escaped for the cell it stands in. Pure.
 */
import { conditionSentence } from '@/lib/bible/condition';
import { SHIPPED_GAME_KINDS } from '@/lib/bible/kinds';
import { getRelationType, getTemplate } from '@/lib/bible/templates';
import { numberText, type NumberUnit } from '@/lib/bible/units';
import { isConditionValue } from '@/lib/bible/value-shape';
import { markdownText } from '@/lib/export/manuscript-files';
import { SPEC_WORDS as W } from '../wording';
import { serialiseGameSpec, specSha256 } from './build';
import type { GameSpec, SpecFieldDef, SpecValue } from './schema';

const NULL_CELL = '`null`';

/** One line of a cell: what CommonMark, HTML or a table would read as markup is escaped, and an entity stays as typed. */
function cellText(text: string): string {
    return text
        .split('\n')
        .map((line) => markdownText(line.trim()).replace(/&/g, '&amp;'))
        .join('<br>');
}

function cellOf(def: SpecFieldDef, value: SpecValue, names: ReadonlyMap<string, string>): string {
    if (value === null) return NULL_CELL;
    if (def.type === 'choice') return cellText(def.options.find((o) => o.value === value)?.label ?? String(value));
    if (def.type === 'scale') return cellText(`${String(value)} of 5 (${def.scaleLabels.low} to ${def.scaleLabels.high})`);
    if (Array.isArray(value)) return value.map(cellText).join('<br>');
    if (typeof value === 'object') {
        if ('n' in value) return cellText(numberText(value.n, value.unit as NumberUnit));
        if ('textId' in value) return cellText(value.text);
        if (isConditionValue(value)) return cellText(conditionSentence(value, names));
    }
    return cellText(String(value));
}

function table(head: readonly string[], rows: ReadonlyArray<readonly string[]>): string {
    const line = (cells: readonly string[]) => `| ${cells.join(' | ')} |`;
    return [line(head), line(head.map(() => '---')), ...rows.map(line)].join('\n');
}

export function gameSpecMarkdown(spec: GameSpec): string {
    const names = new Map([...spec.refs, ...spec.rows].map((e) => [e.id, e.name] as const));
    const C = W.columns;
    const parts: string[] = [
        `# ${W.title}`,
        W.intro,
        [
            `- ${W.format}: ${spec.formatVersion}${spec.formatVersion < 1 ? ` (${W.draft})` : ''}`,
            `- ${W.language}: ${spec.language}`,
            `- ${W.detail}: ${W.details[spec.detail]}`,
            `- ${W.fingerprint}: \`${specSha256(serialiseGameSpec(spec))}\``,
        ].join('\n'),
        `${NULL_CELL} ${W.empty}`,
    ];

    for (const kind of SHIPPED_GAME_KINDS) {
        const rows = spec.rows.filter((r) => r.kind === kind);
        if (rows.length === 0) continue;
        const template = getTemplate(kind);
        // The fields this file carries: a design field is in every row or in none.
        const defs = template.fields.filter((f) => rows.some((r) => f.key in r.fields));
        parts.push(
            `## ${template.label}`,
            table(
                [C.name, C.key, C.status, C.version, ...defs.map((f) => cellText(f.label)), C.tags, C.id],
                rows.map((r) => [
                    cellText(r.name),
                    `\`${r.key}\``,
                    W.statuses[r.status],
                    String(r.source.version),
                    ...defs.map((f) => cellOf(f, r.fields[f.key] ?? null, names)),
                    r.tags.map((t) => `\`${t}\``).join(' '),
                    `\`${r.id}\``,
                ]),
            ),
        );
    }

    if (spec.links.length > 0) {
        const kindOf = new Map(spec.rows.map((r) => [r.id, r.kind] as const));
        parts.push(
            `## ${W.links}`,
            table(
                [C.from, C.type, C.to, C.holds, C.version, C.id],
                spec.links.map((l) => {
                    const fromKind = kindOf.get(l.from);
                    const type = fromKind ? getRelationType(fromKind, l.type) : undefined;
                    const holds = (type?.fields ?? []).filter((f) => f.key in l.fields).map((f) => `${cellText(f.label)}: ${cellOf(f, l.fields[f.key]!, names)}`);
                    return [cellText(names.get(l.from) ?? l.from), cellText(type?.label ?? l.type), cellText(names.get(l.to) ?? l.to), holds.join('<br>'), String(l.source.version), `\`${l.id}\``];
                }),
            ),
        );
    }
    if (spec.refs.length > 0) {
        parts.push(`## ${W.refs}`, table([C.name, C.kind, C.key, C.id], spec.refs.map((r) => [cellText(r.name), cellText(getTemplate(r.kind).label), `\`${r.key}\``, `\`${r.id}\``])));
    }
    parts.push(`## ${W.leftOut}`, spec.leftOut.map((l) => `- ${W.leftOutLines[l.what]}: ${l.count}`).join('\n'));
    return `${parts.join('\n\n')}\n`;
}

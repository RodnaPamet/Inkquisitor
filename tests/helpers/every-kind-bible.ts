/**
 * A bible that uses everything a book's bible can hold (12.1): one element of each of the sixteen story kinds with
 * every template field filled, a place in the order for the kinds that have one, and one relation of every declared
 * type with every relation field, `related_to` included. Built from the templates as they stand and from nothing else
 * (no clock, no id), so its bundle and its PDF are the same bytes until something a book is made of changes.
 *
 * The kinds are written out here, not imported: a list that changed under this fixture would change with it.
 */
import type { BibleBundle, BundleElement, BundleRelation } from '@/lib/bible/bundle-format';
import type { BibleKind } from '@/lib/bible/kinds';
import type { FieldValue } from '@/lib/bible/field-values';
import { getTemplate, relationTypesFrom, type FieldDef } from '@/lib/bible/templates';

/** The sixteen story kinds, in their order, as of the commit before 12.1. */
export const STORY_KINDS_BEFORE_12_1 = [
    'PREMISE', 'PLOT', 'PLOT_BEAT', 'CHARACTER', 'SETTING', 'THEME', 'MOOD', 'TEXTURE',
    'STYLE', 'POV', 'WORLD_RULE', 'TIMELINE_EVENT', 'FACTION', 'OBJECT', 'RESEARCH', 'CUSTOM',
] as const satisfies readonly BibleKind[];

const slugOf = (kind: string) => `the-${kind.toLowerCase().replaceAll('_', '-')}`;

function valueOf(f: FieldDef): FieldValue {
    if (f.type === 'choice') return f.options[f.options.length - 1].value;
    if (f.type === 'scale') return 4;
    if (f.type === 'list') return [`First of ${f.label.toLowerCase()}`, 'Second, with "quotes" & a # mark'];
    if (f.type === 'richtext') return `<p>${f.label}: <strong>bold</strong> &amp; plain.</p><ul><li><p>one point</p></li></ul>`;
    return `${f.label}, in one line.`;
}

export function everyKindBible(): BibleBundle {
    const elements: BundleElement[] = STORY_KINDS_BEFORE_12_1.map((kind, i) => {
        const relations: BundleRelation[] = relationTypesFrom(kind).flatMap((type) => {
            // `related_to` names every stored kind since 12.2, a game's first: the target is the first STORY kind, as it always was.
            const target = STORY_KINDS_BEFORE_12_1.find((k) => k !== kind && type.targetKinds.includes(k));
            return target ? [{ type: type.key, to: slugOf(target), note: `By ${type.label}`, fields: new Map(type.fields.map((f) => [f.key, valueOf(f as FieldDef)] as const)) }] : [];
        });
        return {
            kind,
            name: `The ${kind.toLowerCase().replaceAll('_', ' ')}`,
            slug: slugOf(kind),
            status: (['DRAFT', 'IN_PROGRESS', 'SETTLED'] as const)[i % 3],
            customLabel: kind === 'CUSTOM' ? 'Almanac' : null,
            orderRank: kind === 'PLOT_BEAT' || kind === 'TIMELINE_EVENT' ? 'm' : null,
            summary: `What the ${kind.toLowerCase()} is.\n\nA second paragraph.`,
            fields: new Map(getTemplate(kind).fields.map((f) => [f.key, valueOf(f)] as const)),
            relations,
        };
    });
    return {
        book: {
            title: 'The Lamp at Orrin Reach',
            logline: 'A keeper lights a lamp for a ship that sank.\n\nThe ship answers.',
            penName: 'A. Keeper',
            genre: 'Fantasy',
            audience: 'Adult',
            targetLength: 90_000,
            stage: 'PLANNING',
        },
        elements,
        materials: [{ kind: 'LOGLINE', versionNumber: 1, items: [{ text: 'A keeper lights a lamp for a ship that sank.', para: true }] }],
    };
}

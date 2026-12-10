/**
 * THE SAMPLE BOOK (Phase 7.2, decision D44): a small, deliberately unfinished bible to explore.
 *
 * ORIGINAL CONTENT, written for Inkquisitor (rule 7): no published work's characters or text, no craft framework's
 * terms. It is a bible bundle in the bundle's own shape, so it enters a workspace through the ordinary bundle import
 * (validated against the templates, sanitised, versioned with source IMPORT) and nothing here is a second writer.
 *
 * It is unfinished ON PURPOSE: most fields are empty, so the board's "what to grill next" has something to say and a
 * session about any entry has questions to ask.
 */
import type { BibleBundle, BundleElement } from '@/lib/bible/bundle-format';
import type { FieldValue } from '@/lib/bible/field-values';

export const SAMPLE_BOOK_TITLE = 'The Salt Clock (sample book)';

function fields(values: Record<string, FieldValue>): ReadonlyMap<string, FieldValue> {
    return new Map(Object.entries(values));
}

function element(e: Pick<BundleElement, 'kind' | 'name' | 'slug' | 'summary'> & Partial<Pick<BundleElement, 'fields' | 'relations'>>): BundleElement {
    return { status: 'DRAFT', customLabel: null, orderRank: null, fields: fields({}), relations: [], ...e };
}

export function sampleBookBundle(): BibleBundle {
    return {
        book: {
            title: SAMPLE_BOOK_TITLE,
            logline: 'A tide-clock keeper on a drowning island must choose between the clock that has kept her village safe and the sister it once cost her.',
            genre: 'Fantasy',
            audience: 'Adult',
            targetLength: 90000,
            stage: 'CONCEPT',
        },
        elements: [
            element({
                kind: 'PREMISE',
                name: 'Premise',
                slug: 'premise',
                summary:
                    'On the island of Harrow Skerry the sea keeps no schedule of its own: the tides follow a brass clock in the harbour tower, and the keeper who winds it. ' +
                    'Maren Oake has wound it for eleven years. When the clock begins to lose minutes, the water starts taking the low streets, and the only person who knows how it was built is the sister Maren helped exile.',
                fields: fields({
                    central_character: 'Maren Oake, keeper of the tide clock',
                    stakes: 'The low town floods for good, and Maren loses the last claim she has on her place in it.',
                    conflict_scope: 'community',
                }),
                relations: [{ type: 'centres_on', to: 'maren-oake', note: null }],
            }),
            element({
                kind: 'CHARACTER',
                name: 'Maren Oake',
                slug: 'maren-oake',
                summary: 'The keeper of the tide clock: dutiful, exact, and privately certain that she holds the post only because her sister was sent away.',
                fields: fields({
                    role: 'Keeper of the tide clock',
                    prominence: 'carries_book',
                    defining_traits: ['exact', 'slow to ask for help', 'kind in practical ways'],
                    want: 'To keep the clock running without anyone learning it is failing.',
                }),
                relations: [{ type: 'opposes', to: 'isolde-oake', note: null }],
            }),
            element({
                kind: 'CHARACTER',
                name: 'Isolde Oake',
                slug: 'isolde-oake',
                summary: 'Maren’s elder sister, who apprenticed to the clock’s last maker and was exiled for saying it should be stopped.',
                fields: fields({
                    role: 'Exiled clockmaker',
                    prominence: 'major',
                }),
            }),
            element({
                kind: 'SETTING',
                name: 'Harrow Skerry',
                slug: 'harrow-skerry',
                summary: 'A low island of slate roofs and salt pans, built further into the tidal flats each generation because the clock made it safe to.',
                fields: fields({
                    place_type: 'Tidal island town',
                    reality_basis: 'invented_world',
                    extent: 'settlement',
                    layout_landmarks: ['the harbour tower', 'the salt pans', 'the low streets'],
                }),
            }),
            element({
                kind: 'PLOT_BEAT',
                name: 'The clock loses four minutes',
                slug: 'the-clock-loses-four-minutes',
                summary: 'Maren finds the morning tide early at the harbour steps and tells no one.',
                fields: fields({
                    what_happens: '<p>The tide reaches the third harbour step four minutes before the bell. Maren resets the hands by eye and enters the usual time in the log.</p>',
                    act: 'opening',
                    beat_function: 'sets_up',
                }),
            }),
            element({
                kind: 'PLOT_BEAT',
                name: 'The low streets flood',
                slug: 'the-low-streets-flood',
                summary: 'A night tide takes the lowest row of houses; the town asks the keeper what went wrong.',
                fields: fields({
                    act: 'escalation',
                }),
            }),
            element({
                kind: 'THEME',
                name: 'What safety costs',
                slug: 'what-safety-costs',
                summary: 'Who pays for a town’s safety, and whether those kept safe are owed the truth about the price.',
                fields: fields({
                    subject: 'Safety and its price',
                    prominence: 'central',
                }),
            }),
        ],
    };
}

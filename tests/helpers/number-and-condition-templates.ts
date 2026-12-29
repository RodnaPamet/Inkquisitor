/**
 * Templates that hold a `number` and a `condition` (12.3), for the tests alone: no template the product ships has either,
 * and no game kind exists yet, so a suite reads one story template with the new fields added and says which story kinds a
 * condition may name. A suite puts them in place before anything reads a template:
 *
 *   jest.mock('@/lib/bible/templates/setting.json', () => jest.requireActual('../helpers/number-and-condition-templates').levelTemplate());
 *   jest.mock('@/lib/bible/condition-kinds', () => jest.requireActual('../helpers/number-and-condition-templates').storyConditionKinds());
 *
 * SETTING stands for a level (reached), OBJECT for an item (had, counted) and PLOT_BEAT for a quest (done).
 */
import * as fs from 'node:fs';
import * as path from 'node:path';

interface RawTemplate {
    fields: Array<Record<string, unknown>>;
    relationTypes: Array<Record<string, unknown>>;
}

function read(name: string): RawTemplate {
    return JSON.parse(fs.readFileSync(path.resolve(__dirname, '../../src/lib/bible/templates', `${name}.json`), 'utf8')) as RawTemplate;
}

const base = (key: string, label: string, order: number) => ({ key, label, help: `The ${label.toLowerCase()}.`, required: false, order, dependsOn: [] });

export const MINUTES = { ...base('play_minutes', 'Play time', 14), type: 'number', unit: 'minute', min: 0, max: 600, decimals: 0 };
export const SPEED = { ...base('walk_speed', 'Walk speed', 15), type: 'number', unit: 'metre_per_second', min: 0, max: 50, decimals: 2 };
export const NEEDS = { ...base('entry_needs', 'What opens it', 16), type: 'condition' };

/** A relation between two levels with prose, a figure and the condition of its door. */
export const LEADS_TO = {
    key: 'leads_to',
    label: 'leads to',
    inverseLabel: 'reached from',
    targetKinds: ['SETTING'],
    fields: [
        { ...base('way', 'The way through', 1), type: 'text' },
        { ...base('distance', 'Distance', 2), type: 'number', unit: 'metre', min: 0, max: 100000, decimals: 1 },
        { ...base('needs', 'What the door needs', 3), type: 'condition' },
    ],
};
/** Declared from what is opened, since a level's template comes before an item's. */
export const OPENED_BY = {
    key: 'opened_by',
    label: 'opened by',
    inverseLabel: 'opens',
    targetKinds: ['OBJECT'],
    fields: [{ ...base('how', 'How it opens it', 1), type: 'text' }],
};

export function levelTemplate(): RawTemplate {
    const t = read('setting');
    return { ...t, fields: [...t.fields, MINUTES, SPEED, NEEDS], relationTypes: [...t.relationTypes, LEADS_TO, OPENED_BY] };
}

export function storyConditionKinds() {
    return { CONDITION_ATOM_KINDS: { HAS: ['OBJECT'], DONE: ['PLOT_BEAT'], REACHED: ['SETTING'] }, COUNTED_KINDS: ['OBJECT'] };
}

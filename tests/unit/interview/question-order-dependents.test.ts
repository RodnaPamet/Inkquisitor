/**
 * The tie-break is told to put a question whose answer others depend on first,
 * so an empty field's candidate says how many of its element's fields wait on
 * it (the template's `dependsOn`). Before this the call was never shown that,
 * and ordered "Conscious want" and "Formative wound" by guesswork.
 */
import { getTemplate } from '@/lib/bible/templates';
import { orderLine } from '@/app-layer/usecases/interview-question-order';
import { questionOrderBlocks } from '@/lib/interview/question-order/prompt';

type Item = Parameters<typeof orderLine>[0];
type State = Parameters<typeof orderLine>[1];

const wren = { elementId: 'e1', kind: 'CHARACTER', name: 'Wren', relation: null, fields: getTemplate('CHARACTER').fields, storedText: new Map<string, string>() };
const state = { elements: [wren] } as unknown as State;
const empty = (fieldKey: string): Item => ({ key: fieldKey, value: 1, target: { elementId: 'e1', fieldKey, generator: 'FRONTIER' } }) as unknown as Item;

describe('how many fields wait on an empty field', () => {
    it('counts the template fields that depend on it', () => {
        const waiting = (key: string) => getTemplate('CHARACTER').fields.filter((f) => (f.dependsOn ?? []).includes(key)).length;
        expect(orderLine(empty('want'), state).dependents).toBe(waiting('want'));
        expect(orderLine(empty('wound'), state).dependents).toBe(waiting('wound'));
        expect(waiting('want')).toBeGreaterThan(waiting('wound'));
    });

    it('says nothing for a field nothing waits on', () => {
        const leaf = getTemplate('CHARACTER').fields.find((f) => !getTemplate('CHARACTER').fields.some((g) => (g.dependsOn ?? []).includes(f.key)))!;
        expect(orderLine(empty(leaf.key), state)).not.toHaveProperty('dependents');
    });

    it('is shown to the call as a count beside the candidate', () => {
        const [block] = questionOrderBlocks([
            { kind: 'Character', name: 'Wren', field: 'Conscious want', what: 'an empty field', dependents: 5 },
            { kind: 'Character', name: 'Wren', field: 'Arc', what: 'an empty field' },
        ]);
        expect(block.text).toBe('1. [Character] Wren › Conscious want — an empty field | 5 other fields wait on it\n2. [Character] Wren › Arc — an empty field');
    });
});

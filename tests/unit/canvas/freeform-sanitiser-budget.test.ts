/**
 * The freeform layer's sanitiser work is bounded BEFORE it is done (audit A-114). The byte bound is measured on what
 * would be stored, after every leaf holding `<` or `&` has been through a full HTML parse, so a body of many such
 * leaves (or one long one) cost seconds of CPU before it was refused, or was stored after costing them. The work is
 * COUNTED here (calls of the sanitiser, characters handed to it), never timed.
 */
jest.mock('@/lib/security/sanitize', () => {
    const actual = jest.requireActual('@/lib/security/sanitize');
    return { ...actual, sanitizePlainText: jest.fn(actual.sanitizePlainText) };
});

import { sanitiseFreeformForStorage } from '@/lib/canvas/freeform';
import { FREEFORM_MAX_BYTES, FREEFORM_MAX_SANITISED_CHARS, FREEFORM_MAX_SANITISED_STRINGS } from '@/lib/canvas/limits';
import { ValidationError } from '@/lib/errors/types';
import { sanitizePlainText } from '@/lib/security/sanitize';

const sanitise = sanitizePlainText as jest.MockedFunction<typeof sanitizePlainText>;

// The verdicts are counts and refusals; the timeout only has to outlast a loaded machine doing the work.
jest.setTimeout(120_000);

const record = (props: Record<string, unknown>) => ({ id: 'shape:a', typeName: 'shape', type: 'note', props });

function problemOf(input: unknown): string | undefined {
    try {
        sanitiseFreeformForStorage(input);
        return undefined;
    } catch (err) {
        expect(err).toBeInstanceOf(ValidationError);
        return ((err as ValidationError).details as { problem: string }).problem;
    }
}

beforeEach(() => sanitise.mockClear());

it('refuses a layer of more leaves needing a parse than the budget, after exactly the budget of parses', () => {
    // 20,000 one-character `&` leaves: 80 KB of JSON, well inside the stored bound, so only the budget refuses it.
    const leaves = Array.from({ length: 20_000 }, () => '&');
    expect(Buffer.byteLength(JSON.stringify([record({ list: leaves })]), 'utf8')).toBeLessThan(FREEFORM_MAX_BYTES);
    expect(problemOf([record({ list: leaves })])).toBe('TOO_LARGE');
    expect(sanitise.mock.calls.length).toBe(FREEFORM_MAX_SANITISED_STRINGS);
});

it('refuses one leaf longer than the character budget without parsing it', () => {
    const long = '&lt;b&gt;x'.repeat(Math.ceil((FREEFORM_MAX_SANITISED_CHARS + 1) / 10));
    expect(problemOf([record({ text: long })])).toBe('TOO_LARGE');
    expect(sanitise).not.toHaveBeenCalled();
});

it('charges the budget across records, not per record', () => {
    const records = Array.from({ length: 100 }, (_, i) => ({ id: `shape:r${i}`, typeName: 'shape', type: 'note', props: { list: Array.from({ length: 60 }, () => '<i>') } }));
    expect(problemOf(records)).toBe('TOO_LARGE');
    expect(sanitise.mock.calls.length).toBe(FREEFORM_MAX_SANITISED_STRINGS);
});

it('a real layer is untouched by the budget: plain leaves are never parsed, and leaves within it are cleaned', () => {
    const plain = Array.from({ length: 20_000 }, (_, i) => `note ${i}`);
    expect(problemOf([record({ list: plain })])).toBeUndefined();
    expect(sanitise).not.toHaveBeenCalled();
    const stored = sanitiseFreeformForStorage([record({ list: ['Tom & Jerry', 'a <b>bold</b> word'] })]);
    expect(JSON.parse(stored!)[0].props.list).toEqual(['Tom & Jerry', 'a bold word']);
    expect(sanitise.mock.calls.length).toBe(2);
});

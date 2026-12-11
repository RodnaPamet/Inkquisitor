/**
 * ONE SOURCE OF TRUTH for the sub-processor list (Phase 7.4): the public page renders `SUB_PROCESSORS` with the
 * catalogue's words, and the committed block of docs/sub-processors.md must be exactly what the same pair renders
 * (`npm run legal:sub-processors` rewrites it), so the two cannot drift.
 */
import * as fs from 'node:fs';
import * as path from 'node:path';
import {
    SUB_PROCESSORS,
    missingSubProcessorKeys,
    renderSubProcessorsMarkdown,
    subProcessorsBlockOf,
    withSubProcessorsBlock,
    type MessageLookup,
} from '@/lib/legal/sub-processors';
import messages from '../../../messages/en.json';

const ROOT = path.resolve(__dirname, '../../..');
const lookup: MessageLookup = (key) => {
    const v = key.split('.').reduce<unknown>((o, k) => (o && typeof o === 'object' ? (o as Record<string, unknown>)[k] : undefined), messages);
    return typeof v === 'string' ? v : undefined;
};

describe('the sub-processor list', () => {
    it('has every word it reads, and no party without a row', () => {
        expect(missingSubProcessorKeys(lookup)).toEqual([]);
        const worded = Object.keys(messages.legal.subProcessors.parties).sort();
        expect(SUB_PROCESSORS.map((p) => p.id).sort()).toEqual(worded);
        expect(new Set(SUB_PROCESSORS.map((p) => p.id)).size).toBe(SUB_PROCESSORS.length);
    });

    it('docs/sub-processors.md carries exactly what the page renders', () => {
        const doc = fs.readFileSync(path.join(ROOT, 'docs/sub-processors.md'), 'utf8');
        expect(subProcessorsBlockOf(doc)).toBe(renderSubProcessorsMarkdown(lookup));
    });

    it('names the research agent’s search provider and says queries carry no manuscript or bible text (roadmap 7.4)', () => {
        const row = messages.legal.subProcessors.parties.searchProvider;
        expect(row.name).toMatch(/web search tool/);
        expect(row.receives).toMatch(/research brief/);
        expect(row.receives).toMatch(/no manuscript or bible text/);
    });

    it('renders deterministically, and a cell never breaks the table', () => {
        const odd: MessageLookup = (k) => (k.endsWith('.name') ? 'A | B\nC' : lookup(k));
        const block = renderSubProcessorsMarkdown(odd);
        expect(block).toBe(renderSubProcessorsMarkdown(odd));
        expect(block).toContain('A \\| B C');
        for (const line of block.split('\n').filter((l) => l.startsWith('|'))) expect(line.split(/(?<!\\)\|/).length).toBe(8);
    });

    it('refuses a doc without its markers rather than guessing where the block goes', () => {
        expect(() => withSubProcessorsBlock('# no markers', 'x')).toThrow(/markers/);
        expect(subProcessorsBlockOf('# no markers')).toBeNull();
    });
});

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

    it('research web search runs through Anthropic: no separate party, its terms linked (owner decision 2026-12-12)', () => {
        const parties = messages.legal.subProcessors.parties as Record<string, { role: string; receives: string }>;
        expect(Object.keys(parties)).not.toContain('searchProvider');
        expect(parties.anthropic.role).toMatch(/web searches and page fetches of a research run/);
        expect(parties.anthropic.receives).toMatch(/author's brief/);
        expect(parties.anthropic.receives).toMatch(/no manuscript or bible text/);
        const research = (messages.legal.subProcessors.sections as unknown as Record<string, { p1: string; external: Record<string, { url: string }> }>).research;
        expect(research.p1).toMatch(/search provider of its own/);
        expect(research.external.anthropicTerms.url).toMatch(/^https:\/\/www\.anthropic\.com\/legal\//);
    });

    it('the model section names every other party whose own row says it receives words of a book (A-95)', () => {
        // The section says Anthropic is the only provider that receives the writing to work on it; a row that says another party
        // receives any of it (Cloudflare all of it in transit, the email provider one element name) must be named beside that
        // claim, or the page states an exclusivity its own table contradicts. A row that only says it receives none
        // ("No writing", "Never an author's writing") needs nothing. The hosting row is the operator itself, not a
        // provider, and Anthropic is the sentence's subject.
        const parties = messages.legal.subProcessors.parties as Record<string, { receives: string }>;
        const named: Record<string, RegExp> = { cloudflare: /\bCloudflare\b/, email: /\bemail delivery provider\b[^.]*\bbible entry\b/ };
        const receivesWriting = Object.entries(parties)
            .filter(([id]) => id !== 'anthropic' && id !== 'hosting')
            .filter(([, p]) => /writing|words of a book|bible entry/i.test(p.receives) && !/\bNo writing\b|\bNever an author's writing\b/.test(p.receives))
            .map(([id]) => id)
            .sort();
        expect(receivesWriting).toEqual(Object.keys(named).sort());
        const model = (messages.legal.subProcessors.sections as unknown as Record<string, { p1: string }>).model.p1;
        expect(model).toMatch(/^Anthropic is the only provider that receives an author's writing to work on it\./);
        for (const [id, words] of Object.entries(named)) expect([id, words.test(model)]).toEqual([id, true]);
        // ...and never understates what a party carries: one whose own row says it carries EVERY request, the writing
        // included, is said to carry all of it, never "some of it" or "part of it".
        const carriesAll = Object.entries(parties).filter(([id, p]) => id in named && /^Every request\b[^.]*\bthe author's writing included\b/.test(p.receives)).map(([id]) => id);
        expect(carriesAll).toEqual(['cloudflare']);
        for (const id of carriesAll) {
            const clause = new RegExp(`${named[id].source}[^.]*?(?=,\\s+and\\b|\\.|$)`).exec(model)?.[0] ?? '';
            expect([id, /\ball of it\b/.test(clause)]).toEqual([id, true]);
            expect(model).not.toMatch(new RegExp(`\\b(?:some|part) of it\\b[^.]*${named[id].source}`));
        }
    });

    it('never says a provider receives or carries data without processing it: carrying it IS processing (round 2)', () => {
        // The list's own first paragraph says each provider below processes personal data on our behalf, and under the
        // GDPR transmitting data is processing (Cloudflare decrypts every request at its edge). A sentence saying a
        // party carries the writing "without processing it" contradicts the page it is on, and so does one that sets
        // processing apart as one party's ("the only provider that receives an author's writing to process it", beside
        // two that deliver it). The model section draws the line by PURPOSE instead, and never says "process": Anthropic
        // is "the only provider that receives an author's writing to work on it", the others receive it "to deliver it
        // rather than to work on it".
        const sections = messages.legal.subProcessors.sections as unknown as Record<string, Record<string, unknown>>;
        expect(sections.list.p1).toMatch(/^Each provider below processes personal data on our behalf\b/);
        const strings: string[] = [];
        const walk = (v: unknown): void => {
            if (typeof v === 'string') strings.push(v);
            else if (v && typeof v === 'object') Object.values(v).forEach(walk);
        };
        walk(messages.legal);
        expect(strings.filter((s) => /\bwithout\s+(?:\w+\s+){0,2}process/i.test(s))).toEqual([]);
        expect(sections.model.p1).toMatch(/^Anthropic is the only provider that receives an author's writing to work on it\. Two others also receive it, to deliver it rather than to work on it:/);
        expect(String(sections.model.p1)).not.toMatch(/process/i);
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

describe('the hosting line (owner decisions, 2026-12-11)', () => {
    const parties = (messages.legal.subProcessors as unknown as { parties: Record<string, Record<string, string>> }).parties;

    it('says where the service is hosted: Bulgaria, in the EU, with no transfer outside the EEA for hosting', () => {
        expect(parties.hosting.where).toBe('Bulgaria (EU); no transfer outside the European Economic Area for hosting');
        expect(parties.hosting.name).toMatch(/^No hosting company: Inflect EOOD/);
        expect(messages.legal.privacy.sections.recipients.p1).toMatch(
            /Inkquisitor is hosted on infrastructure operated by \{operatorName\} in Bulgaria \(EU\): no hosting company processes your data/,
        );
    });

    it('names no premises: nothing on a public page says the service runs on a computer the operator owns, or at home', () => {
        // The registered address on the legal pages is the company's and stays; what the hosting line must not do is
        // place the service somewhere (owner decision, 2026-12-11).
        const text = JSON.stringify(messages.legal);
        for (const phrase of [/own computer/i, /our computer/i, /computer (we|the operator) own/i, /\bpremises\b/i, /\bat home\b/i, /\bhome\b/i, /Mac Mini/i]) {
            expect([String(phrase), phrase.test(text)]).toEqual([String(phrase), false]);
        }
        const doc = fs.readFileSync(path.join(ROOT, 'docs/sub-processors.md'), 'utf8');
        expect(doc).not.toMatch(/operator's own computer|our own computer/);
    });
});

/**
 * The four public pages' spec and the catalogue agree both ways (Phase 7.4), and every placeholder a sentence names is
 * a value `legalValues` supplies, so no page shows a raw `{name}`.
 */
import { LEGAL_DOCUMENTS, LEGAL_PAGES, legalKeysOf, legalValues } from '@/lib/legal/documents';
import { WORKSPACE_RESTORE_DAYS } from '@/lib/workspace/workspace-retention';
import { DEFAULT_RETENTION_DAYS } from '@/lib/ai/call-log-retention';
import messages from '../../../messages/en.json';

type Tree = { [k: string]: string | Tree };
const legal = messages.legal as unknown as Tree;

function at(tree: Tree, dotted: string): string | Tree | undefined {
    return dotted.split('.').reduce<string | Tree | undefined>((o, k) => (o && typeof o === 'object' ? o[k] : undefined), tree);
}
function leaves(tree: Tree, prefix = ''): Array<[string, string]> {
    return Object.entries(tree).flatMap(([k, v]) => (typeof v === 'string' ? [[`${prefix}${k}`, v] as [string, string]] : leaves(v, `${prefix}${k}.`)));
}

describe('the public pages’ spec and catalogue', () => {
    it.each(LEGAL_PAGES)('%s: every key the spec reads exists', (page) => {
        const missing = legalKeysOf(page).filter((k) => typeof at(legal, `${page}.${k}`) !== 'string');
        expect(missing).toEqual([]);
    });

    it.each(LEGAL_PAGES)('%s: every key under its sections is read by the spec (no orphan sentence)', (page) => {
        const read = new Set(legalKeysOf(page).filter((k) => k.startsWith('sections.')));
        const present = leaves(at(legal, `${page}.sections`) as Tree, 'sections.').map(([k]) => k);
        expect(present.filter((k) => !read.has(k))).toEqual([]);
        expect(LEGAL_DOCUMENTS[page].length).toBeGreaterThan(0);
    });

    it('every placeholder in the legal wording is a value the pages supply', () => {
        const values = legalValues(DEFAULT_RETENTION_DAYS);
        const used = leaves(legal).flatMap(([k, v]) => [...v.matchAll(/\{(\w+)\}/g)].map((m) => [k, m[1]] as const));
        expect(used.length).toBeGreaterThan(10);
        expect(used.filter(([, name]) => !(name in values))).toEqual([]);
    });

    it('states the windows the code keeps, not numbers of its own', () => {
        const values = legalValues(DEFAULT_RETENTION_DAYS);
        expect(values.workspaceRestoreDays).toBe(WORKSPACE_RESTORE_DAYS);
        expect(values.aiCallLogRetentionDays).toBe(DEFAULT_RETENTION_DAYS);
        // A day count written as a literal in the wording would drift from the code; only `{…Days}` placeholders name one.
        const literalDays = leaves(legal).filter(([, v]) => /\b\d{2,3} days\b/.test(v) && !/\b(14|30) days\b/.test(v));
        expect(literalDays).toEqual([]);
    });

    it('the privacy policy names the controller, the authority, the no-training promise and every right', () => {
        const privacy = leaves(at(legal, 'privacy') as Tree).map(([, v]) => v).join('\n');
        for (const needle of ['{operatorName}', '{operatorUic}', '{operatorAddress}', '{privacyEmail}', '{authorityName}', 'never used to train AI models', 'Article 6(1)(b)', 'Article 6(1)(f)', 'Article 6(1)(c)', 'Article 6(1)(a)']) {
            expect([needle, privacy.includes(needle)]).toEqual([needle, true]);
        }
        expect(privacy).toMatch(/no analytics/i);
    });

    it('the terms and the AI-use statement state D3: the AI never writes the manuscript', () => {
        const terms = leaves(at(legal, 'terms') as Tree).map(([, v]) => v).join('\n');
        const aiUse = leaves(at(legal, 'aiUse') as Tree).map(([, v]) => v).join('\n');
        expect(terms).toMatch(/AI never writes or rewrites your manuscript/);
        expect(terms).toMatch(/law of the Republic of Bulgaria/);
        expect(aiUse).toMatch(/No AI model writes or rewrites the text of a manuscript/);
    });
});

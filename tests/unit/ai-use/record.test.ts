/**
 * The per-book AI-use record's renderer (Phase 7.4): deterministic, rule 6 over an empty manuscript and bible, every
 * product prompt worded, and nothing in it but what its data carries.
 */
import { AI_USE_RECORD_TITLE_DEFAULT, featureLabel, renderAiUseRecord, type AiUseRecordData } from '@/lib/ai-use/record';
import { BIBLE_FACTS_PROMPT_ID } from '@/lib/facts/prompt';
import { STRESS_TEST_PROMPT_ID } from '@/lib/stress-test/prompt';
import { CONTINUITY_PROMPT_ID } from '@/lib/continuity/prompt';
import { RECONCILE_PROMPT_ID } from '@/lib/enrichment/prompt';
import { GAP_RANK_PROMPT_ID } from '@/lib/gap-hunt/prompt';
import { EXTRACT_PROMPT_ID } from '@/lib/sources/prompt';
import { REPHRASE_PROMPT_ID } from '@/lib/interview/rephrase';
import { QUESTION_ORDER_PROMPT_ID } from '@/lib/interview/question-order/prompt';
import { COMPACTION_PROMPT_ID } from '@/lib/interview/compaction-prompt';
import { QUESTION_PROMPT_ID } from '@/lib/interview/prompt';
import { DRAFT_READ_PROMPT_ID } from '@/lib/draft-facts/prompt';
import { BOOK_MATERIAL_KINDS } from '@/lib/materials/vocabulary';
import { MATERIAL_PROMPTS } from '@/lib/materials/prompt';
import { PATTERN_DISSECT_PROMPTS } from '@/lib/patterns/dissect/prompt';
import { PATTERN_ABSTRACT_PROMPT_ID } from '@/lib/patterns/abstract/prompt';
import { PATTERN_DOMAINS } from '@/lib/patterns/vocabulary';
import { frameworkNamesIn } from '../../helpers/banned-framework-terms';

const d = (s: string) => new Date(`${s}T12:00:00Z`);

function empty(): AiUseRecordData {
    return {
        bookId: 'book_1',
        title: null,
        callLogRetentionDays: 400,
        calls: [],
        elementVersions: [],
        relationVersions: [],
        kinds: [],
        liveScenes: 0,
        sceneVersions: [],
        materials: [],
    };
}

function full(): AiUseRecordData {
    return {
        ...empty(),
        calls: [
            { purpose: 'interview.reconcile', tier: 'BALANCED', outcome: 'OK', count: 2, webSearches: 0, webFetches: 0, first: d('2026-11-02'), last: d('2026-11-09') },
            { purpose: 'interview.questions', tier: 'BALANCED', outcome: 'OK', count: 5, webSearches: 0, webFetches: 0, first: d('2026-11-01'), last: d('2026-11-08') },
            { purpose: 'research.gather', tier: 'BALANCED', outcome: 'PROVIDER_ERROR', count: 1, webSearches: 3, webFetches: 2, first: d('2026-11-05'), last: d('2026-11-05') },
        ],
        elementVersions: [
            { source: 'MANUAL', count: 4, first: d('2026-10-30'), last: d('2026-11-10') },
            { source: 'INTERVIEW', count: 2, first: d('2026-11-02'), last: d('2026-11-09') },
        ],
        relationVersions: [{ source: 'MANUAL', count: 1, first: d('2026-11-03'), last: d('2026-11-03') }],
        kinds: [
            { kind: 'SETTING', label: 'Setting', entries: 1, withSource: { MANUAL: 1 } },
            { kind: 'CHARACTER', label: 'Character', entries: 2, withSource: { MANUAL: 2, INTERVIEW: 1 } },
        ],
        liveScenes: 3,
        sceneVersions: [{ source: 'EDIT', count: 7, first: d('2026-11-04'), last: d('2026-11-12') }],
        materials: [{ kind: 'LOGLINE', label: 'Logline', drafts: 1, edits: 1, newestOrigin: 'EDIT', last: d('2026-11-11') }],
    };
}

describe('renderAiUseRecord', () => {
    it('says "not assessed" over no scenes and no bible versions, never "none by AI" (rule 6)', () => {
        const md = renderAiUseRecord(empty());
        expect(md).toContain('Not assessed: the book has no saved manuscript versions yet.');
        expect(md).toContain('Not assessed: the bible has no saved versions yet.');
        expect(md).not.toContain('No version of any scene was written by an AI model');
        expect(md).toContain('Activity covered: none recorded yet');
        expect(md).toContain('None recorded for this book in the last 400 days.');
    });

    it('states the manuscript claim only over versions it counted', () => {
        const md = renderAiUseRecord(full());
        expect(md).toContain("Every one of the 7 saved versions of this book's scenes was made by the author");
        expect(md).toContain('Scenes in the manuscript now: 3.');
    });

    it('is the same bytes whatever order its rows arrive in, and reads no clock', () => {
        const a = full();
        const b = full();
        b.calls.reverse();
        b.kinds.reverse();
        b.elementVersions.reverse();
        const now = jest.spyOn(Date, 'now');
        expect(renderAiUseRecord(a)).toBe(renderAiUseRecord(b));
        expect(now).not.toHaveBeenCalled();
        now.mockRestore();
        expect(renderAiUseRecord(a)).toContain('Activity covered: 2026-10-30 to 2026-11-12');
    });

    it('counts calls, answered calls and web tool use', () => {
        const md = renderAiUseRecord(full());
        expect(md).toContain('8 calls were recorded for this book (7 answered)');
        expect(md).toContain('| Research | balanced | provider_error | 1 | 3 | 2 | 2026-11-05 | 2026-11-05 |');
    });

    it('names the book by its reference unless the author asked for its title', () => {
        expect(AI_USE_RECORD_TITLE_DEFAULT).toBe(false);
        expect(renderAiUseRecord(full())).toContain('Book: reference book_1  ');
    });

    it('prints an asked-for title as one line of literal text beside the reference', () => {
        const md = renderAiUseRecord({ ...full(), title: 'The *Tide*\n# Ledger [x](y)' });
        expect(md).toContain('Book: The \\*Tide\\* \\# Ledger \\[x\\](y) (reference book_1)  ');
        expect(md.split('\n').filter((l) => l.includes('Tide'))).toHaveLength(1);
    });

    it('lists only materials with a version', () => {
        const md = renderAiUseRecord(full());
        expect(md).toContain('| Logline | 1 | 1 | edited by the author | 2026-11-11 |');
        expect(md).not.toContain('| Synopsis |');
        expect(renderAiUseRecord(empty())).toContain('None drafted for this book.');
    });
});

describe('featureLabel', () => {
    it('words every product prompt, never showing its code', () => {
        const ids = [
            BIBLE_FACTS_PROMPT_ID,
            `${BIBLE_FACTS_PROMPT_ID}.backfill`,
            STRESS_TEST_PROMPT_ID,
            CONTINUITY_PROMPT_ID,
            RECONCILE_PROMPT_ID,
            GAP_RANK_PROMPT_ID,
            EXTRACT_PROMPT_ID,
            REPHRASE_PROMPT_ID,
            QUESTION_ORDER_PROMPT_ID,
            COMPACTION_PROMPT_ID,
            QUESTION_PROMPT_ID,
            DRAFT_READ_PROMPT_ID,
            'research.gather',
            'research.findings',
            'research.fit',
            ...BOOK_MATERIAL_KINDS.map((k) => MATERIAL_PROMPTS[k].id),
            ...PATTERN_DOMAINS.map((d) => PATTERN_DISSECT_PROMPTS[d].id),
            PATTERN_ABSTRACT_PROMPT_ID,
        ];
        for (const id of ids) expect([id, featureLabel(id)]).not.toEqual([id, id]);
    });

    it('words the story pattern calls plainly: no engine and no published method named (Phase 8.1)', () => {
        const labels = [...PATTERN_DOMAINS.map((d) => featureLabel(PATTERN_DISSECT_PROMPTS[d].id)), featureLabel(PATTERN_ABSTRACT_PROMPT_ID)];
        expect(labels).toEqual(['Works read for story patterns', 'Story patterns suggested from a reading']);
        for (const label of labels) {
            expect(label).not.toMatch(/tensor|logic|domingos|einsum|dissect|abstract/i);
            expect([label, frameworkNamesIn(label)]).toEqual([label, []]);
        }
    });

    it('shows an unknown purpose as its code', () => {
        expect(featureLabel('something.new')).toBe('something.new');
    });
});

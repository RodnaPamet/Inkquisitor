/**
 * The prose-usefulness judge (Phase 5.H-b, roadmap 5.H item 3, D36): Evals only. With no caller (no key) nothing is
 * called and every item reads NOT JUDGED; with one, each batch is one structured call whose items travel as fenced
 * data, a label it leaves out (or a call that fails) is UNSURE, and the report counts agreement with the rubric per
 * rule and lists the disagreements by sample id — no text. A fake caller stands for the model: no test calls one.
 */
import { judgeProseUsefulness, PROSE_JUDGE_ITEMS_PER_CALL, PROSE_JUDGE_PROMPT, type ProseJudgeCaller, type ProseJudgeItem } from '@/lib/evals/prose-judge';

const item = (id: string, ruleId: string, rubric: 'USEFUL' | 'NOT_USEFUL'): ProseJudgeItem => ({ id, ruleId, rubric, params: {}, matched: 'very', paragraph: 'It was very cold.', sheet: { person: 'third_limited' } });

it('calls nothing and judges nothing without a key', async () => {
    const { verdicts, report } = await judgeProseUsefulness([item('s1', 'intensifiers', 'USEFUL')], null);
    expect(verdicts.get('s1')).toBe('NOT_JUDGED');
    expect(report).toMatchObject({ basis: 'none', judged: 0, notJudged: 1, disagreements: [] });
});

it('judges in batches, as fenced data, and reports agreement and disagreements by id', async () => {
    const items = Array.from({ length: PROSE_JUDGE_ITEMS_PER_CALL + 3 }, (_, i) => item(`s${i}`, i % 2 === 0 ? 'intensifiers' : 'wordy', 'USEFUL'));
    const calls: string[] = [];
    const call: ProseJudgeCaller = async (input) => {
        expect(input.template).toBe(PROSE_JUDGE_PROMPT);
        const data = JSON.parse(input.data[0].text) as Array<{ index: number; rule: string }>;
        calls.push(input.data[0].label);
        // The model calls every "wordy" item not useful and leaves index 1 out.
        return { value: { labels: data.filter((d) => d.index !== 1).map((d) => ({ index: d.index, label: d.rule === 'wordy' ? ('NOT_USEFUL' as const) : ('USEFUL' as const) })) } };
    };
    const { verdicts, report } = await judgeProseUsefulness(items, call);
    expect(calls).toEqual(['items', 'items']);
    expect(verdicts.get('s1')).toBe('UNSURE');
    expect(report.byRule.intensifiers.agreement).toBe(1);
    expect(report.byRule.wordy.agreement).toBe(0);
    expect(report.disagreements.every((d) => d.ruleId === 'wordy' && d.model === 'NOT_USEFUL')).toBe(true);
    expect(JSON.stringify(report)).not.toContain('very cold');
});

it('a failed call leaves its items UNSURE', async () => {
    const { report } = await judgeProseUsefulness([item('s1', 'cliches', 'USEFUL')], async () => Promise.reject(new Error('down')));
    expect(report.byRule.cliches).toMatchObject({ unsure: 1, agreement: null });
});

/**
 * RECORDED ANSWERS OF THE ENGINES (Phase 13.1; `tests/fakes/engines/README.md`): what a real tool said, or what we think
 * it says, and always which of the two. A test takes one with `recordedAnswer`, never by reading the file, so an answer
 * with no label cannot be used.
 */
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { z } from 'zod';
import { TOOLS, type Tool } from '@/lib/tools/contract';
import { recordVersionSchema } from '@/lib/tools/records';
import type { Population } from './population';
import { REPO_ROOT } from './repo-files';

export const ANSWERS_FOLDER = 'tests/fakes/engines';

const labelSchema = z.strictObject({
    engine: z.enum(TOOLS),
    version: recordVersionSchema,
    date: z.iso.date(),
    /** The commit of this repository whose add-on was running; null for an answer from before there was one. */
    bridgeCommit: z.string().regex(/^[0-9a-f]{40}$/).nullable(),
    how: z.enum(['captured', 'written by hand']),
});
export type AnswerLabel = z.infer<typeof labelSchema>;
const answerSchema = z.strictObject({ label: labelSchema, answer: z.json() });

const folderOf = (tool: Tool): string => `${ANSWERS_FOLDER}/${tool.toLowerCase()}`;

/** What is wrong with the file of an answer, or null. */
export function answerProblem(file: string, text: string): string | null {
    let parsed: ReturnType<typeof answerSchema.safeParse>;
    try {
        parsed = answerSchema.safeParse(JSON.parse(text));
    } catch {
        return `${file}: not JSON`;
    }
    if (!parsed.success) return `${file}: no whole label (${[...new Set(parsed.error.issues.map((i) => i.path.join('.') || 'the file'))].join(', ')})`;
    return file.startsWith(`${folderOf(parsed.data.label.engine)}/`) ? null : `${file}: an answer of ${parsed.data.label.engine} in another folder`;
}

/** Every answer without a whole label, and every file in those folders that is neither an answer nor code or notes. */
export function answerProblems(p: Population): string[] {
    const inside = p.files.filter((f) => f.startsWith(`${ANSWERS_FOLDER}/`));
    return inside.flatMap((f) => {
        if (/\.(?:ts|md)$/.test(f)) return []; // the fake program that plays the answers, and notes
        if (!f.endsWith('.json')) return [`${f}: not an answer; put it in one, with its label`];
        const problem = answerProblem(f, p.textOf(f));
        return problem ? [problem] : [];
    });
}

/** One recorded answer and its label. */
export function recordedAnswer(tool: Tool, name: string): { label: AnswerLabel; answer: unknown } {
    const file = `${folderOf(tool)}/${name}.json`;
    const text = readFileSync(path.join(REPO_ROOT, file), 'utf8');
    const problem = answerProblem(file, text);
    if (problem) throw new Error(problem);
    return answerSchema.parse(JSON.parse(text));
}

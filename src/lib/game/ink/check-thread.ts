/**
 * THE CHECK ITSELF (12.9): compile our ink source with the real compiler and play every knot, in the thread `check.ts`
 * starts. THE ONE MODULE THAT LOADS `inkjs` (`tests/guards/inkjs-single-seam.test.ts`): the compiler is a large program
 * fed the author's text, so it runs in a thread of its own, under a deadline and a memory bound, in the exporter alone.
 *
 * FILES: the compiler is handed a handler that serves the files we made, from memory, and refuses every other name. It
 * opens nothing: never inkjs's `PosixFileHandler`, which reads the disk. An INCLUDE of a name we did not make is counted
 * and fails the compile.
 *
 * WHAT IS COMPARED, for each knot: every line that comes out with every line that went in, in order, and their tags; the
 * choices offered with the author's choices; and, each choice taken in turn from the same point, the one blank after it
 * and then the end. Anything else is `INK_TEXT_CHANGED`. A turn is one line played; past `turnsMax` the check stops,
 * `INK_CHECK_STOPPED`, and proves nothing.
 *
 * AND FROM THE TOP, first: every word we write is inside a knot, so the story played from its start prints nothing, tags
 * nothing and offers nothing. A line that got outside every knot (the one place a name is written is a comment, above a
 * knot) is played by no knot's playback, so it is looked for here, and is `INK_TEXT_CHANGED` with no knot named. It is no
 * turn of the script's: `turns` counts the knots' lines alone.
 *
 * The answer holds codes, ids and counts. Never a line, and never the compiler's own message, which quotes the source.
 */
import { Compiler, CompilerOptions, type Story } from 'inkjs/full';
import { INK_MAIN_FILE, knotName } from './write';

/** What playing one knot must give (`InkKnot`), as it is handed to the thread: a copy of its own. */
export interface InkCheckKnot {
    /** The encounter's id. */
    id: string;
    file: string;
    lines: Array<{ text: string; tags: string[] }>;
    choices: string[];
    after: string[];
}

export interface InkCheckInput {
    /** Every file of the source, by name. */
    files: Record<string, string>;
    knots: InkCheckKnot[];
    /** Lines played, at most, over the whole story. */
    turnsMax: number;
}

export type InkCheckFailure = 'INK_COMPILE_FAILED' | 'INK_TEXT_CHANGED' | 'INK_CHECK_STOPPED';

export type InkCheckAnswer =
    | { ok: true; turns: number; knots: number }
    | {
          ok: false;
          reason: InkCheckFailure;
          /** The encounter whose knot did not come back as written; null when the story did not compile or the check stopped. */
          knot: string | null;
          /** Compiler errors, counted. */
          errors: number;
          /** File names the compiler asked for that are not ours, counted: each was refused, and nothing was opened. */
          refused: number;
      };

/** inkjs's error types: 0 is an author's note, 1 a warning, 2 an error. */
const INK_ERROR = 2;

/** Steps the story may take from its top before it must have ended: it holds nothing there, so one is already none of ours. */
const TOP_STEPS_MAX = 4;

class Stopped extends Error {}

const same = (a: readonly string[], b: readonly string[]) => a.length === b.length && a.every((v, i) => v === b[i]);

export function checkInkSource(input: InkCheckInput): InkCheckAnswer {
    const files = new Map(Object.entries(input.files));
    let errors = 0;
    let refused = 0;
    const ours = (name: string): string => {
        const text = files.get(name);
        if (text === undefined) {
            refused += 1;
            throw new Error('not a file of this export');
        }
        return text;
    };
    const fail = (reason: InkCheckFailure, knot: string | null = null): InkCheckAnswer => ({ ok: false, reason, knot, errors, refused });

    const main = files.get(INK_MAIN_FILE);
    if (main === undefined) return fail('INK_COMPILE_FAILED');
    let story: Story;
    try {
        const options = new CompilerOptions(
            INK_MAIN_FILE,
            [],
            false,
            (_message, type) => {
                if (type === INK_ERROR) errors += 1;
            },
            {
                ResolveInkFilename: (name: string) => {
                    ours(name);
                    return name;
                },
                LoadInkFileContents: (name: string) => ours(name),
            },
        );
        story = new Compiler(main, options).Compile();
    } catch {
        return fail('INK_COMPILE_FAILED');
    }
    if (!story || errors > 0 || refused > 0) return fail('INK_COMPILE_FAILED');

    let turns = 0;
    /** Every line until the story waits or ends: its text without the line's end, and its tags. */
    const play = (): Array<{ text: string; tags: string[] }> => {
        const out: Array<{ text: string; tags: string[] }> = [];
        while (story.canContinue) {
            if (++turns > input.turnsMax) throw new Stopped();
            const text = story.Continue() ?? '';
            out.push({ text: text.endsWith('\n') ? text.slice(0, -1) : text, tags: [...(story.currentTags ?? [])] });
        }
        return out;
    };

    try {
        // From the top (the header): nothing of ours is there to be played.
        story.ResetState();
        for (let step = 0; story.canContinue; step++) {
            if (step >= TOP_STEPS_MAX) return fail('INK_TEXT_CHANGED');
            const text = story.Continue() ?? '';
            if (text.trim() !== '' || (story.currentTags ?? []).length > 0) return fail('INK_TEXT_CHANGED');
        }
        if (story.currentChoices.length > 0) return fail('INK_TEXT_CHANGED');
        for (const knot of input.knots) {
            story.ResetState();
            story.ChoosePathString(knotName(knot.id));
            const lines = play();
            if (lines.length !== knot.lines.length || lines.some((line, i) => line.text !== knot.lines[i]!.text || !same(line.tags, knot.lines[i]!.tags))) return fail('INK_TEXT_CHANGED', knot.id);
            if (!same(story.currentChoices.map((c) => c.text), knot.choices)) return fail('INK_TEXT_CHANGED', knot.id);
            const here = story.state.ToJson();
            for (let i = 0; i < knot.choices.length; i++) {
                story.state.LoadJson(here);
                story.ChooseChoiceIndex(i);
                const after = play();
                if (after.length !== 1 || after[0]!.text !== knot.after[i] || after[0]!.tags.length > 0 || story.currentChoices.length > 0) return fail('INK_TEXT_CHANGED', knot.id);
            }
        }
    } catch (err) {
        return err instanceof Stopped ? fail('INK_CHECK_STOPPED') : fail('INK_TEXT_CHANGED');
    }
    return { ok: true, turns, knots: input.knots.length };
}

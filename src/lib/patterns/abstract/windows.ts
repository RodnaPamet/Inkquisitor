/**
 * THE ABSTRACTION'S WINDOWS (Phase 8.1, ABSTRACT; rule 9): a work's occurrence lines cut into windows of at most
 * `ABSTRACT_LINES_PER_CALL`, each overlapping the one before it by half of its own size, each fitted to the ENFORCED
 * per-call cost budget.
 *
 * A window is two data blocks:
 *   occurrences  "Occurrences <first> to <last> of <N> in the work, in the order it tells them." and the lines
 *   context      "Ties, frames and story order for these occurrences:" and the context lines about the window (sent
 *                only when there is one): the frames whose span overlaps the window's, the ties stated at one of its
 *                occurrences, the ties between two of its entities, and the story pairs between two of its
 *                occurrences, each kind in line order, at most `contextLimit` in all; the rest are counted as cut.
 * Neither heading is in the system prompt or the task (a test holds it), so no block can equal template text.
 *
 * THE PLAN is greedy and deterministic. From line s it takes n = min(400, N − s) lines; while the window's worst case is
 * over the budget it halves n, down to `ABSTRACT_LINES_MIN`, and then sheds context (half, then half again, down to none);
 * a window over the budget even with no context is not sent (CALL_OVER_BUDGET, named in `overBudget`). The next window
 * starts half a window on: s += max(1, ⌊n/2⌋).
 *   Termination and bound: the inner loop halves at most three times (400 → 50) and then tries at most ten context
 *   sizes; s rises by at least one each time, and by at least 25 once n is at least 50, so a plan has at most 2N/50 + 1
 *   windows.
 *   Coverage: the windows [s_k, s_k + n_k) start at 0, each starts no later than the end of the one before, and the last
 *   reaches N, so every line is in some window; a line in no ACCEPTED window is named in `notSent`.
 *
 * Server-side (pricing a window builds 2.1's request).
 */
import type { AuthorDataBlock } from '@/lib/ai/prompt';
import { patternAbstractCallPrice, type PatternAbstractCallPrice } from './call-cost';
import { ABSTRACT_CONTEXT_LINES_PER_CALL, ABSTRACT_LINES_MIN, ABSTRACT_LINES_PER_CALL, PATTERN_ABSTRACT_CALL_COST_BUDGET_MICRO_USD } from './limits';
import type { AbstractLines, ContextLine } from './lines';

export const OCCURRENCES_BLOCK_LABEL = 'occurrences';
export const CONTEXT_BLOCK_LABEL = 'context';
export const CONTEXT_BLOCK_HEADING = 'Ties, frames and story order for these occurrences:';

/** The occurrences block's heading: which lines of the work the window shows. */
export function occurrencesHeading(first: number, last: number, total: number): string {
    return `Occurrences ${first} to ${last} of ${total} in the work, in the order it tells them.`;
}

export interface PlannedWindow {
    readonly index: number;
    /** Line indices, `to` exclusive. */
    readonly from: number;
    readonly to: number;
    readonly occTags: readonly string[];
    readonly contextShown: number;
    readonly contextAvailable: number;
    readonly contextCut: number;
    readonly blocks: readonly AuthorDataBlock[];
    readonly worstMicroUsd: number;
    /** Its first attempt alone, priced with its worst case (one input bound): what a run's estimate sums. */
    readonly firstAttemptMicroUsd: number;
}

export interface WindowPlan {
    readonly windows: readonly PlannedWindow[];
    /** Windows over the per-call budget even with no context: never sent. */
    readonly overBudget: readonly { readonly from: string; readonly to: string; readonly worstMicroUsd: number }[];
    /** Maximal runs of lines in no accepted window, by their first and last tags. */
    readonly notSent: readonly { readonly from: string; readonly to: string; readonly reason: 'CALL_OVER_BUDGET' }[];
    readonly linesTotal: number;
}

export interface PlanOptions {
    readonly maxLines?: number;
    readonly minLines?: number;
    readonly contextMax?: number;
    readonly budgetMicroUsd?: number;
    /** A window's prices; the default prices it as the call would be priced (`patternAbstractCallPrice`). */
    readonly price?: (blocks: readonly AuthorDataBlock[]) => PatternAbstractCallPrice;
    /** A test's worst case alone, taken for both prices when `price` is not given. */
    readonly worst?: (blocks: readonly AuthorDataBlock[]) => number;
}

/** Every context line about lines [from, to), in context order (frames, ties at an occurrence, ties, story pairs). */
function contextAbout(lines: AbstractLines, from: number, to: number): ContextLine[] {
    const shown = lines.occurrences.slice(from, to);
    if (shown.length === 0) return [];
    const occ = new Set(shown.map((l) => l.key));
    const entities = new Set(shown.flatMap((l) => l.entityKeys));
    const first: readonly [number, number] = [shown[0].unitIndex, shown[0].offset];
    const last: readonly [number, number] = [shown[shown.length - 1].unitIndex, shown[shown.length - 1].offset];
    const le = (a: readonly [number, number], b: readonly [number, number]) => a[0] < b[0] || (a[0] === b[0] && a[1] <= b[1]);
    return lines.context.filter((c) => {
        switch (c.kind) {
            case 'FRAME':
                return c.span !== null && le(c.span[0], last) && le(first, c.span[1]);
            case 'TIE_AT':
                return occ.has(c.occKeys[0]);
            case 'TIE':
                return entities.has(c.entityKeys[0]) && entities.has(c.entityKeys[1]);
            case 'STORY':
                return occ.has(c.occKeys[0]) && occ.has(c.occKeys[1]);
        }
    });
}

/** The data blocks for lines [from, to) with at most `contextLimit` context lines, and how many were shown and available. */
export function windowBlocks(lines: AbstractLines, from: number, to: number, contextLimit: number): { blocks: AuthorDataBlock[]; shown: number; available: number } {
    const occurrences = lines.occurrences.slice(from, to);
    const about = contextAbout(lines, from, to);
    const kept = about.slice(0, Math.max(0, contextLimit));
    const blocks: AuthorDataBlock[] = [{ label: OCCURRENCES_BLOCK_LABEL, text: [occurrencesHeading(from + 1, to, lines.occurrences.length), ...occurrences.map((l) => l.text)].join('\n') }];
    if (kept.length > 0) blocks.push({ label: CONTEXT_BLOCK_LABEL, text: [CONTEXT_BLOCK_HEADING, ...kept.map((c) => c.text)].join('\n') });
    return { blocks, shown: kept.length, available: about.length };
}

/** The context sizes tried at the smallest window, after the full one: half, then half again, down to none. */
function sheddingSizes(contextMax: number): number[] {
    const sizes: number[] = [];
    for (let c = Math.floor(contextMax / 2); c >= 1; c = Math.floor(c / 2)) sizes.push(c);
    sizes.push(0);
    return sizes;
}

/** The windows of a work, each within the per-call budget, and what could not be sent. */
export function planAbstractWindows(lines: AbstractLines, opts: PlanOptions = {}): WindowPlan {
    const maxLines = opts.maxLines ?? ABSTRACT_LINES_PER_CALL;
    const minLines = opts.minLines ?? ABSTRACT_LINES_MIN;
    const contextMax = opts.contextMax ?? ABSTRACT_CONTEXT_LINES_PER_CALL;
    const budget = opts.budgetMicroUsd ?? PATTERN_ABSTRACT_CALL_COST_BUDGET_MICRO_USD;
    const given = opts.worst;
    const price =
        opts.price ??
        (given !== undefined
            ? (blocks: readonly AuthorDataBlock[]): PatternAbstractCallPrice => {
                  const w = given(blocks);
                  return { firstAttempt: w, worst: w };
              }
            : (blocks: readonly AuthorDataBlock[]) => patternAbstractCallPrice(blocks));
    const N = lines.occurrences.length;
    const windows: PlannedWindow[] = [];
    const overBudget: { from: string; to: string; worstMicroUsd: number }[] = [];
    const covered = new Uint8Array(N);
    const tag = (i: number) => lines.occurrences[i].tag;

    const accept = (s: number, n: number, built: ReturnType<typeof windowBlocks>, cost: PatternAbstractCallPrice) => {
        windows.push({
            index: windows.length,
            from: s,
            to: s + n,
            occTags: lines.occurrences.slice(s, s + n).map((l) => l.tag),
            contextShown: built.shown,
            contextAvailable: built.available,
            contextCut: built.available - built.shown,
            blocks: built.blocks,
            worstMicroUsd: cost.worst,
            firstAttemptMicroUsd: cost.firstAttempt,
        });
        covered.fill(1, s, s + n);
    };

    let s = 0;
    while (s < N) {
        let n = Math.min(maxLines, N - s);
        for (;;) {
            const full = windowBlocks(lines, s, s + n, contextMax);
            const fullCost = price(full.blocks);
            if (fullCost.worst <= budget) {
                accept(s, n, full, fullCost);
                break;
            }
            if (n > minLines) {
                n = Math.max(minLines, Math.ceil(n / 2));
                continue;
            }
            let placed = false;
            let bare = fullCost.worst;
            for (const c of sheddingSizes(contextMax)) {
                const shed = windowBlocks(lines, s, s + n, c);
                const cost = price(shed.blocks);
                if (c === 0) bare = cost.worst;
                if (cost.worst <= budget) {
                    accept(s, n, shed, cost);
                    placed = true;
                    break;
                }
            }
            if (!placed) overBudget.push({ from: tag(s), to: tag(s + n - 1), worstMicroUsd: bare });
            break;
        }
        if (s + n >= N) break;
        s += Math.max(1, Math.floor(n / 2));
    }

    const notSent: { from: string; to: string; reason: 'CALL_OVER_BUDGET' }[] = [];
    for (let i = 0; i < N; i++) {
        if (covered[i] === 1) continue;
        let j = i;
        while (j + 1 < N && covered[j + 1] === 0) j++;
        notSent.push({ from: tag(i), to: tag(j), reason: 'CALL_OVER_BUDGET' });
        i = j;
    }
    return { windows, overBudget, notSent, linesTotal: N };
}

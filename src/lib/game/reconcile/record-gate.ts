/**
 * THE GAME'S RECONCILE GATE (12.5): D11 applied to the game's reconcile, as the book's (`src/lib/enrichment/
 * record-gate.ts`) is applied to the book's.
 *
 *   production   the game's reconcile runs only on a REAL MODEL's record (`evals/evaluation-record.json`, made by the
 *                Evals workflow's `game` input and landed by a reviewed pull request), and only one that vouches for
 *                the model the balanced tier resolves to now (D76). Until one lands, a game's rounds are not handed to
 *                it at all (`GAME_RECONCILE_LIVE`, `reconcilerFor` in `usecases/enrichment-reconcile.ts`), and when
 *                they are, a round it may not run is REFUSED `RECONCILE_NOT_EVALUATED` with nothing sent. Once games
 *                are released a `[startup] WARN` says so.
 *   otherwise    a STRUCTURAL record (the reference reconciler's) counts too.
 *
 * The mode is the packs' reading of D11 (`deploymentPackRecordMode()`), so the gates never disagree about an
 * environment. Checked once per process and content, lazily.
 */
import { createHash } from 'node:crypto';
import type { PackRecordMode } from '@/lib/interview/pack-records-config';
import { processSharedMap } from '@/lib/process-shared-cache';
import { RECORD_FOR_ANOTHER_MODEL, recordForAnotherModel, vouchedModelsNow, vouchKey } from '@/lib/evals/record-generator';
import committedRecord from './evals/evaluation-record.json';
import { checkGameReconcileRecord, gameReconcilePromptHash } from './evals/evaluation';
import { GAME_RELEASED } from '@/lib/game/release';
import { GAME_RECONCILE_PROMPT } from './prompt';

export type GameReconcileGateVerdict =
    | { mounted: true; recordKind: 'structural' | 'model' }
    | { mounted: false; reason: 'STRUCTURAL_RECORD_REFUSED' | 'NO_PASSING_RECORD' | typeof RECORD_FOR_ANOTHER_MODEL; detail: string };

const verdicts = processSharedMap<Promise<GameReconcileGateVerdict>>('game-reconcile-gate-verdicts');

let committedKeyMemo: string | null = null;
function recordKeyOf(record: unknown): string {
    if (record === committedRecord && committedKeyMemo) return committedKeyMemo;
    const key = createHash('sha256').update(JSON.stringify(record) ?? 'undefined', 'utf8').digest('hex');
    if (record === committedRecord) committedKeyMemo = key;
    return key;
}

/** The verdict on a record under a mode. Pure but for the replay. */
export async function gameGateVerdict(record: unknown, mode: PackRecordMode): Promise<GameReconcileGateVerdict> {
    const check = await checkGameReconcileRecord(record);
    if (!check.ok) return { mounted: false, reason: 'NO_PASSING_RECORD', detail: `${check.reason}: ${check.detail}` };
    const kind = check.record.generator.kind;
    if (mode === 'model' && kind !== 'model') return { mounted: false, reason: 'STRUCTURAL_RECORD_REFUSED', detail: 'production accepts only a real model’s evaluation record (D11)' };
    const another = recordForAnotherModel(check.record.generator, vouchedModelsNow([GAME_RECONCILE_PROMPT.tier]));
    if (another !== null) return { mounted: false, reason: RECORD_FOR_ANOTHER_MODEL, detail: another };
    return { mounted: true, recordKind: kind };
}

/** The verdict on the committed record under `mode`, cached per content. */
export function gameReconcileGate(mode: PackRecordMode, record: unknown = committedRecord): Promise<GameReconcileGateVerdict> {
    if (record !== committedRecord) return gameGateVerdict(record, mode);
    const key = `${mode}\u0000${gameReconcilePromptHash()}\u0000${recordKeyOf(record)}\u0000${vouchKey(vouchedModelsNow([GAME_RECONCILE_PROMPT.tier]))}`;
    let v = verdicts.get(key);
    if (!v) {
        v = gameGateVerdict(record, mode);
        verdicts.set(key, v);
    }
    return v;
}

/**
 * The start-up line about a game's reconcile that will not run, or null. Codes, never text. While games are dark
 * (`GAME_RELEASED` false) it says nothing, as a game's packs warn of nothing (`judgedPackNames`, 12.5a): no server but
 * a test server makes a game, so the owed record holds no start-up and no launch back. The gate itself still refuses.
 */
export async function gameReconcileGateReport(mode: PackRecordMode, gameReleased: boolean = GAME_RELEASED): Promise<string | null> {
    if (!gameReleased) return null;
    const v = await gameReconcileGate(mode);
    if (v.mounted) return null;
    return `the game's reconcile has no evaluation record this deployment accepts (${v.reason}): a game's rounds about its own kinds are kept, and their reconcile runs are refused RECONCILE_NOT_EVALUATED.`;
}

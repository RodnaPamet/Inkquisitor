/**
 * The words of a run (13.2) are the database's: every list of `run-vocabulary.ts` and of the contract is the CHECK that
 * holds it, word for word, so neither can gain a state the other refuses.
 */
import fs from 'node:fs';
import path from 'node:path';
import { TOOLS } from '@/lib/tools/contract';
import { EFFECT_IDS } from '@/lib/tools/effects';
import { FOUND_BY, LOOK_NOTES, LOOK_STATUSES, FIND_PROBLEMS } from '@/lib/tools/found-vocabulary';
import type { CheckpointState } from '@/lib/tools/checkpoint/store';
import { CALL_STATUSES, CHECKPOINT_KINDS, checkpointAtMost, CONNECTION_STATES, DOCUMENT_KINDS, ENGINE_REFUSALS, HELD_RUN_STATUSES, isDone, isHeldRun, isLiveRun, isUnsettled, LINK_STATES, isMovingRollback, LIVE_RUN_STATUSES, OPEN_ROLLBACK_STATES, ROLLBACK_STATES, VCS_KINDS, mayHoldForRun, RUN_HEARTBEAT_MS, RUN_STATUSES, RUN_STOP_REASONS, STALE_RUN_MS, VERDICTS } from '@/lib/tools/run-vocabulary';
import { REPO_ROOT } from '../../helpers/repo-files';

const sql = ['20261229210000_tool_projects', '20261229210100_agent_runs', '20261230100000_project_checkpoints', '20261230110000_tools_found'].map((m) => fs.readFileSync(path.join(REPO_ROOT, 'prisma/migrations', m, 'migration.sql'), 'utf8')).join('\n');
/** The quoted words of the last statement that makes it. */
const wordsOf = (name: string): string[] => {
    const at = sql.lastIndexOf(`"${name}"`);
    if (at < 0) throw new Error(`no ${name}`);
    return [...sql.slice(at, sql.indexOf(';', at)).matchAll(/'([A-Z_]+)'/g)].map((m) => m[1]);
};

it.each([
    ['ToolConnection_tool_known', TOOLS],
    ['GameProjectLink_tool_known', TOOLS],
    ['ToolConnection_state_known', CONNECTION_STATES],
    ['ToolConnection_found_by_known', FOUND_BY],
    ['ToolLook_status_known', LOOK_STATUSES],
    ['GameProjectLink_state_known', LINK_STATES],
    ['GameDocument_kind_known', DOCUMENT_KINDS],
    ['AgentRun_status_known', RUN_STATUSES],
    ['AgentRun_one_live_a_project', LIVE_RUN_STATUSES],
    ['AgentToolCall_status_known', CALL_STATUSES],
    ['AgentToolCall_effects_known', EFFECT_IDS],
    ['ToolApproval_effects_known', EFFECT_IDS],
    ['AgentToolCall_verdict_known', VERDICTS],
    ['ProjectCheckpoint_kind_known', CHECKPOINT_KINDS],
    ['ProjectCheckpoint_vcs_known', VCS_KINDS],
    ['ProjectCheckpoint_state_known', Object.keys({ WRITING: 1, READY: 1, INCOMPLETE: 1, ROLLED_BACK: 1, PRUNED: 1 } satisfies Record<CheckpointState, 1>)],
    ['ProjectCheckpoint_rollback_known', ROLLBACK_STATES],
    ['ProjectCheckpoint_one_rollback_a_project', OPEN_ROLLBACK_STATES],
    ['EngineReceipt_verdict_known', VERDICTS],
] as Array<[string, readonly string[]]>)('%s', (name, list) => {
    expect(wordsOf(name).sort()).toEqual([...list].sort());
});

it('every reason a run stops for, every refusal, and every note of a look, has the shape the database takes', () => {
    for (const code of [...RUN_STOP_REASONS, ...ENGINE_REFUSALS, ...FIND_PROBLEMS, ...LOOK_NOTES]) expect(code).toMatch(/^[A-Z][A-Z0-9_]{1,63}$/);
});

it('done is executed and matched, and nothing else', () => {
    const done = CALL_STATUSES.flatMap((status) => [...VERDICTS, null].map((verdict) => ({ status, verdict }))).filter(isDone);
    expect(done).toEqual([{ status: 'EXECUTED', verdict: 'MATCHED' }]);
});

it('unsettled is intended, or unknown and not yet closed', () => {
    const at = new Date();
    const open = CALL_STATUSES.flatMap((status) => [at, null].map((settledAt) => ({ status, settledAt }))).filter(isUnsettled);
    expect(open).toEqual([{ status: 'INTENDED', settledAt: at }, { status: 'INTENDED', settledAt: null }, { status: 'UNKNOWN', settledAt: null }]);
});

it('a yes for the rest of a run is for a build alone', () => {
    expect(EFFECT_IDS.filter((e) => mayHoldForRun([e]))).toEqual(['BUILD']);
    expect([mayHoldForRun(['BUILD', 'READ']), mayHoldForRun([])]).toEqual([false, false]);
});

it('a held run is a live one, one that waits for the author is not held, and a worker beats well inside the limit', () => {
    expect(HELD_RUN_STATUSES.every(isLiveRun)).toBe(true);
    expect([isHeldRun('WAITING_APPROVAL'), isHeldRun('QUEUED'), isLiveRun('DONE')]).toEqual([false, false, false]);
    expect(RUN_HEARTBEAT_MS * 3).toBeLessThanOrEqual(STALE_RUN_MS);
});

it('a yes to a size has room for a project that grew a little: a tenth, and never less than 64 MiB', () => {
    expect([checkpointAtMost(0), checkpointAtMost(1_000), checkpointAtMost(10_000_000_000)]).toEqual([67_108_864, 67_109_864, 11_000_000_000]);
});

it('the page follows a rollback while the host has it, and not while it waits for the author or was cut off', () => {
    expect([...ROLLBACK_STATES.filter(isMovingRollback), isMovingRollback(null), isMovingRollback(undefined)]).toEqual(['ASKED', 'APPROVED', 'RUNNING', false, false]);
});

/**
 * A tool host for `tests/integration/tool-host.test.ts` to kill (Phase 13.2): the host's own code, in a process of its
 * own, on a run the author has approved. It takes the place on the computer, starts a program the way an adapter does, and
 * its tool then makes the change and never answers. It says CHANGED once the change is on the disk.
 *
 *   tsx tests/fixtures/tool-host/host-that-is-killed.ts <app data> <workspace id> <run id>
 */
import { mkdirSync } from 'node:fs';
import path from 'node:path';
import { executeGameRun } from '../../../src/app-layer/tool-host/run';
import { takeMachineLock } from '../../../src/lib/tools/host/machine-lock';
import { launchTool, type LaunchProfile } from '../../../src/lib/tools/launch';
import { countingCheckpoints } from '../../helpers/tool-runs';
import { hostDeps } from '../../helpers/tool-host';

/** Stands in for an editor: a program that does not end by itself. */
const EDITOR: LaunchProfile = { id: 'test.editor', args: ['600'], memoryMaxBytes: 1_024 ** 3, timeMaxMs: 600_000 };

async function main(): Promise<void> {
    const [appData, workspaceId, runId] = process.argv.slice(2);
    const lock = await takeMachineLock(appData);
    const { signal } = new AbortController();
    const [projectRoot, jobFolder] = ['nobody’s project', 'job'].map((n) => path.join(appData, n));
    for (const at of [projectRoot, jobFolder]) mkdirSync(at);
    const editor = await launchTool(EDITOR, { executable: '/bin/sleep', projectRoot, jobFolder }, { lock, signal });
    await executeGameRun(
        { workspaceId, runId },
        hostDeps(appData, {
            lock,
            checkpoints: countingCheckpoints(),
            apply: async (real) => {
                await real();
                process.stdout.write(`CHANGED ${editor.mark.pid}\n`);
                return new Promise(() => undefined);
            },
        }),
    );
}

main().catch((err: unknown) => {
    process.stderr.write(`${err instanceof Error ? err.stack : String(err)}\n`);
    process.exit(1);
});

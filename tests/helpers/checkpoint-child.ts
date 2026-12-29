/** A rollback in a process of its own, which ends itself with SIGKILL at the n-th step (Phase 13.3). Run by tsx: storeFolder projectRoot checkpointId n. */
import { rollBack } from '../../src/lib/tools/checkpoint/rollback';

const [storeFolder, projectRoot, id, at] = process.argv.slice(2);
let seen = 0;
void rollBack(
    {
        storeFolder,
        projectRoot,
        projectKey: 'link-one',
        tool: 'BLENDER',
        disk: {
            freeBytes: async () => 1_024 ** 4,
            step: async () => {
                if (++seen === Number(at)) {
                    process.kill(process.pid, 'SIGKILL');
                    await new Promise(() => undefined);
                }
            },
        },
    },
    id,
    { confirmedBytes: 1_024 ** 4 },
).then((r) => process.stdout.write(`ended ${String(r.ok)} after ${seen}`));

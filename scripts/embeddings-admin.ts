/**
 * The embedding switch's operator commands (7.4; D41, issue #89; docs/deployment.md, "Switching the embedding model").
 * Bundled to dist/embeddings-admin.mjs and run in the app image against the environment's database:
 *
 *   node dist/embeddings-admin.mjs status                       how far the backfill has verified the current revision
 *   node dist/embeddings-admin.mjs retire <old revision> --confirm   delete the old revision's vectors (audited)
 *   node dist/embeddings-admin.mjs retire-others --confirm      retire every revision but the current one (the
 *                                                               VM apply workflow's `retire-embeddings`: no input)
 *   node dist/embeddings-admin.mjs restart                      start every workspace's backfill over
 *
 * The current revision is the deployment's provider's (EMBEDDING_* in the compose file). `retire` is REFUSED until
 * every live workspace's backfill has verified it; each workspace's deletion writes EMBEDDING_REVISION_RETIRED to its
 * own audit trail. Prints counts, revisions and codes; never a workspace id, never text.
 */
import { getEmbeddingProvider } from '../src/lib/ai/embeddings';
import { embeddingCoverage, EmbeddingRetirementRefused, restartEmbeddingBackfill, retireEmbeddingRevision } from '../src/app-layer/usecases/embedding-backfill';

function out(line: string): void {
    process.stdout.write(`${line}\n`);
}

async function main(argv: string[]): Promise<number> {
    const choice = getEmbeddingProvider();
    if (!choice.ok) {
        out(`embeddings-admin: no embedding provider (${choice.reason})`);
        return 2;
    }
    const current = choice.provider.revision;
    const [command, arg, flag] = argv;
    if (command === 'status') {
        const c = await embeddingCoverage(current);
        out(`current revision: ${current}`);
        out(`workspaces verified: ${c.done} of ${c.workspaces}${c.workspaces === 0 ? ' (none: not assessed)' : ''}`);
        for (const [rev, n] of Object.entries(c.vectorsByRevision)) out(`vectors under ${rev}: ${n}${rev === current ? ' (current)' : ''}`);
        if (c.uncounted > 0) out(`workspaces not counted (their key would not unwrap; see the logs): ${c.uncounted}`);
        out(c.workspaces > 0 && c.pending.length === 0 ? 'READY TO RETIRE the other revisions' : 'NOT READY: the backfill has not verified every workspace');
        return 0;
    }
    if (command === 'retire') {
        if (!arg || flag !== '--confirm') {
            out('usage: retire <old revision> --confirm');
            return 2;
        }
        try {
            const r = await retireEmbeddingRevision(arg, current);
            reportRetirement(arg, r);
            return r.skipped > 0 || r.remaining > 0 ? 1 : 0;
        } catch (err) {
            if (err instanceof EmbeddingRetirementRefused) {
                out(`REFUSED: ${err.reason}${err.pending ? ` (${err.pending} workspaces not verified)` : ''}`);
                return 1;
            }
            throw err;
        }
    }
    if (command === 'retire-others') {
        if (arg !== '--confirm') {
            out('usage: retire-others --confirm');
            return 2;
        }
        const others = Object.keys((await embeddingCoverage(current)).vectorsByRevision).filter((r) => r !== current);
        if (others.length === 0) {
            out('nothing to retire: every vector is under the current revision');
            return 0;
        }
        let failed = false;
        for (const rev of others) {
            try {
                const r = await retireEmbeddingRevision(rev, current);
                reportRetirement(rev, r);
                if (r.skipped > 0 || r.remaining > 0) failed = true;
            } catch (err) {
                if (!(err instanceof EmbeddingRetirementRefused)) throw err;
                out(`REFUSED: ${err.reason}${err.pending ? ` (${err.pending} workspaces not verified)` : ''}`);
                return 1;
            }
        }
        return failed ? 1 : 0;
    }
    if (command === 'restart') {
        let after: string | undefined;
        let total = 0;
        // Every live workspace, a bounded page at a time: the restart never stops silently at its bound.
        for (;;) {
            const r = await restartEmbeddingBackfill({ after });
            total += r.restarted;
            if (!r.truncated || r.nextAfter === null) break;
            out(`restarted ${total} so far; going on past the bound`);
            after = r.nextAfter;
        }
        out(`restarted the backfill in ${total} workspaces`);
        return 0;
    }
    out('usage: status | retire <old revision> --confirm | retire-others --confirm | restart');
    return 2;
}

function reportRetirement(rev: string, r: { workspaces: number; deleted: number; remaining: number; restarted: number; skipped: number }): void {
    out(`retired ${rev}: ${r.deleted} vectors deleted in ${r.workspaces - r.skipped} of ${r.workspaces} workspaces`);
    if (r.remaining > 0) {
        out(`NOT FINISHED: ${r.remaining} vectors under ${rev} have no vector under the current revision beside them and were KEPT;`);
        out(`the backfill was started over in ${r.restarted} workspaces to rebuild them; run retire again once status says READY`);
    }
    if (r.skipped > 0) out(`NOT FINISHED: ${r.skipped} workspaces were skipped (see the logs); run retire again`);
}

main(process.argv.slice(2)).then(
    (code) => process.exit(code),
    (err: unknown) => {
        out(`embeddings-admin: failed (${err instanceof Error ? err.name : 'Error'})`);
        process.exit(2);
    },
);

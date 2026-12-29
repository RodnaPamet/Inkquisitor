/**
 * THE WORKER'S WARM-UP (Phase 5.H-b, issue #77 item 1): at boot the worker checks every question pack's evaluation
 * record and every model feature's D11 gate ONCE, as the web tier does at its start (`src/instrumentation-node.ts`).
 * The pack-mount verdicts are kept in a process-wide map (`pack-mount.ts`), so a background job that is the first to
 * need them after a restart reads them from memory, rather than replaying every record (about two seconds) inside its
 * own database transaction.
 *
 * Fail-soft: a record that does not mount is a WARN line (counts and reasons, never a pack's text), as on the web
 * tier; a throw while warming is logged and the worker comes up anyway (a job then checks the records itself).
 */
export interface WarmupDeps {
    /** The question packs (`getPacks`). */
    loadPacks: () => unknown;
    /** Every pack's verdict under the deployment's record mode (`packMounts`), filling the process's cache. */
    mounts: (packs: unknown) => Promise<ReadonlyMap<string, { ok: true } | { ok: false; reason: string }>>;
    /** Every D11 gate's report line (`recordGateReports`). */
    gates: () => Promise<string[]>;
}

export interface WarmupResult {
    packs: number;
    refused: number;
    /** WARN lines: refused packs by reason, and each gate's report. */
    warnings: string[];
}

export async function warmEvaluationRecords(deps: WarmupDeps): Promise<WarmupResult> {
    const mounts = await deps.mounts(deps.loadPacks());
    const refused = [...mounts.values()].filter((v) => !v.ok);
    const warnings: string[] = [];
    if (refused.length > 0) {
        const byReason = new Map<string, number>();
        for (const v of refused) if (!v.ok) byReason.set(v.reason, (byReason.get(v.reason) ?? 0) + 1);
        warnings.push(`${refused.length} of ${mounts.size} interview packs cannot mount (${[...byReason].map(([r, n]) => `${r} ×${n}`).join(', ')})`);
    }
    warnings.push(...(await deps.gates()));
    return { packs: mounts.size, refused: refused.length, warnings };
}

/** The deployment's own deps (imported when called, so the warm-up costs nothing until the worker boots). */
export async function defaultWarmupDeps(): Promise<WarmupDeps> {
    const [packs, mount, gates] = await Promise.all([import('@/lib/interview/packs'), import('@/lib/interview/pack-mount'), import('@/lib/evals/record-gate-reports')]);
    const mode = mount.packRecordModeOfEnvironment(process.env);
    return {
        loadPacks: () => packs.getPacks(),
        mounts: (registry) => mount.packMounts(registry as ReturnType<typeof packs.getPacks>, mode),
        gates: () => gates.recordGateReports(mode),
    };
}

/**
 * TYPING NEVER WAITS ON ANALYSIS (Phase 5.H-b, roadmap 5.H item 2): no analysis runs on a save's request. The routes
 * a typing author's editor calls — the autosave, the checkpoint, the details and note saves — reach no analysis code
 * in their import graph: not the prose-check engine (retext, write-good, alex's plugins), not the baseline, not the
 * draft reading, not fact extraction, not an embedding provider, not a model module. Their background work is a queue
 * entry, debounced and coalesced (`prose-check-schedule.ts`), and the worker charges each check to the workspace's
 * shared minute (`prose-check-rate-limit.ts`). The counted half — the statements a save sends do not grow with the
 * scene — is `tests/integration/typing-never-waits.test.ts`.
 */
import path from 'node:path';
import { REPO_ROOT, repoRelative } from '../helpers/repo-files';
import { reachFrom } from '../helpers/client-import-graph';

const SAVE_ROUTES = [
    'src/app/api/w/[workspaceSlug]/books/[bookId]/manuscript/scenes/[sceneId]/text/route.ts',
    'src/app/api/w/[workspaceSlug]/books/[bookId]/manuscript/scenes/[sceneId]/checkpoint/route.ts',
    'src/app/api/w/[workspaceSlug]/books/[bookId]/manuscript/scenes/[sceneId]/route.ts',
    'src/app/api/w/[workspaceSlug]/books/[bookId]/manuscript/scenes/[sceneId]/note/route.ts',
];

/** Analysis: what the worker runs after a save, never the save itself. */
const ANALYSIS = [
    /^src\/lib\/prose-checks\/(engine|baseline|rules\/)/,
    /^src\/app-layer\/usecases\/(prose-check-run|draft-read|draft-read-dispatch|bible-facts|fact-layer|continuity-check)\.ts$/,
    /^src\/lib\/(draft-facts|facts)\/model-seam\.ts$/,
    /^src\/lib\/ai\/embeddings\//,
    /^src\/lib\/ai\/(client|call-structured)\.ts$/,
];

it('the save routes reach no analysis module', () => {
    const roots = SAVE_ROUTES.map((r) => path.join(REPO_ROOT, r));
    const reach = reachFrom(roots);
    for (const r of SAVE_ROUTES) expect(reach.reached.has(path.join(REPO_ROOT, r))).toBe(true);
    const offending = [...reach.reached.keys()].map(repoRelative).filter((f) => ANALYSIS.some((re) => re.test(f)));
    expect(offending.map((f) => reach.via(path.join(REPO_ROOT, f)))).toEqual([]);
});

it('and its packages: no rule package is in a save route’s graph', () => {
    const reach = reachFrom(SAVE_ROUTES.map((r) => path.join(REPO_ROOT, r)));
    const packages = new Set(reach.unresolved.map((u) => u.spec));
    for (const p of ['retext', 'retext-english', 'retext-equality', 'retext-profanities', 'retext-repeated-words', 'write-good', '@anthropic-ai/sdk']) expect(packages.has(p)).toBe(false);
});

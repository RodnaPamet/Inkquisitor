/**
 * FIVE HUNDRED BROKEN MODELS ON BOTH READERS (Phase 14.H, item 8). Good models changed by a seeded generator
 * (`tests/helpers/broken-glbs.ts`), never kept as files, tried on our pre-read (`prefilterGlb`, which runs in the tool
 * host and must never throw) and on the runner's own: each file is a job of one `asset.import`, and the runner is RUN on it
 * as Blender runs it, `runner.py -- --job <folder>`, by a plain Python with no Blender (nothing of the runner is imported
 * here: the GPL line). It reads the job and pre-reads the model before anything needs Blender, so a file it refuses is a
 * job REFUSED with a code of its list, and a file it lets in goes on to the import, where the missing Blender stops it.
 * Each process has a memory and a processor limit (`prlimit`): past them it dies without a result, which is a fault.
 * A file our reader lets in, the runner's must too or refuse it by a code: never a fault. Of our reader, the bytes it
 * asked of the file are counted.
 */
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { PREFILTER_BOUNDS as BOUNDS } from '@/lib/game/asset/check-limits';
import { prefilterGlb, type Prefiltered } from '@/lib/game/asset/prefilter';
import { PREFILTER_REASONS } from '@/lib/game/asset/check-ids';
import { JOB_LIMITS, readJob, RUNNER_CODES } from '@/lib/tools/adapters/blender/job';
import { BROKEN_SEEDS, brokenGlb, GOOD_MODELS } from '../../../helpers/broken-glbs';
import { counted } from '../../../helpers/glb';

const RUNNER = path.join(process.cwd(), 'bridges', 'blender', 'runner', 'runner.py');
/** Each runner process may use no more than this, with Python itself in it (`prlimit --as`), and this much processor time. */
const RUNNER_MEMORY_BYTES = 1024 * 1024 * 1024;
const RUNNER_SECONDS = 20;

/** The job our adapter would write for one model: one import, its one input hashed (`run-job.ts`). */
function jobFor(folder: string, bytes: Buffer): void {
    mkdirSync(path.join(folder, 'in'), { recursive: true });
    writeFileSync(path.join(folder, 'in', 'model.glb'), bytes);
    const job = {
        schema: 'blender-job/4',
        jobId: path.basename(folder),
        budget: { seconds: 60, inputBytes: JOB_LIMITS.inputBytes, triangles: BOUNDS.triangles },
        inputs: [{ file: 'in/model.glb', sha256: createHash('sha256').update(bytes).digest('hex'), bytes: bytes.length }],
        commands: [{ id: 'import', name: 'asset.import', version: 2, params: { file: 'in/model.glb' } }],
    };
    const text = Buffer.from(`${JSON.stringify(job, null, 1)}\n`);
    expect(readJob(text).ok).toBe(true);
    writeFileSync(path.join(folder, 'job.json'), text);
}

/** What came of a job: refused by a code of the list, let in (stopped only by the Blender that is not there), or a fault. */
function outcomeOf(folder: string): { outcome: 'read' | 'refused' | 'fault'; code?: string; kind?: string } {
    const at = path.join(folder, 'result.json');
    if (!existsSync(at)) return { outcome: 'fault', kind: 'NO_RESULT' };
    const { status, error } = JSON.parse(readFileSync(at, 'utf8')) as { status: string; error: { code: string; detail?: string } | null };
    if (status === 'FAILED' && error?.code === 'INTERNAL' && error.detail === 'ModuleNotFoundError') return { outcome: 'read' };
    if (status === 'REFUSED' && error && error.code !== 'INTERNAL') return (RUNNER_CODES as readonly string[]).includes(error.code) ? { outcome: 'refused', code: error.code } : { outcome: 'refused', code: 'NOT_A_CODE' };
    return { outcome: 'fault', kind: `${status} ${error?.code ?? ''} ${error?.detail ?? ''}` };
}

/** Seeds whose file once found a fault, kept so that the fault stays found. */
export const FOUND_BY: readonly number[] = [];

describe('five hundred broken models', () => {
    let folder: string;
    const ours = new Map<number, Prefiltered>();
    const theirs = new Map<number, { outcome: string; code?: string; kind?: string }>();

    beforeAll(() => {
        folder = mkdtempSync(path.join(os.tmpdir(), 'broken-glbs-'));
        for (const seed of [...BROKEN_SEEDS, ...FOUND_BY]) {
            const bytes = brokenGlb(seed);
            jobFor(path.join(folder, `job-${seed}`), bytes);
            const file = counted(bytes);
            ours.set(seed, prefilterGlb(file, BOUNDS));
            // never more than the file holds, whatever it says of itself
            expect(file.bytesRead()).toBeLessThanOrEqual(bytes.length);
        }
        // one shell for all of them, a process a job, each with its own limits; what a job prints is not read
        const loop = 'for job in "$1"/job-*; do prlimit --as="$2" --cpu="$3" python3 -I "$4" -- --job "$job" >/dev/null 2>&1 || true; done';
        execFileSync('sh', ['-c', loop, 'sh', folder, String(RUNNER_MEMORY_BYTES), String(RUNNER_SECONDS), RUNNER], { stdio: 'ignore' });
        for (const seed of ours.keys()) theirs.set(seed, outcomeOf(path.join(folder, `job-${seed}`)));
    }, 300_000);
    afterAll(() => rmSync(folder, { recursive: true, force: true }));

    it('are made the same from the same seed, and the good models they begin as are read by both', () => {
        expect(brokenGlb(BROKEN_SEEDS[7]!).equals(brokenGlb(BROKEN_SEEDS[7]!))).toBe(true);
        for (const good of GOOD_MODELS) expect(prefilterGlb(counted(good()), BOUNDS).ok).toBe(true);
    });

    it('our reader refuses each by one of its codes or reads it, and never throws', () => {
        const codes = new Set<string>(PREFILTER_REASONS);
        for (const [seed, r] of ours) if (!r.ok) expect([seed, codes.has(r.reason)]).toEqual([seed, true]);
        // the set breaks most of them, and leaves some readable: it is no set of one kind
        const refused = [...ours.values()].filter((r) => !r.ok).length;
        expect(refused).toBeGreaterThan(250);
        expect(refused).toBeLessThan(ours.size);
    });

    it('the runner refuses each by a code of its list or lets it in: no fault, nothing hung, within its memory', () => {
        expect(theirs.size).toBe(ours.size);
        const bad = [...theirs].filter(([, r]) => r.outcome === 'fault').map(([seed, r]) => `${seed}: ${r.kind ?? ''}`);
        expect(bad).toEqual([]);
        expect([...theirs.values()].filter((r) => r.code === 'NOT_A_CODE')).toEqual([]);
        // and it is no set of one kind on that side either
        expect([...theirs.values()].filter((r) => r.outcome === 'refused').length).toBeGreaterThan(250);
    });

    it('a file our reader lets in, the runner reads or refuses by a code too', () => {
        for (const [seed, r] of ours) if (r.ok) expect([seed, theirs.get(seed)?.outcome]).toEqual([seed, expect.stringMatching(/^(read|refused)$/)]);
    });
});

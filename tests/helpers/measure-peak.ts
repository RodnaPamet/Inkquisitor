/**
 * A model measured as the tool host measures it (`measureInWorker`, the checks' own worker, its own bounds), in a process
 * of its own, so that the peak memory it reports is the measurement's and nothing else's (14.H, item 10):
 * `node --import tsx tests/helpers/measure-peak.ts <file>`. One line of JSON: what was measured, cut to its counts, and the
 * process's peak resident memory in MiB.
 */
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { measureInWorker } from '@/lib/game/asset/checks/run';

const file = process.argv[2]!;
const sha256 = createHash('sha256').update(readFileSync(file)).digest('hex');
void measureInWorker(path.join(__dirname, '../../scripts/asset-check-worker.ts'), { path: file, sha256 }).then((m) => {
    const said = m.ok ? { ok: true, triangles: m.facts.triangles } : { ok: false, reason: m.reason };
    process.stdout.write(`${JSON.stringify({ ...said, peakMiB: Math.ceil(process.resourceUsage().maxRSS / 1024) })}\n`);
});

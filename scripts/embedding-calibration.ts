/**
 * The embedding model's offline calibration and latency gate (7.4; D41, issue #89; docs/deployment.md, "Switching the
 * embedding model"). Bundled to dist/embedding-calibration.mjs and run in the app image on the deployment's network,
 * where TEI is reachable (it is never published on the host):
 *
 *   node dist/embedding-calibration.mjs [--samples 50] [--json]
 *
 * Embeds the set in src/lib/ai/embeddings/calibration/set.json (original text, no author's) with the deployment's
 * provider and prints: per target class, whether the model separates paraphrases from near misses and the interval of
 * thresholds that does; recall@k on the retrieval cases and the smallest k reaching the target; the p50 / p95 of a
 * single query embedding. WRITES NOTHING: a reviewer turns the report into a CALIBRATED_COSINE_THRESHOLDS row with the
 * report as evidence. Exit 0 when the latency gate passes, 1 when it fails, 2 when nothing could be measured.
 */
import { getEmbeddingProvider } from '../src/lib/ai/embeddings';
import { calibrationSet, cosine, latencyVerdict, thresholdVerdict, topKReport, type ThresholdVerdict } from '../src/lib/ai/embeddings/calibration';

function out(line: string): void {
    process.stdout.write(`${line}\n`);
}

const f = (n: number) => n.toFixed(4);

function describe(name: string, v: ThresholdVerdict): string {
    if (v.status === 'NOT_ASSESSED') return `${name}: NOT ASSESSED (${v.matches} paraphrases, ${v.distincts} near misses)`;
    if (v.status === 'SEPARATES') return `${name}: SEPARATES — every threshold in (${f(v.interval[0])}, ${f(v.interval[1])}] holds; midpoint ${f(v.midpoint)} (${v.matches} paraphrases, ${v.distincts} near misses)`;
    return `${name}: OVERLAPS — lowest paraphrase ${f(v.lowestMatch)} ≤ highest near miss ${f(v.highestDistinct)}; at the midpoint ${v.missedAtMidpoint} paraphrases missed and ${v.mergedAtMidpoint} near misses merged. No threshold proposed: the owner chooses the trade.`;
}

async function main(argv: string[]): Promise<number> {
    const samplesAt = argv.indexOf('--samples');
    const samples = samplesAt >= 0 ? Math.max(1, Math.min(1_000, Number(argv[samplesAt + 1]) || 50)) : 50;
    const choice = getEmbeddingProvider();
    if (!choice.ok) {
        out(`embedding-calibration: NOT CHECKED — no embedding provider (${choice.reason})`);
        return 2;
    }
    const provider = choice.provider;
    const set = calibrationSet();

    // Thresholds: the question pairs are embedded as dedupe embeds questions (query).
    const pairTexts = set.pairs.flatMap((p) => [p.a, p.b]);
    const pairVectors = await provider.embed(pairTexts, { inputType: 'query' });
    if (!pairVectors.ok) {
        out(`embedding-calibration: NOT CHECKED — the provider refused the set (${pairVectors.reason})`);
        return 2;
    }
    const scored = set.pairs.map((p, i) => ({ ...p, score: cosine(pairVectors.vectors[2 * i], pairVectors.vectors[2 * i + 1]) }));
    const same = thresholdVerdict(scored.filter((p) => p.sameTarget));
    const other = thresholdVerdict(scored.filter((p) => !p.sameTarget));

    // Top-k: each query against its own case's passages, as the retriever ranks facts (query against passage).
    const ranked: Array<{ ranked: string[]; relevant: string[] }> = [];
    for (const c of set.retrieval) {
        const passages = [...c.relevant, ...c.distractors];
        const q = await provider.embed([c.query], { inputType: 'query' });
        const p = await provider.embed(passages, { inputType: 'passage' });
        if (!q.ok || !p.ok) {
            out('embedding-calibration: NOT CHECKED — the provider refused a retrieval case');
            return 2;
        }
        const order = passages.map((text, i) => ({ text, score: cosine(q.vectors[0], p.vectors[i]) })).sort((x, y) => y.score - x.score);
        ranked.push({ ranked: order.map((o) => o.text), relevant: c.relevant });
    }
    const topK = topKReport(ranked);

    // Latency: one query at a time, as a round embeds its context query.
    const times: number[] = [];
    for (let i = 0; i < samples; i++) {
        const text = set.pairs[i % set.pairs.length].a;
        const started = performance.now();
        const r = await provider.embed([text], { inputType: 'query' });
        if (!r.ok) {
            out(`embedding-calibration: NOT CHECKED — the provider failed during the latency run (${r.reason})`);
            return 2;
        }
        times.push(performance.now() - started);
    }
    const latency = latencyVerdict(times);

    if (argv.includes('--json')) {
        out(JSON.stringify({ revision: provider.revision, setVersion: set.version, thresholds: { sameTarget: same, otherTarget: other }, topK, latency }, null, 2));
    } else {
        out(`revision: ${provider.revision} (set version ${set.version})`);
        out(describe('same-field threshold', same));
        out(describe('other-field threshold', other));
        out(`recall@k: ${Object.entries(topK.recallAt).map(([k, r]) => `@${k} ${r.toFixed(2)}`).join('  ')} (${topK.cases} cases)`);
        out(topK.smallestK === null ? 'top-k: no candidate k reaches the target' : `top-k: the smallest k reaching the target is ${topK.smallestK}`);
        out(latency.status === 'NOT_CHECKED' ? 'latency: NOT CHECKED' : `latency: ${latency.status} — p50 ${latency.p50.toFixed(1)} ms, p95 ${latency.p95.toFixed(1)} ms, budget ${latency.budget} ms (${latency.samples} samples)`);
    }
    if (latency.status === 'NOT_CHECKED') return 2;
    return latency.status === 'PASS' ? 0 : 1;
}

main(process.argv.slice(2)).then(
    (code) => process.exit(code),
    (err: unknown) => {
        out(`embedding-calibration: failed (${err instanceof Error ? err.name : 'Error'})`);
        process.exit(2);
    },
);

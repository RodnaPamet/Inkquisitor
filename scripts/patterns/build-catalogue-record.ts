/**
 * `npm run patterns:catalogue-record` — the built-in catalogue's `catalogue-record.json`, built from the committed files
 * (Phase 8.2; D54, D62, D64; docs/patterns/ROADMAP.md, 8.2 "PATTERNS" and "THE MOUNT GATE").
 *
 *   npm run patterns:catalogue-record [-- --root <catalogue directory>] [--check]
 *
 * It reads `patterns.json`, `texts.json` and each work's reading (`works/<work>/candidate.json`), its review
 * (`review.json`) and the evaluation record the reading ran under (`dissection-record.json`), and writes what the mount
 * gate recomputes: what each review mounts, each work's coverage, each pattern's T = 0 witnesses by stable keys, the
 * shared patterns, every file's SHA-256 and `TENSOR_LOGIC_VERSION` (`buildCatalogueRecord`). No network and no model;
 * the same files give the same bytes. `--check` writes nothing and exits 1 when the committed record is not the one the
 * files give. Every refusal is printed by name, and nothing is written; it prints codes and counts, never a word of the
 * texts.
 */
import * as fs from 'node:fs';
import * as path from 'node:path';
import { buildCatalogueRecord } from '../../src/lib/patterns/catalogue/build-record';
import { catalogueRoot } from '../../src/lib/patterns/catalogue/candidate-file';
import { CATALOGUE_RECORD_FILE } from '../../src/lib/patterns/catalogue/record';

function main(argv: readonly string[]): number {
    const at = argv.indexOf('--root');
    const root = at >= 0 && argv[at + 1] !== undefined ? path.resolve(argv[at + 1]) : catalogueRoot();
    const check = argv.includes('--check');
    const built = buildCatalogueRecord(root);
    if (!built.ok) {
        process.stderr.write(`the catalogue record cannot be built (${built.problems.length} problems):\n`);
        for (const p of built.problems) process.stderr.write(`  ${p}\n`);
        return 1;
    }
    const file = path.join(root, CATALOGUE_RECORD_FILE);
    if (check) {
        const committed = fs.existsSync(file) ? fs.readFileSync(file, 'utf8') : null;
        if (committed !== built.bytes) {
            process.stderr.write(`${CATALOGUE_RECORD_FILE} is not the record the committed files give: build it again.\n`);
            return 1;
        }
        process.stdout.write(`${CATALOGUE_RECORD_FILE} is current.\n`);
        return 0;
    }
    fs.writeFileSync(file, built.bytes);
    const witnesses = built.record.patterns.reduce((n, p) => n + p.works.reduce((m, w) => m + w.witnesses.length, 0), 0);
    process.stdout.write(`${CATALOGUE_RECORD_FILE}: ${built.record.works.length} works, ${built.record.patterns.length} patterns, ${witnesses} witnesses, ${built.record.shared.length} shared.\n`);
    return 0;
}

process.exitCode = main(process.argv.slice(2));

/**
 * `npm run export:goldens` — rewrite the export goldens (6.H-b, D42) from the ten synthetic manuscripts in
 * tests/fixtures/export-golden/manuscripts/: each fixture's DOCX and EPUB golden, and with `--pdf` its print PDF's
 * (that one renders in Chromium, under the exporter's sandbox: run it where the integration tests run with
 * EXPORT_TOOLS=1). Review every changed line before committing: a golden is the record of what an author's file
 * holds, and the tests compare against it (tests/unit/export/golden.test.ts, tests/integration/export-golden.test.ts).
 *
 *   npm run export:goldens                 DOCX and EPUB goldens
 *   npm run export:goldens -- --pdf        also the PDF goldens
 *   npm run export:goldens -- <id> [...]   only the fixtures named
 *   npm run export:goldens -- --ink        the ink goldens of the ten small games instead (12.9;
 *                                          tests/fixtures/game-ink, tests/unit/game/ink/golden.test.ts), and nothing else
 */
import * as fs from 'node:fs';
import { buildGoldens, fixtureIds, goldenPath, GOLDENS_DIR, pdfGolden, readFixture, fixturePayload } from '../tests/helpers/export-golden';
import { inkFixtureIds, writeInkGolden } from '../tests/helpers/game-ink';

async function main(): Promise<void> {
    const args = process.argv.slice(2);
    if (args.includes('--ink')) {
        for (const id of inkFixtureIds()) {
            writeInkGolden(id);
            process.stdout.write(`ink ${id}: written\n`);
        }
        return;
    }
    const pdf = args.includes('--pdf');
    const named = args.filter((a) => !a.startsWith('--'));
    const ids = named.length > 0 ? named : fixtureIds();
    fs.mkdirSync(GOLDENS_DIR, { recursive: true });
    for (const id of ids) {
        const fixture = readFixture(id);
        const built = await buildGoldens(fixture);
        fs.writeFileSync(goldenPath(id, 'docx'), built.docx);
        fs.writeFileSync(goldenPath(id, 'epub'), built.epub);
        if (pdf) {
            const { printHtml } = await import('../src/lib/export/print-html');
            const { renderPrintPdf } = await import('../src/lib/export/chromium-pdf');
            const { html, fonts } = await printHtml(fixturePayload(fixture), { trim: fixture.trim, font: fixture.bookFont });
            const rendered = await renderPrintPdf(html);
            fs.writeFileSync(goldenPath(id, 'pdf'), JSON.stringify(await pdfGolden(rendered.bytes, fonts.uncovered), null, 2) + '\n');
        }
        process.stdout.write(`${id}: written\n`);
    }
}

main().catch((err: unknown) => {
    process.stderr.write(`export:goldens failed: ${err instanceof Error ? err.message : String(err)}\n`);
    process.exit(1);
});

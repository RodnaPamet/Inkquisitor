/**
 * EPUBCheck is pinned by version and its archive verified by SHA-256 before it
 * is unpacked (Phase 6.2, D39), in ONE place: scripts/fetch-epubcheck.sh, which
 * the exporter image and CI's Test job both run. A second copy of the URL or the
 * checksum would drift.
 */
import * as fs from 'node:fs';
import * as path from 'node:path';

const root = path.resolve(__dirname, '../../..');
const read = (p: string) => fs.readFileSync(path.join(root, p), 'utf8');

describe('the EPUBCheck pin', () => {
    const script = read('scripts/fetch-epubcheck.sh');

    it('names one exact version and a full SHA-256, and checks the archive before unzipping it', () => {
        expect(script).toMatch(/^EPUBCHECK_VERSION=\d+\.\d+\.\d+$/m);
        expect(script).toMatch(/^EPUBCHECK_SHA256=[0-9a-f]{64}$/m);
        expect(script).toMatch(/^set -euo pipefail$/m);
        const check = script.indexOf('sha256sum -c -');
        expect(check).toBeGreaterThan(0);
        expect(check).toBeLessThan(script.indexOf('unzip -q'));
    });

    it('is what the exporter image and CI run, and neither carries its own copy', () => {
        const dockerfile = read('deploy/exporter/Dockerfile');
        expect(dockerfile).toMatch(/COPY scripts\/fetch-epubcheck\.sh /);
        expect(dockerfile).toMatch(/RUN bash \/tmp\/fetch-epubcheck\.sh \/opt\/epubcheck/);
        const ci = read('.github/workflows/ci.yml');
        expect(ci).toContain('bash scripts/fetch-epubcheck.sh');
        const sha = /^EPUBCHECK_SHA256=([0-9a-f]{64})$/m.exec(script)![1];
        for (const other of [dockerfile, ci]) {
            expect(other).not.toContain(sha);
            expect(other).not.toMatch(/epubcheck\/releases\/download/);
        }
    });

    it('the exporter image is not the app image: the app Dockerfile carries no JRE, Chromium or EPUBCheck', () => {
        const app = read('Dockerfile');
        expect(app).not.toMatch(/openjdk|chromium|epubcheck/i);
    });
});

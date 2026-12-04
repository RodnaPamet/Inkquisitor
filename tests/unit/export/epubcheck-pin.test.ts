/**
 * EPUBCheck is pinned by version and its archive verified by SHA-256 before it
 * is unpacked (Phase 6.2, D39), in ONE place: scripts/fetch-epubcheck.sh, which
 * the exporter image and CI's Test job both run. A second copy of the URL or the
 * checksum would drift.
 *
 * PATCHED LIBRARIES (review of 6.2): the jars EPUBCheck bundles with fixed HIGH CVEs are replaced by pinned, checksummed
 * releases from Maven Central, the old ones deleted, and EPUBCheck run from its class path (never `-jar`, whose
 * manifest names the deleted files). The swap is driven here with a stand-in `curl` and archive, so no network.
 */
import { spawnSync } from 'node:child_process';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { writeZip } from '@/lib/archive/zip';
import { EPUBCHECK_MAIN_CLASS, epubcheckArgv } from '@/lib/export/epubcheck';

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

    // The bundled jars the exporter image's Trivy gate (CRITICAL,HIGH, ignore-unfixed) refused, and the first fixed
    // release of each: none may remain, and each replacement must be at least its floor.
    const VULNERABLE = ['jackson-core-2.18.8.jar', 'jackson-databind-2.18.9.jar', 'guava-33.4.8-jre.jar', 'httpcore5-5.1.3.jar', 'httpcore5-h2-5.1.3.jar'];
    const FLOORS: Record<string, string> = { 'jackson-core': '2.18.11', 'jackson-databind': '2.18.11', guava: '33.7.2', httpcore5: '5.4.3', 'httpcore5-h2': '5.4.3' };
    const versionAtLeast = (v: string, floor: string) => {
        const a = v.split(/[.-]/).map(Number);
        const b = floor.split('.').map(Number);
        for (let i = 0; i < b.length; i++) if ((a[i] ?? 0) !== b[i]) return (a[i] ?? 0) > b[i];
        return true;
    };
    const patched = [...script.matchAll(/^ {2}"([a-z0-9-]+)\|([^|"]+)\|([^|"]*)"$/gm)].map((m) => ({ artifact: m[1], jarPath: m[2], sha: m[3] }));

    it('replaces every vulnerable bundled library with a fixed release, pinned by version and a full SHA-256 from Maven Central', () => {
        expect(patched.map((p) => p.artifact).sort()).toEqual(['guava', 'httpclient5', 'httpcore5', 'httpcore5-h2', 'jackson-annotations', 'jackson-core', 'jackson-databind']);
        expect(script).toMatch(/^MAVEN_CENTRAL=https:\/\/repo1\.maven\.org\/maven2$/m);
        for (const p of patched) {
            expect(p.sha).toMatch(/^[0-9a-f]{64}$/);
            const m = new RegExp(`/${p.artifact}/([^/]+)/${p.artifact}-([^/]+)\\.jar$`).exec(p.jarPath);
            expect(m).not.toBeNull();
            expect(m![1]).toBe(m![2]);
            const floor = FLOORS[p.artifact];
            if (floor) expect(versionAtLeast(m![1], floor)).toBe(true);
        }
        // Each download is verified before it is moved into lib/.
        const loop = script.slice(script.indexOf('for entry in'), script.indexOf('done', script.indexOf('for entry in')));
        expect(loop.indexOf('sha256sum -c -')).toBeGreaterThan(0);
        expect(loop.indexOf('sha256sum -c -')).toBeLessThan(loop.indexOf('mv "$work/jars/'));
    });

    it('runs EPUBCheck from its class path and main class, never -jar, in the runner and in the image', () => {
        expect(script).toContain(`EPUBCHECK_MAIN_CLASS=${EPUBCHECK_MAIN_CLASS}`);
        const argv = epubcheckArgv('/opt/epubcheck/epubcheck.jar', '/tmp/x/book.epub');
        expect(argv).not.toContain('-jar');
        expect(argv).toEqual(['-Xss8m', '-cp', `/opt/epubcheck/epubcheck.jar${path.delimiter}/opt/epubcheck/lib/*`, EPUBCHECK_MAIN_CLASS, '--json', '-', '/tmp/x/book.epub']);
        const dockerfile = read('deploy/exporter/Dockerfile');
        expect(dockerfile).not.toMatch(/-jar\b/);
        expect(dockerfile).toContain(`-cp "$EPUBCHECK_JAR:/opt/epubcheck/lib/*" ${EPUBCHECK_MAIN_CLASS}`);
    });

    describe('the swap, driven with a stand-in curl (no network)', () => {
        const version = /^EPUBCHECK_VERSION=(\S+)$/m.exec(script)![1];
        const BUNDLED = [...VULNERABLE, 'jackson-annotations-2.18.9.jar', 'httpclient5-5.1.3.jar', 'failureaccess-1.0.3.jar', 'jing-20181222.jar'];
        let tmp: string;

        beforeEach(() => {
            tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'ink-epubcheck-fetch-'));
            fs.mkdirSync(path.join(tmp, 'bin'));
        });
        afterEach(() => fs.rmSync(tmp, { recursive: true, force: true }));

        /** Run the script with `curl` answering from a fake archive (and each jar as its own name), checksums accepted. */
        function run(bundled: string[]) {
            const files = new Map<string, string>([[`epubcheck-${version}/epubcheck.jar`, 'jar'], ...bundled.map((j) => [`epubcheck-${version}/lib/${j}`, j] as [string, string])]);
            fs.writeFileSync(path.join(tmp, 'epubcheck.zip'), writeZip(files));
            // curl: the URL is the last argument, the output follows -o; the archive comes from the fixture, a jar is its name.
            fs.writeFileSync(
                path.join(tmp, 'bin', 'curl'),
                `#!/usr/bin/env bash\nout=""; url=""\nwhile [ $# -gt 0 ]; do case "$1" in -o) out="$2"; shift 2;; *) url="$1"; shift;; esac; done\ncase "$url" in *.zip) cp "${tmp}/epubcheck.zip" "$out";; *) basename "$url" > "$out";; esac\n`,
                { mode: 0o755 },
            );
            fs.writeFileSync(path.join(tmp, 'bin', 'sha256sum'), '#!/usr/bin/env bash\ncat >/dev/null\nexit 0\n', { mode: 0o755 });
            const dest = path.join(tmp, 'out', 'epubcheck');
            const r = spawnSync('bash', [path.join(root, 'scripts/fetch-epubcheck.sh'), dest], { encoding: 'utf8', env: { ...process.env, PATH: `${path.join(tmp, 'bin')}:${process.env.PATH}`, HOME: tmp } });
            return { r, dest };
        }

        it('leaves only the patched jars in lib/: no vulnerable version, each artifact once, the rest untouched', () => {
            const { r, dest } = run(BUNDLED);
            expect(r.status).toBe(0);
            const lib = fs.readdirSync(path.join(dest, 'lib')).sort();
            for (const v of VULNERABLE) expect(lib).not.toContain(v);
            expect(lib).toEqual([...patched.map((p) => path.basename(p.jarPath)), 'failureaccess-1.0.3.jar', 'jing-20181222.jar'].sort());
            for (const p of patched) expect(fs.readFileSync(path.join(dest, 'lib', path.basename(p.jarPath)), 'utf8').trim()).toBe(path.basename(p.jarPath));
        });

        it('refuses, leaving nothing, when a release no longer bundles a jar it is meant to replace', () => {
            const { r, dest } = run(BUNDLED.filter((j) => !j.startsWith('guava-')));
            expect(r.status).not.toBe(0);
            expect(r.stderr).toContain('expected one bundled guava jar, found 0');
            expect(fs.existsSync(dest)).toBe(false);
        });
    });
});

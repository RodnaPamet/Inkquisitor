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
        // Each download is obtained (and so verified) before it is moved into lib/, from Maven Central or its mirror.
        const loop = script.slice(script.indexOf('for entry in'), script.indexOf('done', script.indexOf('for entry in')));
        expect(loop).toContain('obtain "$work/jars/$file" "$sha" "${MAVEN_CENTRAL}/${jarpath}" "${MAVEN_CENTRAL_MIRROR}/${jarpath}"');
        expect(loop.indexOf('obtain ')).toBeLessThan(loop.indexOf('mv "$work/jars/'));
        expect(script).toMatch(/^MAVEN_CENTRAL_MIRROR=https:\/\/maven-central\.storage-download\.googleapis\.com\/maven2$/m);
        // …and obtain checks the SHA-256 on both of its paths: a kept copy, and a fetch (where a mismatch exits).
        const obtain = script.slice(script.indexOf('obtain() {'), script.indexOf('\n}\n', script.indexOf('obtain() {')));
        expect(obtain.match(/sha256sum -c -/g)).toHaveLength(2);
        expect(obtain.indexOf('fetch "$out" "$@"')).toBeLessThan(obtain.lastIndexOf('sha256sum -c -'));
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

        /**
         * Run the script with `curl` answering from a fake archive (and each jar as its own name), checksums accepted
         * unless the file says `tampered`. Every URL curl is asked for is logged; a URL under `failHost` fails.
         */
        function run(bundled: string[], opts: { failHost?: string; downloads?: string; sha256sum?: string } = {}) {
            const files = new Map<string, string>([[`epubcheck-${version}/epubcheck.jar`, 'jar'], ...bundled.map((j) => [`epubcheck-${version}/lib/${j}`, j] as [string, string])]);
            fs.writeFileSync(path.join(tmp, 'epubcheck.zip'), writeZip(files));
            // curl: the URL is the last argument, the output follows -o; the archive comes from the fixture, a jar is its name.
            fs.writeFileSync(
                path.join(tmp, 'bin', 'curl'),
                `#!/usr/bin/env bash\nout=""; url=""\nwhile [ $# -gt 0 ]; do case "$1" in -o) out="$2"; shift 2;; *) url="$1"; shift;; esac; done\necho "$url" >> "${tmp}/urls"\n${opts.failHost ? `case "$url" in ${opts.failHost}/*) exit 22;; esac\n` : ''}case "$url" in *.zip) cp "${tmp}/epubcheck.zip" "$out";; *) basename "$url" > "$out";; esac\n`,
                { mode: 0o755 },
            );
            fs.writeFileSync(path.join(tmp, 'bin', 'sha256sum'), opts.sha256sum ?? '#!/usr/bin/env bash\nread -r _ file\n! grep -q tampered "$file"\n', { mode: 0o755 });
            const dest = path.join(tmp, 'out', 'epubcheck');
            const env: NodeJS.ProcessEnv = { ...process.env, PATH: `${path.join(tmp, 'bin')}:${process.env.PATH}`, HOME: tmp };
            delete env.EPUBCHECK_DOWNLOADS;
            if (opts.downloads) env.EPUBCHECK_DOWNLOADS = opts.downloads;
            const r = spawnSync('bash', [path.join(root, 'scripts/fetch-epubcheck.sh'), dest], { encoding: 'utf8', env });
            const urlsFile = path.join(tmp, 'urls');
            const urls = fs.existsSync(urlsFile) ? fs.readFileSync(urlsFile, 'utf8').trim().split('\n').filter(Boolean) : [];
            fs.rmSync(urlsFile, { force: true });
            return { r, dest, urls };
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
        // #128: Maven Central's repo1 answered 429 for a whole retry window and left main without images.
        it('fetches a jar repo1 does not serve from the mirror instead, under the same checksum', () => {
            const { r, dest, urls } = run(BUNDLED, { failHost: 'https://repo1.maven.org' });
            expect(r.status).toBe(0);
            const mirror = urls.filter((u) => u.startsWith('https://maven-central.storage-download.googleapis.com/maven2/'));
            expect(mirror.map((u) => path.basename(u)).sort()).toEqual(patched.map((p) => path.basename(p.jarPath)).sort());
            for (const p of patched) expect(urls.indexOf(`https://repo1.maven.org/maven2/${p.jarPath}`)).toBeLessThan(urls.indexOf(`https://maven-central.storage-download.googleapis.com/maven2/${p.jarPath}`));
            expect(fs.readdirSync(path.join(dest, 'lib'))).toContain('guava-33.8.0-jre.jar');
        });

        it('keeps what it fetched in EPUBCHECK_DOWNLOADS and, given them back, asks no host at all', () => {
            const downloads = path.join(tmp, 'downloads');
            const first = run(BUNDLED, { downloads });
            expect(first.r.status).toBe(0);
            expect(first.urls).toHaveLength(1 + patched.length);
            const lib = fs.readdirSync(path.join(first.dest, 'lib')).sort();
            expect(fs.readdirSync(downloads).sort()).toEqual([`epubcheck-${version}.zip`, ...patched.map((p) => path.basename(p.jarPath))].sort());
            fs.rmSync(first.dest, { recursive: true });
            const again = run(BUNDLED, { downloads, failHost: 'https:' });
            expect(again.r.status).toBe(0);
            expect(again.urls).toEqual([]);
            expect(fs.readdirSync(path.join(again.dest, 'lib')).sort()).toEqual(lib);
            expect(fs.readFileSync(path.join(again.dest, 'lib', 'guava-33.8.0-jre.jar'), 'utf8').trim()).toBe('guava-33.8.0-jre.jar');
        });

        it('never uses a kept copy that fails its checksum: it is fetched again, and the kept one replaced', () => {
            const downloads = path.join(tmp, 'downloads');
            expect(run(BUNDLED, { downloads }).r.status).toBe(0);
            fs.writeFileSync(path.join(downloads, 'guava-33.8.0-jre.jar'), 'tampered');
            fs.rmSync(path.join(tmp, 'out'), { recursive: true });
            const { r, dest, urls } = run(BUNDLED, { downloads });
            expect(r.status).toBe(0);
            expect(urls).toEqual(['https://repo1.maven.org/maven2/com/google/guava/guava/33.8.0-jre/guava-33.8.0-jre.jar']);
            expect(fs.readFileSync(path.join(dest, 'lib', 'guava-33.8.0-jre.jar'), 'utf8').trim()).toBe('guava-33.8.0-jre.jar');
            expect(fs.readFileSync(path.join(downloads, 'guava-33.8.0-jre.jar'), 'utf8').trim()).toBe('guava-33.8.0-jre.jar');
        });

        it('a fetched file that fails its checksum still exits non-zero, leaving nothing', () => {
            const downloads = path.join(tmp, 'downloads');
            const { r, dest } = run(BUNDLED, { downloads, sha256sum: '#!/usr/bin/env bash\nread -r _ file\ncase "$file" in */jars/guava-*) exit 1;; esac\n' });
            expect(r.status).not.toBe(0);
            expect(fs.existsSync(dest)).toBe(false);
            expect(fs.existsSync(path.join(downloads, 'guava-33.8.0-jre.jar'))).toBe(false);
        });
    });
});

/**
 * ClamAV on the Mac Mini (owner decision 9, 2026-12-22): its signature reload is not concurrent, so the daily reload
 * holds one engine inside the container's 2176m cap. deploy/clamav/clamd.conf is bound read-only over the image's own
 * /etc/clamav/clamd.conf on the Mac Mini, and on no other host. It REPLACES that file whole, so it must state every
 * setting the image's file sets (read from the pinned image's arm64 build): the image's /init waits for the local socket
 * before it says clamd started, the app scans on TCP 3310 (src/lib/storage/av-scan.ts) and the image's health check
 * pings it there. Each assertion is one a careless edit undoes with nothing failing until clamd starts on the Mac Mini.
 */
import { readFileSync } from 'node:fs';
import * as path from 'node:path';
import { parse } from 'yaml';
import { REPO_ROOT } from '../../helpers/repo-files';

const read = (rel: string) => readFileSync(path.join(REPO_ROOT, rel), 'utf8');
const CONF = 'deploy/clamav/clamd.conf';
const conf = read(CONF);
/** The settings clamd reads: every line that is not a comment or blank, as written. */
const settings = conf.split('\n').filter((l) => l.trim() !== '' && !l.trimStart().startsWith('#'));

type Services = Record<string, { image?: string; volumes?: string[]; environment?: Record<string, string> }>;
const servicesOf = (rel: string) => (parse(read(rel), { merge: true }) as { services: Services }).services;
const base = servicesOf('deploy/docker-compose.prod.yml');
const mac = servicesOf('deploy/docker-compose.mac.yml');
/** The bind, as the Mac Mini's compose file writes it: from the stable copy remote.sh stages (A-88), read-only. */
const BIND = /^\$\{INKQUISITOR_MOUNTS_DIR:\?[^}]*\}\/deploy\/clamav\/clamd\.conf:\/etc\/clamav\/clamd\.conf:ro$/;

describe('ClamAV’s clamd.conf on the Mac Mini (owner decision 9)', () => {
    it('is the pinned image’s settings, each once, and a signature reload that is not concurrent', () => {
        // The image's /etc/clamav/clamd.conf (clamav/clamav-debian:1.4.7, arm64) sets exactly the first five.
        expect(settings).toEqual(['LogFile /var/log/clamav/clamd.log', 'LogTime yes', 'LocalSocket /tmp/clamd.sock', 'TCPSocket 3310', 'User clamav', 'ConcurrentDatabaseReload no']);
        // No `Example` line: clamd refuses to start on a configuration that still carries one.
        expect(settings.some((l) => /^Example\b/.test(l))).toBe(false);
    });

    it('listens where the app scans and the image’s health check pings: TCP 3310, on every address of the container', () => {
        const av = read('src/lib/storage/av-scan.ts');
        expect(/const CLAMAV_DEFAULT_PORT = (\d+);/.exec(av)?.[1]).toBe('3310');
        // The app names the service without a port, so the default is the one it dials.
        expect(base.web.environment?.CLAMAV_HOST).toBe('clamav');
        expect(settings).toContain('TCPSocket 3310');
        // A TCPAddr would bind one address; the image leaves it unset, and so does this file.
        expect(settings.some((l) => /^TCPAddr\b/.test(l))).toBe(false);
    });

    it('names the image pin it was read from, so a move of the pin re-reads the image’s file first', () => {
        const pin = base.clamav.image!;
        expect(pin).toMatch(/^clamav\/clamav-debian:[0-9.]+@sha256:[0-9a-f]{64}$/);
        // The Mac Mini runs the base file's ClamAV image: the override binds a file and lowers a limit, nothing else.
        expect(mac.clamav.image).toBeUndefined();
        expect(conf).toContain(pin);
    });

    it('is bound read-only over the image’s own file on the Mac Mini, and on no other host', () => {
        expect(mac.clamav.volumes).toEqual([expect.stringMatching(BIND)]);
        // The VM keeps the image's own file (and its concurrent reload): the base file binds the definitions alone.
        expect(base.clamav.volumes).toEqual(['clamav-defs:/var/lib/clamav']);
        for (const [name, s] of Object.entries(base)) expect([name, (s.volumes ?? []).some((v) => v.includes('clamd.conf'))]).toEqual([name, false]);
    });

    it('reaches the Mac Mini: shipped by the deploy set and staged as a stable copy the container binds', () => {
        const set = read('deploy/deploy-set.txt')
            .split('\n')
            .map((l) => l.trim())
            .filter((l) => l && !l.startsWith('#'));
        expect(set).toContain(CONF);
        const staged = /^readonly MOUNTED_FILES=\(([^)]*)\)$/m.exec(read('deploy/vm-apply/remote.sh'))![1].trim().split(/\s+/);
        expect(staged).toContain(CONF);
    });
});

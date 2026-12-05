/**
 * The exporter's container confinement (Phase 6.H-b, D42; owner decision 2026-12-05).
 *
 * bubblewrap needs user namespaces and its own mounts, which Docker's default seccomp
 * profile refuses without CAP_SYS_ADMIN. The exporter gets deploy/exporter/seccomp.json:
 * Docker's default profile, unchanged, plus ONE rule allowing exactly the calls
 * bubblewrap makes. Never `seccomp=unconfined`, never a capability or `privileged`.
 */
import { createHash } from 'node:crypto';
import * as fs from 'node:fs';
import * as path from 'node:path';
import { parse } from 'yaml';
import { repoRelativeFiles } from '../helpers/repo-files';

const ROOT = path.resolve(__dirname, '../..');
const PROFILE = 'deploy/exporter/seccomp.json';

/**
 * sha256 of JSON.stringify(the upstream file, parsed): github.com/moby/moby at commit
 * b33fe34839bab1cf65323dfc413a54eeaae137c9, vendor/github.com/moby/profiles/seccomp/default.json
 * (github.com/moby/profiles/seccomp v0.3.0; the raw file's own sha256 is
 * 6416b47770785a41ac59073cdc77d9fe98517df2799dc83ef207e622de3053f6). Moving to a newer
 * default is a reviewed change of this value, the commit in NOTICE and the carve manifest.
 */
const UPSTREAM_PARSED_SHA256 = '3e30a4b18c1cab37399d130ba2abfbaa15827f1db45c451253314c635f57907d';

/** The calls bubblewrap makes that the default allows only with CAP_SYS_ADMIN, or not at all. */
const BWRAP_CALLS = ['clone', 'mount', 'pivot_root', 'setns', 'umount2', 'unshare'];

interface Rule {
    names: string[];
    action: string;
    args?: unknown;
    includes?: unknown;
    excludes?: unknown;
    errnoRet?: number;
}

function profile(): { defaultAction: string; syscalls: Rule[] } {
    return JSON.parse(fs.readFileSync(path.join(ROOT, PROFILE), 'utf8'));
}

function exporterService(): Record<string, unknown> {
    const doc = parse(fs.readFileSync(path.join(ROOT, 'docker-compose.yml'), 'utf8'));
    return doc.services.exporter;
}

describe('the exporter seccomp profile', () => {
    it('is Docker’s default profile, unchanged, with one rule appended', () => {
        const p = profile();
        p.syscalls.pop();
        expect(createHash('sha256').update(JSON.stringify(p)).digest('hex')).toBe(UPSTREAM_PARSED_SHA256);
    });

    it('denies by default', () => {
        expect(profile().defaultAction).toBe('SCMP_ACT_ERRNO');
    });

    it('its own rule allows exactly the calls bubblewrap makes, with no condition widened elsewhere', () => {
        const rules = profile().syscalls;
        const own = rules[rules.length - 1];
        expect([...own.names].sort()).toEqual(BWRAP_CALLS);
        expect(own.action).toBe('SCMP_ACT_ALLOW');
        expect(own.args).toBeUndefined();
        expect(own.includes).toBeUndefined();
        expect(own.excludes).toBeUndefined();
        // clone3 keeps the default's ENOSYS (callers fall back to clone): no rule allows it unconditionally.
        const clone3 = rules.filter((r) => r.names.includes('clone3'));
        expect(clone3.some((r) => r.action === 'SCMP_ACT_ALLOW' && r.includes === undefined)).toBe(false);
    });
});

describe('docker-compose.yml runs the exporter under that profile', () => {
    it('names the profile, unmasks /proc for bubblewrap’s own, and leaves AppArmor unconfined', () => {
        const opts = exporterService().security_opt as string[];
        expect(opts).toEqual([`seccomp=./${PROFILE}`, 'apparmor=unconfined', 'systempaths=unconfined']);
    });

    it('never adds a capability, privileged mode or a host namespace', () => {
        const svc = exporterService();
        expect(svc.cap_add).toBeUndefined();
        expect(svc.privileged).toBeUndefined();
        expect(svc.pid).toBeUndefined();
        expect(svc.network_mode).toBeUndefined();
    });

    it('no compose file or Dockerfile anywhere turns seccomp off', () => {
        const offenders = repoRelativeFiles()
            .filter((f) => /(^|\/)(docker-compose[^/]*\.ya?ml|compose[^/]*\.ya?ml|Dockerfile[^/]*)$/.test(f))
            .filter((f) => /seccomp\s*[=:]\s*['"]?unconfined/i.test(fs.readFileSync(path.join(ROOT, f), 'utf8')));
        expect(offenders).toEqual([]);
    });
});

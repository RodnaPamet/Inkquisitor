/**
 * The client's address on each host (7.4, D47; owner decisions, 2026-12-11). Every rate-limit tier keys on
 * `clientIpFrom`: the X-Forwarded-For entry TRUSTED_PROXY_HOPS positions from the right. That number is right only
 * when it equals the number of proxies in front of the app that APPEND to the header, so each host's chain is written
 * down here, the compose files are held to it, and a request through each chain — with a client that forges every
 * header it can — is keyed on its real address.
 *
 *   the VM        client → Caddy (sets X-Forwarded-For to the address it saw) → web                    hops = 1
 *   the Mac Mini  client → Cloudflare's edge (appends the visitor's address) → cloudflared (passes the header
 *                 through unchanged) → web                                                              hops = 1
 *
 * cloudflared's pass-through was read in its source at the version the Mac Mini's compose file pins
 * (proxy/proxy.go, `proxyHTTPRequest`, and ingress/origin_proxy.go, `httpService.RoundTrip`: the request is cloned and
 * sent with a plain transport; only Connection, User-Agent and, with a host override, X-Forwarded-Host are set). A new
 * version must be read again before CLOUDFLARED_READ_AT moves, which is why that constant fails this file when the pin
 * moves alone. CF-Connecting-IP is NOT read: on the VM nothing strips it, so a client could set it there.
 */
import { readFileSync } from 'node:fs';
import * as path from 'node:path';
import { parse } from 'yaml';
import { clientIpFrom, clientRateLimitKeyFrom } from '@/lib/http/client-ip';
import { REPO_ROOT } from '../../helpers/repo-files';
import { escapeRegExp } from '../../helpers/escape-regexp';

/** The cloudflared version whose request path was read (above). */
const CLOUDFLARED_READ_AT = '2026.11.1';

type Svc = { image?: string; ports?: string[]; environment?: Record<string, string>; networks?: unknown };
const load = (rel: string) => (parse(readFileSync(path.join(REPO_ROOT, rel), 'utf8'), { merge: true }) as { services: Record<string, Svc> }).services;
const base = load('deploy/docker-compose.prod.yml');
const mac = load('deploy/docker-compose.mac.yml');

/** A proxy that appends the address it received the request from, or one that replaces the header with it. */
type Hop = { name: string; xff: 'append' | 'replace' | 'pass' };
const CHAINS: Record<'vm' | 'mac', Hop[]> = {
    vm: [{ name: 'caddy', xff: 'replace' }],
    mac: [
        { name: 'cloudflare-edge', xff: 'append' },
        { name: 'cloudflared', xff: 'pass' },
    ],
};
/** The hop count a chain implies: every proxy that writes the header, counted from the app outwards. */
const hopsOf = (chain: Hop[]) => chain.filter((h) => h.xff !== 'pass').length;

/** The header the app receives when `client` sends `forged` through `chain` (each hop sees the previous one's address). */
function through(chain: Hop[], client: string, forged: string | null): Headers {
    let xff = forged;
    let from = client;
    chain.forEach((hop, i) => {
        if (hop.xff === 'append') xff = xff ? `${xff}, ${from}` : from;
        else if (hop.xff === 'replace') xff = from;
        // the address the NEXT hop sees is this proxy's own (a private one, never the client's)
        if (hop.xff !== 'pass') from = `10.0.0.${i + 1}`;
    });
    const h = new Headers({ 'cf-connecting-ip': '6.6.6.6', 'x-real-ip': '6.6.6.6', 'true-client-ip': '6.6.6.6' });
    if (xff !== null) h.set('x-forwarded-for', xff);
    return h;
}

describe('the client address on each host', () => {
    it('one trusted hop on both hosts, set by the base compose file and not overridden on the Mac Mini', () => {
        const hops = Number(base.web.environment?.TRUSTED_PROXY_HOPS);
        expect(hops).toBe(hopsOf(CHAINS.vm));
        expect(hops).toBe(hopsOf(CHAINS.mac));
        for (const s of Object.values(mac)) expect(s.environment?.TRUSTED_PROXY_HOPS).toBeUndefined();
    });

    it('the Mac Mini publishes no port, so nothing but the tunnel reaches the web service', () => {
        for (const [name, s] of Object.entries(mac)) expect([name, s.ports]).toEqual([name, undefined]);
        // Caddy, the only service with published ports, is in a profile the Mac Mini never starts (deploy/vm-apply/remote.sh)
        expect(Object.entries(base).filter(([, s]) => s.ports?.length).map(([n]) => n)).toEqual(['caddy']);
    });

    it.each(['vm', 'mac'] as const)('%s: a client that forges every header is keyed on its real address', (host) => {
        const hops = Number(base.web.environment?.TRUSTED_PROXY_HOPS);
        const real = '198.51.100.23';
        for (const forged of [null, '1.2.3.4', '1.2.3.4, 5.6.7.8', 'not-an-address']) {
            expect([host, forged, clientIpFrom(through(CHAINS[host], real, forged), hops)]).toEqual([host, forged, real]);
        }
        // An IPv6 visitor is its /64 on either host.
        const v6 = clientRateLimitKeyFrom(through(CHAINS[host], '2001:db8:1:2::abcd', '1.2.3.4'), hops);
        expect(v6).toBe(clientRateLimitKeyFrom(through(CHAINS[host], '2001:db8:1:2:ffff::1', null), hops));
    });

    it('the cloudflared pinned is the version whose request path was read', () => {
        expect(mac.cloudflared.image).toMatch(new RegExp(`^cloudflare/cloudflared:${escapeRegExp(CLOUDFLARED_READ_AT)}@sha256:[0-9a-f]{64}$`));
    });
});

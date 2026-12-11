/**
 * The privacy page says there are no analytics, advertising or tracking cookies (`legal.privacy`, kept by the owner on
 * 2026-12-10). This holds the two places an analytics product would have to enter: a dependency in package.json, or
 * an origin in the Content-Security-Policy the proxy sends (every page's and the static assets'). It is a tripwire
 * for the known products, not a proof of absence: a new one joins `ANALYTICS` when it is heard of.
 */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { STATIC_ASSET_CSP, buildCspHeader } from '@/lib/security/csp';
import messages from '../../../messages/en.json';

/** Each product: the packages that bring it and the hosts it talks to. */
const ANALYTICS: ReadonlyArray<{ name: string; packages: RegExp; hosts: readonly string[] }> = [
    { name: 'Google Analytics / gtag', packages: /^(react-ga4?|ga-4-react|@next\/third-parties|vue-gtag|gtag|@types\/gtag\.js|universal-analytics)$/, hosts: ['googletagmanager.com', 'google-analytics.com', 'analytics.google.com'] },
    { name: 'Segment', packages: /^(@segment\/|analytics-node$|analytics\.js$)/, hosts: ['segment.com', 'segment.io'] },
    { name: 'Mixpanel', packages: /^mixpanel/, hosts: ['mixpanel.com'] },
    { name: 'PostHog', packages: /^(posthog-|@posthog\/)/, hosts: ['posthog.com'] },
    { name: 'Plausible', packages: /^(plausible-|next-plausible$|@plausible)/, hosts: ['plausible.io'] },
    { name: 'Amplitude', packages: /^(amplitude-|@amplitude\/)/, hosts: ['amplitude.com'] },
    // Cloudflare Web Analytics / Browser Insights (RUM): its beacon is injected at Cloudflare's edge when turned on in
    // the dashboard, which the runbook keeps off (docs/deployment.md, "Cloudflare settings that must stay off"); the CSP
    // admitting its host would let an injected beacon report.
    { name: 'Cloudflare Web Analytics', packages: /^(@cloudflare\/web-analytics|cloudflare-web-analytics)$/, hosts: ['cloudflareinsights.com'] },
];

const pkg = JSON.parse(readFileSync(join(process.cwd(), 'package.json'), 'utf8')) as Record<string, Record<string, string> | undefined>;
const dependencies = ['dependencies', 'devDependencies', 'optionalDependencies', 'peerDependencies', 'overrides'].flatMap((k) => Object.keys(pkg[k] ?? {}));
/**
 * The hosts a policy names: each source token's host, the scheme, port, path and a leading `*.` taken off. A product
 * is admitted when one of them is a host of its, or a subdomain of one (compared as hosts, never as a pattern).
 */
function policyHosts(csp: string): string[] {
    return csp
        .split(/[\s;]+/)
        .map((t) => t.replace(/^[a-z][a-z0-9+.-]*:\/\//i, '').split(/[/:]/)[0].replace(/^\*\./, '').toLowerCase())
        .filter((h) => h.includes('.'));
}
function admits(csp: string, hosts: readonly string[]): boolean {
    return policyHosts(csp).some((h) => hosts.some((d) => h === d || h.endsWith(`.${d}`)));
}

const policies = [buildCspHeader('n', false), buildCspHeader('n', true), STATIC_ASSET_CSP];

describe('no analytics product', () => {
    it.each(ANALYTICS)('$name is not a dependency', ({ packages }) => {
        expect(dependencies.filter((d) => packages.test(d))).toEqual([]);
    });

    it.each(ANALYTICS)('$name is not an origin the CSP admits', ({ hosts }) => {
        for (const csp of policies) expect(admits(csp, hosts)).toBe(false);
    });

    it('the tripwire recognises what it is for', () => {
        // A planted dependency and origin of each product are caught, so the patterns are not dead.
        const planted = ['react-ga4', '@segment/analytics-next', 'mixpanel-browser', 'posthog-js', 'next-plausible', '@amplitude/analytics-browser', '@cloudflare/web-analytics'];
        for (const [i, a] of ANALYTICS.entries()) expect(a.packages.test(planted[i])).toBe(true);
        const origins = ['https://www.googletagmanager.com', 'https://cdn.segment.com', 'https://api.mixpanel.com', 'https://eu.posthog.com', 'https://plausible.io', 'https://api2.amplitude.com', 'https://static.cloudflareinsights.com'];
        // Both of Cloudflare's beacon hosts.
        expect(admits('script-src https://cloudflareinsights.com', ANALYTICS[ANALYTICS.length - 1].hosts)).toBe(true);
        for (const [i, a] of ANALYTICS.entries()) expect(admits(`connect-src 'self' ${origins[i]}`, a.hosts)).toBe(true);
        // A look-alike host is not one of theirs.
        expect(admits("connect-src https://notsegment.com https://segment.com.example", ANALYTICS[1].hosts)).toBe(false);
    });

    it('is what the privacy page says, Cloudflare\'s security cookies named as such (7.4 review)', () => {
        const privacy = JSON.stringify(messages.legal.privacy);
        expect(privacy).toContain('There are no analytics, advertising or tracking cookies');
        // Cloudflare can set its security cookies on the site even with every optional feature off; the page names them.
        expect(messages.legal.privacy.sections.cookies.i7).toMatch(/__cf_bm/);
        expect(messages.legal.privacy.sections.cookies.i7).toMatch(/cf_clearance/);
        expect(messages.legal.privacy.sections.cookies.i7).toMatch(/strictly necessary/);
    });
});

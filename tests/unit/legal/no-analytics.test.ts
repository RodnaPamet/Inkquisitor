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
const ANALYTICS: ReadonlyArray<{ name: string; packages: RegExp; hosts: RegExp }> = [
    { name: 'Google Analytics / gtag', packages: /^(react-ga4?|ga-4-react|@next\/third-parties|vue-gtag|gtag|@types\/gtag\.js|universal-analytics)$/, hosts: /googletagmanager\.com|google-analytics\.com|analytics\.google\.com/ },
    { name: 'Segment', packages: /^(@segment\/|analytics-node$|analytics\.js$)/, hosts: /segment\.(com|io)/ },
    { name: 'Mixpanel', packages: /^mixpanel/, hosts: /mixpanel\.com/ },
    { name: 'PostHog', packages: /^(posthog-|@posthog\/)/, hosts: /posthog\.com/ },
    { name: 'Plausible', packages: /^(plausible-|next-plausible$|@plausible)/, hosts: /plausible\.io/ },
    { name: 'Amplitude', packages: /^(amplitude-|@amplitude\/)/, hosts: /amplitude\.com/ },
];

const pkg = JSON.parse(readFileSync(join(process.cwd(), 'package.json'), 'utf8')) as Record<string, Record<string, string> | undefined>;
const dependencies = ['dependencies', 'devDependencies', 'optionalDependencies', 'peerDependencies', 'overrides'].flatMap((k) => Object.keys(pkg[k] ?? {}));
const policies = [buildCspHeader('n', false), buildCspHeader('n', true), STATIC_ASSET_CSP];

describe('no analytics product', () => {
    it.each(ANALYTICS)('$name is not a dependency', ({ packages }) => {
        expect(dependencies.filter((d) => packages.test(d))).toEqual([]);
    });

    it.each(ANALYTICS)('$name is not an origin the CSP admits', ({ hosts }) => {
        for (const csp of policies) expect(csp).not.toMatch(hosts);
    });

    it('the tripwire recognises what it is for', () => {
        // A planted dependency and origin of each product are caught, so the patterns are not dead.
        const planted = ['react-ga4', '@segment/analytics-next', 'mixpanel-browser', 'posthog-js', 'next-plausible', '@amplitude/analytics-browser'];
        for (const [i, a] of ANALYTICS.entries()) expect(a.packages.test(planted[i])).toBe(true);
        const origins = ['https://www.googletagmanager.com', 'https://cdn.segment.com', 'https://api.mixpanel.com', 'https://eu.posthog.com', 'https://plausible.io', 'https://api2.amplitude.com'];
        for (const [i, a] of ANALYTICS.entries()) expect(`connect-src 'self' ${origins[i]}`).toMatch(a.hosts);
    });

    it('is what the privacy page says', () => {
        expect(JSON.stringify(messages.legal.privacy)).toContain('There are no analytics, advertising or tracking cookies');
    });
});

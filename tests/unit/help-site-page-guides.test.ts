/**
 * Every page of the app has a help guide (Phase 7.4), or a written reason it needs none.
 *
 * The population is every `page.tsx` git lists under `src/app/`, its route the path with route groups removed. Each is
 * either in `PAGE_GUIDES` (the guide under `docs/user/` that explains it, and a phrase the guide must contain: the
 * page's name as the product shows it, so a guide that stops talking about its page fails) or in `EXEMPT` with a
 * reason. A new page fails until it is triaged; an entry whose page is gone fails too.
 *
 * And the help site's own rules, which hold for every page under `docs/user/`: every one is published (the manifest is
 * an allowlist, so an unlisted guide would be written and never seen), and none names what an author never sees — a
 * source path, an API route, a source file or a permission key.
 */
import * as fs from 'node:fs';
import * as path from 'node:path';
import { repoRelativeFiles } from '../helpers/repo-files';
import { getPermissionsForRole } from '@/lib/permissions';

// CommonJS, no dependencies, so it is required as-is.
// eslint-disable-next-line @typescript-eslint/no-require-imports
const stage = require('../../site/scripts/stage-docs.js');

const ROOT = path.resolve(__dirname, '../..');

interface Guide {
    guide: string;
    /** A phrase the guide must contain: how the page is named in the product. */
    names: string;
    /** A page that is another page for a game (12.9): the game's own guide, held the same way. */
    forAGame?: { guide: string; names: string };
}

const W = '/w/[workspaceSlug]';
const B = `${W}/books/[bookId]`;

const PAGE_GUIDES: Readonly<Record<string, Guide>> = {
    '/login': { guide: 'docs/user/getting-started.md', names: 'Signing in' },
    '/signup': { guide: 'docs/user/getting-started.md', names: 'Your first sign-in creates your account' },
    '/no-workspace': { guide: 'docs/user/your-data.md', names: 'Deleting your workspace' },
    '/unsubscribe': { guide: 'docs/user/emails.md', names: 'Unsubscribing' },
    '/invite': { guide: 'docs/user/collaboration.md', names: 'Inviting someone' },
    '/share': { guide: 'docs/user/sharing.md', names: 'What the reader sees' },
    [`${W}/welcome`]: { guide: 'docs/user/getting-started.md', names: 'welcome page' },
    [`${W}/books`]: { guide: 'docs/user/the-bible.md', names: 'The Books list' },
    [`${W}/deleted-books`]: { guide: 'docs/user/the-bible.md', names: 'Recently deleted' },
    [`${W}/series`]: { guide: 'docs/user/sources-and-facts.md', names: 'Series library' },
    [`${W}/series/facts`]: { guide: 'docs/user/sources-and-facts.md', names: 'Series facts' },
    [`${W}/settings`]: { guide: 'docs/user/settings.md', names: '# Settings' },
    [`${W}/settings/author-bio`]: { guide: 'docs/user/materials.md', names: 'The author bio' },
    [`${W}/settings/billing`]: { guide: 'docs/user/plans-and-usage.md', names: 'Plan and billing' },
    [`${W}/settings/collaborators`]: { guide: 'docs/user/collaboration.md', names: 'Settings → Collaborators' },
    [B]: { guide: 'docs/user/the-bible.md', names: "A book's page" },
    [`${B}/elements/[elementId]`]: { guide: 'docs/user/the-bible.md', names: "An entry's page" },
    [`${B}/interviews`]: { guide: 'docs/user/interviews.md', names: 'The interviews list' },
    [`${B}/interviews/new`]: { guide: 'docs/user/interviews.md', names: 'Starting an interview' },
    [`${B}/interviews/[sessionId]`]: { guide: 'docs/user/interviews.md', names: 'Answering' },
    [`${B}/interviews/[sessionId]/review`]: { guide: 'docs/user/reviewing-proposals.md', names: 'Review proposed changes' },
    [`${B}/research`]: { guide: 'docs/user/research.md', names: '**Research** page' },
    [`${B}/manuscript`]: { guide: 'docs/user/manuscript.md', names: 'The outline' },
    [`${B}/manuscript/scenes/[sceneId]`]: { guide: 'docs/user/manuscript.md', names: 'Writing a scene' },
    [`${B}/manuscript/deleted`]: { guide: 'docs/user/your-data.md', names: 'Recently deleted' },
    [`${B}/maps/[kind]`]: { guide: 'docs/user/story-maps.md', names: 'Working on a map' },
    [`${B}/sources`]: { guide: 'docs/user/sources-and-facts.md', names: 'Uploading a source' },
    [`${B}/facts`]: { guide: 'docs/user/sources-and-facts.md', names: 'Deciding facts' },
    [`${B}/continuity`]: { guide: 'docs/user/continuity.md', names: '**Continuity** page' },
    [`${B}/interrogate`]: { guide: 'docs/user/interrogate.md', names: '**Interrogate** page' },
    [`${B}/readiness`]: { guide: 'docs/user/readiness.md', names: 'Readiness', forAGame: { guide: 'docs/user/how-to/game-readiness.md', names: "A game's **Readiness** page" } },
    [`${B}/materials`]: { guide: 'docs/user/materials.md', names: 'Materials' },
    [`${B}/exports`]: { guide: 'docs/user/exports.md', names: 'Exports' },
    [`${B}/comments`]: { guide: 'docs/user/collaboration.md', names: '## Comments' },
    [`${B}/sharing`]: { guide: 'docs/user/sharing.md', names: 'Making a link' },
    [`${B}/structure`]: { guide: 'docs/user/how-to/game-structure.md', names: '**Does it hang together** page' },
};

const EXEMPT: Readonly<Record<string, string>> = {
    '/': 'the public landing page: it introduces the product and links to sign-in and to the help site itself',
    '/signout': 'a confirmation with one button; signing out is described with sessions on the Settings guide',
    '/privacy': 'a public legal page: the page is itself the document, and the help site points to it',
    '/terms': 'a public legal page: the page is itself the document',
    '/sub-processors': 'a public legal page: the page is itself the list',
    '/ai-use': 'the public statement of how the AI is used: the page is itself the document, and Your data points to it',
    [W]: 'no page of its own: it sends a member to the welcome page or the books list',
    [`${W}/settings/prose-review`]: 'an internal review of the prose checks for the operator, off in production; not an author feature',
    [`${W}/settings/pattern-catalogue-review`]: 'operator-only and off in production (8.2, D111): the owner\'s review of the story-pattern catalogue\'s readings, a 404 in every workspace but the operator\'s; not an author feature',
    [`${W}/patterns`]: 'built dark (8.2, D51, D65): a 404 while PATTERNS is off, which it is everywhere but a test server until the patterns are released; its guide, docs/user/patterns.md, comes with the release (8.H)',
    [`${B}/patterns`]: 'built dark (8.3, D51): a book\'s story plans, a 404 while PATTERNS is off, as the patterns page is; its guide, docs/user/patterns.md, comes with the release (8.H)',
    [`${B}/patterns/[planId]`]: 'built dark (8.3, D51): one story plan, a 404 while PATTERNS is off, as the plan list is; its guide comes with the release (8.H)',
    [`${W}/settings/operations`]: 'operator-only; not a customer page: the switch for the nightly injection red-team, a 404 in every workspace but the operator\'s',
    [`${B}/engine`]: 'the desktop application\'s, and not released (Phase 13.2): a 404 in the hosted service, which this help site is for; its guide comes with the first real tool',
    [`${W}/settings/tools`]: 'the desktop application\'s, and not released (Phase 13.4): a 404 in the hosted service; its guide comes with the first real tool',
    [`${B}/assets`]: 'the desktop application\'s, and not released (Phase 14.1): a 404 in the hosted service, as the Engine page is; its guide comes with the first real tool',
    [`${W}/game-studies`]: 'the desktop application\'s, and not released (Phase 17.2): a 404 in the hosted service, which keeps no evidence; its guide comes once counsel has read the rights table and studies are released',
    [`${W}/game-studies/[studyId]`]: 'the desktop application\'s, and not released (Phase 17.2): a 404 in the hosted service, as the studies list is; its guide comes with the release of studies',
    '/dev/kitchen-sink': 'a development page of the interface parts, a 404 in production',
};

function routeOf(file: string): string {
    const rel = file.replace(/^src\/app/, '').replace(/\/page\.tsx$/, '');
    const route = rel
        .split('/')
        .filter((seg) => !/^\(.*\)$/.test(seg))
        .join('/');
    return route === '' ? '/' : route;
}

const pages = repoRelativeFiles()
    .filter((f) => f.startsWith('src/app/') && f.endsWith('/page.tsx'))
    .map(routeOf)
    .sort();

const read = (repoPath: string) => fs.readFileSync(path.join(ROOT, repoPath), 'utf8');

describe('every app page has a help guide, or a reason it needs none', () => {
    it('reads a real population', () => {
        expect(pages.length).toBeGreaterThan(30);
        expect(pages).toContain(`${B}/research`);
    });

    it('each page is triaged once', () => {
        const untriaged = pages.filter((p) => !(p in PAGE_GUIDES) && !(p in EXEMPT));
        const both = pages.filter((p) => p in PAGE_GUIDES && p in EXEMPT);
        expect({ untriaged, both }).toEqual({ untriaged: [], both: [] });
    });

    it('no entry outlives its page', () => {
        const stale = [...Object.keys(PAGE_GUIDES), ...Object.keys(EXEMPT)].filter((p) => !pages.includes(p));
        expect(stale).toEqual([]);
    });

    it('every exemption says why', () => {
        expect(Object.entries(EXEMPT).filter(([, why]) => why.trim().length < 20)).toEqual([]);
    });

    it("each guide is published and still names its page", () => {
        const published: string[] = stage.publishedDocs(stage.readManifest(), stage.listRepoFolder);
        const problems: string[] = [];
        for (const [page, entry] of Object.entries(PAGE_GUIDES)) {
            for (const { guide, names } of [entry, ...(entry.forAGame ? [entry.forAGame] : [])]) {
                if (!published.includes(guide)) problems.push(`${page}: ${guide} is not published`);
                else if (!read(guide).includes(names)) problems.push(`${page}: ${guide} no longer says "${names}"`);
            }
        }
        expect(problems).toEqual([]);
    });
});

describe('the help site', () => {
    const userDocs = repoRelativeFiles().filter((f) => f.startsWith('docs/user/') && f.endsWith('.md'));

    it('publishes every page under docs/user/', () => {
        const published: string[] = stage.publishedDocs(stage.readManifest(), stage.listRepoFolder);
        expect(userDocs.length).toBeGreaterThan(20);
        expect(userDocs.filter((d) => !published.includes(d))).toEqual([]);
    });

    it('names no source path, API route, source file or permission key', () => {
        const keys = Object.entries(getPermissionsForRole('OWNER')).flatMap(([group, flags]) => Object.keys(flags).map((k) => `${group}.${k}`));
        const banned: Array<[string, RegExp]> = [
            ['a source path', /\bsrc\//],
            ['an API route', /\/api\//],
            ['a source file', /\b[\w-]+\.(?:tsx?|mjs|prisma)\b/],
            ...keys.map((k): [string, RegExp] => [`the permission key ${k}`, new RegExp(`\\b${k.replace('.', '\\.')}\\b`)]),
        ];
        const hits: string[] = [];
        for (const doc of userDocs) {
            const text = read(doc);
            for (const [what, re] of banned) if (re.test(text)) hits.push(`${doc}: ${what}`);
        }
        expect(hits).toEqual([]);
    });
});

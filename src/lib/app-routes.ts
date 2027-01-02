/**
 * The application's page routes, built per workspace: every page lives under
 * `/w/<slug>/` (an author may belong to more than one workspace later, owner
 * decision D4). The sidebar, the command palette and the identity pill all
 * read this one table. Client-safe: no imports.
 */
const bookPath = (workspaceSlug: string, bookId: string) => `/w/${encodeURIComponent(workspaceSlug)}/books/${encodeURIComponent(bookId)}`;

export const APP_ROUTES = {
    books: (workspaceSlug: string) => `/w/${encodeURIComponent(workspaceSlug)}/books`,
    /** The welcome page: a concept in one box, then the premise session (Phase 7.2, D44). */
    welcome: (workspaceSlug: string) => `/w/${encodeURIComponent(workspaceSlug)}/welcome`,
    /** A book's home: the board of element kinds. */
    book: (workspaceSlug: string, bookId: string) => `/w/${encodeURIComponent(workspaceSlug)}/books/${encodeURIComponent(bookId)}`,
    /** One bible element of a book. */
    bibleElement: (workspaceSlug: string, bookId: string, elementId: string) =>
        `/w/${encodeURIComponent(workspaceSlug)}/books/${encodeURIComponent(bookId)}/elements/${encodeURIComponent(elementId)}`,
    /** A book's interviews: resume one, see why each stopped (Phase 2.4). */
    interviews: (workspaceSlug: string, bookId: string) => `${bookPath(workspaceSlug, bookId)}/interviews`,
    /** One interview's focused page (Phase 2.4). */
    interview: (workspaceSlug: string, bookId: string, sessionId: string) => `${bookPath(workspaceSlug, bookId)}/interviews/${encodeURIComponent(sessionId)}`,
    /** One interview's proposed bible changes, reviewed field by field (Phase 2.5). */
    interviewReview: (workspaceSlug: string, bookId: string, sessionId: string) => `${bookPath(workspaceSlug, bookId)}/interviews/${encodeURIComponent(sessionId)}/review`,
    /** A book's research: briefs, runs, cited findings and the proposals they support (Phase 2.6). */
    research: (workspaceSlug: string, bookId: string) => `${bookPath(workspaceSlug, bookId)}/research`,
    /** A book's manuscript: its outline of parts, chapters and scenes (Phase 5.1). */
    manuscript: (workspaceSlug: string, bookId: string) => `${bookPath(workspaceSlug, bookId)}/manuscript`,
    /** One scene's editor (Phase 5.1). */
    scene: (workspaceSlug: string, bookId: string, sceneId: string) => `${bookPath(workspaceSlug, bookId)}/manuscript/scenes/${encodeURIComponent(sceneId)}`,
    /**
     * A scene's editor opened at a place in its text (Phase 5.H-a, a word-search result): offsets into the scene's
     * plain text, never the words searched for (a query is author text and never goes in a URL).
     */
    sceneAt: (workspaceSlug: string, bookId: string, sceneId: string, at: number, length: number) =>
        `${bookPath(workspaceSlug, bookId)}/manuscript/scenes/${encodeURIComponent(sceneId)}?at=${Math.max(0, Math.floor(at))}&len=${Math.max(0, Math.floor(length))}`,
    /** A scene's editor opened on its Card tab (the D36 addendum, decision C: a word-search result in the card). */
    sceneCard: (workspaceSlug: string, bookId: string, sceneId: string) => `${bookPath(workspaceSlug, bookId)}/manuscript/scenes/${encodeURIComponent(sceneId)}?panel=card`,
    /** A manuscript's Recently deleted parts, chapters and scenes (Phase 5.H-a, issue #71; the D36 addendum). */
    recentlyDeleted: (workspaceSlug: string, bookId: string) => `${bookPath(workspaceSlug, bookId)}/manuscript/deleted`,
    /** A book's source library: its drafts, notes and earlier books, and the series sources it draws on (Phase 4.0). */
    bookSources: (workspaceSlug: string, bookId: string) => `${bookPath(workspaceSlug, bookId)}/sources`,
    /** The facts a book's sources state, for the author to confirm (Phase 4.0, D23). */
    bookFacts: (workspaceSlug: string, bookId: string) => `${bookPath(workspaceSlug, bookId)}/facts`,
    /** A book's continuity: contradictions, promises, clues, open questions and entries that may be stale (Phase 4.2, D28). */
    continuity: (workspaceSlug: string, bookId: string) => `${bookPath(workspaceSlug, bookId)}/continuity`,
    /** A book's readiness: the stage checklists and the final checklist of its publishing path (Phase 6.1, D38). */
    readiness: (workspaceSlug: string, bookId: string) => `${bookPath(workspaceSlug, bookId)}/readiness`,
    /** A book's exports: the manuscript as DOCX, EPUB or print PDF and the bible as PDF or Markdown (Phase 6.2, D39). */
    exports: (workspaceSlug: string, bookId: string) => `${bookPath(workspaceSlug, bookId)}/exports`,
    /** A book's story plans: catalogue patterns laid over it, and what the book already satisfies (Phase 8.3, D55). */
    bookPatterns: (workspaceSlug: string, bookId: string) => `${bookPath(workspaceSlug, bookId)}/patterns`,
    /** One story plan of a book, with its check (Phase 8.3). */
    bookPatternPlan: (workspaceSlug: string, bookId: string, planId: string) => `${bookPath(workspaceSlug, bookId)}/patterns/${encodeURIComponent(planId)}`,
    /** A game's structure checks: what cannot be reached, what may be locked behind itself, what has no source (Phase 12.7, D74). */
    structure: (workspaceSlug: string, bookId: string) => `${bookPath(workspaceSlug, bookId)}/structure`,
    /** A game's engine project: its linked folders and its runs (Phase 13.2, D77). The desktop application's alone. */
    engine: (workspaceSlug: string, bookId: string) => `${bookPath(workspaceSlug, bookId)}/engine`,
    /** A game's asset files, their checks and the decisions on them (Phase 14.1, D77). The desktop application's alone. */
    assets: (workspaceSlug: string, bookId: string) => `${bookPath(workspaceSlug, bookId)}/assets`,
    /** The book's board with the form for a new ASSET entry open and a name filled in (14.6). The name is in the fragment: it is the author's text, and a fragment is sent to no server. */
    newAssetEntry: (workspaceSlug: string, bookId: string, name: string) => `${bookPath(workspaceSlug, bookId)}#${NEW_ASSET_FRAGMENT}${encodeURIComponent(name)}`,
    /** A book's submission and launch materials, each drafted from a short interview (Phase 6.3, D40). */
    materials: (workspaceSlug: string, bookId: string) => `${bookPath(workspaceSlug, bookId)}/materials`,
    /** A book's book-level interrogation: the stress test, the gap hunt and the persona panel (Phase 4.3, D29). */
    interrogate: (workspaceSlug: string, bookId: string) => `${bookPath(workspaceSlug, bookId)}/interrogate`,
    /** The workspace's series library (Phase 4.0, D26). */
    series: (workspaceSlug: string) => `/w/${encodeURIComponent(workspaceSlug)}/series`,
    /** The series library's facts (Phase 4.0, D26). */
    seriesFacts: (workspaceSlug: string) => `/w/${encodeURIComponent(workspaceSlug)}/series/facts`,
    /** One of a book's story maps (Phase 3.1): `kind` is its URL segment (`mapKindSlug`: relationship, plot, timeline). */
    storyMap: (workspaceSlug: string, bookId: string, kind: string) => `${bookPath(workspaceSlug, bookId)}/maps/${encodeURIComponent(kind)}`,
    /** A new interview, started with the setup in the query (`interviewSetupQuery`, `src/lib/interview/setup.ts`). */
    newInterview: (workspaceSlug: string, bookId: string, query: string) => `${bookPath(workspaceSlug, bookId)}/interviews/new?${query}`,
    /** The workspace's books deleted in the last 30 days (Phase 1.H; the OWNER's). */
    deletedBooks: (workspaceSlug: string) => `/w/${encodeURIComponent(workspaceSlug)}/deleted-books`,
    settings: (workspaceSlug: string) => `/w/${encodeURIComponent(workspaceSlug)}/settings`,
    /** The workspace's author bio, reused by every book's materials (Phase 6.3, D40). */
    authorBio: (workspaceSlug: string) => `/w/${encodeURIComponent(workspaceSlug)}/settings/author-bio`,
    /** Phase 5.H-b: the prose-check usefulness review (an OWNER's, behind `PROSE_REVIEW`). */
    proseReview: (workspaceSlug: string) => `/w/${encodeURIComponent(workspaceSlug)}/settings/prose-review`,
    /** Phase 8.2 (D111): the operator's review of a catalogue reading (behind PATTERN_CATALOGUE_REVIEW and PATTERNS). */
    /** Phase 8.2 (D65): the built-in story-pattern catalogue (behind PATTERNS; `patterns.view`). */
    patterns: (workspaceSlug: string) => `/w/${encodeURIComponent(workspaceSlug)}/patterns`,
    patternCatalogueReview: (workspaceSlug: string) => `/w/${encodeURIComponent(workspaceSlug)}/settings/pattern-catalogue-review`,
    /** Phase 7.1 (D43): the plan, the month's usage against it, checkout and the customer portal (the OWNER's). */
    billing: (workspaceSlug: string) => `/w/${encodeURIComponent(workspaceSlug)}/settings/billing`,
    /** Phase 7.3 (D46): the OWNER's collaborators and invitations, and the book's share links. */
    collaborators: (workspaceSlug: string) => `/w/${encodeURIComponent(workspaceSlug)}/settings/collaborators`,
    /** The operator's switch for the nightly injection red-team (2026-12-17; a 404 for every other workspace). */
    operations: (workspaceSlug: string) => `/w/${encodeURIComponent(workspaceSlug)}/settings/operations`,
    /** The programs found on this computer (Phase 13.4, D77). The desktop application's alone. */
    tools: (workspaceSlug: string) => `/w/${encodeURIComponent(workspaceSlug)}/settings/tools`,
    /** The studies of games (Phase 17.2, D81): the list and a new study. Where studies are offered, for whoever may study. */
    gameStudies: (workspaceSlug: string) => `/w/${encodeURIComponent(workspaceSlug)}/game-studies`,
    /** One study: Play, Notes, What I found, About this study (Phase 17.2). */
    gameStudy: (workspaceSlug: string, studyId: string) => `/w/${encodeURIComponent(workspaceSlug)}/game-studies/${encodeURIComponent(studyId)}`,
    /** A book's read-only share links (Phase 7.3, D46; the OWNER's). */
    bookSharing: (workspaceSlug: string, bookId: string) => `${bookPath(workspaceSlug, bookId)}/sharing`,
    /** A book's comment threads (Phase 7.3, D46). */
    bookComments: (workspaceSlug: string, bookId: string) => `${bookPath(workspaceSlug, bookId)}/comments`,
    /** The page an invitation link opens; its token travels in the fragment (`#t=…`), never to a server. */
    invite: () => '/invite',
    /** The page a share link opens, signed out; its token travels in the fragment (`#t=…`). */
    share: () => '/share',
} as const;

/**
 * The workspace slug a page path is under (`/w/<slug>/…`), or null. For
 * chrome mounted ABOVE the workspace layout's provider — the command palette
 * lives in the root providers — which therefore cannot read the workspace
 * context. Only a page the workspace layout has already admitted renders
 * under such a path, so the slug is one the viewer belongs to.
 */
export function workspaceSlugFromPath(pathname: string | null | undefined): string | null {
    const [first, second] = (pathname ?? '').split('/').filter((s) => s !== '');
    if (first !== 'w' || !second) return null;
    try {
        return decodeURIComponent(second);
    } catch {
        return null;
    }
}

/** The fragment `APP_ROUTES.newAssetEntry` writes and the board reads. */
export const NEW_ASSET_FRAGMENT = 'new-asset=';
/** The name in such a fragment, at most as long as a name is; null for any other fragment. */
export function newAssetNameIn(hash: string): string | null {
    const at = hash.startsWith('#') ? hash.slice(1) : hash;
    if (!at.startsWith(NEW_ASSET_FRAGMENT)) return null;
    try {
        return decodeURIComponent(at.slice(NEW_ASSET_FRAGMENT.length)).slice(0, 200);
    } catch {
        return null;
    }
}

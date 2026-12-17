/**
 * A context's BOOK SCOPE (issue #111): which of its workspace's books a transaction may reach. REQUIRED on every
 * `WorkspaceRequestContext` and every `WorkspaceScope` `runInWorkspaceContext` takes, so a context built, spread or
 * rebuilt without one fails `tsc` rather than reaching every book. It is one of two values:
 *
 *   - `{ kind: 'BOOKS', ids }`: exactly those books (an empty list reaches none). Anyone may narrow: `booksScope`.
 *   - `{ kind: 'ALL_BOOKS', reason }`: every book, for a closed set of reasons. Built ONLY here, by two functions,
 *     each with a closed caller list (`tests/guards/book-scope-construction.test.ts`):
 *       `fullMemberBookScope(membership)` — a membership row read from the database that names no collaborator kind
 *         (called by `memberContext` alone, which the request contexts and every member-acting job build through);
 *       `systemBookScope(reason)` — a context that acts for no person (a job's scope, the sign-up's provisioning),
 *         or, for `WORKSPACE_RESTORE`, for an OWNER the caller has just verified.
 *     The string `'ALL_BOOKS'` appears nowhere else under `src/`, so no other file can construct one (the guard).
 *
 * The database does not take the value on trust (the `book_scope` policies, `app_book_scope()`): a `'*'` bound for a
 * user who is a collaborator member of the workspace is narrowed there to that membership's granted books, and one
 * bound for a user who is not a member reaches no book. See docs/rls-workspace-isolation.md, "Book scope".
 */

/** Why a context may reach every book. Closed: a new reason is a review decision, and a caller of its own. */
export type AllBooksReason =
    /** A membership read from the database that names no collaborator kind (`memberContext`). */
    | 'FULL_MEMBER'
    /** A background job acting for the workspace and for NO person: its scope names no `userId` (refused otherwise). */
    | 'JOB'
    /** Sign-up's `bindWorkspaceInTransaction`: the account is creating the workspace it will own. */
    | 'WORKSPACE_PROVISIONING'
    /** An OWNER restoring a deleted workspace, verified by the caller before the context is opened. */
    | 'WORKSPACE_RESTORE';

/** The reasons a context that is not a member's may give. */
export type SystemAllBooksReason = Exclude<AllBooksReason, 'FULL_MEMBER'>;

export type BookScope =
    | { readonly kind: 'ALL_BOOKS'; readonly reason: AllBooksReason }
    | { readonly kind: 'BOOKS'; readonly ids: readonly string[] };

/**
 * What a book id must look like to be bound (a cuid): letters, digits, `_` and `-`. Never a comma (the setting's
 * separator) and never `*` (its every-book marker), so no id can be read as two ids or as every book.
 */
const BOOK_ID_SHAPE = /^[A-Za-z0-9_-]{1,64}$/;

/** Thrown for a scope that cannot be bound as it says. */
export class BookScopeError extends Error {
    constructor(message: string) {
        super(message);
        this.name = 'BookScopeError';
    }
}

/** Exactly these books. An id that is not a book id is refused here, before any setting is written. */
export function booksScope(ids: Iterable<string>): BookScope {
    const list = [...ids];
    for (const id of list) {
        if (typeof id !== 'string' || !BOOK_ID_SHAPE.test(id)) throw new BookScopeError('A book scope names an id that is not a book id.');
    }
    return Object.freeze({ kind: 'BOOKS' as const, ids: Object.freeze([...new Set(list)]) });
}

/** The scope that reaches no book (a context that touches no book table, such as the audit writer's). */
export const NO_BOOKS: BookScope = booksScope([]);

/**
 * A full member's scope, from its membership row AS READ FROM THE DATABASE. A collaborator kind is never "every
 * book": its scope is its grants (`memberContext`), and asking this for one is a bug, refused.
 */
export function fullMemberBookScope(membership: { collaboratorKind?: string | null }): BookScope {
    if (membership.collaboratorKind !== null && membership.collaboratorKind !== undefined) {
        throw new BookScopeError('A collaborator membership never reaches every book.');
    }
    return Object.freeze({ kind: 'ALL_BOOKS' as const, reason: 'FULL_MEMBER' as const });
}

/** Every book, for a context that acts for no person (or, `WORKSPACE_RESTORE`, a verified OWNER). */
export function systemBookScope(reason: SystemAllBooksReason): BookScope {
    return Object.freeze({ kind: 'ALL_BOOKS' as const, reason });
}

/**
 * Whether a scope reaches `bookId`. A job that acts for a member (`memberContext`) asks it of the row's book at its
 * claim: a collaborator whose grants no longer include the book is a requester who may no longer act, refused under
 * the job's own scope (the review of #111, SF3), never a claim the database silently hides from its context.
 */
export function scopeReachesBook(scope: BookScope, bookId: string): boolean {
    return scope.kind === 'ALL_BOOKS' || scope.ids.includes(bookId);
}

/** The ids a scope names, or null for every book. */
export function bookIdsIn(scope: BookScope): readonly string[] | null {
    return scope.kind === 'BOOKS' ? scope.ids : null;
}

/** The `app.book_scope` value for every book. */
export const ALL_BOOKS_SETTING = '*';

/**
 * The transaction-local `app.book_scope` the `book_scope` policies read: `'*'` for every book, else the ids joined by
 * commas (`''` for none). Re-checks the shape at run time, so a scope assembled around the types (a cast, a JSON body)
 * is refused rather than bound as something wider: an absent scope, an unknown kind or reason, and an id that is not
 * a book id each throw.
 */
export function bookScopeSetting(scope: BookScope | null | undefined, actor?: { userId?: string | null }): string {
    if (!scope || typeof scope !== 'object') throw new BookScopeError('A workspace context names no book scope.');
    if (scope.kind === 'BOOKS') {
        if (!Array.isArray(scope.ids)) throw new BookScopeError('A book scope names no list of books.');
        for (const id of scope.ids) {
            if (typeof id !== 'string' || !BOOK_ID_SHAPE.test(id)) throw new BookScopeError('A book scope names an id that is not a book id.');
        }
        return scope.ids.join(',');
    }
    if (scope.kind === 'ALL_BOOKS') {
        if (!ALL_BOOKS_REASONS.has(scope.reason)) throw new BookScopeError('An every-book scope gives no known reason.');
        // A job (and sign-up's provisioning) acts for no person: one that names a user must build its context
        // through `memberContext`, whose scope the database then holds to that person's membership.
        if (NO_PERSON_REASONS.has(scope.reason) && actor?.userId) throw new BookScopeError('A job scope names a user; build a member context instead.');
        // A full member and a restoring OWNER ARE a person: bound with none, the claim would be a no-person '*',
        // which the database trusts (the review of #111, SF2). Only JOB and WORKSPACE_PROVISIONING bind no person.
        if (!NO_PERSON_REASONS.has(scope.reason) && !actor?.userId) throw new BookScopeError('An every-book scope for a person names no user.');
        return ALL_BOOKS_SETTING;
    }
    throw new BookScopeError('A book scope of an unknown kind.');
}

const ALL_BOOKS_REASONS: ReadonlySet<string> = new Set<AllBooksReason>(['FULL_MEMBER', 'JOB', 'WORKSPACE_PROVISIONING', 'WORKSPACE_RESTORE']);

/** The every-book reasons that act for NO person (`app.user_id` is ''); every other reason must name its user. */
const NO_PERSON_REASONS: ReadonlySet<string> = new Set<AllBooksReason>(['JOB', 'WORKSPACE_PROVISIONING']);

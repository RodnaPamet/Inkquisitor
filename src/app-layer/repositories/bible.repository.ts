/**
 * The bible's elements, fields, relations and versions. Workspace-scoped:
 * every query runs inside `runInWorkspaceContext` (the `workspace_isolation`
 * policy) AND filters by `workspaceId`, and every element query by its book.
 * No authorization and no validation here: the usecases
 * (`src/app-layer/usecases/bible-*.ts`) ask permission, sanitise and check
 * values against the templates first.
 *
 * The encrypted columns (`summary`, `value`, `note`, `snapshot`,
 * `changeSummary`) are sealed and opened by the field-encryption extension;
 * this module reads and writes plaintext and never filters on them.
 */
import type { BibleElementKind, BibleElementStatus, BibleVersionSource, Prisma } from '@prisma/client';
import { isShippedKind, kindRank, UNKNOWN_KINDS } from '@/lib/bible/kinds';

type Db = Prisma.TransactionClient;

/**
 * 12.2 (D74): the element reads below leave out a row of a kind this version has no template for, so nothing past this
 * module meets one; `countUnknownKinds` says how many a reader left out. Reads by an id the caller already holds of a
 * known row, the counts of what is stored, the slugs and names taken, and the embedding's own reads see every row.
 */
const KNOWN_KIND = { kind: { notIn: [...UNKNOWN_KINDS] } } satisfies Prisma.BibleElementWhereInput;

/** Both ends of a relation are of kinds this version knows (12.2): the relation can be named and shown. */
export function relationEndsKnown(r: { from: { kind: BibleElementKind }; to: { kind: BibleElementKind } }): boolean {
    return isShippedKind(r.from.kind) && isShippedKind(r.to.kind);
}

export const ELEMENT_SELECT = {
    id: true,
    bookId: true,
    kind: true,
    name: true,
    slug: true,
    status: true,
    summary: true,
    customLabel: true,
    orderRank: true,
    createdAt: true,
    updatedAt: true,
} as const satisfies Prisma.BibleElementSelect;

/** An element as a list shows it: no encrypted column, so a page of a thousand decrypts nothing. */
export const ELEMENT_LIST_SELECT = {
    id: true,
    bookId: true,
    kind: true,
    name: true,
    slug: true,
    status: true,
    customLabel: true,
    orderRank: true,
    updatedAt: true,
} as const satisfies Prisma.BibleElementSelect;

export type ElementListRow = Prisma.BibleElementGetPayload<{ select: typeof ELEMENT_LIST_SELECT }>;

const FIELD_SELECT = { key: true, value: true, order: true, updatedAt: true } as const satisfies Prisma.BibleFieldSelect;

const RELATION_SELECT = {
    id: true,
    fromElementId: true,
    toElementId: true,
    type: true,
    note: true,
    createdAt: true,
} as const satisfies Prisma.BibleRelationSelect;

const VERSION_META_SELECT = {
    id: true,
    elementId: true,
    versionNumber: true,
    changeSummary: true,
    source: true,
    restoredFromVersion: true,
    movedInOrder: true,
    authorId: true,
    createdAt: true,
} as const satisfies Prisma.BibleEntryVersionSelect;

export interface ElementWrite {
    name?: string;
    slug?: string;
    status?: BibleElementStatus;
    summary?: string | null;
    customLabel?: string | null;
    /** A story-order rank (Phase 3.2): written by the bundle import; a move goes through `setOrderRank`. */
    orderRank?: string | null;
}

/** `listForInterview`'s order, in code: the enum's kind order, then creation, then id (12.2). */
function byKindThenCreation(a: { id: string; kind: BibleElementKind; createdAt: Date }, b: { id: string; kind: BibleElementKind; createdAt: Date }): number {
    return kindRank(a.kind) - kindRank(b.kind) || a.createdAt.getTime() - b.createdAt.getTime() || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0);
}

/** The ids `listFairByKind` keeps: one more than `take` is asked for, so a cut is known, and each kind's total with it. */
async function fairIds(db: Db, workspaceId: string, bookId: string, kinds: readonly BibleElementKind[], take: number): Promise<{ ids: string[]; truncated: boolean; cut: Array<{ kind: BibleElementKind; left: number }> }> {
    if (kinds.length === 0) return { ids: [], truncated: false, cut: [] };
    const read = await db.$queryRaw<Array<{ id: string; kind: BibleElementKind; total: number }>>`
        SELECT "id", "kind", "total" FROM (
            SELECT e."id", e."kind",
                   row_number() OVER (PARTITION BY e."kind" ORDER BY e."createdAt", e."id") AS rn,
                   (count(*) OVER (PARTITION BY e."kind"))::int AS "total"
            FROM "BibleElement" e
            WHERE e."workspaceId" = ${workspaceId} AND e."bookId" = ${bookId} AND e."kind"::text = ANY(${[...kinds]}::text[])
        ) ranked
        ORDER BY rn, "kind", "id"
        LIMIT ${take + 1}`;
    const kept = read.slice(0, take);
    const keptOf = new Map<BibleElementKind, number>();
    for (const r of kept) keptOf.set(r.kind, (keptOf.get(r.kind) ?? 0) + 1);
    const cut = [...new Map(read.map((r) => [r.kind, Number(r.total)] as const))]
        .map(([kind, total]) => ({ kind, left: total - (keptOf.get(kind) ?? 0) }))
        .filter((c) => c.left > 0)
        .sort((a, b) => kindRank(a.kind) - kindRank(b.kind));
    return { ids: kept.map((r) => r.id), truncated: read.length > take, cut };
}

export const BibleElementRepository = {
    /**
     * Serialise every save of one element: a transaction-scoped advisory
     * lock, held to commit. Two saves of the same element queue here, so each
     * reads the state the other left and takes the next version number.
     */
    async lock(db: Db, elementId: string) {
        await db.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${'bible-element:' + elementId}))`;
    },

    /**
     * Serialise every write that can give a book an element NAME — a create
     * (`createElementInTx`, the imports), a rename — with every check that
     * the book does not hold a name yet (`bookHoldsElementName`), until the
     * transaction ends (issues #39 item 5, #41 item 5). Names are compared by
     * `nameKey` (case, look-alikes, a leading article), which the database
     * cannot compute, so the guarantee is this lock rather than a unique
     * index: a check made under it reads every name a concurrent writer
     * committed before it. LOCK ORDER: take it BEFORE any element's `lock`
     * (a create locks only the element it has just inserted).
     */
    async lockNames(db: Db, bookId: string) {
        await db.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${'bible-element-names:' + bookId}))`;
    },

    /**
     * Serialise every write of one book's story order of one kind (Phase 3.2,
     * decision D22): a move computes its rank from the order's other ranks, so
     * two moves of one order queue here and each reads the rank the other
     * wrote. LOCK ORDER: take it BEFORE any element's `lock` (a move locks the
     * one element it moves after it; a bundle import takes every order lock it
     * may write first). No path takes it after an element lock.
     */
    async lockOrder(db: Db, bookId: string, kind: BibleElementKind) {
        await db.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${'bible-order:' + bookId + ':' + kind}))`;
    },

    /**
     * Every PLACED element of one book's story order (a rank set), unordered:
     * ranks are compared in code (`compareRanks`), never by a collation.
     * Served by the unique (bookId, kind, orderRank). `take` bounds it.
     */
    rankedInOrder(db: Db, workspaceId: string, bookId: string, kind: BibleElementKind, take: number) {
        return db.bibleElement.findMany({
            where: { workspaceId, bookId, kind, orderRank: { not: null } },
            select: { id: true, orderRank: true },
            take,
        });
    },

    /**
     * Give a story order's placed elements new ranks, in ONE pass (Phase 3.H,
     * a rebalance): every rank of the (book, kind) order is cleared first, so
     * a new rank never meets an old one in the unique index halfway through,
     * then each element named gets its rank. The CALLER holds the order's lock
     * and passes every placed element of the order (`ids` and `ranks` in step).
     * `updatedAt` is left alone: the author changed nothing.
     */
    async rebalanceOrder(db: Db, workspaceId: string, bookId: string, kind: BibleElementKind, ids: readonly string[], ranks: readonly string[]) {
        if (ids.length !== ranks.length) throw new RangeError('rebalanceOrder: ids and ranks differ in length');
        await db.$executeRaw`UPDATE "BibleElement" SET "orderRank" = NULL WHERE "workspaceId" = ${workspaceId} AND "bookId" = ${bookId} AND "kind"::text = ${kind} AND "orderRank" IS NOT NULL`;
        let written = 0;
        for (let i = 0; i < ids.length; i += 1_000) {
            written += await db.$executeRaw`
                UPDATE "BibleElement" AS e SET "orderRank" = v."rank"
                FROM unnest(${[...ids.slice(i, i + 1_000)]}::text[], ${[...ranks.slice(i, i + 1_000)]}::text[]) AS v("id", "rank")
                WHERE e."id" = v."id" AND e."workspaceId" = ${workspaceId} AND e."bookId" = ${bookId}`;
        }
        return written;
    },

    /** The book's entries of these kinds, by id, name and kind alone (12.7: the structure checks), oldest first, so a cut drops the newest; `take` bounds it. */
    refsOfKinds(db: Db, workspaceId: string, bookId: string, kinds: readonly BibleElementKind[], take: number) {
        return db.bibleElement.findMany({
            where: { workspaceId, bookId, kind: { in: [...kinds] } },
            orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
            take,
            select: { id: true, kind: true, name: true },
        });
    },

    /**
     * The elements of one order holding any of `ranks` (Phase 3.H, issue #50
     * item 3): the bundle import's ORDER_TAKEN check asks for the ranks it
     * would write, never reads the whole order, so no order is too long for it
     * to see a taken place. Served by the unique (bookId, kind, orderRank); at
     * most one row a rank.
     */
    holdersOfRanks(db: Db, workspaceId: string, bookId: string, kind: BibleElementKind, ranks: readonly string[]) {
        if (ranks.length === 0) return Promise.resolve([]);
        return db.bibleElement.findMany({
            where: { workspaceId, bookId, kind, orderRank: { in: [...ranks] } },
            select: { id: true, orderRank: true },
            take: ranks.length,
        });
    },

    /** Set (or clear) one element's place in its story order. */
    async setOrderRank(db: Db, workspaceId: string, bookId: string, elementId: string, orderRank: string | null) {
        const res = await db.bibleElement.updateMany({ where: { id: elementId, workspaceId, bookId }, data: { orderRank, updatedAt: new Date() } });
        return res.count;
    },

    /**
     * One page of a book's elements, by name then id (keyset: `after` is the
     * last row of the previous page), optionally of some kinds and whose name
     * contains `q` (case-insensitive, literally: `%`, `_` and backslash are escaped). `take` bounds it; ask one more than you
     * show to know whether another page follows. Served by
     * (workspaceId, bookId, kind, name) when kinds are given. `everyKind` is
     * for the name check alone (`bookHoldsElementName`): a name an entry of a
     * kind this version does not know holds is taken (12.2).
     */
    page(
        db: Db,
        workspaceId: string,
        bookId: string,
        options: { kinds?: readonly BibleElementKind[]; q?: string; after?: { name: string; id: string }; take: number; everyKind?: boolean },
    ) {
        const { kinds, q, after, take, everyKind } = options;
        return db.bibleElement.findMany({
            where: {
                workspaceId,
                bookId,
                ...(kinds ? { kind: { in: [...kinds] } } : everyKind ? {} : KNOWN_KIND),
                // `contains` is an ILIKE whose pattern Prisma does not escape: a
                // `%` or `_` the author types is a character to find, not a wildcard.
                ...(q ? { name: { contains: q.replace(/[\\%_]/g, '\\$&'), mode: 'insensitive' as const } } : {}),
                ...(after ? { OR: [{ name: { gt: after.name } }, { name: after.name, id: { gt: after.id } }] } : {}),
            },
            orderBy: [{ name: 'asc' }, { id: 'asc' }],
            take,
            select: ELEMENT_LIST_SELECT,
        });
    },

    /**
     * The first `perKind` elements of EACH kind, by name then id, in one
     * query (a window over the book's elements; the board, Phase 1.H). List
     * columns only: nothing is decrypted.
     */
    firstPerKind(db: Db, workspaceId: string, bookId: string, perKind: number): Promise<ElementListRow[]> {
        return db.$queryRaw<ElementListRow[]>`
            SELECT "id", "bookId", "kind", "name", "slug", "status", "customLabel", "orderRank", "updatedAt"
            FROM (
                SELECT e.*, row_number() OVER (PARTITION BY e."kind" ORDER BY e."name", e."id") AS rn
                FROM "BibleElement" e
                WHERE e."workspaceId" = ${workspaceId} AND e."bookId" = ${bookId} AND e."kind"::text <> ALL(${[...UNKNOWN_KINDS]}::text[])
            ) ranked
            WHERE rn <= ${perKind}
            ORDER BY "kind", "name", "id"`;
    },

    /**
     * Every element of the book with its summary, by name then id (the export's read); `take` bounds it. `everyKind`: those
     * of a kind this version does not know too (12.2), for the research egress index alone, which reads their words and
     * never shows one: a brief must be held to every word the author stored.
     */
    listForExport(db: Db, workspaceId: string, bookId: string, take: number, options: { everyKind?: boolean } = {}) {
        return db.bibleElement.findMany({ where: { workspaceId, bookId, ...(options.everyKind ? {} : KNOWN_KIND) }, orderBy: [{ name: 'asc' }, { id: 'asc' }], take, select: ELEMENT_SELECT });
    },

    /** Phase 7.3 (D46): the book's elements a share link shows — every kind but `hiddenKinds` — by name (`take`). */
    listForShare(db: Db, workspaceId: string, bookId: string, hiddenKinds: readonly BibleElementKind[], take: number) {
        return db.bibleElement.findMany({
            where: { workspaceId, bookId, kind: { notIn: [...hiddenKinds, ...UNKNOWN_KINDS] } },
            orderBy: [{ name: 'asc' }, { id: 'asc' }],
            take,
            select: { id: true, kind: true, name: true, summary: true, customLabel: true },
        });
    },

    /**
     * The book's elements as word search reads them (Phase 3.4): only the
     * columns it searches (the summary decrypted), by name. `take` bounds it;
     * ask one more to know the book was cut.
     */
    listForSearch(db: Db, workspaceId: string, bookId: string, take: number) {
        return db.bibleElement.findMany({
            where: { workspaceId, bookId, ...KNOWN_KIND },
            orderBy: [{ name: 'asc' }, { id: 'asc' }],
            take,
            // No summary (encrypted): word search reads it by stored bytes, with the fields (Phase 3.H, #48 item 1).
            select: { id: true, kind: true, name: true, customLabel: true },
        });
    },

    /**
     * Every stored byte of a book's bible an export reads (audit A-115): each element's name, custom label, summary
     * and fields, each relation's note and fields, summed as `octet_length` (a ciphertext's size, which bounds the
     * text it decrypts to; PostgreSQL answers it from a TOASTed value's header). Nothing is decrypted, so an export
     * refuses a bible too large for it before it reads one value. The fields are probed PER element and PER relation
     * by key through `LATERAL … OFFSET 0`, as `bytesForBookSearch` reads them (issue #149: a plain join's plan rests
     * on the statistics).
     */
    async storedBytesOfBook(db: Db, workspaceId: string, bookId: string): Promise<number> {
        const rows = await db.$queryRaw<Array<{ bytes: number }>>`
            SELECT (
                coalesce((
                    SELECT sum(octet_length(e."name") + coalesce(octet_length(e."customLabel"), 0) + coalesce(octet_length(e."summary"), 0) + coalesce(f."bytes", 0))
                    FROM "BibleElement" e
                    CROSS JOIN LATERAL (SELECT sum(octet_length(fi."value")) AS "bytes" FROM "BibleField" fi WHERE fi."elementId" = e."id" OFFSET 0) f
                    WHERE e."workspaceId" = ${workspaceId} AND e."bookId" = ${bookId}
                ), 0)
                + coalesce((
                    SELECT sum(coalesce(octet_length(r."note"), 0) + coalesce(f."bytes", 0))
                    FROM "BibleRelation" r
                    CROSS JOIN LATERAL (SELECT sum(octet_length(fi."value")) AS "bytes" FROM "BibleRelationField" fi WHERE fi."relationId" = r."id" OFFSET 0) f
                    WHERE r."workspaceId" = ${workspaceId} AND r."bookId" = ${bookId}
                ), 0)
            )::float8 AS "bytes"`;
        return Number(rows[0]?.bytes ?? 0);
    },

    /**
     * Each element's stored summary bytes (Phase 3.H): `octet_length` of the
     * ciphertext, which bounds the text it decrypts to; nothing decrypted. An
     * element with no summary is absent.
     */
    async summaryBytesForSearch(db: Db, workspaceId: string, elementIds: readonly string[]): Promise<Map<string, number>> {
        if (elementIds.length === 0) return new Map();
        const rows = await db.$queryRaw<Array<{ id: string; bytes: number }>>`
            SELECT "id", octet_length("summary")::float8 AS "bytes"
            FROM "BibleElement"
            WHERE "workspaceId" = ${workspaceId} AND "id" = ANY(${[...elementIds]}::text[]) AND "summary" IS NOT NULL`;
        return new Map(rows.map((r) => [r.id, Number(r.bytes)]));
    },

    /** Some elements' summaries, decrypted (word search reads them a byte-bounded chunk at a time). */
    summariesForSearch(db: Db, workspaceId: string, bookId: string, elementIds: readonly string[]) {
        if (elementIds.length === 0) return Promise.resolve([]);
        return db.bibleElement.findMany({
            where: { workspaceId, bookId, id: { in: [...elementIds] } },
            select: { id: true, summary: true },
            take: elementIds.length,
        });
    },

    /**
     * Phase 7.2 (D44): the book's oldest element of `kind` that stores nothing for the field `key` — the element a
     * session reminder names. Its id and NAME only (the name is the one author text an email carries).
     */
    async firstWithoutField(db: Db, workspaceId: string, bookId: string, kind: BibleElementKind, key: string): Promise<{ id: string; name: string } | null> {
        const rows = await db.$queryRaw<Array<{ id: string; name: string }>>`
            SELECT e."id", e."name"
              FROM "BibleElement" e
             WHERE e."workspaceId" = ${workspaceId} AND e."bookId" = ${bookId} AND e."kind"::text = ${kind}
               AND NOT EXISTS (SELECT 1 FROM "BibleField" f
                                WHERE f."workspaceId" = e."workspaceId" AND f."elementId" = e."id" AND f."key" = ${key})
             ORDER BY e."createdAt" ASC, e."id" ASC
             LIMIT 1`;
        return rows[0] ?? null;
    },

    /** Every entry the book holds, of any kind (one this version does not know included): "does it hold anything at all" (12.9). */
    countAll(db: Db, workspaceId: string, bookId: string): Promise<number> {
        return db.bibleElement.count({ where: { workspaceId, bookId } });
    },

    /** How many elements the book holds of each kind (an aggregate: no row is read out). */
    async countByKind(db: Db, workspaceId: string, bookId: string): Promise<Map<BibleElementKind, number>> {
        const rows = await db.bibleElement.groupBy({ by: ['kind'], where: { workspaceId, bookId }, _count: { _all: true } });
        return new Map(rows.map((r) => [r.kind, r._count._all]));
    },

    /**
     * The elements an interview questions (Phase 2.2): the book's elements,
     * optionally of one kind, in kind order and then creation order (the
     * order a session asks about them). `take` bounds it; ask one more to
     * know the scope was cut. With the summary (encrypted): the prompt reads it.
     * A BOOK's read: a game's is `listFairByKind` (`readElementsUnderCap` chooses).
     */
    listForInterview(db: Db, workspaceId: string, bookId: string, options: { kind?: BibleElementKind; take: number }) {
        return db.bibleElement.findMany({
            where: { workspaceId, bookId, ...(options.kind ? { kind: options.kind } : {}) },
            orderBy: [{ kind: 'asc' }, { createdAt: 'asc' }, { id: 'asc' }],
            take: options.take,
            select: ELEMENT_SELECT,
        });
    },

    /**
     * The book's element ids and names in `listForInterview`'s order, and nothing encrypted: what a fact's subject or
     * object is linked to by name (the draft reading, audit A-47). `take` bounds it; ask one more to know it was cut.
     */
    listNamesForLinking(db: Db, workspaceId: string, bookId: string, take: number) {
        return db.bibleElement.findMany({
            where: { workspaceId, bookId },
            orderBy: [{ kind: 'asc' }, { createdAt: 'asc' }, { id: 'asc' }],
            take,
            select: { id: true, name: true },
        });
    },

    /**
     * A GAME's elements under a bound, a fair share per kind (12.2). The two reads above take the first `take` in kind
     * order, and a game's asset list can fill them before one character is reached; here every kind's first element
     * comes before any kind's second, so a kind is cut only once each of the others has had as many. `kinds` are the
     * kinds the caller can read. The database answers ids alone (nothing encrypted is read raw); the rows are then read
     * by id, and put back into the order those two reads give (kind, then creation).
     *
     * `cut` says how many of each kind were left out. Every kind the book holds is counted while `take` is at least the
     * number of kinds, as every caller's is: the first element of each comes first.
     */
    async listFairByKind(
        db: Db,
        workspaceId: string,
        bookId: string,
        kinds: readonly BibleElementKind[],
        take: number,
    ): Promise<{ rows: Array<Prisma.BibleElementGetPayload<{ select: typeof ELEMENT_SELECT }>>; truncated: boolean; cut: Array<{ kind: BibleElementKind; left: number }> }> {
        const ranked = await fairIds(db, workspaceId, bookId, kinds, take);
        const rows = ranked.ids.length === 0 ? [] : await db.bibleElement.findMany({ where: { workspaceId, bookId, id: { in: ranked.ids } }, take: ranked.ids.length, select: ELEMENT_SELECT });
        return { rows: rows.sort(byKindThenCreation), truncated: ranked.truncated, cut: ranked.cut };
    },

    /** `listFairByKind` as ids and names, nothing encrypted (the draft reading's linking; `listNamesForLinking` for a game). */
    async listFairNames(db: Db, workspaceId: string, bookId: string, kinds: readonly BibleElementKind[], take: number): Promise<Array<{ id: string; name: string }>> {
        const ranked = await fairIds(db, workspaceId, bookId, kinds, take);
        const rows =
            ranked.ids.length === 0 ? [] : await db.bibleElement.findMany({ where: { workspaceId, bookId, id: { in: ranked.ids } }, take: ranked.ids.length, select: { id: true, name: true, kind: true, createdAt: true } });
        return rows.sort(byKindThenCreation).map((r) => ({ id: r.id, name: r.name }));
    },

    /** Some elements of the book with their summaries (an interview's related elements, Phase 2.2). */
    listByIds(db: Db, workspaceId: string, bookId: string, ids: readonly string[]) {
        if (ids.length === 0) return Promise.resolve([]);
        return db.bibleElement.findMany({ where: { workspaceId, bookId, id: { in: [...ids] }, ...KNOWN_KIND }, orderBy: [{ kind: 'asc' }, { name: 'asc' }], take: ids.length, select: ELEMENT_SELECT });
    },

    /**
     * The names and kinds of these entries of the book (12.3: the atoms of a condition); an id the book does not hold is
     * not answered. EVERY kind is read, one this version does not know too (12.2): left out, the atom would read as an
     * entry that was deleted, and the condition as broken.
     */
    namesByIds(db: Db, workspaceId: string, bookId: string, ids: readonly string[]) {
        return db.bibleElement.findMany({ where: { workspaceId, bookId, id: { in: [...ids] } }, take: ids.length, select: { id: true, name: true, kind: true, slug: true } });
    },

    /** An element of a LIVE book, of a known kind: an element of a deleted book (Phase 1.H) is not found. */
    find(db: Db, workspaceId: string, bookId: string, elementId: string) {
        return db.bibleElement.findFirst({ where: { id: elementId, workspaceId, bookId, ...KNOWN_KIND, book: { deletedAt: null } }, select: ELEMENT_SELECT });
    },

    /** 12.2: the live book holds this element, of a kind this version does not know (`find` answers null for it). */
    async isOfUnknownKind(db: Db, workspaceId: string, bookId: string, elementId: string): Promise<boolean> {
        if (UNKNOWN_KINDS.length === 0) return false;
        return (await db.bibleElement.count({ where: { id: elementId, workspaceId, bookId, kind: { in: [...UNKNOWN_KINDS] }, book: { deletedAt: null } } })) > 0;
    },

    /** 12.2: the ids of the book's elements of a kind this version does not know (word search leaves their relations out). */
    async idsOfUnknownKinds(db: Db, workspaceId: string, bookId: string, take: number): Promise<Set<string>> {
        if (UNKNOWN_KINDS.length === 0) return new Set();
        const rows = await db.bibleElement.findMany({ where: { workspaceId, bookId, kind: { in: [...UNKNOWN_KINDS] } }, select: { id: true }, take });
        return new Set(rows.map((r) => r.id));
    },

    /** 12.2: how many of the book's elements are of a kind this version does not know (what its readers left out). */
    countUnknownKinds(db: Db, workspaceId: string, bookId: string): Promise<number> {
        if (UNKNOWN_KINDS.length === 0) return Promise.resolve(0);
        return db.bibleElement.count({ where: { workspaceId, bookId, kind: { in: [...UNKNOWN_KINDS] } } });
    },

    /** The book's elements holding any of `slugs` (an import's lookup, Phase 1.3). */
    findBySlugs(db: Db, workspaceId: string, bookId: string, slugs: readonly string[]) {
        if (slugs.length === 0) return Promise.resolve([]);
        return db.bibleElement.findMany({ where: { workspaceId, bookId, slug: { in: [...slugs] } }, select: ELEMENT_SELECT, take: slugs.length });
    },

    /** The kind of each of `ids` the book holds, whatever the kind (12.2: what an interview's start asks before it reads one). */
    async kindsOf(db: Db, workspaceId: string, bookId: string, ids: readonly string[]): Promise<Map<string, BibleElementKind>> {
        if (ids.length === 0) return new Map();
        const rows = await db.bibleElement.findMany({ where: { workspaceId, bookId, id: { in: [...ids] } }, select: { id: true, kind: true }, take: ids.length });
        return new Map(rows.map((r) => [r.id, r.kind]));
    },

    /** An element of the workspace, whatever its book (to tell "another book" from "no such element"). */
    findInWorkspace(db: Db, workspaceId: string, elementId: string) {
        return db.bibleElement.findFirst({ where: { id: elementId, workspaceId }, select: { id: true, bookId: true, kind: true } });
    },

    /** Which of `slugs` elements of the book already hold. */
    async slugsTaken(db: Db, workspaceId: string, bookId: string, slugs: readonly string[]) {
        const rows = await db.bibleElement.findMany({
            where: { workspaceId, bookId, slug: { in: [...slugs] } },
            select: { slug: true },
            take: slugs.length,
        });
        return new Set(rows.map((r) => r.slug));
    },

    slugTaken(db: Db, workspaceId: string, bookId: string, slug: string, exceptElementId?: string) {
        return db.bibleElement
            .findFirst({ where: { workspaceId, bookId, slug, ...(exceptElementId ? { id: { not: exceptElementId } } : {}) }, select: { id: true } })
            .then((r) => r !== null);
    },

    create(
        db: Db,
        workspaceId: string,
        bookId: string,
        data: {
            kind: BibleElementKind;
            name: string;
            slug: string;
            status?: BibleElementStatus;
            summary?: string | null;
            customLabel?: string | null;
            orderRank?: string | null;
        },
    ) {
        return db.bibleElement.create({ data: { ...data, workspaceId, bookId }, select: ELEMENT_SELECT });
    },

    async update(db: Db, workspaceId: string, bookId: string, elementId: string, data: ElementWrite) {
        const res = await db.bibleElement.updateMany({ where: { id: elementId, workspaceId, bookId }, data });
        return res.count;
    },

    /** Mark the element changed (a fields-only save moves its `updatedAt`). */
    async touch(db: Db, workspaceId: string, bookId: string, elementId: string) {
        await db.bibleElement.updateMany({ where: { id: elementId, workspaceId, bookId }, data: { updatedAt: new Date() } });
    },

    async remove(db: Db, workspaceId: string, bookId: string, elementId: string) {
        const res = await db.bibleElement.deleteMany({ where: { id: elementId, workspaceId, bookId } });
        return res.count;
    },
};

export const BibleFieldRepository = {
    listForElement(db: Db, workspaceId: string, elementId: string) {
        return db.bibleField.findMany({ where: { workspaceId, elementId }, orderBy: [{ order: 'asc' }, { key: 'asc' }], take: 200, select: FIELD_SELECT });
    },

    /** The stored fields of every element asked for (an export's read, Phase 1.3). Bounded by the elements asked for times `perElement`. */
    listForElements(db: Db, workspaceId: string, elementIds: readonly string[], perElement: number) {
        if (elementIds.length === 0) return Promise.resolve([]);
        return db.bibleField.findMany({
            where: { workspaceId, elementId: { in: [...elementIds] } },
            orderBy: [{ elementId: 'asc' }, { order: 'asc' }, { key: 'asc' }],
            select: { elementId: true, key: true, value: true },
            take: elementIds.length * perElement,
        });
    },

    /**
     * How many stored bytes the fields word search would read hold, per
     * element (Phase 3.4): the sum of each value's `octet_length` (the
     * ciphertext's size, which bounds the plain text it decrypts to), every key
     * but `skipKeys`. Nothing is decrypted, and PostgreSQL answers the length
     * of a TOASTed value from its header without reading it. Elements with no
     * such field are absent. One row per element asked for, at most.
     */
    async storedBytesForSearch(db: Db, workspaceId: string, elementIds: readonly string[], skipKeys: readonly string[]): Promise<Map<string, number>> {
        if (elementIds.length === 0) return new Map();
        const rows = await db.$queryRaw<Array<{ elementId: string; bytes: number }>>`
            SELECT "elementId", sum(octet_length("value"))::float8 AS "bytes"
            FROM "BibleField"
            WHERE "workspaceId" = ${workspaceId}
              AND "elementId" = ANY(${[...elementIds]}::text[])
              AND NOT ("key" = ANY(${[...skipKeys]}::text[]))
            GROUP BY "elementId"`;
        return new Map(rows.map((r) => [r.elementId, Number(r.bytes)]));
    },

    /**
     * The stored fields of some elements that word search reads (Phase 3.4):
     * every key but `skipKeys` (keys that hold no text in any template, so
     * their values need not be decrypted). Bounded by the elements asked for
     * times `perElement`.
     */
    listForSearch(db: Db, workspaceId: string, elementIds: readonly string[], perElement: number, skipKeys: readonly string[]) {
        if (elementIds.length === 0) return Promise.resolve([]);
        return db.bibleField.findMany({
            where: { workspaceId, elementId: { in: [...elementIds] }, ...(skipKeys.length > 0 ? { key: { notIn: [...skipKeys] } } : {}) },
            select: { elementId: true, key: true, value: true },
            take: elementIds.length * perElement,
        });
    },

    /** One key's stored value for some elements (a beat's act, Phase 3.H): at most one row each. */
    valuesOfKey(db: Db, workspaceId: string, elementIds: readonly string[], key: string) {
        if (elementIds.length === 0) return Promise.resolve([]);
        return db.bibleField.findMany({
            where: { workspaceId, elementId: { in: [...elementIds] }, key },
            select: { elementId: true, value: true },
            take: elementIds.length,
        });
    },

    /**
     * The stored values of these keys for these entries (12.7: the structure checks), by the ids alone and with no join: the
     * planner answers it from the entries' own index whatever it knows of the tables, where a join to the entries went
     * quadratic over a game written a minute ago. An entry holds a key once, so the ids times the keys bound it.
     */
    valuesOfKeys(db: Db, workspaceId: string, elementIds: readonly string[], keys: readonly string[]) {
        return db.bibleField.findMany({
            where: { workspaceId, elementId: { in: [...elementIds] }, key: { in: [...keys] } },
            select: { elementId: true, key: true, value: true },
            take: elementIds.length * keys.length,
        });
    },

    /**
     * The stored values of these keys over the book's entries of these kinds (12.4: every condition a game's entries hold),
     * each with its entry's name. In id order; `take` bounds it. No key, no query.
     */
    async listOfKeys(db: Db, workspaceId: string, bookId: string, kinds: readonly BibleElementKind[], keys: readonly string[], take: number) {
        if (keys.length === 0 || kinds.length === 0) return [];
        return db.bibleField.findMany({
            where: { workspaceId, key: { in: [...keys] }, element: { workspaceId, bookId, kind: { in: [...kinds] } } },
            orderBy: [{ elementId: 'asc' }, { key: 'asc' }],
            take,
            select: { elementId: true, key: true, value: true, element: { select: { name: true, kind: true } } },
        });
    },

    /**
     * Which keys each element has a stored value for (no values: nothing is
     * decrypted). Bounded by the elements asked for times `perElement`.
     */
    keysForElements(db: Db, workspaceId: string, elementIds: readonly string[], perElement: number) {
        if (elementIds.length === 0) return Promise.resolve([]);
        return db.bibleField.findMany({
            where: { workspaceId, elementId: { in: [...elementIds] } },
            select: { elementId: true, key: true },
            take: elementIds.length * perElement,
        });
    },

    /**
     * How many of the book's elements of each kind have a stored value under
     * each key: an aggregate in the database (the board's completeness,
     * Phase 1.H), so nothing is decrypted and no field row is read out.
     *
     * The fields are read PER ELEMENT, through the (workspaceId, elementId)
     * index: the `LATERAL … OFFSET 0` keeps the planner from flattening the
     * subquery into a plain join. As a plain join its plan rested on the
     * statistics: for a book they did not yet know (a large import, before
     * autoanalyze), the book's elements were estimated at one row, and the
     * planner chose a nested loop that scanned EVERY field of the workspace
     * once per element — quadratic, 400 ms for 400 elements and growing with
     * the square of the book. Read this way it is one index probe per
     * element, whatever the estimate (the load test analyzes before seeding
     * to hold it to that).
     */
    async filledKeysByKind(db: Db, workspaceId: string, bookId: string): Promise<Array<{ kind: BibleElementKind; key: string; n: number }>> {
        return db.$queryRaw<Array<{ kind: BibleElementKind; key: string; n: number }>>`
            SELECT e."kind" AS "kind", f."key" AS "key", count(*)::int AS "n"
            FROM "BibleElement" e
            CROSS JOIN LATERAL (
                SELECT fi."key" FROM "BibleField" fi
                WHERE fi."workspaceId" = e."workspaceId" AND fi."elementId" = e."id"
                OFFSET 0
            ) f
            WHERE e."workspaceId" = ${workspaceId} AND e."bookId" = ${bookId}
            GROUP BY e."kind", f."key"`;
    },

    /** Set one field's stored value (JSON), creating its row if it has none. */
    upsert(db: Db, workspaceId: string, elementId: string, field: { key: string; value: string; order: number }) {
        return db.bibleField.upsert({
            where: { elementId_key: { elementId, key: field.key } },
            create: { workspaceId, elementId, key: field.key, value: field.value, order: field.order },
            update: { value: field.value, order: field.order },
            select: { key: true },
        });
    },

    async removeKeys(db: Db, workspaceId: string, elementId: string, keys: readonly string[]) {
        if (keys.length === 0) return 0;
        const res = await db.bibleField.deleteMany({ where: { workspaceId, elementId, key: { in: [...keys] } } });
        return res.count;
    },
};

export const BibleRelationRepository = {
    /**
     * Phase 3.3 (D24): the relation's transaction-scoped advisory lock, held to
     * commit. Every save of a relation's fields, and the version it records,
     * runs under it, so two saves of one relation queue and take consecutive
     * version numbers. LOCK ORDER: after any element lock a path holds (a
     * relation's save takes no element lock after it).
     */
    async lock(db: Db, relationId: string) {
        await db.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${'bible-relation:' + relationId}))`;
    },

    /** One relation with its two ends' kinds and names (the relation fields' reads and writes, Phase 3.3); null when an end is of an unknown kind (12.2). */
    async findWithEnds(db: Db, workspaceId: string, bookId: string, relationId: string) {
        const row = await db.bibleRelation.findFirst({
            where: { id: relationId, workspaceId, bookId },
            select: {
                ...RELATION_SELECT,
                symmetric: true,
                from: { select: { id: true, kind: true, name: true, slug: true } },
                to: { select: { id: true, kind: true, name: true, slug: true } },
            },
        });
        return row && relationEndsKnown(row) ? row : null;
    },

    /** The book's links of these types by their ends alone (12.7: the structure checks), oldest first, so a cut drops the newest; `take` bounds it. */
    endsOfTypes(db: Db, workspaceId: string, bookId: string, types: readonly string[], take: number) {
        return db.bibleRelation.findMany({
            where: { workspaceId, bookId, type: { in: [...types] } },
            orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
            take,
            select: { id: true, type: true, fromElementId: true, toElementId: true },
        });
    },

    /** The kinds at the ends of these relations of the book, whatever they are (12.2: what an interview's start asks before it reads one). */
    async endKindsOf(db: Db, workspaceId: string, bookId: string, ids: readonly string[]): Promise<BibleElementKind[]> {
        if (ids.length === 0) return [];
        const rows = await db.bibleRelation.findMany({ where: { workspaceId, bookId, id: { in: [...ids] } }, select: { from: { select: { kind: true } }, to: { select: { kind: true } } }, take: ids.length });
        return rows.flatMap((r) => [r.from.kind, r.to.kind]);
    },

    /** Several relations of the book with their ends (an interview's scope, Phase 3.3); bounded by the ids asked for. One with an end of an unknown kind is left out (12.2). */
    async listByIdsWithEnds(db: Db, workspaceId: string, bookId: string, ids: readonly string[]) {
        if (ids.length === 0) return [];
        const rows = await db.bibleRelation.findMany({
            where: { workspaceId, bookId, id: { in: [...ids] } },
            orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
            take: ids.length,
            select: {
                ...RELATION_SELECT,
                symmetric: true,
                from: { select: { id: true, kind: true, name: true, slug: true } },
                to: { select: { id: true, kind: true, name: true, slug: true } },
            },
        });
        return rows.filter(relationEndsKnown);
    },

    /** The book's relations whose two ends are both among `elementIds` (a selection's relations, Phase 3.3), oldest first; `take` bounds it. */
    listBetween(db: Db, workspaceId: string, bookId: string, elementIds: readonly string[], take: number) {
        if (elementIds.length < 2) return Promise.resolve([]);
        return db.bibleRelation.findMany({
            where: { workspaceId, bookId, fromElementId: { in: [...elementIds] }, toElementId: { in: [...elementIds] } },
            orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
            take,
            select: { id: true, fromElementId: true, toElementId: true, type: true, symmetric: true },
        });
    },

    /**
     * Relations touching the element, from either end, oldest first; `take` bounds it. One whose other end is of an
     * unknown kind is among them (12.2): the element page counts it (`relationEndsKnown`), every other caller drops it.
     * `endKinds`: only relations with both ends of these kinds, so what the caller cannot use never fills the bound (12.4).
     */
    listForElement(db: Db, workspaceId: string, bookId: string, elementId: string, take: number, options: { endKinds?: readonly BibleElementKind[] } = {}) {
        const ends = options.endKinds ? { kind: { in: [...options.endKinds] } } : null;
        return db.bibleRelation.findMany({
            where: { workspaceId, bookId, OR: [{ fromElementId: elementId }, { toElementId: elementId }], ...(ends ? { from: ends, to: ends } : {}) },
            orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
            take,
            select: {
                ...RELATION_SELECT,
                from: { select: { id: true, kind: true, name: true, slug: true } },
                to: { select: { id: true, kind: true, name: true, slug: true } },
            },
        });
    },

    find(db: Db, workspaceId: string, bookId: string, relationId: string) {
        return db.bibleRelation.findFirst({ where: { id: relationId, workspaceId, bookId }, select: RELATION_SELECT });
    },

    /** Every relation of the book, with its ends' slugs (an export's read, Phase 1.3); `take` bounds it. */
    /**
     * Phase 7.3 (D46): the relations between two of `elementIds` (a share link's shown elements), oldest first, the
     * note selected only when `withNote` (an encrypted column the link may not show is never decrypted).
     */
    listForShare(db: Db, workspaceId: string, bookId: string, elementIds: readonly string[], withNote: boolean, take: number) {
        if (elementIds.length === 0) return Promise.resolve([]);
        const ids = [...elementIds];
        return db.bibleRelation.findMany({
            where: { workspaceId, bookId, fromElementId: { in: ids }, toElementId: { in: ids } },
            orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
            take,
            select: { id: true, fromElementId: true, toElementId: true, type: true, note: withNote },
        });
    },

    /**
     * Phase 7.3 (D46 answer 3): the relations a shared map draws, by id, with their notes and their declaring end's
     * kind — read only for a link made with relation notes, and only within the shared book.
     */
    async listForShareByIds(db: Db, workspaceId: string, bookId: string, ids: readonly string[], take: number) {
        if (ids.length === 0) return [];
        const rows = await db.bibleRelation.findMany({
            where: { workspaceId, bookId, id: { in: [...ids] } },
            orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
            take,
            select: { id: true, type: true, note: true, from: { select: { kind: true } } },
        });
        return rows.map((r) => ({ id: r.id, type: r.type, note: r.note, fromKind: r.from.kind }));
    },

    /** How many relations the book holds, counted up to `upTo` and one more (a build's size, before anything is read). */
    async countForBook(db: Db, workspaceId: string, bookId: string, upTo: number): Promise<number> {
        const rows = await db.$queryRaw<Array<{ n: number }>>`
            SELECT count(*)::int AS "n" FROM (SELECT 1 FROM "BibleRelation" WHERE "workspaceId" = ${workspaceId} AND "bookId" = ${bookId} LIMIT ${upTo + 1}) r`;
        return Number(rows[0]?.n ?? 0);
    },

    listForBook(db: Db, workspaceId: string, bookId: string, take: number) {
        return db.bibleRelation.findMany({
            where: { workspaceId, bookId },
            orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
            take,
            select: {
                ...RELATION_SELECT,
                from: { select: { slug: true } },
                to: { select: { slug: true } },
            },
        });
    },

    /**
     * The book's relations that carry a note, the note decrypted, oldest
     * first, for word search (Phase 3.4). Only whether a note is set is asked
     * of the database, never what it says. `take` bounds it.
     */
    /**
     * The book's relations that hold a note, with the note's stored bytes and
     * not the note (Phase 3.H, #48 item 1: word search decrypts notes a
     * byte-bounded chunk at a time). In creation order; `take` bounds it.
     */
    async noteBytesForBook(db: Db, workspaceId: string, bookId: string, take: number): Promise<Array<{ id: string; fromElementId: string; toElementId: string; bytes: number }>> {
        const rows = await db.$queryRaw<Array<{ id: string; fromElementId: string; toElementId: string; bytes: number }>>`
            SELECT "id", "fromElementId", "toElementId", octet_length("note")::float8 AS "bytes"
            FROM "BibleRelation"
            WHERE "workspaceId" = ${workspaceId} AND "bookId" = ${bookId} AND "note" IS NOT NULL
            ORDER BY "createdAt" ASC, "id" ASC
            LIMIT ${take}`;
        return rows.map((r) => ({ ...r, bytes: Number(r.bytes) }));
    },

    /** Some relations' notes, decrypted. */
    notesByIds(db: Db, workspaceId: string, bookId: string, ids: readonly string[]) {
        if (ids.length === 0) return Promise.resolve([]);
        return db.bibleRelation.findMany({
            where: { workspaceId, bookId, id: { in: [...ids] } },
            select: { id: true, note: true },
            take: ids.length,
        });
    },

    /** The relation from `from` to `to` of this type, as stored (one direction). */
    findExact(db: Db, workspaceId: string, bookId: string, from: string, to: string, type: string) {
        return db.bibleRelation.findFirst({
            where: { workspaceId, bookId, fromElementId: from, toElementId: to, type },
            select: { id: true, fromElementId: true, toElementId: true, note: true },
        });
    },

    /**
     * The links of these types at either end of one element (12.3: what opens it), oldest first with the id to settle a
     * tie; a caller asks for one past its bound to know it was cut.
     */
    openingLinks(db: Db, workspaceId: string, bookId: string, elementId: string, types: readonly string[], take: number) {
        return db.bibleRelation.findMany({
            where: { workspaceId, bookId, type: { in: [...types] }, OR: [{ fromElementId: elementId }, { toElementId: elementId }] },
            select: { type: true, fromElementId: true, toElementId: true },
            orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
            take,
        });
    },

    /**
     * The SYMMETRIC relation between the two elements of this type, in either
     * direction (only a symmetric row: a directed one of the same key is
     * another fact). The key alone names the declaration: no two kinds may
     * each hold one key between the same two elements
     * (`relationLookupCollisions`, checked when the templates load).
     */
    findPair(db: Db, workspaceId: string, bookId: string, a: string, b: string, type: string) {
        return db.bibleRelation.findFirst({
            where: {
                workspaceId,
                bookId,
                type,
                symmetric: true,
                OR: [
                    { fromElementId: a, toElementId: b },
                    { fromElementId: b, toElementId: a },
                ],
            },
            select: { id: true, fromElementId: true, toElementId: true, note: true },
        });
    },

    create(
        db: Db,
        workspaceId: string,
        bookId: string,
        data: { fromElementId: string; toElementId: string; type: string; symmetric: boolean; note: string | null },
    ) {
        return db.bibleRelation.create({ data: { ...data, workspaceId, bookId }, select: RELATION_SELECT });
    },

    /** Replace a relation's note (sanitised by the caller), Phase 1.3's re-import of a changed note. */
    async updateNote(db: Db, workspaceId: string, bookId: string, relationId: string, note: string | null) {
        const res = await db.bibleRelation.updateMany({ where: { id: relationId, workspaceId, bookId }, data: { note } });
        return res.count;
    },

    async remove(db: Db, workspaceId: string, bookId: string, relationId: string) {
        const res = await db.bibleRelation.deleteMany({ where: { id: relationId, workspaceId, bookId } });
        return res.count;
    },
};

/**
 * A relation's fields (Phase 3.3, decision D24): the rows, as an element's
 * fields are, keyed by the relation type's template fields.
 */
export const BibleRelationFieldRepository = {
    listForRelation(db: Db, workspaceId: string, relationId: string) {
        return db.bibleRelationField.findMany({
            where: { workspaceId, relationId },
            orderBy: [{ order: 'asc' }, { key: 'asc' }],
            take: 50,
            select: { key: true, value: true, order: true },
        });
    },

    /**
     * The stored field values of the relations asked for, for the research egress index (D9): every row, at most
     * `take` (the caller asks one past its bound, so a cut read is a fact it holds, never a silent one).
     */
    listValuesForRelations(db: Db, workspaceId: string, relationIds: readonly string[], take: number) {
        if (relationIds.length === 0) return Promise.resolve([]);
        return db.bibleRelationField.findMany({
            where: { workspaceId, relationId: { in: [...relationIds] } },
            select: { relationId: true, key: true, value: true },
            take,
        });
    },

    /** `BibleFieldRepository.valuesOfKeys` for these links (12.7): by the ids alone, with no join. */
    valuesOfKeys(db: Db, workspaceId: string, relationIds: readonly string[], keys: readonly string[]) {
        return db.bibleRelationField.findMany({
            where: { workspaceId, relationId: { in: [...relationIds] }, key: { in: [...keys] } },
            select: { relationId: true, key: true, value: true },
            take: relationIds.length * keys.length,
        });
    },

    /** `BibleFieldRepository.listOfKeys` for the book's links of these types (12.4), each with its two ends' names. */
    async listOfKeys(db: Db, workspaceId: string, bookId: string, types: readonly string[], keys: readonly string[], take: number) {
        if (keys.length === 0 || types.length === 0) return [];
        return db.bibleRelationField.findMany({
            where: { workspaceId, key: { in: [...keys] }, relation: { workspaceId, bookId, type: { in: [...types] } } },
            orderBy: [{ relationId: 'asc' }, { key: 'asc' }],
            take,
            select: { relationId: true, key: true, value: true, relation: { select: { type: true, fromElementId: true, from: { select: { name: true, kind: true } }, to: { select: { name: true } } } } },
        });
    },

    /** The stored values of these keys of the relations asked for (12.6: what a game map's edges show): at most one row a relation and key. */
    listOfKeysForRelations(db: Db, workspaceId: string, relationIds: readonly string[], keys: readonly string[]) {
        if (relationIds.length === 0 || keys.length === 0) return Promise.resolve([]);
        return db.bibleRelationField.findMany({
            where: { workspaceId, relationId: { in: [...relationIds] }, key: { in: [...keys] } },
            select: { relationId: true, key: true, value: true },
            take: relationIds.length * keys.length,
        });
    },

    /** The stored fields of every relation asked for. Bounded by the relations asked for times `perRelation`. */
    listForRelations(db: Db, workspaceId: string, relationIds: readonly string[], perRelation: number) {
        if (relationIds.length === 0) return Promise.resolve([]);
        return db.bibleRelationField.findMany({
            where: { workspaceId, relationId: { in: [...relationIds] } },
            orderBy: [{ relationId: 'asc' }, { order: 'asc' }, { key: 'asc' }],
            select: { relationId: true, key: true, value: true },
            take: relationIds.length * perRelation,
        });
    },

    /**
     * The book's relation fields word search reads, with each value's stored
     * bytes and not the value (Phase 3.H, #48 item 1), and what search needs
     * of the relation: its ends, its type and its declaring end's kind. In
     * (relation, template order); `take` bounds it.
     *
     * The statement starts from the book's relations (filtered by workspace and
     * book) and reads each relation's fields and its declaring end PER
     * RELATION, by key, through `LATERAL … OFFSET 0` probes (issue #149).
     * Written as a plain three-way join, every table shared the constant
     * workspace id, so its plan rested on the statistics: for a book they did
     * not know yet (rows added after the last ANALYZE), each table was
     * estimated at one row and the planner chose nested loops that scanned the
     * workspace's relations and elements once per field — 6,000 fields of one
     * book took 5 s, 24 million rows read and thrown away. The `OFFSET 0` keeps
     * each probe from being flattened back into that join, and each probe
     * names ONLY its key (`relationId`, the element's `id`): given the
     * workspace too, a probe on such statistics could take a workspace-led
     * index and filter the key per row, the same scan once per field. Nothing
     * is lost by leaving the workspace out of a probe: the composite foreign
     * keys hold a relation's fields in its workspace and its ends in its book.
     * So the read is one index probe per relation and per field
     * whatever the estimate (`tests/integration/search-plan.test.ts`).
     */
    async bytesForBookSearch(
        db: Db,
        workspaceId: string,
        bookId: string,
        take: number,
    ): Promise<Array<{ relationId: string; key: string; bytes: number; fromElementId: string; toElementId: string; type: string; fromKind: string }>> {
        const rows = await db.$queryRaw<Array<{ relationId: string; key: string; bytes: number; fromElementId: string; toElementId: string; type: string; fromKind: string }>>`
            SELECT r."id" AS "relationId", f."key", f."bytes", r."fromElementId", r."toElementId", r."type", e."kind"::text AS "fromKind"
            FROM "BibleRelation" r
            CROSS JOIN LATERAL (
                SELECT fi."key", fi."order", octet_length(fi."value")::float8 AS "bytes"
                FROM "BibleRelationField" fi
                WHERE fi."relationId" = r."id"
                OFFSET 0
            ) f
            CROSS JOIN LATERAL (
                SELECT ei."kind"
                FROM "BibleElement" ei
                WHERE ei."id" = r."fromElementId"
                OFFSET 0
            ) e
            WHERE r."workspaceId" = ${workspaceId} AND r."bookId" = ${bookId}
            ORDER BY r."id" ASC, f."order" ASC
            LIMIT ${take}`;
        return rows.map((r) => ({ ...r, bytes: Number(r.bytes) }));
    },

    /**
     * The stored bytes of some relations' fields, by relation (audit A-115: a share link's budget): `octet_length`
     * of each value, nothing decrypted. A relation with no field is absent.
     */
    async storedBytesForRelations(db: Db, workspaceId: string, relationIds: readonly string[]): Promise<Map<string, number>> {
        if (relationIds.length === 0) return new Map();
        const rows = await db.$queryRaw<Array<{ relationId: string; bytes: number }>>`
            SELECT "relationId", sum(octet_length("value"))::float8 AS "bytes"
            FROM "BibleRelationField"
            WHERE "workspaceId" = ${workspaceId} AND "relationId" = ANY(${[...relationIds]}::text[])
            GROUP BY "relationId"`;
        return new Map(rows.map((r) => [r.relationId, Number(r.bytes)]));
    },

    /** Some relations' field values, decrypted (bounded by the relations asked for times `perRelation`). */
    valuesForSearch(db: Db, workspaceId: string, relationIds: readonly string[], perRelation: number) {
        if (relationIds.length === 0) return Promise.resolve([]);
        return db.bibleRelationField.findMany({
            where: { workspaceId, relationId: { in: [...relationIds] } },
            select: { relationId: true, key: true, value: true },
            take: relationIds.length * perRelation,
        });
    },

    /** Set one field's stored value (JSON), creating its row if it has none. */
    upsert(db: Db, workspaceId: string, relationId: string, field: { key: string; value: string; order: number }) {
        return db.bibleRelationField.upsert({
            where: { relationId_key: { relationId, key: field.key } },
            create: { workspaceId, relationId, key: field.key, value: field.value, order: field.order },
            update: { value: field.value, order: field.order },
            select: { key: true },
        });
    },

    async removeKeys(db: Db, workspaceId: string, relationId: string, keys: readonly string[]) {
        if (keys.length === 0) return 0;
        const res = await db.bibleRelationField.deleteMany({ where: { workspaceId, relationId, key: { in: [...keys] } } });
        return res.count;
    },
};

const RELATION_VERSION_META_SELECT = {
    id: true,
    relationId: true,
    versionNumber: true,
    changeSummary: true,
    source: true,
    sourceAnswerIds: true,
    authorId: true,
    createdAt: true,
} as const satisfies Prisma.BibleRelationVersionSelect;

/** A relation's history (Phase 3.3, D24): append-only by trigger, numbered under the relation's lock. */
export const BibleRelationVersionRepository = {
    async latestNumber(db: Db, workspaceId: string, relationId: string): Promise<number> {
        const row = await db.bibleRelationVersion.findFirst({
            where: { workspaceId, relationId },
            orderBy: { versionNumber: 'desc' },
            select: { versionNumber: true },
        });
        return row?.versionNumber ?? 0;
    },

    /** The latest version number of each relation asked for (0: none). Bounded by the relations asked for. */
    async latestNumbers(db: Db, workspaceId: string, relationIds: readonly string[]): Promise<Map<string, number>> {
        if (relationIds.length === 0) return new Map();
        const rows = await db.bibleRelationVersion.groupBy({
            by: ['relationId'],
            where: { workspaceId, relationId: { in: [...relationIds] } },
            _max: { versionNumber: true },
            orderBy: { relationId: 'asc' },
            take: relationIds.length,
        });
        return new Map(rows.map((r) => [r.relationId, r._max.versionNumber ?? 0]));
    },

    create(
        db: Db,
        workspaceId: string,
        data: {
            bookId: string;
            relationId: string;
            versionNumber: number;
            snapshot: string;
            changeSummary: string | null;
            source: BibleVersionSource;
            authorId: string;
            /** The answers an INTERVIEW version is drawn from; empty for every other source (CHECK). */
            sourceAnswerIds?: string[];
        },
    ) {
        return db.bibleRelationVersion.create({ data: { ...data, workspaceId }, select: RELATION_VERSION_META_SELECT });
    },

    /** Newest first, without the snapshots. */
    list(db: Db, workspaceId: string, bookId: string, relationId: string, take: number) {
        return db.bibleRelationVersion.findMany({
            where: { workspaceId, bookId, relationId },
            orderBy: { versionNumber: 'desc' },
            take,
            select: RELATION_VERSION_META_SELECT,
        });
    },

    find(db: Db, workspaceId: string, bookId: string, relationId: string, versionNumber: number) {
        return db.bibleRelationVersion.findFirst({
            where: { workspaceId, bookId, relationId, versionNumber },
            select: { ...RELATION_VERSION_META_SELECT, snapshot: true },
        });
    },
};

export const BibleVersionRepository = {
    async latestNumber(db: Db, workspaceId: string, elementId: string): Promise<number> {
        const row = await db.bibleEntryVersion.findFirst({
            where: { workspaceId, elementId },
            orderBy: { versionNumber: 'desc' },
            select: { versionNumber: true },
        });
        return row?.versionNumber ?? 0;
    },

    /** The newest version's id (14.1: what an asset was made for, and whether the entry has moved since); null for an entry that is gone. */
    async latestId(db: Db, workspaceId: string, elementId: string): Promise<string | null> {
        const row = await db.bibleEntryVersion.findFirst({ where: { workspaceId, elementId }, orderBy: { versionNumber: 'desc' }, select: { id: true } });
        return row?.id ?? null;
    },

    /** The latest version number of each element asked for (12.4); one with none is absent. Bounded by the elements asked for. */
    async latestNumbers(db: Db, workspaceId: string, elementIds: readonly string[]): Promise<Map<string, number>> {
        if (elementIds.length === 0) return new Map();
        const rows = await db.bibleEntryVersion.groupBy({
            by: ['elementId'],
            where: { workspaceId, elementId: { in: [...elementIds] } },
            _max: { versionNumber: true },
            orderBy: { elementId: 'asc' },
            take: elementIds.length,
        });
        return new Map(rows.map((r) => [r.elementId, r._max.versionNumber ?? 0]));
    },

    create(
        db: Db,
        workspaceId: string,
        data: {
            bookId: string;
            elementId: string;
            versionNumber: number;
            snapshot: string;
            changeSummary: string | null;
            source: BibleVersionSource;
            restoredFromVersion: number | null;
            authorId: string;
            /** The answers an INTERVIEW version is drawn from (Phase 2.5); empty for every other source (CHECK). */
            sourceAnswerIds?: string[];
            /** The findings (and proposal) a RESEARCH version is drawn from (Phase 2.6); empty for every other source (CHECK). */
            sourceFindingIds?: string[];
            sourceResearchProposalId?: string | null;
            /** The save moved the element in its story order (Phase 3.2). */
            movedInOrder?: boolean;
            /** Phase 5.3 (MANUSCRIPT): the scene the version came from. */
            sourceSceneId?: string | null;
        },
    ) {
        return db.bibleEntryVersion.create({ data: { ...data, workspaceId }, select: VERSION_META_SELECT });
    },

    /** Newest first, without the snapshots. */
    list(db: Db, workspaceId: string, bookId: string, elementId: string, options: { take: number; beforeVersion?: number }) {
        return db.bibleEntryVersion.findMany({
            where: { workspaceId, bookId, elementId, ...(options.beforeVersion ? { versionNumber: { lt: options.beforeVersion } } : {}) },
            orderBy: { versionNumber: 'desc' },
            take: options.take,
            select: VERSION_META_SELECT,
        });
    },

    find(db: Db, workspaceId: string, bookId: string, elementId: string, versionNumber: number) {
        return db.bibleEntryVersion.findFirst({
            where: { workspaceId, bookId, elementId, versionNumber },
            select: { ...VERSION_META_SELECT, snapshot: true },
        });
    },
};

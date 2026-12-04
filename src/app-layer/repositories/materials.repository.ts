/**
 * The materials' tables (Phase 6.3, D40): a book's material answers and versions, its per-agent query letter
 * variants, and the workspace's author bio answers and versions. Every query filters by workspace (and the RLS
 * policies hold it again); every list is bounded. Author text (answers, a version's items, an agent's name and
 * personal line) is encrypted by the extension; its writers sanitise first (`src/lib/materials/storage.ts`,
 * `encrypted-field-sanitiser-coverage`). Answers and versions are append-only (trigger `material_append_only`).
 */
import type { Prisma } from '@prisma/client';
import type { PrismaTx } from '@/lib/db/rls-middleware';
import { MATERIAL_QUESTIONS, type MaterialKind, type MaterialOrigin } from '@/lib/materials/vocabulary';

type Db = PrismaTx;

/** The question keys of every kind: the bound on a "latest answer of each question" read. */
const QUESTION_KEYS_MAX = Object.values(MATERIAL_QUESTIONS).reduce((n, qs) => n + qs.length, 0);

export interface AnswerRow {
    id: string;
    kind: string;
    questionKey: string;
    revision: number;
    text: string;
    createdAt: Date;
}

const ANSWER_SELECT = { id: true, kind: true, questionKey: true, revision: true, text: true, createdAt: true } as const;

const VERSION_META_SELECT = { id: true, kind: true, versionNumber: true, origin: true, baseVersion: true, promptVersion: true, costMicroUsd: true, refusals: true, createdAt: true } as const;
const VERSION_SELECT = { ...VERSION_META_SELECT, content: true } as const;
export type MaterialVersionMeta = Prisma.MaterialVersionGetPayload<{ select: typeof VERSION_META_SELECT }>;
export type MaterialVersionRow = Prisma.MaterialVersionGetPayload<{ select: typeof VERSION_SELECT }>;

export interface VersionWrite {
    versionNumber: number;
    origin: MaterialOrigin;
    content: string;
    baseVersion: number | null;
    promptVersion: string | null;
    costMicroUsd: number;
    refusals: Prisma.InputJsonValue | undefined;
    createdById: string;
}

/** A material's writes run under its lock (`material:<bookId>:<kind>`), the bio's under the workspace's. */
export const MaterialLocks = {
    async lockMaterial(db: Db, bookId: string, kind: MaterialKind): Promise<void> {
        await db.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${'material:' + bookId + ':' + kind}))`;
    },
    async lockAuthorBio(db: Db, workspaceId: string): Promise<void> {
        await db.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${'author-bio:' + workspaceId}))`;
    },
};

// ─── A book's materials ────────────────────────────────────────────

export const MaterialAnswerRepository = {
    /** The latest revision of each answered question of a book (one kind, or all), empty texts included. */
    async latest(db: Db, workspaceId: string, bookId: string, kind?: MaterialKind): Promise<AnswerRow[]> {
        const groups = await db.materialAnswer.groupBy({
            by: ['kind', 'questionKey'],
            where: { workspaceId, bookId, ...(kind ? { kind } : {}) },
            _max: { revision: true },
            orderBy: [{ kind: 'asc' }, { questionKey: 'asc' }],
            take: QUESTION_KEYS_MAX,
        });
        if (groups.length === 0) return [];
        return db.materialAnswer.findMany({
            where: { workspaceId, bookId, OR: groups.map((g) => ({ kind: g.kind, questionKey: g.questionKey, revision: g._max.revision ?? 0 })) },
            orderBy: [{ kind: 'asc' }, { questionKey: 'asc' }],
            take: groups.length,
            select: ANSWER_SELECT,
        });
    },

    async create(db: Db, workspaceId: string, data: { bookId: string; kind: MaterialKind; questionKey: string; revision: number; text: string; createdById: string }): Promise<AnswerRow> {
        return db.materialAnswer.create({ data: { workspaceId, bookId: data.bookId, kind: data.kind, questionKey: data.questionKey, revision: data.revision, text: data.text, createdById: data.createdById }, select: ANSWER_SELECT });
    },
};

export const MaterialVersionRepository = {
    /** The newest version of each material of a book (metadata and content). */
    async latestOfEach(db: Db, workspaceId: string, bookId: string): Promise<MaterialVersionRow[]> {
        const groups = await db.materialVersion.groupBy({ by: ['kind'], where: { workspaceId, bookId }, _max: { versionNumber: true }, orderBy: [{ kind: 'asc' }], take: QUESTION_KEYS_MAX });
        if (groups.length === 0) return [];
        return db.materialVersion.findMany({
            where: { workspaceId, bookId, OR: groups.map((g) => ({ kind: g.kind, versionNumber: g._max.versionNumber ?? 0 })) },
            orderBy: [{ kind: 'asc' }],
            take: groups.length,
            select: VERSION_SELECT,
        });
    },

    async latest(db: Db, workspaceId: string, bookId: string, kind: MaterialKind): Promise<MaterialVersionRow | null> {
        return db.materialVersion.findFirst({ where: { workspaceId, bookId, kind }, orderBy: [{ versionNumber: 'desc' }], select: VERSION_SELECT });
    },

    async find(db: Db, workspaceId: string, bookId: string, kind: MaterialKind, versionNumber: number): Promise<MaterialVersionRow | null> {
        return db.materialVersion.findFirst({ where: { workspaceId, bookId, kind, versionNumber }, select: VERSION_SELECT });
    },

    /** Some versions of a material by number (a query letter's variants name the version they were made from). */
    async findNumbers(db: Db, workspaceId: string, bookId: string, kind: MaterialKind, numbers: readonly number[]): Promise<MaterialVersionRow[]> {
        if (numbers.length === 0) return [];
        return db.materialVersion.findMany({ where: { workspaceId, bookId, kind, versionNumber: { in: [...numbers] } }, orderBy: [{ versionNumber: 'asc' }], take: numbers.length, select: VERSION_SELECT });
    },

    /** A page of a material's versions, newest first, without their content. */
    async page(db: Db, workspaceId: string, bookId: string, kind: MaterialKind, before: number | null, take: number): Promise<MaterialVersionMeta[]> {
        return db.materialVersion.findMany({
            where: { workspaceId, bookId, kind, ...(before !== null ? { versionNumber: { lt: before } } : {}) },
            orderBy: [{ versionNumber: 'desc' }],
            take,
            select: VERSION_META_SELECT,
        });
    },

    async create(db: Db, workspaceId: string, bookId: string, kind: MaterialKind, data: VersionWrite): Promise<MaterialVersionRow> {
        return db.materialVersion.create({
            data: {
                workspaceId,
                bookId,
                kind,
                versionNumber: data.versionNumber,
                origin: data.origin,
                content: data.content,
                baseVersion: data.baseVersion,
                promptVersion: data.promptVersion,
                costMicroUsd: BigInt(data.costMicroUsd),
                refusals: data.refusals,
                createdById: data.createdById,
            },
            select: VERSION_SELECT,
        });
    },
};

const VARIANT_SELECT = { id: true, agentName: true, personalLine: true, basedOnVersion: true, version: true, createdAt: true, updatedAt: true } as const;
export type QueryVariantRow = Prisma.QueryLetterVariantGetPayload<{ select: typeof VARIANT_SELECT }>;

export const QueryLetterVariantRepository = {
    async list(db: Db, workspaceId: string, bookId: string, take: number): Promise<QueryVariantRow[]> {
        return db.queryLetterVariant.findMany({ where: { workspaceId, bookId }, orderBy: [{ createdAt: 'asc' }, { id: 'asc' }], take, select: VARIANT_SELECT });
    },

    async count(db: Db, workspaceId: string, bookId: string): Promise<number> {
        return db.queryLetterVariant.count({ where: { workspaceId, bookId } });
    },

    async find(db: Db, workspaceId: string, bookId: string, id: string): Promise<QueryVariantRow | null> {
        return db.queryLetterVariant.findFirst({ where: { workspaceId, bookId, id }, select: VARIANT_SELECT });
    },

    async create(db: Db, workspaceId: string, bookId: string, data: { agentName: string; personalLine: string; basedOnVersion: number; createdById: string }): Promise<QueryVariantRow> {
        return db.queryLetterVariant.create({
            data: { workspaceId, bookId, agentName: data.agentName, personalLine: data.personalLine, basedOnVersion: data.basedOnVersion, createdById: data.createdById },
            select: VARIANT_SELECT,
        });
    },

    /** The edit, only at the version the author saw; false when it moved (or the variant is gone). */
    async update(db: Db, workspaceId: string, bookId: string, id: string, expectedVersion: number, data: { agentName: string; personalLine: string; basedOnVersion: number }): Promise<boolean> {
        const r = await db.queryLetterVariant.updateMany({
            where: { workspaceId, bookId, id, version: expectedVersion },
            data: { agentName: data.agentName, personalLine: data.personalLine, basedOnVersion: data.basedOnVersion, version: { increment: 1 } },
        });
        return r.count === 1;
    },

    async remove(db: Db, workspaceId: string, bookId: string, id: string): Promise<boolean> {
        const r = await db.queryLetterVariant.deleteMany({ where: { workspaceId, bookId, id } });
        return r.count === 1;
    },
};

// ─── The workspace's author bio ────────────────────────────────────

const BIO_ANSWER_SELECT = { id: true, questionKey: true, revision: true, text: true, createdAt: true } as const;
export type BioAnswerRow = Prisma.AuthorBioAnswerGetPayload<{ select: typeof BIO_ANSWER_SELECT }>;
const BIO_VERSION_META_SELECT = { id: true, versionNumber: true, origin: true, baseVersion: true, promptVersion: true, costMicroUsd: true, refusals: true, createdAt: true } as const;
const BIO_VERSION_SELECT = { ...BIO_VERSION_META_SELECT, content: true } as const;
export type BioVersionMeta = Prisma.AuthorBioVersionGetPayload<{ select: typeof BIO_VERSION_META_SELECT }>;
export type BioVersionRow = Prisma.AuthorBioVersionGetPayload<{ select: typeof BIO_VERSION_SELECT }>;

export const AuthorBioAnswerRepository = {
    async latest(db: Db, workspaceId: string): Promise<BioAnswerRow[]> {
        const groups = await db.authorBioAnswer.groupBy({ by: ['questionKey'], where: { workspaceId }, _max: { revision: true }, orderBy: [{ questionKey: 'asc' }], take: QUESTION_KEYS_MAX });
        if (groups.length === 0) return [];
        return db.authorBioAnswer.findMany({
            where: { workspaceId, OR: groups.map((g) => ({ questionKey: g.questionKey, revision: g._max.revision ?? 0 })) },
            orderBy: [{ questionKey: 'asc' }],
            take: groups.length,
            select: BIO_ANSWER_SELECT,
        });
    },

    async create(db: Db, workspaceId: string, data: { questionKey: string; revision: number; text: string; createdById: string }): Promise<BioAnswerRow> {
        return db.authorBioAnswer.create({ data: { workspaceId, questionKey: data.questionKey, revision: data.revision, text: data.text, createdById: data.createdById }, select: BIO_ANSWER_SELECT });
    },
};

export const AuthorBioVersionRepository = {
    async latest(db: Db, workspaceId: string): Promise<BioVersionRow | null> {
        return db.authorBioVersion.findFirst({ where: { workspaceId }, orderBy: [{ versionNumber: 'desc' }], select: BIO_VERSION_SELECT });
    },

    async find(db: Db, workspaceId: string, versionNumber: number): Promise<BioVersionRow | null> {
        return db.authorBioVersion.findFirst({ where: { workspaceId, versionNumber }, select: BIO_VERSION_SELECT });
    },

    async page(db: Db, workspaceId: string, before: number | null, take: number): Promise<BioVersionMeta[]> {
        return db.authorBioVersion.findMany({
            where: { workspaceId, ...(before !== null ? { versionNumber: { lt: before } } : {}) },
            orderBy: [{ versionNumber: 'desc' }],
            take,
            select: BIO_VERSION_META_SELECT,
        });
    },

    async create(db: Db, workspaceId: string, data: VersionWrite): Promise<BioVersionRow> {
        return db.authorBioVersion.create({
            data: {
                workspaceId,
                versionNumber: data.versionNumber,
                origin: data.origin,
                content: data.content,
                baseVersion: data.baseVersion,
                promptVersion: data.promptVersion,
                costMicroUsd: BigInt(data.costMicroUsd),
                refusals: data.refusals,
                createdById: data.createdById,
            },
            select: BIO_VERSION_SELECT,
        });
    },
};

// ─── What a draft is made from, and what its citations name ────────

/** The bible's own facts: drawn from accepted versions and the author's explanations (never a source's or a draft's). */
const BIBLE_FACT_KINDS = ['BIBLE_VERSION', 'RELATION_VERSION', 'AUTHOR_RESOLUTION'] as const;

export const MaterialSourceRepository = {
    /** A book's live bible facts, oldest first, at most `take` (the caller asks one more to know of a cut). */
    async bibleFacts(db: Db, workspaceId: string, bookId: string, take: number): Promise<Array<{ id: string; statement: string }>> {
        return db.storyFact.findMany({
            where: { workspaceId, bookId, supersededAt: null, sourceKind: { in: [...BIBLE_FACT_KINDS] } },
            orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
            take,
            select: { id: true, statement: true },
        });
    },

    /**
     * The names of THIS book's bible elements (characters, places, series, …), at most `take` (the caller asks one
     * more to know of a cut). The comps check allows them (owner decision, 2026-12-04); another book's never count.
     */
    async elementNames(db: Db, workspaceId: string, bookId: string, take: number): Promise<string[]> {
        const rows = await db.bibleElement.findMany({ where: { workspaceId, bookId }, orderBy: [{ name: 'asc' }, { id: 'asc' }], take, select: { name: true } });
        return rows.map((r) => r.name);
    },

    /** The facts a draft cites (live or not), by id, within the book. */
    async factsByIds(db: Db, workspaceId: string, bookId: string, ids: readonly string[]): Promise<Array<{ id: string; statement: string; supersededAt: Date | null }>> {
        if (ids.length === 0) return [];
        return db.storyFact.findMany({ where: { workspaceId, bookId, id: { in: [...ids] } }, take: ids.length, select: { id: true, statement: true, supersededAt: true } });
    },

    /** The answers (any revision) a book's draft cites, by id. */
    async answersByIds(db: Db, workspaceId: string, bookId: string, ids: readonly string[]): Promise<AnswerRow[]> {
        if (ids.length === 0) return [];
        return db.materialAnswer.findMany({ where: { workspaceId, bookId, id: { in: [...ids] } }, take: ids.length, select: ANSWER_SELECT });
    },

    /** The bio answers (any revision) a bio draft cites, by id. */
    async bioAnswersByIds(db: Db, workspaceId: string, ids: readonly string[]): Promise<BioAnswerRow[]> {
        if (ids.length === 0) return [];
        return db.authorBioAnswer.findMany({ where: { workspaceId, id: { in: [...ids] } }, take: ids.length, select: BIO_ANSWER_SELECT });
    },
};

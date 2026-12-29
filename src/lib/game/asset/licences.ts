/**
 * WHAT AN ASSET'S LICENCE ALLOWS (Phase 14.1, D85, D87), from `licences.json`: dated rows, each read from the licence's own
 * text. Pure and client-safe. The file is parsed when this module loads, so a bad edit fails every test and the build,
 * never a request.
 *
 * Three answers, and an approval asks for the first:
 *   ALLOWED   the row says it may be used here, in the EU, in a game that is sold
 *   REFUSED   the row says it may not, and why: `because` names one of the two, the EU first
 *   UNKNOWN   nobody named a licence, or this file has no row for it. "We have not read it" is not "it is fine"
 *
 * SHARE-ALIKE is allowed after one plain question (the owner's decision, 2026-12-29): a changed copy the author hands on may
 * have to carry the same licence, and `decisionRefusal` refuses an approval that does not say they read that. What such a
 * licence means for the game around the asset is a lawyer's to say, and nothing here says it. A licence that forbids changes
 * has no row, so it is UNKNOWN: an engine changes every file it takes.
 *
 * A LICENCE'S NAME IS NOT EVIDENCE. Whoever repackages a file may write anything on it, so an asset also keeps the page it
 * came from, the day and the hash (`assetOriginSchema`). And nothing here ever tells the author what they own: a licence
 * says what they may do.
 */
import { z } from 'zod';
import raw from './licences.json';
import { licenceCodeSchema } from './schema';

const day = z.iso.date();
const said = z.string().min(1).max(400);

const licenceSchema = z.strictObject({
    code: licenceCodeSchema,
    name: z.string().min(1).max(120),
    spdxId: z.string().regex(/^[A-Za-z0-9.+-]+$/).nullable(),
    /** The licence's own text, and the day it was read there. Null for the one row that is no licence. */
    sourceUrl: z.url({ protocol: /^https$/ }).nullable(),
    readOn: day.nullable(),
    euAllowed: z.boolean(),
    commercialUse: z.boolean(),
    /** A changed copy that is handed on has to come under the same licence, or one like it. */
    shareAlike: z.boolean(),
    /** Above this much money or this many users, the licence no longer covers it by itself. */
    usageLimit: z.strictObject({ measure: z.enum(['REVENUE_A_YEAR', 'MONTHLY_USERS']), limit: z.int().min(1), currency: z.string().regex(/^[A-Z]{3}$/).nullable(), note: said }).nullable(),
    outputTerms: said,
    attribution: z.strictObject({ required: z.boolean(), how: said.nullable() }),
    reviewedAt: day.nullable(),
    reviewedBy: z.string().min(1).max(120).nullable(),
});
export type Licence = z.infer<typeof licenceSchema>;

/** The author's own work comes with no text to read. Every other row names one. */
export const OWN_WORK = 'own-work';

export const licencesFileSchema = z.strictObject({ $comment: z.string(), version: z.literal(1), licences: z.array(licenceSchema).min(1) }).superRefine((file, ctx) => {
    const issue = (message: string): void => ctx.addIssue({ code: 'custom', message });
    const seen = new Set<string>();
    for (const l of file.licences) {
        for (const name of new Set([l.code, l.spdxId?.toLowerCase() ?? l.code])) {
            if (seen.has(name)) issue(`${l.code}: ${name} has a row already`);
            seen.add(name);
        }
        if ((l.sourceUrl === null) !== (l.code === OWN_WORK)) issue(`${l.code}: a licence names the text it was read from`);
        if ((l.sourceUrl === null) !== (l.readOn === null)) issue(`${l.code}: a text and the day it was read are set together`);
        if (l.attribution.required !== (l.attribution.how !== null)) issue(`${l.code}: say how it is to be credited, or that it need not be`);
        if (l.usageLimit && (l.usageLimit.measure === 'REVENUE_A_YEAR') !== (l.usageLimit.currency !== null)) issue(`${l.code}: money has a currency, and people do not`);
        if ((l.reviewedAt === null) !== (l.reviewedBy === null)) issue(`${l.code}: reviewedAt and reviewedBy are set together`);
    }
});

export type LicenceStanding =
    | { readonly standing: 'ALLOWED'; readonly code: string; readonly name: string; readonly reviewed: boolean; readonly shareAlike: boolean }
    | { readonly standing: 'REFUSED'; readonly code: string; readonly name: string; readonly reviewed: boolean; readonly because: 'NOT_IN_THE_EU' | 'NOT_COMMERCIAL' }
    | { readonly standing: 'UNKNOWN'; readonly code: string | null };

/** A row as the page offers it. One that is not allowed is offered too: a file is under the licence it is under. */
export interface LicenceChoice {
    readonly code: string;
    readonly name: string;
    readonly allowed: boolean;
    /** How its maker is to be credited; null when they need not be. */
    readonly credit: string | null;
}
export interface LicenceTable {
    readonly rows: readonly Licence[];
    readonly choices: LicenceChoice[];
    find(code: string | null): Licence | null;
    standing(code: string | null): LicenceStanding;
}

/** A table from a file's content: the committed one, or a test's with a row planted in it. */
export function licenceTable(content: unknown): LicenceTable {
    const { licences } = licencesFileSchema.parse(content);
    const byCode = new Map(licences.map((l) => [l.code, l]));
    const find = (code: string | null): Licence | null => (code === null ? null : (byCode.get(code) ?? null));
    return {
        rows: licences,
        choices: licences.map((l) => ({ code: l.code, name: l.name, allowed: l.euAllowed && l.commercialUse, credit: l.attribution.how })),
        find,
        standing(code) {
            const row = find(code);
            if (!row) return { standing: 'UNKNOWN', code };
            const { name } = row;
            const reviewed = row.reviewedAt !== null;
            if (!row.euAllowed) return { standing: 'REFUSED', code: row.code, name, reviewed, because: 'NOT_IN_THE_EU' };
            if (!row.commercialUse) return { standing: 'REFUSED', code: row.code, name, reviewed, because: 'NOT_COMMERCIAL' };
            return { standing: 'ALLOWED', code: row.code, name, reviewed, shareAlike: row.shareAlike };
        },
    };
}

export const LICENCES: LicenceTable = licenceTable(raw);

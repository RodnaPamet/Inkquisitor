/**
 * `CREDITS.md` (Phase 14.6; D85): every approved asset of a game with its maker, its licence, the address it came from and
 * the day, made by code from the rows and with no tool started. Pure: no clock, no random source, every list sorted, so
 * the same assets give the same bytes.
 *
 * WHAT IS IN IT: every version approved now, and every version a receipt says went into a project and was not taken
 * back there, though another version has been approved since (owner, 2026-12-31): its file may still be in the game, and
 * a licence that asks for a credit asks it of that file too. Such a version says so on a line of its own.
 *
 * IT SAYS WHAT WAS RECORDED. Not who owns anything, not that a licence was kept to, and not what a licence means: a
 * licence's name on a file is what somebody wrote there (`licences.ts`). Those whose licence asks for a credit come first,
 * each with how that licence asks to be credited; then the rest. In each part by the asset's key, which is ours.
 *
 * A maker's name and an address are somebody else's text: one line each, and every character Markdown would read as
 * markup is escaped, so a name cannot make a link or a heading of itself.
 */
import type { LicenceTable } from './licences';
import type { AssetOrigin } from './vocabulary';

export interface CreditedAsset {
    readonly key: string;
    readonly version: number;
    readonly origin: AssetOrigin;
    readonly licence: string | null;
    readonly author: string | null;
    readonly sourceUrl: string | null;
    readonly obtainedAt: string;
    /** Not the approved version now, but a receipt says it went into a project and was not taken back there. */
    readonly inProjectOnly?: boolean;
}

/** One line, with nothing in it that Markdown acts on. */
export function creditText(text: string): string {
    return text
        .replace(/[\p{Cc}\p{Cf}\p{Zl}\p{Zp}]+/gu, ' ')
        .replace(/\s+/g, ' ')
        .trim()
        .replace(/[\\`*_{}[\]()<>#+\-.!|~&]/g, (c) => `\\${c}`);
}
const ORIGIN_WORDS: Readonly<Record<AssetOrigin, string>> = { IMPORTED: 'brought in as a file', LIBRARY: 'fetched from a free library', GENERATED: 'made by a model', EDITED: 'a changed copy of an earlier version' };
const byKey = (a: CreditedAsset, b: CreditedAsset): number => (a.key < b.key ? -1 : a.key > b.key ? 1 : a.version - b.version);

export function creditsFile(assets: readonly CreditedAsset[], licences: LicenceTable, o: { cut: boolean } = { cut: false }): string {
    const entry = (a: CreditedAsset): string[] => {
        const row = licences.find(a.licence);
        return [
            `### ${creditText(a.key)}`,
            '',
            `- Version: ${a.version} (${ORIGIN_WORDS[a.origin]})`,
            ...(a.inProjectOnly ? ['- No longer the approved version: listed because a receipt says it went into a project and it was not taken back there'] : []),
            `- Maker: ${a.author ? creditText(a.author) : 'not recorded'}`,
            `- Licence: ${row ? creditText(row.name) : a.licence ? `${creditText(a.licence)} (not a licence this application knows)` : 'not recorded'}`,
            ...(row?.attribution.how ? [`- How this licence asks to be credited: ${creditText(row.attribution.how)}`] : []),
            `- Came from: ${a.sourceUrl ? creditText(a.sourceUrl) : 'not recorded'}`,
            `- Recorded on: ${creditText(a.obtainedAt)}`,
            '',
        ];
    };
    const asks = (a: CreditedAsset): boolean => licences.find(a.licence)?.attribution.required === true;
    const sorted = [...assets].sort(byKey);
    const [credited, rest] = [sorted.filter(asks), sorted.filter((a) => !asks(a))];
    const part = (title: string, list: readonly CreditedAsset[]): string[] => (list.length === 0 ? [] : [`## ${title}`, '', ...list.flatMap(entry)]);
    const lines = [
        '# Credits',
        '',
        'The approved assets of this game, as they were recorded when each was brought in: who made it, under which licence, where it came from and on which day. This file says what was written down. It does not say who owns anything, and it is not legal advice.',
        '',
        ...(assets.some((a) => a.inProjectOnly) ? ['It also lists each earlier version that went into a project and was not taken back there, since its file may still be in the game.', ''] : []),
        ...(assets.length === 0 ? ['No asset has been approved yet.', ''] : []),
        ...part('Assets whose licence asks for a credit', credited),
        ...part('Other assets', rest),
        ...(o.cut ? ['This list is not whole: the game has more approved assets than one file lists.', ''] : []),
    ];
    return lines.join('\n');
}

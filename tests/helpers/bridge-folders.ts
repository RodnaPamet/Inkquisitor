/**
 * THE FOLDERS OF THIS REPOSITORY UNDER ANOTHER LICENCE (Phase 10.1, D80). The repository is BUSL-1.1 (`LICENSE`), but an
 * add-on that runs inside another program is licensed as that program asks: a Blender add-on imports `bpy`, which is
 * GPL, so it is GPL too and ships as source, and the add-ons for Unreal, Unity and Maya land in other people's projects,
 * so they are MIT. Each folder below carries its own `LICENSE`, and nothing crosses between `bridges/blender` and the
 * rest of the repository: the two talk over a process boundary, in data. `tests/guards/bridge-folders.test.ts` holds it.
 *
 * The table is CLOSED: a new folder under `bridges/` is a licence decision first (the owner's), then a row here.
 */
import { createHash } from 'node:crypto';

export type BridgeLicence = 'GPL-3.0-or-later' | 'MIT';

export const BRIDGE_FOLDERS: Readonly<Record<string, BridgeLicence>> = {
    'bridges/blender': 'GPL-3.0-or-later',
    'bridges/unreal': 'MIT',
    'bridges/unity': 'MIT',
    'bridges/maya': 'MIT',
};

/**
 * A licence text as it is compared: whitespace folded, `http://` read as `https://` (the FSF changed its own links
 * between two printings of the GPL), and for MIT the title and the copyright lines left out, since they name the holder.
 */
export function normalisedLicence(licence: BridgeLicence, text: string): string {
    const lines = text.replace(/^\uFEFF/, '').split(/\r?\n/);
    const body = licence === 'MIT' ? lines.filter((l) => !/^\s*(?:(?:the )?mit license(?: \(mit\))?\s*$|copyright\b)/i.test(l)) : lines;
    return body.join(' ').replace(/\s+/g, ' ').replace(/http:\/\//g, 'https://').trim();
}

export const licenceHash = (licence: BridgeLicence, text: string): string => createHash('sha256').update(normalisedLicence(licence, text)).digest('hex');

/**
 * The SHA-256 of each licence's normalised text. The GPL's own file is version 3 of the licence, whole, from
 * https://www.gnu.org/licenses/gpl-3.0.txt; "or later" is said in each source file's `SPDX-License-Identifier`.
 */
export const LICENCE_HASHES: Readonly<Record<BridgeLicence, string>> = {
    'GPL-3.0-or-later': '972a178adadacfbdddec346b16d45fd4ed9937ec5e4a5bb46d8685ba4e73a0b1',
    MIT: 'fe2a9817987f862eaced948f0468c7f51d2fedfc48c5c505b246a49a3870e9a5',
};

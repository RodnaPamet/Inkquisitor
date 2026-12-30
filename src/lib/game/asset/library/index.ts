/**
 * THE FREE LIBRARY, AS THE APPLICATION ASKS IT (Phase 14.6): one library, Poly Haven (`polyhaven.ts`, where what was read
 * of its terms stands). OFF until the author turns it on, and off makes no request at all: every function here asks
 * `libraryIsOn` first, on the disk of this computer, whatever its caller checked.
 *
 * TWO DOORS, and a guard holds that nothing else imports this folder but for its types and constants: the tool host
 * (search, and bringing files in) and the picture route's usecase (the small pictures, so that the page's policy names no
 * host of theirs).
 *
 * THE SEARCH IS DONE HERE. Their API has no search by a word, so the list of one kind is fetched and the word is matched
 * on this computer, against each title and their own tags: the word never leaves. What does leave: which kind was asked
 * for, the id of what is brought in, and the address of this computer as any web server sees it.
 */
import { listPolyHaven, pictureOfPolyHaven, polyHavenPage, POLYHAVEN_LICENCE, POLYHAVEN_NAME, LibraryRefusedError, type LibraryDeps, type LibraryEntry, type LibraryKind } from './polyhaven';
import { pictureSize } from '../picture-size';
import { libraryIsOn } from './setting';
import { LIBRARY_WORD_MAX } from './words';

export const LIBRARIES = ['POLYHAVEN'] as const;
export type LibraryName = (typeof LIBRARIES)[number];
export const LIBRARY_RESULTS_MAX = 48;

/** One result as the page is handed it. Their text is theirs: drawn as plain text, never sent to a model. */
export interface LibraryItem {
    readonly library: LibraryName;
    readonly id: string;
    readonly kind: LibraryKind;
    readonly title: string;
    readonly makers: string[];
    /** Its own page there. */
    readonly page: string;
    readonly licence: string;
}
export const LIBRARY_CREDIT = Object.freeze({ library: 'POLYHAVEN' as const, name: POLYHAVEN_NAME, licence: POLYHAVEN_LICENCE });

export class LibraryOffError extends Error {
    constructor() {
        super('LIBRARY_OFF');
        this.name = 'LibraryOffError';
    }
}
export interface LibraryDoor extends LibraryDeps {
    readonly appData: string;
    readonly workspaceId: string;
}
async function assertOn(door: LibraryDoor): Promise<void> {
    if (!(await libraryIsOn(door.appData, door.workspaceId))) throw new LibraryOffError();
}

// ─── Search ──────────────────────────────────────

const folded = (text: string): string => text.normalize('NFKD').replace(/\p{M}/gu, '').toLowerCase();
/** Every word of `word` has to be in the title, the id or one of their tags. No word: the first of the list. */
export function matchesWord(entry: LibraryEntry, word: string): boolean {
    const hay = [folded(entry.title), folded(entry.id.replace(/_/g, ' ')), ...entry.words.map(folded)].join(' \n ');
    return folded(word).split(/\s+/).filter((w) => w !== '').every((w) => hay.includes(w));
}

export const itemOf = (entry: LibraryEntry): LibraryItem => ({ library: 'POLYHAVEN', id: entry.id, kind: entry.kind, title: entry.title, makers: entry.makers, page: polyHavenPage(entry.id), licence: POLYHAVEN_LICENCE });

export interface LibraryFound {
    readonly items: LibraryItem[];
    /** How many matched; `items` holds the first of them, by title. */
    readonly found: number;
}
export async function searchLibrary(kind: LibraryKind, word: string, door: LibraryDoor): Promise<LibraryFound> {
    await assertOn(door);
    const { entries } = await listPolyHaven(kind, door);
    const matching = entries.filter((e) => matchesWord(e, word.slice(0, LIBRARY_WORD_MAX))).sort((a, b) => (a.title < b.title ? -1 : a.title > b.title ? 1 : a.id < b.id ? -1 : 1));
    return { items: matching.slice(0, LIBRARY_RESULTS_MAX).map(itemOf), found: matching.length };
}

// ─── The small picture ───────────────────────────

/** A PNG, by its own first bytes and no larger than a result's picture is: anything else is refused, never passed on. */
export async function libraryPicture(id: string, door: LibraryDoor): Promise<Buffer> {
    await assertOn(door);
    const bytes = await pictureOfPolyHaven(id, door);
    const size = pictureSize((at, n) => bytes.subarray(at, at + n));
    if (size?.type !== 'PNG' || Math.max(size.width, size.height) > 1_024) throw new LibraryRefusedError('ANSWER_UNREADABLE');
    return bytes;
}

export { libraryIsOn, setLibraryOn } from './setting';
export { LibraryRefusedError, LIBRARY_KINDS, LIBRARY_SIZES, LIBRARY_HOSTS, LIBRARY_USER_AGENT, POLYHAVEN_NAME, POLYHAVEN_LICENCE } from './polyhaven';
export type { LibraryKind, LibrarySize, LibraryFetch } from './polyhaven';

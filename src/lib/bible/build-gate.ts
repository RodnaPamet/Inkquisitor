/**
 * One bible built for export at a time in this process (audit A-58 and A-115, second round).
 *
 * The web process builds a book's bible as a download (its Markdown bundle, its PDF) and, inside a full workspace
 * export, as that archive's bundle. Each build holds the whole bible decrypted, and then what it makes of it: the
 * bundle's files, their DEFLATE, the PDF's buffered pages (PDFKit keeps every page until the end, so what it holds
 * follows its pages: `BIBLE_PDF_MAX_PAGES` has the measure). Built synchronously, such builds came one after another
 * by themselves, and held the event loop while they ran; built in slices that give the event loop back
 * (`writeZipPaced`, the PDF's `pace`), they would run interleaved, each holding its whole bible at once, and a few
 * large ones together pass the web tier's heap (896 MB on the Mac Mini), which aborts the process and every workspace
 * with it. So the slices are kept and the builds are bounded here: `BIBLE_BUILDS_PER_PROCESS` at once, a separate
 * count beside the export slots (`stream-capacity.ts`), which bound connections and the pool rather than memory.
 *
 * A download that finds every build held is refused (`tryTakeBibleBuild` answers null, the usecase answers 429
 * `STREAM_CAPACITY` with `Retry-After`): it has not started, and the author's next click is the retry. A full
 * workspace export is already streaming its archive and cannot be refused part-way, so it WAITS its turn
 * (`takeBibleBuild`); while anybody waits, a download is refused too, so a waiting export is never starved. A lease
 * is released exactly once (`release` is idempotent), and releasing hands the build to the first waiter.
 *
 * In-process, like the stream slots: it bounds ONE Node process's heap, which is what is being protected.
 *
 * ONLY A LARGE BIBLE TAKES IT (audit A-58, third round). The gate is first come, first served across workspaces, so
 * one account looping downloads of a slow bible kept it held and every other workspace's downloads refused, a bible of
 * a few entries the same as one of thousands. A bible within the ungated bounds (its stored bytes, its relations and,
 * for the PDF, its pages: `src/app-layer/schemas/bible-transfer.ts`, which has the measures) holds about 3 MB of heap
 * as its bundle and 7 to 9 MB as its PDF of at most twenty pages, and is built under its export slot alone: the export
 * slots let eight run at once, about 70 MB beside the one gated build. One found past them is built again under the
 * gate (`src/app-layer/usecases/bible-export.ts`), found before anything is decrypted or before its PDF is laid out
 * (or, for prose that wraps past the pages, at the page that passes them).
 */

/** Bible builds this process runs at once. One: a build at the export bounds may take well over 100 MB of heap. */
export const BIBLE_BUILDS_PER_PROCESS = 1;

export interface BibleBuildLease {
    /** Idempotent: a double release would hand out a build nobody gave back. */
    release(): void;
}

let held = 0;
const waiting: Array<(lease: BibleBuildLease) => void> = [];

function newLease(): BibleBuildLease {
    let released = false;
    return {
        release() {
            if (released) return;
            released = true;
            const next = waiting.shift();
            // The build passes to the first waiter as it is given back: `held` is unchanged.
            if (next) next(newLease());
            else held -= 1;
        },
    };
}

/** A build now, or null when every build is held or somebody waits for one (a waiter goes first). */
export function tryTakeBibleBuild(): BibleBuildLease | null {
    if (held >= BIBLE_BUILDS_PER_PROCESS || waiting.length > 0) return null;
    held += 1;
    return newLease();
}

/** A build, waiting its turn for one (first come, first served): for work that cannot be refused once begun. */
export function takeBibleBuild(): Promise<BibleBuildLease> {
    const now = tryTakeBibleBuild();
    if (now) return Promise.resolve(now);
    return new Promise((resolve) => waiting.push(resolve));
}

/** For tests: builds held and waiting. */
export function bibleBuildSnapshot(): { held: number; waiting: number } {
    return { held, waiting: waiting.length };
}

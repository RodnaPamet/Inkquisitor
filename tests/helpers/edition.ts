import type { EditionVariables } from '@/lib/edition';

/** The three edition variables, unset: the online edition. For a test that builds an environment record by hand. */
export const ONLINE: EditionVariables = { INKQUISITOR_EDITION: undefined, INKQUISITOR_LOCAL_TEST_LANE: undefined, INKQUISITOR_PACKAGED: undefined };

/** The local edition as a person runs it. */
export const LOCAL: EditionVariables = { ...ONLINE, INKQUISITOR_EDITION: 'local' };

/** The local edition's own test lane. */
export const LOCAL_LANE: EditionVariables = { ...LOCAL, INKQUISITOR_LOCAL_TEST_LANE: '1' };

function enterLocalLane(): () => void {
    const kept = { ...process.env };
    const names = ['INKQUISITOR_EDITION', 'INKQUISITOR_LOCAL_TEST_LANE'] as const;
    Object.assign(process.env, Object.fromEntries(names.map((n) => [n, LOCAL_LANE[n]])));
    return () => {
        for (const n of names) {
            if (kept[n] === undefined) delete process.env[n];
            else process.env[n] = kept[n];
        }
    };
}

/** The whole file runs as the local edition's test lane: where the tools are (13.2). Call it before any other hook. */
export function runInLocalLane(): void {
    let leave: (() => void) | undefined;
    beforeAll(() => void (leave = enterLocalLane()));
    afterAll(() => leave?.());
}

/** One piece of work as the local edition's test lane, in a file that runs as the hosted service. */
export async function inLocalLane<T>(work: () => Promise<T>): Promise<T> {
    const leave = enterLocalLane();
    try {
        return await work();
    } finally {
        leave();
    }
}

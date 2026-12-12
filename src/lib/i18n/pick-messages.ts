/**
 * The part of the message catalogue a client tree reads (issue #120) — pure, client- and server-safe.
 *
 * `pickMessages` cuts the catalogue down to the paths a `<ClientMessages>` declares (`'common'`, `'bible.board'`):
 * each path's subtree, and the objects above it, and nothing else. `mergeMessages` lays one cut over another, object by
 * object, so a page's `bible.stage` and its layout's `bible.board` both survive under `bible`.
 */

/** A catalogue subtree: strings at the leaves, objects above them. */
export type MessageTree = { [key: string]: string | MessageTree };

function isTree(value: unknown): value is MessageTree {
    return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/**
 * The subtrees `paths` name, in a tree of their own. A path the catalogue does not hold is left out (the guard
 * `tests/guards/client-message-namespaces.test.ts` refuses one in a declaration). Nothing is mutated: a picked subtree
 * is the catalogue's own object, shared, and every object above it is new (`mergeMessages` copies, never writes).
 */
export function pickMessages(messages: MessageTree, paths: readonly string[]): MessageTree {
    let out: MessageTree = {};
    for (const path of paths) {
        const keys = path.split('.');
        let source: string | MessageTree | undefined = messages;
        for (const key of keys) {
            source = isTree(source) && Object.prototype.hasOwnProperty.call(source, key) ? source[key] : undefined;
            if (source === undefined) break;
        }
        if (source === undefined) continue;
        let chain: string | MessageTree = source;
        for (const key of [...keys].reverse()) chain = { [key]: chain };
        out = mergeMessages(out, chain as MessageTree);
    }
    return out;
}

/** `over` laid on `base`, object by object; `over` wins where both hold a string. Neither input is changed. */
export function mergeMessages(base: MessageTree, over: MessageTree): MessageTree {
    const out: MessageTree = { ...base };
    for (const [key, value] of Object.entries(over)) {
        const below = out[key];
        out[key] = isTree(below) && isTree(value) ? mergeMessages(below, value) : value;
    }
    return out;
}

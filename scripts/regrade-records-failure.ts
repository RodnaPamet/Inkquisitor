/**
 * WHAT `npm run records:regrade` PRINTS WHEN IT FAILS (D104). The error's name and its stack frames, never a word of its
 * message: a message can quote a record's contents (a JSON parse error quotes a snippet of the text it could not read),
 * and a message can run over several lines, any of which may itself look like a frame ("  at …"). So the message is
 * taken off the front of the stack first, whole, and only then are the lines that are frames kept. When the stack does
 * not open with the message (a message changed after the stack was taken, a stack a library rewrote), where the message
 * ends cannot be told, and no frame is printed at all rather than part of it. Pure: the script writes what this returns.
 */

/**
 * The frames of `err`'s stack (the lines that read "    at …"), read only after its header: V8 opens a stack with the
 * name it had when the stack was taken, ": " and the message (the name alone for an empty message), so the header is
 * the stack up to the first ": <message>" that follows a name with no line break in it. Empty when no such header opens
 * the stack, or there is no stack.
 */
export function stackFrames(err: Error): string[] {
    const stack = err.stack;
    if (typeof stack !== 'string') return [];
    let rest: string;
    if (err.message === '') {
        // No message: the header is the name, one line.
        const nl = stack.indexOf('\n');
        rest = nl < 0 ? '' : stack.slice(nl);
    } else {
        const at = stack.indexOf(`: ${err.message}`);
        // The name before it must be one line, or the header is not where the message is.
        if (at < 0 || stack.slice(0, at).includes('\n')) return [];
        rest = stack.slice(at + 2 + err.message.length);
    }
    return rest.split('\n').filter((l) => /^\s+at /.test(l));
}

/** The text the script writes to standard error before it exits 2: its name, then its frames, never its message. */
export function failureReport(err: unknown): string {
    const name = err instanceof Error ? err.name : 'unknown error';
    const frames = err instanceof Error ? stackFrames(err).join('\n') : '';
    return `records:regrade failed: ${name}\n${frames}\n`;
}

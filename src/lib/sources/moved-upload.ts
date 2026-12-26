/**
 * An upload sent to where uploads went before owner decision 10 (`POST …/sources`, `POST …/series/sources`), from a page
 * loaded before the release that moved them to their own paths (`…/sources/upload`, outside the proxy). Answered a 307
 * to the new path, its body unread: a 307 keeps the method and the request's headers (the file's name travels in one),
 * and the browser sends the file again, from the `File` it was given, to the path where it is admitted and read.
 *
 * The location is the path alone (same origin, never a host from the request), built from the client's own URL table,
 * so it is exactly the path a page loaded after the move posts to. Each POST that answers with it is the route's own,
 * behind its permission and the cross-origin check, so nobody is sent on who could not have uploaded. Kept for ONE
 * release: the next removes this module and the two POSTs that answer with it.
 */
export function movedUpload(path: string): Response {
    if (!path.startsWith('/api/w/') || path.includes('//')) throw new Error('A moved upload goes to an upload path of this deployment.');
    return new Response(null, { status: 307, headers: { location: path, 'cache-control': 'no-store' } });
}

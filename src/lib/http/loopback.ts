/** Whether a URL names this machine alone: `localhost`, `127.0.0.0/8`, `::1`. Unset, blank or not a URL is not. Pure, and imports nothing. */
export function isLoopbackUrl(raw: string | undefined): boolean {
    if (raw === undefined || raw.trim() === '') return false;
    try {
        const host = new URL(raw).hostname.replace(/^\[|\]$/g, '').toLowerCase();
        return host === 'localhost' || host === '::1' || /^127(\.\d{1,3}){3}$/.test(host);
    } catch {
        return false;
    }
}

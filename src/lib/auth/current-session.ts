/**
 * What the current request's session cookie carries, read with next-auth's `getToken` — as the proxy reads it, so
 * without running the `jwt` callback: from the request in a route handler, from `next/headers` in a server component.
 *
 *   currentSessionId    the `UserSession.sessionId` — "this browser" — so "sign out other sessions" can keep it;
 *   currentGateClaims   the membership claims the proxy's workspace gate reads (`gateClaimsOf`), so an entry
 *                       redirect addresses a workspace at a slug that gate admits (collab-1, `gateAdmittedSlug`).
 *
 * Each answers null when there is no readable cookie; neither ever throws.
 */
import type { NextRequest } from 'next/server';
import { getToken, type JWT } from 'next-auth/jwt';
import { authSecret } from './auth-secret';
import { gateClaimsOf, type GateClaims } from './workspace-gate';

async function currentToken(req?: NextRequest): Promise<JWT | null> {
    try {
        let source: Parameters<typeof getToken>[0]['req'];
        if (req) {
            source = req;
        } else {
            const { cookies, headers } = await import('next/headers');
            const jar = await cookies();
            const hdrs = await headers();
            source = {
                cookies: Object.fromEntries(jar.getAll().map((c) => [c.name, c.value])),
                headers: Object.fromEntries(hdrs.entries()),
            } as unknown as NextRequest;
        }
        return await getToken({ req: source, secret: authSecret() });
    } catch {
        return null;
    }
}

export async function currentSessionId(req?: NextRequest): Promise<string | null> {
    const id = (await currentToken(req))?.userSessionId;
    return typeof id === 'string' && id !== '' ? id : null;
}

export async function currentGateClaims(req?: NextRequest): Promise<GateClaims | null> {
    const token = await currentToken(req);
    return token ? gateClaimsOf(token) : null;
}

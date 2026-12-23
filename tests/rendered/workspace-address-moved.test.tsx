/**
 * collab-1 (audit A-118): a workspace page reached at the workspace's alias (the name-derived slug it had before A-118)
 * moves itself to the same place at the workspace's own slug — AFTER the session's claims are read again, because a
 * cookie minted before the rename claims only the old slug and the proxy's gate would refuse the new address.
 */
import { render, waitFor } from '@testing-library/react';

const replace = jest.fn();
jest.mock('next/navigation', () => ({
    useRouter: () => ({ push: jest.fn(), replace, back: jest.fn(), forward: jest.fn(), refresh: jest.fn(), prefetch: jest.fn() }),
}));

import { WorkspaceAddressMoved } from '@/components/layout/WorkspaceAddressMoved';

const order: string[] = [];

function json(body: unknown) {
    return Promise.resolve({ ok: true, status: 200, headers: new Headers({ 'content-type': 'application/json' }), json: async () => body, text: async () => JSON.stringify(body) });
}

beforeEach(() => {
    order.length = 0;
    replace.mockReset().mockImplementation((to: string) => order.push(`replace ${to}`));
    global.fetch = jest.fn((input: RequestInfo | URL, init?: RequestInit) => {
        order.push(`${init?.method ?? 'GET'} ${String(input)}`);
        if (String(input) === '/api/auth/csrf') return json({ csrfToken: 'csrf-1' });
        return json({ user: { id: 'u' } });
    }) as unknown as typeof fetch;
    window.history.replaceState(null, '', '/w/ada-quill-s-workspace/settings/billing?checkout=success#plan');
});

it('reads the claims again, then replaces the address with the same place at the new slug', async () => {
    render(<WorkspaceAddressMoved from="ada-quill-s-workspace" to="workspace-3fa9c1" />);
    await waitFor(() => expect(replace).toHaveBeenCalledTimes(1));
    expect(replace).toHaveBeenCalledWith('/w/workspace-3fa9c1/settings/billing?checkout=success#plan');
    expect(order).toEqual(['GET /api/auth/csrf', 'POST /api/auth/session', 'replace /w/workspace-3fa9c1/settings/billing?checkout=success#plan']);
});

it('moves nothing when the address does not name the alias', async () => {
    window.history.replaceState(null, '', '/w/workspace-3fa9c1/books');
    render(<WorkspaceAddressMoved from="ada-quill-s-workspace" to="workspace-3fa9c1" />);
    await waitFor(() => expect(order).toContain('POST /api/auth/session'));
    expect(replace).not.toHaveBeenCalled();
});

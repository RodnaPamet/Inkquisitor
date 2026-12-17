/**
 * The operator's switch at its HTTP boundary and its pages (the 2026-12-17 review), against a real PostgreSQL. The
 * session is the one seam (`auth()`), as in api-route-authorization.test.ts; the membership check, the permission
 * gate and the operator gate are real. No request reaches GitHub: the token is unset and `fetch` is watched.
 *
 *   - GET and PUT as another workspace's OWNER (a member of THAT workspace, holding `workspace.manage` there) are 404,
 *     and the PUT is 404 whatever body it carries — garbage, or past the body bound — because the operator gate is
 *     asked before the body is read (never a 400 or 413 that says the route exists);
 *   - the operator's own garbage body is the 400 it always was;
 *   - the operator's GET with no token is a 503 TOKEN_NOT_CONFIGURED and sends nothing;
 *   - the Operations page is notFound() for a non-operator OWNER, and the Settings page offers no Operations link to
 *     one (and does to the operator).
 */
const session: { userId: string | null } = { userId: null };
jest.mock('@/auth', () => ({
    auth: async () => (session.userId ? { user: { id: session.userId, email: 'x@example.test', name: null }, expires: '' } : null),
}));
jest.mock('next-intl/server', () => ({
    getTranslations: async () => (key: string) => `t:${key}`,
    getMessages: async () => ({}),
}));
jest.mock('next/navigation', () => ({
    notFound: () => {
        throw Object.assign(new Error('NEXT_HTTP_ERROR_FALLBACK;404'), { digest: 'NEXT_HTTP_ERROR_FALLBACK;404' });
    },
    redirect: (to: string) => {
        throw Object.assign(new Error('NEXT_REDIRECT'), { digest: `NEXT_REDIRECT;${to}` });
    },
}));

import { isValidElement, type ReactNode } from 'react';
import { NextRequest } from 'next/server';
import { prisma } from '@/lib/db';
import { JSON_BODY_MAX_BYTES } from '@/lib/http/json-body';
import { GET, PUT } from '@/app/api/w/[workspaceSlug]/operations/injection-redteam/route';
import OperationsPage from '@/app/w/[workspaceSlug]/settings/operations/page';
import SettingsPage from '@/app/w/[workspaceSlug]/settings/page';
import { createAccount } from '../helpers/workspaces';

afterAll(() => prisma.$disconnect());

type Account = Awaited<ReturnType<typeof createAccount>>;

let operator: Account;
let other: Account;
const previousOperator = process.env.OPERATOR_WORKSPACE_ID;
const previousToken = process.env.GITHUB_OPERATIONS_TOKEN;
let fetchSpy: jest.SpyInstance;

beforeAll(async () => {
    operator = await createAccount();
    other = await createAccount();
});

beforeEach(() => {
    process.env.OPERATOR_WORKSPACE_ID = operator.workspaceId;
    delete process.env.GITHUB_OPERATIONS_TOKEN;
    fetchSpy = jest.spyOn(globalThis, 'fetch');
});

afterEach(() => {
    expect(fetchSpy).not.toHaveBeenCalled();
    fetchSpy.mockRestore();
    session.userId = null;
    if (previousOperator === undefined) delete process.env.OPERATOR_WORKSPACE_ID;
    else process.env.OPERATOR_WORKSPACE_ID = previousOperator;
    if (previousToken === undefined) delete process.env.GITHUB_OPERATIONS_TOKEN;
    else process.env.GITHUB_OPERATIONS_TOKEN = previousToken;
});

type Handler = (req: NextRequest, ctx: { params: Promise<Record<string, string>> }) => Promise<Response>;

function call(handler: unknown, method: 'GET' | 'PUT', slug: string, body?: string): Promise<Response> {
    const req = new NextRequest(`http://localhost/api/w/${slug}/operations/injection-redteam`, {
        method,
        headers: { 'content-type': 'application/json', 'x-forwarded-for': '198.51.100.31' },
        body,
    });
    return (handler as Handler)(req, { params: Promise.resolve({ workspaceSlug: slug }) });
}

async function reasonOf(res: Response): Promise<unknown> {
    const json = (await res.json()) as { error?: { details?: { reason?: unknown } } };
    return json.error?.details?.reason;
}

describe('the route', () => {
    it('GET as another workspace\'s OWNER is 404', async () => {
        session.userId = other.userId;
        expect((await call(GET, 'GET', other.workspaceSlug)).status).toBe(404);
    });

    it('PUT as another workspace\'s OWNER is 404 whatever the body: valid, garbage or past the bound', async () => {
        session.userId = other.userId;
        for (const body of [JSON.stringify({ enabled: true }), '{not json', 'x'.repeat(JSON_BODY_MAX_BYTES + 10)]) {
            expect((await call(PUT, 'PUT', other.workspaceSlug, body)).status).toBe(404);
        }
    });

    it('the operator\'s own garbage body is a 400, and a valid one with no token is 503 TOKEN_NOT_CONFIGURED', async () => {
        session.userId = operator.userId;
        expect((await call(PUT, 'PUT', operator.workspaceSlug, '{not json')).status).toBe(400);
        const res = await call(PUT, 'PUT', operator.workspaceSlug, JSON.stringify({ enabled: true }));
        expect(res.status).toBe(503);
        expect(await reasonOf(res)).toBe('TOKEN_NOT_CONFIGURED');
    });

    it('the operator\'s GET with no token is 503 TOKEN_NOT_CONFIGURED, and nothing is sent', async () => {
        session.userId = operator.userId;
        const res = await call(GET, 'GET', operator.workspaceSlug);
        expect(res.status).toBe(503);
        expect(await reasonOf(res)).toBe('TOKEN_NOT_CONFIGURED');
    });
});

/** Every element in a server component's returned tree (its own elements; components are not rendered). */
function elementsOf(node: ReactNode): Array<{ props: Record<string, unknown> }> {
    const out: Array<{ props: Record<string, unknown> }> = [];
    const walk = (n: unknown): void => {
        if (Array.isArray(n)) return n.forEach(walk);
        if (!isValidElement(n)) return;
        const props = n.props as Record<string, unknown>;
        out.push({ props });
        walk(props.children);
    };
    walk(node);
    return out;
}

describe('the pages', () => {
    it('the Operations page is notFound() for a non-operator OWNER', async () => {
        session.userId = other.userId;
        const err = await OperationsPage({ params: Promise.resolve({ workspaceSlug: other.workspaceSlug }) }).catch((e: unknown) => e);
        expect((err as { digest?: string }).digest).toBe('NEXT_HTTP_ERROR_FALLBACK;404');
    });

    it('the Operations page renders for the operator, saying why the switch cannot be read', async () => {
        session.userId = operator.userId;
        const tree = await OperationsPage({ params: Promise.resolve({ workspaceSlug: operator.workspaceSlug }) });
        const panel = elementsOf(tree).find((e) => 'initial' in e.props && 'failure' in e.props);
        expect(panel?.props.failure).toBe('TOKEN_NOT_CONFIGURED');
        expect(panel?.props.initial).toBeNull();
    });

    it('Settings offers no Operations link to another workspace\'s OWNER, and offers it to the operator', async () => {
        const linkIn = async (account: Account) => {
            session.userId = account.userId;
            const tree = await SettingsPage({ params: Promise.resolve({ workspaceSlug: account.workspaceSlug }) });
            const elements = elementsOf(tree);
            expect(elements.some((e) => e.props['data-testid'] === 'settings-page')).toBe(true);
            return elements.some((e) => e.props['data-testid'] === 'operations-link');
        };
        expect(await linkIn(other)).toBe(false);
        expect(await linkIn(operator)).toBe(true);
    });
});

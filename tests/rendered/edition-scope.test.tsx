/**
 * What the edition offers reaches a page through the workspace layout (10.3, D70), worked out on the server: the
 * browser is told, and reads no variable. Outside the provider every hosted screen reads as offered.
 */
import { render, screen } from '@testing-library/react';
import { pageCapabilities, EDITION_VARIABLE } from '@/lib/edition';
import { EditionScopeProvider, useEditionCapabilities } from '@/lib/workspace/edition-scope';

jest.mock('@/lib/workspace/current-workspace', () => ({
    getCurrentWorkspaceView: async () => ({ workspace: { workspaceSlug: 'ada' }, collaborator: false, paymentNotice: null }),
}));
jest.mock('@/lib/i18n/client-messages', () => ({ ClientMessages: ({ children }: { children: React.ReactNode }) => children }));
jest.mock('@/components/layout/WorkspaceAppShell', () => ({ WorkspaceAppShell: ({ children }: { children: React.ReactNode }) => children }));
jest.mock('@/components/layout/WorkspaceAddressMoved', () => ({ WorkspaceAddressMoved: () => null }));
jest.mock('@/components/billing/PaymentNoticeBanner', () => ({ PaymentNoticeBanner: () => null }));

import WorkspaceLayout from '@/app/w/[workspaceSlug]/layout';

function Offered() {
    const offered = Object.entries(useEditionCapabilities()).filter(([, on]) => on).map(([name]) => name);
    return <p data-testid="offered">{offered.sort().join(' ') || 'none'}</p>;
}
const offered = () => screen.getByTestId('offered').textContent;
const HOSTED = 'billing collaboration email operations publicPages shareLinks';

afterEach(() => {
    delete process.env[EDITION_VARIABLE];
});

it('hands down what it is given, and reads as hosted outside a provider', () => {
    const { unmount } = render(<Offered />);
    expect(offered()).toBe(HOSTED);
    unmount();
    render(
        <EditionScopeProvider capabilities={pageCapabilities({ [EDITION_VARIABLE]: 'local' })}>
            <Offered />
        </EditionScopeProvider>,
    );
    expect(offered()).toBe('none');
});

it.each([
    [undefined, HOSTED],
    ['local', 'none'],
])('the workspace layout provides the running edition’s (%s)', async (edition, expected) => {
    if (edition !== undefined) process.env[EDITION_VARIABLE] = edition;
    render(await WorkspaceLayout({ children: <Offered />, params: Promise.resolve({ workspaceSlug: 'ada' }) }));
    expect(offered()).toBe(expected);
});

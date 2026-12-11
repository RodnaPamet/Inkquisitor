/**
 * The OWNER's payment banner (D48, 7.H-a), rendered: a renewal Stripe is retrying says the plan stays; one Stripe gave
 * up on says the workspace is on Free and nothing is deleted; its one action asks for the billing portal, and a portal
 * that cannot be opened says so; axe.
 */
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { axe } from 'jest-axe';
import { PaymentNoticeBanner } from '@/components/billing/PaymentNoticeBanner';
import { mockFetch } from '../helpers/bible-ui';

const PORTAL = 'POST /api/w/ada/billing/portal';

describe('PaymentNoticeBanner', () => {
    it('PAST_DUE: the plan stays while Stripe retries; the action asks for the portal', async () => {
        const { requests } = mockFetch({ [PORTAL]: { json: { url: '#billing-portal' } } });
        const { container } = render(<PaymentNoticeBanner workspaceSlug="ada" notice="PAST_DUE" />);
        const alert = screen.getByRole('status');
        expect(alert).toHaveTextContent('did not go through');
        expect(alert).toHaveTextContent('your plan stays as it is');
        expect(alert).not.toHaveTextContent('Free plan');
        fireEvent.click(screen.getByRole('button', { name: 'Update payment method' }));
        await waitFor(() => expect(requests.map((r) => `${r.method} ${r.url}`)).toEqual([PORTAL]));
        expect(await axe(container)).toHaveNoViolations();
    });

    it('UNPAID: on the Free plan, books past its limit read-only, nothing deleted; a failed portal says so', async () => {
        mockFetch({ [PORTAL]: { status: 503, json: { error: { code: 'X', message: 'no', details: { reason: 'STRIPE_UNAVAILABLE' } } } } });
        render(<PaymentNoticeBanner workspaceSlug="ada" notice="UNPAID" />);
        const alert = screen.getByRole('status');
        expect(alert).toHaveTextContent('stopped retrying');
        expect(alert).toHaveTextContent('Free plan');
        expect(alert).toHaveTextContent('read-only');
        expect(alert).toHaveTextContent('Nothing is deleted');
        fireEvent.click(screen.getByRole('button', { name: 'Update payment method' }));
        expect(await screen.findByText('The billing portal could not be opened. Try again from Plan and billing.')).toBeInTheDocument();
        expect(screen.getByRole('button', { name: 'Update payment method' })).not.toBeDisabled();
    });
});

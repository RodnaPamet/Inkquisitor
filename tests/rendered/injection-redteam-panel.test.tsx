/**
 * The operator's switch for the nightly injection red-team (2026-12-17), rendered: the state the server read; choosing
 * On PUTs `{ enabled: true }` and shows the server's answer; a refusal is worded from its code, never the server's
 * sentence, and the switch keeps the server's last value; the page's own failure (no token) is worded with no switch;
 * the last runs with their event, state and link; axe.
 */
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { axe } from 'jest-axe';
import { InjectionRedteamPanel } from '@/components/settings/InjectionRedteamPanel';
import type { InjectionRedteamView } from '@/lib/operations/view';
import { mockFetch } from '../helpers/bible-ui';

const URL = '/api/w/ada/operations/injection-redteam';
const RUNS: InjectionRedteamView['runs'] = [
    { event: 'schedule', status: 'completed', conclusion: 'success', createdAt: '2026-12-16T01:23:05.000Z', htmlUrl: 'https://github.com/RodnaPamet/Inkquisitor/actions/runs/7' },
    { event: 'workflow_dispatch', status: 'completed', conclusion: 'failure', createdAt: '2026-12-15T09:00:00.000Z', htmlUrl: null },
];

function radio(name: RegExp) {
    return within(screen.getByRole('radiogroup', { name: 'Nightly injection red-team' })).getByRole('radio', { name });
}

it('shows the state, and choosing On sends { enabled: true } and shows the answer', async () => {
    const { requests } = mockFetch({ [`PUT ${URL}`]: { json: { enabled: true, runs: RUNS } } });
    const { container } = render(<InjectionRedteamPanel workspaceSlug="ada" initial={{ enabled: false, runs: RUNS }} failure={null} />);
    expect(radio(/^Off$/)).toHaveAttribute('aria-checked', 'true');
    expect(screen.getByTestId('injection-redteam-state')).toHaveTextContent('The nightly is off.');
    expect(screen.getByText(/at most \$2 a run/)).toBeInTheDocument();
    expect(await axe(container)).toHaveNoViolations();

    fireEvent.click(radio(/^On$/));
    await waitFor(() => expect(screen.getByTestId('injection-redteam-state')).toHaveTextContent('The nightly is now on.'));
    expect(requests).toEqual([{ method: 'PUT', url: URL, body: { enabled: true } }]);
    expect(radio(/^On$/)).toHaveAttribute('aria-checked', 'true');
});

it('choosing the value it already has sends nothing', () => {
    const { requests } = mockFetch({});
    render(<InjectionRedteamPanel workspaceSlug="ada" initial={{ enabled: true, runs: [] }} failure={null} />);
    fireEvent.click(radio(/^On$/));
    expect(requests).toEqual([]);
    expect(screen.getByText('The workflow has not run yet.')).toBeInTheDocument();
});

it('a refusal is worded from its code and the switch keeps the server\'s value', async () => {
    mockFetch({ [`PUT ${URL}`]: { status: 503, json: { error: { code: 'SERVICE_UNAVAILABLE', message: 'server sentence', details: { reason: 'GITHUB_FORBIDDEN' } } } } });
    render(<InjectionRedteamPanel workspaceSlug="ada" initial={{ enabled: false, runs: RUNS }} failure={null} />);
    fireEvent.click(radio(/^On$/));
    const alert = await screen.findByRole('alert');
    expect(alert).toHaveTextContent("The configured GitHub token cannot reach the repository's variables or workflow runs.");
    expect(alert).not.toHaveTextContent('server sentence');
    expect(radio(/^Off$/)).toHaveAttribute('aria-checked', 'true');
});

it('an unknown refusal gets the general sentence', async () => {
    mockFetch({ [`PUT ${URL}`]: { status: 500, json: { error: { code: 'INTERNAL', message: 'boom' } } } });
    render(<InjectionRedteamPanel workspaceSlug="ada" initial={{ enabled: false, runs: [] }} failure={null} />);
    fireEvent.click(radio(/^On$/));
    expect(await screen.findByRole('alert')).toHaveTextContent('The switch could not be changed just now.');
});

it('the page\'s own failure is worded, with no switch to press', () => {
    render(<InjectionRedteamPanel workspaceSlug="ada" initial={null} failure="TOKEN_NOT_CONFIGURED" />);
    expect(screen.getByRole('alert')).toHaveTextContent('No GitHub token is configured for this deployment');
    expect(screen.queryByRole('radiogroup')).not.toBeInTheDocument();
});

it('lists the last runs with their event, state and link', () => {
    render(<InjectionRedteamPanel workspaceSlug="ada" initial={{ enabled: true, runs: RUNS }} failure={null} />);
    const items = within(screen.getByTestId('injection-redteam-runs')).getAllByRole('listitem');
    expect(items).toHaveLength(2);
    expect(items[0]).toHaveTextContent('Nightly');
    expect(items[0]).toHaveTextContent('Succeeded');
    expect(within(items[0]).getByRole('link', { name: 'Open the run on GitHub' })).toHaveAttribute('href', 'https://github.com/RodnaPamet/Inkquisitor/actions/runs/7');
    expect(items[1]).toHaveTextContent('Started by hand');
    expect(items[1]).toHaveTextContent('Failed');
    expect(within(items[1]).queryByRole('link')).not.toBeInTheDocument();
});

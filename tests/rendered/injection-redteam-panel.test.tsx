/**
 * The operator's switch for the nightly injection red-team (2026-12-17), rendered: the state the server read; choosing
 * On PUTs `{ enabled: true }` and shows the server's answer; a refusal is worded from its code, never the server's
 * sentence, and the switch keeps the server's last value; the page's own failure (no token) is worded with no switch;
 * the last runs with their event, state and link; runs that could not be listed are said so, beside the switch's
 * state; a change waiting on another (SWITCH_BUSY) is worded; axe.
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
    const { requests } = mockFetch({ [`PUT ${URL}`]: { json: { enabled: true, runs: RUNS, runsFailure: null } } });
    const { container } = render(<InjectionRedteamPanel workspaceSlug="ada" initial={{ enabled: false, runs: RUNS, runsFailure: null }} failure={null} />);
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
    render(<InjectionRedteamPanel workspaceSlug="ada" initial={{ enabled: true, runs: [], runsFailure: null }} failure={null} />);
    fireEvent.click(radio(/^On$/));
    expect(requests).toEqual([]);
    expect(screen.getByText('The workflow has not run yet.')).toBeInTheDocument();
});

it('a refusal is worded from its code and the switch keeps the server\'s value', async () => {
    mockFetch({ [`PUT ${URL}`]: { status: 503, json: { error: { code: 'SERVICE_UNAVAILABLE', message: 'server sentence', details: { reason: 'GITHUB_FORBIDDEN' } } } } });
    render(<InjectionRedteamPanel workspaceSlug="ada" initial={{ enabled: false, runs: RUNS, runsFailure: null }} failure={null} />);
    fireEvent.click(radio(/^On$/));
    const alert = await screen.findByRole('alert');
    expect(alert).toHaveTextContent("The configured GitHub token cannot reach the repository's variables or workflow runs.");
    expect(alert).not.toHaveTextContent('server sentence');
    expect(radio(/^Off$/)).toHaveAttribute('aria-checked', 'true');
});

it('an unknown refusal gets the general sentence', async () => {
    mockFetch({ [`PUT ${URL}`]: { status: 500, json: { error: { code: 'INTERNAL', message: 'boom' } } } });
    render(<InjectionRedteamPanel workspaceSlug="ada" initial={{ enabled: false, runs: [], runsFailure: null }} failure={null} />);
    fireEvent.click(radio(/^On$/));
    expect(await screen.findByRole('alert')).toHaveTextContent('The switch could not be changed just now.');
});

it('the page\'s own failure is worded, with no switch to press', () => {
    render(<InjectionRedteamPanel workspaceSlug="ada" initial={null} failure="TOKEN_NOT_CONFIGURED" />);
    expect(screen.getByRole('alert')).toHaveTextContent('No GitHub token is configured for this deployment');
    expect(screen.queryByRole('radiogroup')).not.toBeInTheDocument();
});

it('lists the last runs with their event, state and link', () => {
    render(<InjectionRedteamPanel workspaceSlug="ada" initial={{ enabled: true, runs: RUNS, runsFailure: null }} failure={null} />);
    const items = within(screen.getByTestId('injection-redteam-runs')).getAllByRole('listitem');
    expect(items).toHaveLength(2);
    expect(items[0]).toHaveTextContent('Nightly');
    expect(items[0]).toHaveTextContent('Succeeded');
    expect(within(items[0]).getByRole('link', { name: 'Open the run on GitHub' })).toHaveAttribute('href', 'https://github.com/RodnaPamet/Inkquisitor/actions/runs/7');
    expect(items[1]).toHaveTextContent('Started by hand');
    expect(items[1]).toHaveTextContent('Failed');
    expect(within(items[1]).queryByRole('link')).not.toBeInTheDocument();
});

it('runs that could not be listed are said so, and the switch still shows its state (the 2026-12-17 review)', async () => {
    mockFetch({ [`PUT ${URL}`]: { json: { enabled: true, runs: [], runsFailure: 'GITHUB_UNAVAILABLE' } } });
    const { container } = render(<InjectionRedteamPanel workspaceSlug="ada" initial={{ enabled: false, runs: [], runsFailure: 'GITHUB_FORBIDDEN' }} failure={null} />);
    expect(screen.getByTestId('injection-redteam-runs-failure')).toHaveTextContent('The last runs could not be listed just now.');
    expect(screen.queryByText('The workflow has not run yet.')).not.toBeInTheDocument();
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
    expect(await axe(container)).toHaveNoViolations();

    fireEvent.click(radio(/^On$/));
    await waitFor(() => expect(screen.getByTestId('injection-redteam-state')).toHaveTextContent('The nightly is now on.'));
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
    expect(screen.getByTestId('injection-redteam-runs-failure')).toBeInTheDocument();
});

it('shows the value the server read again, not the one asked for', async () => {
    mockFetch({ [`PUT ${URL}`]: { json: { enabled: false, runs: [], runsFailure: null } } });
    render(<InjectionRedteamPanel workspaceSlug="ada" initial={{ enabled: false, runs: [], runsFailure: null }} failure={null} />);
    // Another OWNER switched it back meanwhile: the server re-read Off after this change, and the panel shows that.
    fireEvent.click(radio(/^On$/));
    await waitFor(() => expect(screen.getByTestId('injection-redteam-state')).toHaveTextContent('The nightly is now off.'));
    expect(radio(/^Off$/)).toHaveAttribute('aria-checked', 'true');
});

it('a change waiting on another is worded (SWITCH_BUSY)', async () => {
    mockFetch({ [`PUT ${URL}`]: { status: 409, json: { error: { code: 'CONFLICT', message: 'server sentence', details: { reason: 'SWITCH_BUSY' } } } } });
    render(<InjectionRedteamPanel workspaceSlug="ada" initial={{ enabled: false, runs: [], runsFailure: null }} failure={null} />);
    fireEvent.click(radio(/^On$/));
    expect(await screen.findByRole('alert')).toHaveTextContent('Another change of the switch was in progress.');
});

/**
 * A MODEL MADE READY, on the Assets page (Phase 14.4, D77), rendered: nothing is asked until the panel is opened; what is
 * sent is what is on show; why it cannot be is said in words; a run that is over brings the new version; axe.
 */
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { axe } from 'jest-axe';
import { PREPARE_POLL_MS, PreparePanel } from '@/components/assets/PreparePanel';
import { useAssetWords } from '@/components/assets/use-asset-words';
import { AssetPlan } from '@/components/assets/AssetPlan';
import { assetsApi, type AssetPreparingView, type AssetView, type PreparePlace, type VersionView } from '@/lib/game/asset/api-client';
import { PREPARE_REFUSALS } from '@/lib/game/asset/prepare';
import { ENGINE_MAPS, GREEN_MEANS, LEVEL_NOT_MADE, PREPARED_UVS } from '@/lib/game/asset/vocabulary';
import { mockFetch } from '../helpers/bible-ui';
import messages from '../../messages/game/en.json';

const URL = '/api/w/ada/books/game_1/assets/as_1/versions/v_1/prepare';
const SHA = 'a'.repeat(64);
const asset: AssetView = { id: 'as_1', elementId: 'el_1', key: 'crate', assetType: 'prop', budgetClass: null, solid: false, targetProfiles: ['unity-desktop-urp'], state: 'DRAFT', version: 1 };
const api = assetsApi('ada', 'game_1');
const place = (over: Partial<PreparePlace> = {}): PreparePlace => ({ projectLinkId: 'link_1', rootPath: '/home/ada/Models', state: 'LINKED', run: null, ...over });
const run = (over: Record<string, unknown>) => ({ id: 'run_1', status: 'QUEUED', stopReason: null, errorCode: null, detail: null, ...over }) as unknown as PreparePlace['run'];
const view = (over: Partial<AssetPreparingView> = {}): AssetPreparingView => ({ no: null, levels: true, places: [place()], ...over });
function Shown({ solid = false, shapes = 0, onMade = () => undefined }: { solid?: boolean; shapes?: number; onMade?: () => void }) {
    return <PreparePanel workspaceSlug="ada" bookId="game_1" api={api} asset={{ ...asset, solid }} version={{ id: 'v_1', sha256: SHA, manifest: { collision: Array(shapes).fill({}) } } as unknown as VersionView} words={useAssetWords()} onMade={onMade} />;
}
const open = async () => {
    fireEvent.click(screen.getByRole('button', { name: 'Choose what to do' }));
    await screen.findByText('/home/ada/Models');
};
afterEach(() => jest.useRealTimers());

it('asks nothing until it is opened, and sends what is on show for the version that was shown', async () => {
    const { requests } = mockFetch({ [`GET ${URL}`]: { json: view() }, [`POST ${URL}`]: { status: 201, json: { run: {} } } });
    const { container } = render(<Shown />);
    expect(requests).toEqual([]);
    await open();
    expect(screen.getByRole('radio', { name: 'Under its middle, on the ground' })).toBeChecked();
    // Turning faces is for a closed thing, and nobody said that this is one.
    expect(screen.getByRole('checkbox', { name: 'Turn every face outward' })).not.toBeChecked();
    // New coordinates cost the model the pictures that were painted for its old ones, and the choice says so.
    expect(screen.getByRole('radiogroup', { name: 'Texture coordinates' })).toHaveAccessibleDescription(/A picture that was painted for the old ones no longer fits\./);
    fireEvent.click(screen.getByRole('radio', { name: 'Make new ones for every part' }));
    fireEvent.click(screen.getByRole('button', { name: 'Make it ready here' }));
    await waitFor(() => expect(requests.filter((r) => r.method === 'GET')).toHaveLength(2));
    expect(requests.find((r) => r.method === 'POST')?.body).toEqual({
        projectLinkId: 'link_1',
        sha256: SHA,
        steps: [
            { id: 'transform.normalise', version: 1, pivot: 'BASE_CENTRE' },
            { id: 'mesh.clean', version: 1, mergeMetres: 0.0001, normals: 'KEEP' },
            { id: 'uv.auto', version: 1, angleDegrees: 66, margin: 0.01, where: 'ALL' },
            { id: 'mesh.lods', version: 1, ratios: [0.5, 0.25] },
            { id: 'mesh.collision', version: 1, shape: 'CONVEX' },
        ],
        fbx: true,
    });
    expect(await axe(container)).toHaveNoViolations();
});

it('smaller versions are offered only where an engine asks for them, and a solid thing has its faces turned', async () => {
    const { requests } = mockFetch({ [`GET ${URL}`]: { json: view({ levels: false }) }, [`POST ${URL}`]: { status: 409, json: { error: { code: 'CONFLICT', message: 'SERVER SENTENCE', details: { reason: 'VERSION_CHANGED' } } } } });
    render(<Shown solid />);
    await open();
    expect(screen.queryByRole('checkbox', { name: 'Make smaller versions' })).toBeNull();
    expect(screen.getByText('No engine it is for asks for smaller versions of it.')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('radio', { name: 'Leave them as they are' }));
    fireEvent.click(screen.getByRole('button', { name: 'Make it ready here' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('This is not the version that was shown.');
    expect((requests.find((r) => r.method === 'POST')?.body as { steps: Array<{ id: string; normals?: string }> }).steps.map((s) => s.normals ?? s.id)).toEqual(['transform.normalise', 'OUTWARD', 'mesh.collision']);
    expect(document.body).not.toHaveTextContent('SERVER SENTENCE');
});

it('shapes that came with it stay unless the author says otherwise, and an FBX is the author’s to leave out', async () => {
    const { requests } = mockFetch({ [`GET ${URL}`]: { json: view({ levels: false }) }, [`POST ${URL}`]: { status: 201, json: { run: {} } } });
    render(<Shown shapes={1} />);
    await open();
    expect(screen.getByRole('radio', { name: 'Leave what it has' })).toBeChecked();
    expect(screen.getByRole('radiogroup', { name: 'The shape a game bumps into' })).toHaveAccessibleDescription(/in place of any it came with/);
    fireEvent.click(screen.getByRole('checkbox', { name: 'Also write an FBX for each engine' }));
    fireEvent.click(screen.getByRole('button', { name: 'Make it ready here' }));
    await waitFor(() => expect(requests.some((r) => r.method === 'POST')).toBe(true));
    const sent = requests.find((r) => r.method === 'POST')!.body as { fbx: boolean; steps: Array<{ id: string }> };
    expect([sent.fbx, sent.steps.some((s) => s.id === 'mesh.collision')]).toEqual([false, false]);
});

it('a version that cannot be made ready says why, and offers no button', async () => {
    mockFetch({ [`GET ${URL}`]: { json: view({ no: 'RIGGED_MODEL' }) } });
    render(<Shown />);
    await open();
    expect(screen.getByText(/It has bones or parts that move/)).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Make it ready here' })).toBeNull();
});

it('with no Blender folder it says what is needed; with one that is gone, that', async () => {
    const answers = [view({ places: [] }), view({ places: [place({ state: 'MISSING' })] })];
    mockFetch({ [`GET ${URL}`]: () => ({ json: answers.shift() }) });
    const { unmount } = render(<Shown />);
    fireEvent.click(screen.getByRole('button', { name: 'Choose what to do' }));
    expect(await screen.findByText(/no Blender folder is linked/)).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Open the Engine page' })).toHaveAttribute('href', '/w/ada/books/game_1/engine');
    unmount();
    render(<Shown />);
    await open();
    expect(screen.getByText('This folder is not where it was.')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Make it ready here' })).toBeDisabled();
});

it('while Blender works it asks again, and tells the page once when it is over; what stopped it is worded', async () => {
    jest.useFakeTimers();
    const answers = [view({ places: [place({ run: run({ status: 'RUNNING' }) })] }), view({ places: [place({ run: run({ status: 'STOPPED', errorCode: 'TOO_LARGE', detail: 'BUDGET_EXCEEDED' }) })] })];
    const { requests } = mockFetch({ [`GET ${URL}`]: () => ({ json: answers.length > 1 ? answers.shift() : answers[0] }) });
    const onMade = jest.fn();
    render(<Shown onMade={onMade} />);
    fireEvent.click(screen.getByRole('button', { name: 'Choose what to do' }));
    await act(async () => void (await jest.advanceTimersByTimeAsync(10)));
    const at = screen.getByTestId('asset-prepare-place');
    expect(at).toHaveTextContent('Blender is working on it.');
    expect(within(at).queryByRole('button')).toBeNull();
    expect(onMade).not.toHaveBeenCalled();
    await act(async () => void (await jest.advanceTimersByTimeAsync(PREPARE_POLL_MS + 10)));
    expect(onMade).toHaveBeenCalledTimes(1);
    expect(at).toHaveTextContent('The last time, it stopped. The model, with its smaller versions, holds more than can be worked on here.');
    await act(async () => void (await jest.advanceTimersByTimeAsync(PREPARE_POLL_MS * 5)));
    expect(requests).toHaveLength(2);
});

it('whether it is one solid thing is the author’s to say, with the plan', () => {
    const onChange = jest.fn();
    render(<AssetPlan asset={asset} budgetClasses={[]} canRun busy={false} onChange={onChange} />);
    const box = screen.getByRole('checkbox', { name: 'It is one solid thing' });
    expect(box).not.toBeChecked();
    expect(screen.getByRole('button', { name: 'Save' })).toBeDisabled();
    fireEvent.click(box);
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));
    expect(onChange).toHaveBeenCalledWith({ targetProfiles: ['unity-desktop-urp'], budgetClass: null, solid: true });
});

it('every code has its words', () => {
    const m = messages.assets;
    const missing = (table: object, keys: readonly string[]) => keys.filter((k) => !Object.hasOwn(table, k));
    expect(missing(m.prepare.why, PREPARE_REFUSALS)).toEqual([]);
    expect(missing(m.prepared.uvs, PREPARED_UVS)).toEqual([]);
    expect(missing(m.prepared.notMade, LEVEL_NOT_MADE)).toEqual([]);
    expect(missing(m.prepared.beside.maps, ENGINE_MAPS)).toEqual([]);
    expect(missing(m.prepared.beside.green, GREEN_MEANS)).toEqual([]);
});

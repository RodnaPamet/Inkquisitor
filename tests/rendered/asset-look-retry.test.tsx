/**
 * The picture's own file is loaded on demand (Phase 14.5). Where it did not come, "Try again" asks for it again: a lazy
 * component that failed once would fail for ever.
 */
import { act, fireEvent, render, screen } from '@testing-library/react';

// What `next/dynamic` is in an App Router build; Jest would take the Pages Router's, which handles a failed load differently.
jest.mock('next/dynamic', () => jest.requireActual('next/dist/shared/lib/app-dynamic'));
let mockFileIsAway = true;
jest.mock('@/components/game/AssetViewer', () => {
    if (mockFileIsAway) throw new Error('Loading chunk 412 failed');
    return { __esModule: true, default: () => <p>The picture</p> };
});

import { AssetLook } from '@/components/assets/AssetLook';
import { KeyboardShortcutProvider } from '@/lib/hooks/use-keyboard-shortcut';
import { assetsApi, type VersionView } from '@/lib/game/asset/api-client';
import { mockFetch } from '../helpers/bible-ui';

const SHA = '2'.repeat(64);
const settle = () => act(async () => void (await new Promise((resolve) => setTimeout(resolve, 0))));

it('a file that did not come is said, the figures stand, and Try again asks for it once more', async () => {
    const quiet = jest.spyOn(console, 'error').mockImplementation(() => undefined);
    const list = { open: `${SHA}.gltf`, levels: [{ level: 0, triangles: 12, bounds: { low: [0, 0, 0], high: [1, 1.5, 1] } }], collision: null, materials: [], materialsUnnamed: 0, shown: { triangles: 12, picturesSmaller: 0, picturesLeftOut: 0, materialsPlainer: 0, materialsGathered: 0, partsNotDrawn: 0, animations: 0, shapes: 0 } };
    mockFetch({ 'GET /api/w/ada/books/game_1/assets/versions/v_2/preview': { json: { files: [{ path: 'engine-unreal/crate.glb', role: 'engine-unreal', sha256: SHA, preview: 'READY', simplified: false, list }] } } });
    const version = { id: 'v_2', number: 2, manifest: { representations: [{ role: 'engine-unreal', format: 'glb', sha256: SHA, bytes: 1, path: 'engine-unreal/crate.glb' }] } } as unknown as VersionView;
    render(
        <KeyboardShortcutProvider>
            <AssetLook api={assetsApi('ada', 'game_1')} version={version} versions={[]} canRun />
        </KeyboardShortcutProvider>,
    );
    fireEvent.click(screen.getByRole('button', { name: 'Show the model' }));
    expect(await screen.findByTestId('picture-failed')).toHaveTextContent('The picture could not be drawn.');
    expect(screen.getByTestId('picture-failed')).not.toHaveTextContent('chunk');
    expect(screen.getByTestId('asset-look-figures')).toHaveTextContent('Height1.5 m');
    mockFileIsAway = false;
    fireEvent.click(screen.getByRole('button', { name: 'Try again' }));
    await settle();
    expect(await screen.findByText('The picture')).toBeInTheDocument();
    expect(screen.queryByTestId('picture-failed')).toBeNull();
    quiet.mockRestore();
});

/**
 * LOOKING AT A MODEL (Phase 14.5, D77), rendered with a stand-in for the picture: a preview is asked for once and waited for,
 * what is less than the file is said, the figures stand without a picture, and every way it can go wrong has its words. What
 * is drawn is `tests/local/browser/viewer.spec.ts`'s.
 */
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { axe } from 'jest-axe';

// The shared mock leaves a plural as it is written, and here the figures are what is read: its own two forms are enough.
jest.mock('next-intl', () => {
    const shared = jest.requireActual('../../__mocks__/next-intl');
    const useTranslations = (namespace: string) => {
        const t = shared.useTranslations(namespace);
        const said = (key: string, params: Record<string, unknown> = {}): string =>
            String(t(key, params))
                .replace(/\{(\w+), plural, one \{([^{}]*)\} other \{([^{}]*)\}\}/g, (_m: string, name: string, one: string, other: string) => (params[name] === 1 ? one : other).replace(/#/g, Number(params[name]).toLocaleString('en-GB')))
                .replace(/\{(\w+), number\}/g, (_m: string, name: string) => Number(params[name]).toLocaleString('en-GB'));
        return Object.assign(said, t);
    };
    return { ...shared, useTranslations };
});

interface Fake {
    models: Array<{ url: string }>;
    asked: unknown[];
    closed: boolean;
    tell: { moved: () => void; lost: () => void };
}
const pictures: Fake[] = [];
let opens: () => Promise<void> = async () => undefined;
let draws = true;
jest.mock('@/components/game/viewer/scene', () => {
    class NoDrawing extends Error {}
    class ModelPicture {
        readonly own: Fake;
        constructor(_host: HTMLElement, models: Fake['models'], tell: Fake['tell']) {
            if (!draws) throw new NoDrawing();
            this.own = { models, tell, asked: [], closed: false };
            pictures.push(this.own);
        }
        open = async (front: string, shows: unknown) => {
            this.own.asked.push(front, shows);
            await opens();
        };
        act = (command: unknown) => void this.own.asked.push(command);
        show = (shows: unknown) => void this.own.asked.push(shows);
        close = () => void (this.own.closed = true);
    }
    return { NoDrawing, ModelPicture };
});

import { AssetLook, PREVIEW_POLL_MS } from '@/components/assets/AssetLook';
import { KeyboardShortcutProvider } from '@/lib/hooks/use-keyboard-shortcut';
import { assetsApi, type VersionMetaView, type VersionView } from '@/lib/game/asset/api-client';
import { PREVIEW_REASONS, type PreviewView } from '@/lib/game/asset/preview-list';
import { mockFetch } from '../helpers/bible-ui';
import messages from '../../messages/game/en.json';

const BASE = '/api/w/ada/books/game_1/assets/versions';
const [ONE, TWO] = ['1'.repeat(64), '2'.repeat(64)];
type Ready = Extract<PreviewView, { preview: 'READY' }>;
const ready = (sha: string, over: Partial<Ready['list']> = {}, simplified = false): Ready => ({
    path: 'engine-unreal/crate.glb', role: 'engine-unreal', sha256: sha, preview: 'READY', simplified,
    list: { open: `${sha}.gltf`, levels: [{ level: 0, triangles: 1_200, bounds: { low: [-1, 0, -0.25], high: [1, 1.5, 0.25] } }], collision: null, materials: ['Wood'], materialsUnnamed: 0, shown: { triangles: 1_200, picturesSmaller: 0, picturesLeftOut: 0, materialsPlainer: 0, materialsGathered: 0, partsNotDrawn: 0, animations: 0, shapes: 0 }, ...over },
});
const none = (sha: string): PreviewView => ({ path: 'engine-unreal/crate.glb', role: 'engine-unreal', sha256: sha, preview: 'NONE' });
const failed = (sha: string, at: string, reason: (typeof PREVIEW_REASONS)[number] = 'TOO_MUCH_MEMORY'): PreviewView => ({ path: 'engine-unreal/crate.glb', role: 'engine-unreal', sha256: sha, preview: 'FAILED', reason, at });
const meta = (number: number): VersionMetaView => ({ id: `v_${number}`, number, state: 'CHECKED' }) as VersionMetaView;
const version = (representations: unknown[] = [{ role: 'engine-unreal', format: 'glb', sha256: TWO, bytes: 10, path: 'engine-unreal/crate.glb' }]): VersionView => ({ ...meta(2), manifest: { representations } }) as unknown as VersionView;
/** What the server says of a version, one answer after the other; the last one stays. */
const says = (...answers: PreviewView[][]) => {
    let i = 0;
    return () => ({ json: { files: answers[Math.min(i++, answers.length - 1)] } });
};
const look = (over: Partial<React.ComponentProps<typeof AssetLook>> = {}) =>
    render(
        <KeyboardShortcutProvider>
            <AssetLook api={assetsApi('ada', 'game_1')} version={version()} versions={[meta(2), meta(1)]} canRun {...over} />
        </KeyboardShortcutProvider>,
    );
const press = (name: string) => fireEvent.click(screen.getByRole('button', { name }));
const drawn = () => waitFor(() => expect(screen.getByTestId('asset-viewer')).toHaveAttribute('data-phase', 'drawn'));

beforeEach(() => {
    pictures.length = 0;
    opens = async () => undefined;
    draws = true;
});
afterEach(() => jest.useRealTimers());

it('one that was made is shown at once; every button asks for what it says, and says where it is seen from', async () => {
    const { requests } = mockFetch({ [`GET ${BASE}/v_2/preview`]: says([ready(TWO, { levels: [0, 2].map((level) => ({ level, triangles: 9, bounds: { low: [0, 0, 0], high: [1, 1, 1] } })), collision: { triangles: 12 } })]) });
    const { container } = look();
    expect(requests).toHaveLength(0);
    press('Show the model');
    await drawn();
    expect(requests.map((r) => r.method)).toEqual(['GET']);
    expect(pictures[0]!.models).toMatchObject([{ url: `${BASE}/v_2/preview/${TWO}.gltf` }]);
    const off = { level: 0, wrongWay: false, wire: false, collision: false };
    expect(pictures[0]!.asked).toEqual(['front', off]);
    const steps: Array<[string, unknown, string]> = [
        ['Front', { look: 'front' }, 'Seen from the front.'],
        ['Side', { look: 'side' }, 'Seen from the side: its own left.'],
        ['Back', { look: 'back' }, 'Seen from behind.'],
        ['Top', { look: 'top' }, 'Seen from above, its front at the bottom.'],
        ['Nearer', { go: 'nearer' }, 'Seen from above, its front at the bottom.'],
        ['Turn left', { turn: 'left' }, 'Seen from where you turned it.'],
        ['As at the start', { reset: true }, 'Seen from the front, a little to the side and above.'],
        ['Turn right', { turn: 'right' }, 'Seen from where you turned it.'],
        ['Turn up', { turn: 'up' }, 'Seen from where you turned it.'],
        ['Turn down', { turn: 'down' }, 'Seen from where you turned it.'],
        ['Farther', { go: 'farther' }, 'Seen from where you turned it.'],
        ['Faces the wrong way round', { ...off, wrongWay: true }, 'Seen from where you turned it.'],
        ['Wire', { ...off, wrongWay: true, wire: true }, 'Seen from where you turned it.'],
        ['Collision shape', { ...off, wrongWay: true, wire: true, collision: true }, 'Seen from where you turned it.'],
        ['Level 2', { level: 2, wrongWay: true, wire: true, collision: true }, 'Seen from where you turned it.'],
        ['Wire', { level: 2, wrongWay: true, wire: false, collision: true }, 'Seen from where you turned it.'],
    ];
    for (const [name, asked, from] of steps) {
        press(name);
        expect([name, pictures[0]!.asked.at(-1)]).toEqual([name, asked]);
        expect(screen.getByTestId('viewer-from')).toHaveTextContent(from);
    }
    expect(screen.getByRole('button', { name: 'Collision shape' })).toHaveAttribute('aria-pressed', 'true');
    expect(screen.getByRole('button', { name: 'Wire' })).toHaveAttribute('aria-pressed', 'false');
    expect(screen.getByText(/drawn in bright pink/)).toBeInTheDocument();
    press('Front');
    act(() => pictures[0]!.tell.moved());
    expect(screen.getByRole('img', { name: 'A picture of Version 2. Seen from where you turned it.' })).toBeInTheDocument();
    expect(await axe(container)).toHaveNoViolations();
    press('Close the picture');
    expect(pictures[0]!.closed).toBe(true);
    await waitFor(() => expect(screen.getByRole('heading', { name: 'Look at it' })).toHaveFocus());
});

it('one that nobody has asked for is asked for once, by its hash, and waited for', async () => {
    jest.useFakeTimers();
    const { requests } = mockFetch({ [`GET ${BASE}/v_2/preview`]: says([none(TWO)], [none(TWO)], [ready(TWO)]), [`POST ${BASE}/v_2/preview`]: { status: 202, json: { sent: true } } });
    look();
    press('Show the model');
    await act(async () => void (await jest.advanceTimersByTimeAsync(10)));
    expect(screen.getByTestId('asset-look-state')).toHaveTextContent('The picture is being made.');
    expect(screen.queryByRole('button', { name: 'Show the model' })).toBeNull();
    await act(async () => void (await jest.advanceTimersByTimeAsync(PREVIEW_POLL_MS * 2 + 20)));
    expect(requests.filter((r) => r.method === 'POST').map((r) => r.body)).toEqual([{ sha256: TWO }]);
    expect(screen.getByTestId('asset-look-figures')).toBeInTheDocument();
    const settled = requests.length;
    await act(async () => void (await jest.advanceTimersByTimeAsync(PREVIEW_POLL_MS * 20)));
    expect(requests).toHaveLength(settled);
});

it('a reason that is older than the asking is not the answer; the new one is worded', async () => {
    jest.useFakeTimers();
    const [then, later] = ['2026-12-29T10:00:00.000Z', '2026-12-29T11:00:00.000Z'];
    mockFetch({ [`GET ${BASE}/v_2/preview`]: says([failed(TWO, then)], [failed(TWO, then)], [failed(TWO, later, 'PACKED_NOT_READ')]), [`POST ${BASE}/v_2/preview`]: { status: 202, json: { sent: true } } });
    look();
    press('Show the model');
    await act(async () => void (await jest.advanceTimersByTimeAsync(PREVIEW_POLL_MS + 20)));
    expect(screen.getByTestId('asset-look-state')).toHaveTextContent('The picture is being made.');
    await act(async () => void (await jest.advanceTimersByTimeAsync(PREVIEW_POLL_MS + 20)));
    expect(screen.getByTestId('asset-look-state')).toHaveTextContent('Version 2 cannot be shown. It is packed in a way that cannot be read here yet.');
    expect(screen.getByRole('button', { name: 'Try again' })).toBeEnabled();
});

it('somebody who may not start work on the computer is told so, and nothing is asked of it', async () => {
    const { requests } = mockFetch({ [`GET ${BASE}/v_2/preview`]: says([none(TWO)]) });
    look({ canRun: false });
    press('Show the model');
    await waitFor(() => expect(screen.getByTestId('asset-look-state')).toHaveTextContent('Nobody has had a picture of version 2 made yet, and you may not start one.'));
    expect(requests.some((r) => r.method === 'POST')).toBe(false);
});

it('what is drawn with less than the file holds is said, and the figures stay the file’s own', async () => {
    mockFetch({ [`GET ${BASE}/v_2/preview`]: says([ready(TWO, { levels: [{ level: 0, triangles: 2_000_000, bounds: { low: [0, 0, 0], high: [0.02, 1.23456, 12] } }], materials: ['gnp\u202eexe', 'Oak'], materialsUnnamed: 1, shown: { triangles: 199_000, picturesSmaller: 1, picturesLeftOut: 2, materialsPlainer: 3, materialsGathered: 40, partsNotDrawn: 1, animations: 2, shapes: 1 } }, true)]) });
    look();
    press('Show the model');
    await drawn();
    const less = screen.getByTestId('asset-look-simplified');
    expect(less).toHaveTextContent('Version 2 is simplified for viewing.');
    expect(within(less).getAllByRole('listitem').map((li) => li.textContent)).toEqual(['199,000 of 2,000,000 triangles are drawn.', '1 picture is drawn smaller.', '2 pictures could not be read and are left out.', '3 materials are drawn plainer: glass, clear coats and the like are not shown.', 'The smallest parts of 40 materials are drawn without them: the model has more parts than are drawn one by one.', '1 part is made of lines or points. It is not drawn, and not in the figures below.', 'Its 2 animations are not played: it is shown standing still.', '1 part can change shape, and is shown unchanged.']);
    const row = (name: string) => screen.getByRole('row', { name: new RegExp(`^${name}`) }).textContent;
    expect([row('Width'), row('Depth'), row('Triangles'), row('Materials')]).toEqual(['Width0.02 m', 'Depth12 m', 'Triangles2,000,000', 'Materials3']);
    expect(screen.getByTestId('asset-look-materials')).toHaveTextContent('Materials of version 2: gnp[U+202E]exe, Oak. 1 more is not named here.');
});

it('two versions stand in one picture, their figures side by side with what is between them', async () => {
    mockFetch({ [`GET ${BASE}/v_2/preview`]: says([ready(TWO)]), [`GET ${BASE}/v_1/preview`]: says([ready(ONE, { levels: [{ level: 0, triangles: 1_000, bounds: { low: [-1, 0, 0], high: [1, 3, 0.5] } }], materials: ['Wood', 'Iron'] })]) });
    const { container } = look();
    press('Show the model');
    await drawn();
    fireEvent.click(screen.getByRole('combobox', { name: /^Compare with/ }));
    fireEvent.click(await screen.findByRole('option', { name: 'Version 1' }));
    await waitFor(() => expect(pictures.at(-1)!.models).toHaveLength(2));
    await drawn();
    // One picture at a time: the one of version 2 alone was given back.
    expect(pictures.map((p) => p.closed)).toEqual([true, false]);
    expect(pictures[1]!.models.map((m) => m.url)).toEqual([`${BASE}/v_2/preview/${TWO}.gltf`, `${BASE}/v_1/preview/${ONE}.gltf`]);
    const cells = (name: string) => within(screen.getByRole('row', { name: new RegExp(`^${name}`) })).getAllByRole('cell').map((c) => c.textContent);
    expect(screen.getAllByRole('columnheader').map((c) => c.textContent)).toEqual(['Figure', 'Version 2', 'Version 1', 'Version 1 has']);
    expect([cells('Width'), cells('Height'), cells('Triangles'), cells('Materials')]).toEqual([['2 m', '2 m', 'The same'], ['1.5 m', '3 m', '1.5 m more'], ['1,200', '1,000', '200 less'], ['1', '2', '1 more']]);
    expect(screen.getByRole('img', { name: /^A picture of Version 2 and Version 1\./ })).toBeInTheDocument();
    expect(await axe(container)).toHaveNoViolations();
    press('Show this version alone');
    await waitFor(() => expect(pictures.at(-1)!.models).toHaveLength(1));
});

it('a browser that draws nothing shows the figures; a picture that was taken away is shown again', async () => {
    mockFetch({ [`GET ${BASE}/v_2/preview`]: says([ready(TWO)]) });
    draws = false;
    const { unmount, container } = look();
    press('Show the model');
    expect(await screen.findByTestId('viewer-none')).toHaveTextContent('This browser cannot draw it. Its figures are below.');
    expect(screen.getByTestId('asset-look-figures')).toHaveTextContent('Height1.5 m');
    expect(await axe(container)).toHaveNoViolations();
    unmount();

    draws = true;
    look();
    press('Show the model');
    await drawn();
    act(() => pictures.at(-1)!.tell.lost());
    expect(screen.getByRole('alert')).toHaveTextContent('The picture stopped.');
    expect(screen.getByRole('button', { name: 'Front' })).toBeDisabled();
    press('Show it again');
    await drawn();
    expect(pictures.map((p) => p.closed)).toEqual([true, false]);
});

it('one whose file is gone is made again once, and then given up in words', async () => {
    const { requests } = mockFetch({ [`GET ${BASE}/v_2/preview`]: says([ready(TWO)]) });
    opens = () => Promise.reject(new Error('gone'));
    look();
    press('Show the model');
    await waitFor(() => expect(screen.getByTestId('asset-look-state')).toHaveTextContent('The picture was there and did not open.'));
    expect(requests).toHaveLength(2);
    expect(pictures.every((p) => p.closed)).toBe(true);
    opens = async () => undefined;
    press('Try again');
    await drawn();
});

it('of several files one is picked, and one without a GLB offers nothing', async () => {
    const two = [{ role: 'master', format: 'glb', sha256: ONE, bytes: 1, path: 'master/crate.glb' }, { role: 'engine-unreal', format: 'glb', sha256: TWO, bytes: 1, path: 'engine-unreal/crate.glb' }];
    mockFetch({ [`GET ${BASE}/v_2/preview`]: says([{ ...ready(ONE), path: 'master/crate.glb', role: 'master' }, ready(TWO)]) });
    const { unmount } = look({ version: version(two) });
    fireEvent.click(screen.getByRole('combobox', { name: /^Which file/ }));
    fireEvent.click(await screen.findByRole('option', { name: /engine-unreal\/crate\.glb/ }));
    press('Show the model');
    await drawn();
    expect(pictures[0]!.models[0]!.url).toContain(TWO);
    unmount();
    const { container } = look({ version: version([{ ...two[0], format: 'fbx' }]) });
    expect(container).toHaveTextContent('');
});

it('every reason there may be no picture has its words', () => {
    expect(PREVIEW_REASONS.filter((r) => !Object.hasOwn(messages.assets.reasons, r))).toEqual([]);
});

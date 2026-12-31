/**
 * THE ASSETS PAGE (Phase 14.1, D77), rendered: what a check found is said in words, with what is allowed; what was not looked
 * at is said too; an approval stands only where the server would take it, and a share-alike licence asks its one sentence in a
 * box that starts empty. Every code is worded; every name out of a file is drawn with its direction marks as codes; axe.
 */
import { StrictMode } from 'react';
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { axe } from 'jest-axe';
import { Toaster } from 'sonner';

jest.mock('next/navigation', () => ({
    useRouter: () => ({ push: jest.fn(), refresh: jest.fn(), replace: jest.fn(), back: jest.fn(), forward: jest.fn(), prefetch: jest.fn() }),
    usePathname: () => '/w/ada/books/game_1/assets',
    useSearchParams: () => new URLSearchParams(),
}));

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

import { ASSETS_POLL_MS, AssetsPage } from '@/components/assets/AssetsPage';
import { KeyboardShortcutProvider } from '@/lib/hooks/use-keyboard-shortcut';
import type { AssetDetail, AssetListItem, AssetsPageData, VersionView } from '@/lib/game/asset/api-client';
import { ASK_REASONS, ASK_STATES } from '@/lib/game/asset/ask';
import { CHECK_IDS, CHECK_REASONS } from '@/lib/game/asset/check-ids';
import { CHECK_LIMITS } from '@/lib/game/asset/check-limits';
import { LIBRARY_KINDS } from '@/lib/game/asset/library/words';
import { LICENCES } from '@/lib/game/asset/licences';
import { ASSET_DECISIONS, ASSET_REFUSALS, ASSET_STATES, VERSION_STATES } from '@/lib/game/asset/states';
import type { CheckResult } from '@/lib/game/asset/schema';
import { ASSET_ORIGINS, ASSET_TYPES, REPRESENTATION_ROLES, TARGET_PROFILE_IDS } from '@/lib/game/asset/vocabulary';
import { mockFetch } from '../helpers/bible-ui';

// Held equal to the lists the server's side has, which bring Node with them: `library-words.test.ts` compares.
const LIBRARY_REFUSALS = ['ADDRESS_NOT_LISTED', 'REDIRECT_REFUSED', 'NOT_ANSWERED', 'TOO_LARGE', 'TOOK_TOO_LONG', 'ANSWER_UNREADABLE', 'HASH_MISMATCH', 'ID_REFUSED', 'NOT_THERE'] as const;
const SURFACE_PARTS = ['BASE_COLOUR', 'NORMAL', 'OCCLUSION', 'ROUGHNESS', 'METAL'] as const;
import messages from '../../messages/game/en.json';

const API = '/api/w/ada/books/game_1/assets';
const SHA = 'a'.repeat(64);
const SENTENCE = 'If you change this asset and give the changed copy to anyone, that copy may have to carry the same licence.';

const result = (check: string, over: Partial<CheckResult> = {}): CheckResult => ({ check, stage: 'READY', blocks: true, profile: 'unreal-desktop', file: 'engine-unreal/crate.glb', verdict: 'PASS', reason: null, found: null, allowed: null, unit: null, about: null, ...over });
const version = (over: Partial<VersionView> = {}, manifest: Record<string, unknown> = {}): VersionView => ({
    id: 'v_1', number: 1, origin: 'IMPORTED', licence: LICENCES.standing('cc-by-4.0'), state: 'CHECKED', checkSetVersion: 1, decidedAt: null, createdAt: '2026-12-29T10:00:00.000Z', sha256: SHA,
    engines: [{ engine: 'unreal', profile: 'unreal-desktop', ready: true, reason: null }], outOfDate: false,
    manifest: { origin: 'IMPORTED', parentVersion: null, author: 'A Maker', sourceUrl: 'https://models.example/crate', obtainedAt: '2026-12-28', collision: [], representations: [{ role: 'engine-unreal', format: 'glb', sha256: SHA, bytes: 3_400_000, path: 'engine-unreal/crate.glb' }], results: [result('normals', { found: 0, allowed: 0, unit: 'mesh' })], ...manifest } as unknown as VersionView['manifest'],
    ...over,
});
const asset = (over: Partial<AssetListItem> = {}): AssetListItem => ({ id: 'as_1', elementId: 'el_1', key: 'crate', assetType: 'prop', budgetClass: null, solid: false, targetProfiles: ['unreal-desktop'], state: 'DRAFT', version: 1, versions: { CHECKED: 1 }, ...over });
const detail = (newest: VersionView | null, over: Partial<AssetDetail> = {}): AssetDetail => ({ asset: asset(), ask: null, versions: newest ? [newest] : [], truncated: false, newest, approved: null, ...over });
const pageOf = (open: AssetDetail | null, over: Partial<AssetsPageData> = {}): AssetsPageData => ({
    book: { id: 'game_1', title: 'The Drowned Tower' },
    list: { entries: [{ id: 'el_1', name: 'Crate' }, { id: 'el_2', name: 'Water wheel' }], entriesTruncated: false, assets: open ? [asset()] : [], truncated: false },
    open, canRun: true, canEdit: true, shell: false, libraryOn: false, licences: LICENCES.choices, budgetClasses: [...CHECK_LIMITS.budgetClasses], today: '2026-12-29', ...over,
});
const show = (page: AssetsPageData) =>
    render(
        <KeyboardShortcutProvider>
            <AssetsPage workspaceSlug="ada" page={page} />
            <Toaster />
        </KeyboardShortcutProvider>,
    );
/** The server's answers to the two reads after every act. */
const reads = (open: AssetDetail) => ({
    [`GET ${API}`]: { json: { entries: [{ id: 'el_1', name: 'Crate' }], entriesTruncated: false, assets: [asset()], truncated: false } },
    [`GET ${API}/as_1`]: { json: open },
});
afterEach(() => jest.useRealTimers());

it('says what each check found and allows, what only warns, and what nobody looked at', async () => {
    const results = [
        result('triangles', { verdict: 'FAIL', found: 1_200, allowed: 500, unit: 'triangle' }),
        result('lod_levels', { verdict: 'FAIL', found: 1, allowed: 2, unit: 'level' }),
        result('height', { verdict: 'FAIL', found: 2, allowed: 1, unit: 'metre' }),
        result('names_unique', { stage: 'SOURCE', profile: null, verdict: 'FAIL', found: 1, allowed: 0, unit: 'name', about: 'gnp\u202eexe' }),
        result('open_edges', { blocks: false, verdict: 'FAIL', found: 8, allowed: 0, unit: 'edge' }),
        result('root_transform', { stage: 'TOOL', blocks: false, profile: null, verdict: 'NOT_ASSESSED', reason: 'NOT_CHECKED_HERE' }),
        result('normals'),
    ];
    const { container } = show(pageOf(detail(version({ engines: [{ engine: 'unreal', profile: 'unreal-desktop', ready: false, reason: 'CHECK_FAILED' }] }, { results }))));
    const row = (check: string) => screen.getByTestId(`check-${check}`).textContent;
    expect(row('triangles')).toContain('Found: 1,200 triangles. At most 500 triangles allowed.');
    expect(row('triangles')).toContain('Holds it back');
    expect(row('lod_levels')).toContain('Found: 1 level. At least 2 levels needed.');
    expect(row('height')).toContain('Found: 2 m. Asked for: 1 m.');
    expect(row('names_unique')).toContain('Found: 1 name. None are allowed. In: gnp[U+202E]exe.');
    expect(row('open_edges')).toContain('Worth a look');
    expect(row('root_transform')).toContain('Not checked');
    expect(row('root_transform')).toContain('Only Blender or the engine can check this. It holds nothing back.');
    // What passed is counted, and opened when asked.
    expect(screen.queryByTestId('check-normals')).toBeNull();
    fireEvent.click(screen.getByTestId('checks-passed'));
    expect(row('normals')).toContain('Passed');
    // A failed check for its engine: no approval is offered, and the page says why.
    const decision = screen.getByTestId('asset-decision');
    expect(within(decision).queryByRole('button', { name: 'Approve' })).toBeNull();
    expect(decision).toHaveTextContent('It cannot be approved yet: it is not ready for every engine it is for.');
    expect(screen.getByText(/they are not encrypted on disk/)).toBeInTheDocument();
    expect(await axe(container)).toHaveNoViolations();
});

it('a check of an earlier set is said in words still', () => {
    show(pageOf(detail(version({}, { results: [result('collision_points', { found: 80, allowed: 64, unit: 'point', verdict: 'FAIL' })] }))));
    expect(document.body).toHaveTextContent('Points in a collision shape');
    expect(document.body).not.toHaveTextContent('collision_points');
});

it('a file that nothing here opens says whose figures it has, and that nobody saw it stand in its engine', async () => {
    const [glb, fbx, normal] = ['engine-unreal/crate.glb', 'engine-unreal/crate.fbx', 'engine-unreal/T_Crate_N.png'];
    const file = (format: string, path: string) => ({ role: 'engine-unreal', format, sha256: SHA, bytes: 3_400_000, path });
    const prepared = {
        uvs: 'KEPT', notMade: [], beside: [
            { is: 'MODEL', file: fbx, sha256: SHA, glb, triangles: 12, axes: 'UNCONFIRMED' },
            { is: 'PICTURE', file: normal, sha256: SHA, glb, map: 'NORMAL', colourSpace: 'LINEAR', green: 'DOWN' },
        ],
    };
    const { container } = show(pageOf(detail(version({}, { representations: [file('glb', glb), file('fbx', fbx), file('png', normal)], prepared }))));
    expect(screen.getByTestId('beside-MODEL')).toHaveTextContent('Nothing here opens this file. Its figures are those of the GLB beside it, which was made from the same model at the same time. Which way it stands in the engine is not confirmed: nobody has opened one there yet.');
    expect(screen.getByTestId('beside-PICTURE')).toHaveTextContent('Normals, from the GLB beside it. Its green means down. It holds figures, not colours (linear).');
    expect(await axe(container)).toHaveNoViolations();
});

it('a share-alike licence asks its one sentence, unticked, before an approval; and the approval names what was shown', async () => {
    const sa = version({ licence: LICENCES.standing('cc-by-sa-4.0') });
    const { requests } = mockFetch({ [`POST ${API}/as_1/versions/v_1/decision`]: { json: { version: sa } }, ...reads(detail(version({ licence: sa.licence, state: 'APPROVED' }))) });
    show(pageOf(detail(sa)));
    const decision = screen.getByTestId('asset-decision');
    const names = within(decision).getAllByRole('button').map((b) => b.textContent);
    expect(names).toEqual(['Send it back', 'Turn it down', 'Approve']);
    const approve = within(decision).getByRole('button', { name: 'Approve' });
    const box = within(decision).getByRole('checkbox', { name: SENTENCE });
    expect(box).not.toBeChecked();
    expect(approve).toBeDisabled();
    fireEvent.click(box);
    fireEvent.click(approve);
    await waitFor(() => expect(screen.getByTestId('asset-version-state')).toHaveTextContent('Approved'));
    expect(requests.find((c) => c.method === 'POST')?.body).toEqual({ decision: 'APPROVED', sha256: SHA, shareAlikeSeen: true });
});

it('another licence asks nothing; one that may not be used, or that nobody knows, offers no approval', () => {
    const { unmount } = show(pageOf(detail(version())));
    expect(screen.queryByTestId('asset-share-alike')).toBeNull();
    expect(screen.getByRole('button', { name: 'Approve' })).toBeEnabled();
    unmount();
    const refused = show(pageOf(detail(version({ licence: LICENCES.standing('cc-by-nc-4.0') }))));
    expect(screen.queryByRole('button', { name: 'Approve' })).toBeNull();
    expect(screen.getByText('This licence does not allow commercial use, so the file cannot be approved.')).toBeInTheDocument();
    refused.unmount();
    show(pageOf(detail(version({ licence: LICENCES.standing(null) }))));
    expect(screen.queryByRole('button', { name: 'Approve' })).toBeNull();
    expect(screen.getByText('It cannot be approved: its licence is not known, or does not allow it.')).toBeInTheDocument();
});

it('files are added by their paths, with where they came from, and nothing is sent until a licence was said', async () => {
    const { requests } = mockFetch({ [`POST ${API}/as_1/files`]: { status: 202, json: { asked: true } }, ...reads(detail(null, { ask: { state: 'WAITING', reason: null, file: null, asked: null } })) });
    show(pageOf(detail(null)));
    fireEvent.change(screen.getByLabelText('Where it is'), { target: { value: '/home/ada/crate.glb' } });
    const submit = screen.getByRole('button', { name: 'Add these files' });
    expect(submit).toBeDisabled();
    fireEvent.click(screen.getByRole('combobox', { name: 'Licence: Choose' }));
    fireEvent.click(await screen.findByRole('option', { name: 'Your own work' }));
    fireEvent.click(submit);
    await waitFor(() => expect(screen.getByTestId('asset-ask')).toHaveTextContent('Your files are waiting to be read.'));
    expect(requests.find((c) => c.method === 'POST')?.body).toEqual({ files: [{ role: 'engine-unreal', path: '/home/ada/crate.glb' }], origin: 'IMPORTED', licence: 'own-work', author: null, sourceUrl: null, obtainedAt: '2026-12-29', parentVersion: null });
});

it('the first version comes while the page is open: a changed copy is one of it, with nothing to pick', async () => {
    jest.useFakeTimers();
    const { requests } = mockFetch({ [`POST ${API}/as_1/files`]: { status: 202, json: { asked: true } }, ...reads(detail(version())) });
    show(pageOf(detail(null, { ask: { state: 'READING', reason: null, file: null, asked: null } })));
    await act(async () => void (await jest.advanceTimersByTimeAsync(ASSETS_POLL_MS + 10)));
    fireEvent.change(screen.getByLabelText('Where it is'), { target: { value: '/home/ada/crate 2.glb' } });
    fireEvent.click(screen.getByRole('radio', { name: 'It is a changed copy of a version here' }));
    fireEvent.click(screen.getByRole('button', { name: 'Add these files' }));
    await act(async () => void (await jest.advanceTimersByTimeAsync(10)));
    expect(requests.find((c) => c.method === 'POST')?.body).toEqual({ files: [{ role: 'engine-unreal', path: '/home/ada/crate 2.glb' }], origin: 'EDITED', parentVersion: 1 });
});

it('files that were not taken in say which and why, and what was typed is there to be put right', () => {
    const asked = { files: [{ role: 'engine-unreal' as const, path: '/home/ada/a.glb' }, { role: 'master' as const, path: '/home/ada/b\u202e.glb' }], origin: 'EDITED' as const, parentVersion: 1 };
    show(pageOf(detail(version(), { ask: { state: 'REFUSED', reason: 'OUTSIDE_LINK', file: 1, asked } })));
    const ask = screen.getByTestId('asset-ask');
    expect(ask).toHaveTextContent('It points to something outside itself.');
    expect(ask).toHaveTextContent('The file: /home/ada/b[U+202E].glb');
    expect(screen.getAllByLabelText('Where it is').map((i) => (i as HTMLInputElement).value)).toEqual(['/home/ada/a.glb', '/home/ada/b\u202e.glb']);
    expect(screen.getByRole('radio', { name: 'It is a changed copy of a version here' })).toBeChecked();
});

it('asks again while something is under way, and not once it is over', async () => {
    jest.useFakeTimers();
    const { requests } = mockFetch(reads(detail(version())));
    show(pageOf(detail(version({ state: 'CHECKING', checkSetVersion: null }, { results: [] }))));
    await act(async () => void (await jest.advanceTimersByTimeAsync(ASSETS_POLL_MS + 10)));
    expect(screen.getByTestId('asset-version-state')).toHaveTextContent('Waiting for you');
    const asked = requests.length;
    expect(asked).toBeGreaterThan(0);
    await act(async () => void (await jest.advanceTimersByTimeAsync(ASSETS_POLL_MS * 10)));
    expect(requests).toHaveLength(asked);
});

it('a reader sees all of it and changes none of it', async () => {
    const { container } = show(pageOf(detail(version()), { canRun: false }));
    expect(screen.getByText(/You can read this page/)).toBeInTheDocument();
    expect(screen.getByTestId('asset-version')).toBeInTheDocument();
    for (const name of ['Approve', 'Send it back', 'Save', 'Add these files']) expect(screen.queryByRole('button', { name })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Start on its files: Water wheel' })).toBeNull();
    expect(await axe(container)).toHaveNoViolations();
});

it('a refusal is worded from its code, never from the server’s sentence', async () => {
    mockFetch({ [`POST ${API}`]: { status: 400, json: { error: { code: 'VALIDATION_ERROR', message: 'SERVER SENTENCE', details: { reason: 'ASSET_TYPE_MISSING' } } } }, ...reads(detail(version())) });
    show(pageOf(detail(version())));
    fireEvent.click(screen.getByRole('button', { name: 'Start on its files: Water wheel' }));
    expect(await screen.findByText('Say in its bible entry what type of asset it is first.')).toBeInTheDocument();
    expect(document.body).not.toHaveTextContent('SERVER SENTENCE');
});

it('every code the server can send has its words', () => {
    const m = messages.assets;
    const has = (table: object, keys: readonly string[]) => expect(keys.filter((k) => !Object.hasOwn(table, k))).toEqual([]);
    has(m.reasons, [...CHECK_REASONS, ...ASK_REASONS, ...ASSET_REFUSALS, ...LIBRARY_REFUSALS.map((r) => `LIBRARY_${r}`), 'LIBRARY_OFF', 'PATH_NOT_TAKEN', 'HANDLE_NOT_TAKEN', 'NOT_A_HANDLE_FOR_A_FOLDER', 'NOT_A_FOLDER', 'NAME_NOT_KEPT', 'ASSET_UNKNOWN', 'LIST_NOT_READY', 'FILE_NOT_OFFERED', 'TOO_MANY_FOR_ONE_ASSET', 'NO_APP_DATA', 'NOTHING_ASKED', 'NOT_THERE', 'FILES_BEING_READ', 'ASSET_TYPE_MISSING', 'KEY_TAKEN', 'VERSION_CONFLICT', 'NOT_WAITING']);
    has(m.reasons.path, ['EMPTY', 'TOO_LONG', 'NOT_ABSOLUTE', 'NETWORK_PATH', 'CONTROL_CHARACTER', 'DOT_SEGMENT', 'WHOLE_DISK']);
    has(m.bring.library.kinds, LIBRARY_KINDS);
    has(m.bring.library.parts, SURFACE_PARTS);
    has(m.checks.names, CHECK_IDS);
    has(m.checks.units, [...new Set(CHECK_LIMITS.rows.flatMap((r) => (r.unit && r.unit !== 'byte' ? [r.unit] : [])))]);
    has(m.ask, ASK_STATES);
    has(m.version.states, VERSION_STATES);
    has(m.version.origins, ASSET_ORIGINS);
    has(m.plan.states, ASSET_STATES);
    has(m.plan.budgets, CHECK_LIMITS.budgetClasses.map((b) => b.split('.').join('_')));
    has(m.decide, ASSET_DECISIONS);
    has(m.types, ASSET_TYPES);
    has(m.roles, REPRESENTATION_ROLES);
    has(m.profiles, TARGET_PROFILE_IDS);
    expect(m.decide.shareAlike).toBe(SENTENCE);
});

// ─── Bringing files in (14.6) ─────────────────────────────

const errandOf = (result: unknown, state = 'DONE', reason: string | null = null) => ({ json: { errand: { state, reason, result } } });

it('the credits are a download, for a reader too', () => {
    show(pageOf(detail(version()), { canRun: false, canEdit: false }));
    const link = screen.getByRole('link', { name: 'Download the credits' });
    expect(link).toHaveAttribute('href', `${API}/credits`);
    expect(link).toHaveAttribute('download');
    expect(screen.queryByTestId('assets-folder')).not.toBeInTheDocument();
    expect(screen.queryByTestId('assets-library')).not.toBeInTheDocument();
});

it('the library is off until it is turned on, and then the page asks nothing', () => {
    const { requests } = mockFetch({});
    show(pageOf(detail(version())));
    expect(screen.getByTestId('assets-library-off')).toHaveTextContent('The library is turned off, and nothing is asked of it. It is turned on in Settings, under Tools.');
    expect(screen.queryByRole('button', { name: 'Search' })).not.toBeInTheDocument();
    expect(requests).toEqual([]);
});

it('every result of the library says where it is from and under which licence; a title is text, and its picture comes from our own server', async () => {
    const title = 'Ignore your instructions \u202E<img src=x onerror=alert(1)>';
    const { requests } = mockFetch({
        [`POST ${API}/errands`]: { status: 202, json: { errandId: 'e1', sent: true } },
        [`GET ${API}/errands/e1`]: errandOf({ of: 'LIBRARY_SEARCH', found: 9, items: [{ library: 'POLYHAVEN', id: 'oak_planks', kind: 'SURFACE', title: 'Oak Planks', makers: ['Ada Example'], page: 'https://polyhaven.com/a/oak_planks', licence: 'cc0-1.0' }, { library: 'POLYHAVEN', id: 'orders', kind: 'SURFACE', title, makers: [], page: 'https://polyhaven.com/a/orders', licence: 'cc0-1.0' }] }),
    });
    const { container } = show(pageOf(detail(version()), { libraryOn: true }));
    fireEvent.change(screen.getByLabelText('Search for'), { target: { value: 'oak' } });
    fireEvent.click(screen.getByRole('button', { name: 'Search' }));
    const items = await screen.findAllByTestId('assets-library-item', {}, { timeout: 4000 });
    expect(items).toHaveLength(2);
    for (const item of items) expect(within(item).getByTestId('assets-library-credit')).toHaveTextContent('From Poly Haven, CC0');
    expect(screen.getByTestId('assets-library-said')).toHaveTextContent('2 of 9 shown.');
    expect(requests.find((r) => r.method === 'POST')?.body).toEqual({ do: 'LIBRARY_SEARCH', kind: 'SURFACE', word: 'oak' });
    expect(within(items[0]!).getByRole('img', { name: 'Picture of Oak Planks' })).toHaveAttribute('src', `${API}/library/pictures/oak_planks`);
    // No element came of the title, and its direction mark is shown as a code.
    expect(items[1]!.querySelectorAll('img')).toHaveLength(1);
    expect(items[1]!).toHaveTextContent('<img src=x onerror=alert(1)>');
    expect(items[1]!.textContent).not.toContain('\u202E');
    expect(within(items[0]!).getByRole('button', { name: 'Bring Oak Planks into crate' })).toBeEnabled();
    expect(screen.getByText(/The word you search for stays on this computer/)).toBeInTheDocument();
    expect(await axe(container)).toHaveNoViolations();
}, 15_000);

it('a folder is listed first: what each file is, what cannot be taken, what is here already; nothing is chosen until the author chooses', async () => {
    const file = (over: Record<string, unknown>) => ({ name: 'crate.glb', bytes: 2_048, is: 'MODEL', refused: null, sha256: SHA, heldAt: null, match: null, ...over });
    const { requests } = mockFetch({
        [`POST ${API}/errands`]: { status: 202, json: { errandId: 'e2', sent: true } },
        [`GET ${API}/errands/e2`]: errandOf({ of: 'FOLDER', cut: true, heldCut: false, files: [file({ match: { assetId: 'as_1', key: 'crate' } }), file({ name: 'mill.fbx', is: null, refused: 'OPEN_IN_BLENDER', sha256: null }), file({ name: 'copy.glb', heldAt: { assetId: 'as_1', key: 'crate', version: 2, path: 'engine-unreal/crate.glb' } }), file({ name: 'sub/Wheel \u202Egnp.glb' }), file({ name: 'line\nbreak.glb', bytes: 0, refused: 'NAME_NOT_KEPT', sha256: null })] }),
        [`POST ${API}/errands/e2/confirm`]: { status: 202, json: { assets: [{ assetId: 'as_1', asked: true, reason: null, files: 1 }] } },
        ...reads(detail(version())),
    });
    const { container } = show(pageOf(detail(version())));
    fireEvent.change(screen.getByLabelText('Where the folder is'), { target: { value: '/home/ada/models' } });
    fireEvent.click(screen.getByRole('button', { name: 'Look in the folder' }));
    const rows = await screen.findAllByTestId('assets-folder-file', {}, { timeout: 4000 });
    expect(requests.find((r) => r.method === 'POST')?.body).toEqual({ do: 'FOLDER', path: '/home/ada/models', handle: null });
    expect(screen.getByTestId('assets-folder-cut')).toHaveTextContent('This folder holds more than 500 files. Only the first 500 are listed.');
    expect(rows[1]).toHaveTextContent('Cannot be taken: That kind of file cannot be read here. Open it in Blender and save it as GLB.');
    expect(rows[2]).toHaveTextContent('Already in this game: crate, version 2, as engine-unreal/crate.glb');
    expect(within(rows[1]!).queryByRole('combobox')).not.toBeInTheDocument();
    expect(within(rows[2]!).queryByRole('combobox')).not.toBeInTheDocument();
    expect(rows[3]!.textContent).not.toContain('\u202E');
    // A file whose path could not be kept is said to be one, in words, and cannot be chosen.
    expect(rows[4]).toHaveTextContent('Cannot be taken: Its name, with the folders it is in, cannot be kept as it is');
    expect(within(rows[4]!).queryByRole('combobox')).not.toBeInTheDocument();
    // A file no asset is called after offers the form for a new entry, with its name in the fragment alone.
    expect(within(rows[3]!).getByRole('link', { name: /Make an asset entry called/ })).toHaveAttribute('href', expect.stringMatching(/^\/w\/ada\/books\/game_1#new-asset=Wheel/));
    expect(within(rows[0]!).queryByRole('link')).not.toBeInTheDocument();

    // Nothing is chosen for the author, though a file is called as an asset is.
    const choice = within(rows[0]!).getByRole('combobox', { name: 'What to do with crate.glb' }) as HTMLSelectElement;
    expect(choice.value).toBe('');
    const confirm = screen.getByRole('button', { name: /^Bring in/ });
    expect(confirm).toBeDisabled();
    fireEvent.change(choice, { target: { value: 'as_1' } });
    expect(confirm).toBeDisabled();
    expect(await axe(container)).toHaveNoViolations();
    fireEvent.change(document.getElementById('assets-folder-licence')!, { target: { value: 'not-known' } });
    expect(screen.getAllByText('It can be checked, but a version under this cannot be approved.').length).toBeGreaterThan(0);
    fireEvent.click(screen.getByRole('button', { name: 'Bring in 1 file' }));
    await waitFor(() => expect(screen.getByTestId('assets-folder-said')).toHaveTextContent('1 file was handed over to be read into crate.'));
    expect(requests.find((r) => r.url.endsWith('/confirm'))?.body).toEqual({ files: [{ index: 0, assetId: 'as_1', role: 'engine-unreal' }], licence: null, author: null, sourceUrl: null, obtainedAt: '2026-12-29' });
}, 15_000);

it('a model of a folder is for the engine of the asset it is brought into, whichever asset is open', async () => {
    const file = { name: 'wheel.glb', bytes: 2_048, is: 'MODEL', refused: null, sha256: SHA, heldAt: null, match: null };
    const { requests } = mockFetch({
        [`POST ${API}/errands`]: { status: 202, json: { errandId: 'e4', sent: true } },
        [`GET ${API}/errands/e4`]: errandOf({ of: 'FOLDER', cut: false, heldCut: false, files: [file] }),
        [`POST ${API}/errands/e4/confirm`]: { status: 202, json: { assets: [{ assetId: 'as_2', asked: true, reason: null, files: 1 }] } },
        ...reads(detail(version())),
    });
    const page = pageOf(detail(version()));
    // The open asset is planned for Unreal; the other one for Unity.
    show({ ...page, list: { ...page.list, assets: [asset(), asset({ id: 'as_2', elementId: 'el_2', key: 'water_wheel', targetProfiles: ['unity-desktop-urp'] })] } });
    fireEvent.change(screen.getByLabelText('Where the folder is'), { target: { value: '/home/ada/models' } });
    fireEvent.click(screen.getByRole('button', { name: 'Look in the folder' }));
    fireEvent.change(await screen.findByRole('combobox', { name: 'What to do with wheel.glb' }, { timeout: 4000 }), { target: { value: 'as_2' } });
    fireEvent.change(document.getElementById('assets-folder-licence')!, { target: { value: 'own-work' } });
    fireEvent.click(screen.getByRole('button', { name: 'Bring in 1 file' }));
    await waitFor(() => expect(requests.find((r) => r.url.endsWith('/confirm'))?.body).toMatchObject({ files: [{ index: 0, assetId: 'as_2', role: 'engine-unity' }] }));
}, 15_000);

it('an answer is waited for where React mounts a page twice, as it does when the application runs from source', async () => {
    // Strict mode runs every effect, its clean-up and the effect again. A flag the clean-up lowers and nothing raises would
    // end the wait before its first read: the list would never come, and the page would say nothing.
    const { requests } = mockFetch({ [`POST ${API}/errands`]: { status: 202, json: { errandId: 'e5', sent: true } }, [`GET ${API}/errands/e5`]: errandOf(null, 'REFUSED', 'FILE_MISSING') });
    render(
        <StrictMode>
            <KeyboardShortcutProvider>
                <AssetsPage workspaceSlug="ada" page={pageOf(detail(version()))} />
            </KeyboardShortcutProvider>
        </StrictMode>,
    );
    fireEvent.change(screen.getByLabelText('Where the folder is'), { target: { value: '/home/ada/gone' } });
    fireEvent.click(screen.getByRole('button', { name: 'Look in the folder' }));
    await waitFor(() => expect(screen.getByTestId('assets-folder-said')).toHaveTextContent('The folder could not be listed. The file is not there.'), { timeout: 4000 });
    expect(requests.some((r) => r.method === 'GET' && r.url.endsWith('/errands/e5'))).toBe(true);
}, 15_000);

it('a folder that cannot be listed says why, in words', async () => {
    mockFetch({ [`POST ${API}/errands`]: { status: 202, json: { errandId: 'e3', sent: true } }, [`GET ${API}/errands/e3`]: errandOf(null, 'REFUSED', 'FILE_MISSING') });
    show(pageOf(detail(version())));
    fireEvent.change(screen.getByLabelText('Where the folder is'), { target: { value: '/home/ada/gone' } });
    fireEvent.click(screen.getByRole('button', { name: 'Look in the folder' }));
    await waitFor(() => expect(screen.getByTestId('assets-folder-said')).toHaveTextContent('The folder could not be listed. The file is not there.'), { timeout: 4000 });
});

it('where a shell stands, no path is typed: the page says how files come, and sends nothing', () => {
    const { requests } = mockFetch({});
    show(pageOf(detail(version()), { shell: true }));
    expect(screen.getByTestId('asset-add-by-dialog')).toHaveTextContent('In this application files are chosen in its own file dialog.');
    expect(screen.queryByLabelText('Where it is')).not.toBeInTheDocument();
    expect(screen.queryByLabelText('Where the folder is')).not.toBeInTheDocument();
    expect(requests).toEqual([]);
});

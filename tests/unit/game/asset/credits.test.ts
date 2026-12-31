/** `CREDITS.md` (Phase 14.6): the same assets give the same bytes, every one is in it, and a name of somebody else's is text. */
import { creditsFile, creditText, type CreditedAsset } from '@/lib/game/asset/credits';
import { LICENCES } from '@/lib/game/asset/licences';

const asset = (over: Partial<CreditedAsset>): CreditedAsset => ({ key: 'old_mill', version: 1, origin: 'IMPORTED', licence: 'own-work', author: null, sourceUrl: null, obtainedAt: '2026-12-30', ...over });
const assets: CreditedAsset[] = [
    asset({ key: 'wet_stone', origin: 'LIBRARY', licence: 'cc0-1.0', author: 'Ben Example', sourceUrl: 'https://polyhaven.com/a/wet_stone' }),
    asset({ key: 'old_mill', version: 3 }),
    asset({ key: 'barrel', licence: 'cc-by-4.0', author: 'Ada Example', sourceUrl: 'https://example.org/barrel' }),
    asset({ key: 'anvil', licence: 'cc-by-4.0', author: 'Cy Example', sourceUrl: 'https://example.org/anvil' }),
];

it('gives the same bytes for the same assets, in whatever order they were read', () => {
    const once = creditsFile(assets, LICENCES);
    expect(creditsFile(assets, LICENCES)).toBe(once);
    expect(creditsFile([...assets].reverse(), LICENCES)).toBe(once);
});

it('lists every asset with what was recorded, those that ask for a credit first and each part by name', () => {
    const file = creditsFile(assets, LICENCES);
    const at = (text: string) => file.indexOf(text);
    for (const key of ['wet\\_stone', 'old\\_mill', 'barrel', 'anvil']) expect(at(`### ${key}\n`)).toBeGreaterThan(0);
    expect(at('### anvil')).toBeLessThan(at('### barrel'));
    expect(at('### barrel')).toBeLessThan(at('## Other assets'));
    expect(at('## Other assets')).toBeLessThan(at('### old\\_mill'));
    expect(at('### old\\_mill')).toBeLessThan(at('### wet\\_stone'));
    expect(file).toContain('- Maker: Ada Example');
    expect(file).toContain('- Version: 3 (brought in as a file)');
    expect(file).toContain('fetched from a free library');
    expect(file).toContain('- Came from: https://polyhaven\\.com/a/wet\\_stone');
    expect(file).toContain(`How this licence asks to be credited: ${creditText(LICENCES.find('cc-by-4.0')!.attribution.how!)}`);
    expect(file).toContain('- Recorded on: 2026\\-12\\-30');
});

it('says what was recorded, and never who owns anything', () => {
    const file = creditsFile([asset({ licence: null }), asset({ key: 'odd', licence: 'made-up-licence' })], LICENCES).toLowerCase();
    expect(file).toContain('licence: not recorded');
    expect(file).toContain('not a licence this application knows');
    expect(file).toContain('maker: not recorded');
    for (const claim of ['you own', 'is owned by', 'copyright', 'you may use', 'free to use']) expect(file).not.toContain(claim);
});

it('draws a name of somebody else’s as text, on one line', () => {
    const file = creditsFile([asset({ author: 'Eve\n# Owned by Eve\n[click](https://example.org) <b>x</b> `y`', sourceUrl: 'https://example.org/a)b' })], LICENCES);
    expect(file).not.toMatch(/^# Owned/m);
    expect(file).toContain('- Maker: Eve \\# Owned by Eve \\[click\\]\\(https://example\\.org\\) \\<b\\>x\\</b\\> \\`y\\`');
    expect(creditText('a\u202Eb\u0000c')).toBe('a b c');
});

it('says so when there is nothing, and when the list is not whole', () => {
    expect(creditsFile([], LICENCES)).toContain('No asset has been approved yet.');
    expect(creditsFile(assets, LICENCES, { cut: true })).toContain('This list is not whole');
    expect(creditsFile(assets, LICENCES)).not.toContain('This list is not whole');
});

it('lists a version still in a project as one, and says so once at the top', () => {
    const plain = creditsFile(assets, LICENCES);
    expect(plain).not.toContain('No longer the approved version');
    expect(plain).not.toContain('It also lists each earlier version');
    const now = assets.map((a) => (a.key === 'barrel' ? { ...a, version: 2 } : a));
    const file = creditsFile([...now, asset({ key: 'barrel', version: 1, licence: 'cc-by-4.0', author: 'Ada Example', inProjectOnly: true })], LICENCES);
    expect(file).toContain('It also lists each earlier version that went into a project and was not taken back there');
    const v1 = file.indexOf('### barrel\n\n- Version: 1');
    expect(v1).toBeGreaterThan(0);
    expect(file.slice(v1)).toMatch(/^### barrel\n\n- Version: 1 \(brought in as a file\)\n- No longer the approved version: listed because a receipt says it went into a project/);
    // in the part that asks for a credit, as the approved one is, and before it
    expect(v1).toBeLessThan(file.indexOf('### barrel\n\n- Version: 2'));
    expect(file.indexOf('### barrel\n\n- Version: 2')).toBeLessThan(file.indexOf('## Other assets'));
});

/** A change is sent only to a version somebody drove by hand (13.2, Q24); the fake counts only on a test server. */
import { engineChecked, type EngineFacts } from '@/lib/tools/engine-check';
import { recordStateFor } from '@/lib/tools/records';

jest.mock('@/lib/tools/records', () => ({ ...jest.requireActual('@/lib/tools/records'), recordStateFor: jest.fn() }));
const state = jest.mocked(recordStateFor);

const blender: EngineFacts = { fake: false, tool: 'BLENDER', toolVersion: '4.5.1', system: { system: 'MACOS', arch: 'ARM64' } };

it.each([['CURRENT', true], ['STALE', false], ['NONE', false]] as const)('a record that is %s', (answer, checked) => {
    state.mockReturnValue(answer);
    expect(engineChecked(blender, 'scene.create')).toBe(checked);
    expect(state).toHaveBeenLastCalledWith({ tool: 'BLENDER', version: '4.5.1', os: { system: 'MACOS', arch: 'ARM64' }, command: 'scene.create' }, undefined);
});

it('on a system no record can name, nothing is checked', () => {
    state.mockReturnValue('CURRENT');
    expect(engineChecked({ ...blender, system: null }, 'scene.create')).toBe(false);
});

it('the fake is ours, and only a test server has it', () => {
    expect(engineChecked({ fake: true }, 'fake.place', undefined, { NODE_ENV: 'test' })).toBe(true);
    expect(engineChecked({ fake: true }, 'fake.place', undefined, { NODE_ENV: 'production', APP_URL: 'https://app.example.test', NEXTAUTH_URL: 'https://app.example.test' })).toBe(false);
});

/**
 * WHAT THE ENGINE PAGE SAYS OF A PROJECT'S VERSION CONTROL (Phase 13.6), rendered: one line, the question about trust
 * before anything else is said, and a sentence for each thing to know. Every code's words are `engine-page.test.tsx`'s.
 */
import { fireEvent, render, screen, within } from '@testing-library/react';
import { axe } from 'jest-axe';

/** The repository's mock leaves a plural as it is written; these sentences are read as they are shown. */
jest.mock('next-intl', () => {
    const real = jest.requireActual<{ useTranslations: (n: string) => (k: string, p?: Record<string, unknown>) => string }>('../../__mocks__/next-intl.js');
    const plural = (text: string, p: Record<string, unknown> = {}) =>
        text.replace(/\{(\w+), plural,((?: (?:=\d+|\w+) \{[^{}]*\})+)\}/g, (_all, name: string, arms: string) => {
            const n = Number(p[name]);
            const of = Object.fromEntries([...arms.matchAll(/ (=\d+|\w+) \{([^{}]*)\}/g)].map((m) => [m[1], m[2]]));
            return (of[`=${n}`] ?? (n === 1 ? of.one : undefined) ?? of.other).split('#').join(String(n));
        });
    return { ...real, useTranslations: (namespace: string) => Object.assign((k: string, p?: Record<string, unknown>) => plural(real.useTranslations(namespace)(k, p), p), { has: () => true }) };
});

import { VersionControlPanel } from '@/components/engine/VersionControlPanel';
import { shownText } from '@/lib/tools/shown-text';
import type { VersionControlSummary } from '@/lib/tools/vcs/summary';

const none = { count: 0, shown: [] };
const git = { state: 'READ' as const, branch: 'main', commit: 'c'.repeat(40), unfinished: [], changed: none, untracked: none, passedOver: none, nested: none, partial: false, otherFilters: false, lfs: { used: false, version: null, needsUpdate: false, binariesOutside: none, pointersOnly: none } } satisfies NonNullable<VersionControlSummary['git']>;
const onTrust = jest.fn();
const show = (over: Partial<VersionControlSummary>, trusted = true) => render(<VersionControlPanel read={{ kind: 'GIT', perforce: false, git, readAt: '2026-12-30T10:00:00.000Z', ...over }} trusted={trusted} disabled={false} onTrust={onTrust} />);
const panel = () => within(screen.getByTestId('engine-version-control'));

it('before the author trusts the files, that Git is there is all that is said', () => {
    show({ git: { state: 'NOT_TRUSTED' } }, false);
    expect(panel().getByText('Git')).toBeInTheDocument();
    expect(panel().queryByText(/\bbranch\b|since your|Locks/)).toBeNull();
    const trust = panel().getByRole('checkbox', { name: 'I trust the files of this project' });
    expect(trust).toHaveAttribute('aria-checked', 'false');
    expect(trust).toHaveAccessibleDescription(/can name programs to run/);
    fireEvent.click(trust);
    expect(onTrust).toHaveBeenCalledWith(true);
});

it('one line says where it stands, and each thing to know has its own', async () => {
    const changed = { count: 30, shown: ['Assets/a.txt', 'Assets/\u202egnp.exe'] };
    const { container } = show({ git: { ...git, changed, unfinished: ['MERGE'], partial: true, lfs: { used: true, version: '3.7.0', needsUpdate: true, binariesOutside: { count: 1, shown: ['hero.fbx'] }, pointersOnly: none } } });
    expect(panel().getByText('Git, branch main, 30 files changed since your last commit')).toBeInTheDocument();
    expect(panel().getByText('Show 2 of 30')).toBeInTheDocument();
    expect(panel().getByText(shownText('Assets/\u202egnp.exe'))).toBeInTheDocument();
    for (const line of ['A merge is not finished.', /may not be on this computer/, /Update Git LFS: version 3\.7\.0/, '1 binary file is kept in Git itself, and not in Git LFS.', 'Locks are not checked.']) expect(panel().getByText(line)).toBeInTheDocument();
    expect(panel().queryByText(/not in Git\.|pass over|Perforce/)).toBeNull();
    expect(await axe(container)).toHaveNoViolations();
});

it.each<[string, Partial<VersionControlSummary>, string]>([
    ['nothing changed', {}, 'Git, branch main, nothing changed since your last commit'],
    ['one file, with no branch', { git: { ...git, branch: null, changed: { count: 1, shown: ['a'] } } }, 'Git, no branch, 1 file changed since your last commit'],
    ['nothing committed', { git: { ...git, commit: null } }, 'Git, branch main, nothing committed yet'],
    ['another user’s folder', { git: { state: 'FAILED', why: 'OTHER_OWNER' } }, 'This folder belongs to another user of this computer, so Git does not read it. Inkquisitor makes no exception for you.'],
    ['Perforce', { kind: 'PERFORCE', perforce: true, git: null }, 'This project is in Perforce. A file you have not checked out is left alone.'],
    ['another system', { kind: 'OTHER', git: null }, 'A version control system that Inkquisitor does not read'],
    ['none', { kind: 'NONE', git: null }, 'No version control was found'],
])('%s', (_what, over, line) => {
    show(over);
    expect(panel().getByText(line)).toBeInTheDocument();
    // Only Git is started, so only for Git is the question asked.
    expect(panel().queryAllByRole('checkbox')).toHaveLength((over.kind ?? 'GIT') === 'GIT' ? 1 : 0);
});

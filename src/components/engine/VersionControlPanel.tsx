'use client';

/**
 * What the project's version control says (Phase 13.6), read by the tool host and never changed by it. Before the author
 * trusts the project's files there is one line, that it is there, and the question. Every file name is the project's own
 * text, so it is drawn through `shownText`.
 */
import { useTranslations } from 'next-intl';
import { formatDateTime } from '@inkquisitor/ui/lib/format-date';
import type { GameProjectView } from '@/lib/tools/api-client';
import { shownText } from '@/lib/tools/shown-text';
import type { Counted } from '@/lib/tools/vcs/summary';
import { Question } from './Question';

type Read = NonNullable<GameProjectView['versionControl']>;
type GitRead = Extract<NonNullable<Read['git']>, { state: 'READ' }>;

function Names({ of }: { of: Counted }) {
    const t = useTranslations('game.engine.projects.versionControl');
    return (
        <details>
            <summary className="cursor-pointer text-xs text-content-muted">{t('show', { shown: of.shown.length, count: of.count })}</summary>
            <ul className="space-y-tight pl-default">
                {of.shown.map((name) => (
                    <li key={name} className="break-all text-xs text-content-default">
                        {shownText(name)}
                    </li>
                ))}
            </ul>
        </details>
    );
}

function GitLines({ git }: { git: GitRead }) {
    const t = useTranslations('game.engine.projects.versionControl');
    const { lfs } = git;
    const lists: Array<[string, Counted]> = [
        [t('changedFiles', { count: git.changed.count }), git.changed],
        [t('untracked', { count: git.untracked.count }), git.untracked],
        [t('passedOver', { count: git.passedOver.count }), git.passedOver],
        [t('nested', { count: git.nested.count }), git.nested],
        [t('binariesOutside', { count: lfs.binariesOutside.count }), lfs.used ? lfs.binariesOutside : { count: 0, shown: [] }],
        [t('pointersOnly', { count: lfs.pointersOnly.count }), lfs.pointersOnly],
    ];
    const notes = [
        ...git.unfinished.map((u) => t(`unfinished.${u}`)),
        ...(git.partial ? [t('partial')] : []),
        ...(git.otherFilters ? [t('otherFilters')] : []),
        ...(lfs.needsUpdate ? [t('lfsUpdate', { version: lfs.version ?? '' })] : []),
        t('locksNotChecked'),
    ];
    return (
        <>
            {lists.map(([line, of]) =>
                of.count > 0 ? (
                    <div key={line}>
                        <p className="text-sm text-content-default">{line}</p>
                        <Names of={of} />
                    </div>
                ) : null,
            )}
            {notes.map((n) => (
                <p key={n} className="text-sm text-content-default">
                    {n}
                </p>
            ))}
        </>
    );
}

export function VersionControlPanel({ read, trusted, disabled, onTrust }: { read: Read; trusted: boolean; disabled: boolean; onTrust: (yes: boolean) => void }) {
    const t = useTranslations('game.engine.projects.versionControl');
    const { kind, perforce, git } = read;
    const line = (): string => {
        if (git?.state !== 'READ') return t(`kinds.${kind}`);
        const branch = git.branch === null ? t('noBranch') : t('branch', { name: shownText(git.branch) });
        return git.commit === null ? t('noCommit', { branch }) : t('line', { branch, count: git.changed.count });
    };
    return (
        <div className="space-y-tight" data-testid="engine-version-control">
            <p className="text-sm font-medium text-content-emphasis">{line()}</p>
            {git?.state === 'FAILED' ? <p className="text-sm text-content-default">{t(`failed.${git.why}`)}</p> : null}
            {git?.state === 'READ' ? <GitLines git={git} /> : null}
            {perforce ? <p className="text-sm text-content-default">{t('perforce')}</p> : null}
            {kind === 'GIT' ? <Question label={t('trust')} help={t('trustHelp')} checked={trusted} disabled={disabled} onChange={onTrust} /> : null}
            <p className="text-xs text-content-muted">{t('readAt', { date: formatDateTime(read.readAt) })}</p>
        </div>
    );
}

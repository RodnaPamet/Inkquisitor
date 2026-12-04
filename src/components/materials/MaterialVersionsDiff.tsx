'use client';

/**
 * Two versions of a material compared (6.H-a, issue #91): the shared `<VersionDiff>` over the versions the list has
 * read, each version's sentences one a line and a blank line between paragraphs. The list carries no content, so the
 * two compared versions are fetched when they are picked and kept (a version never changes); until both have arrived
 * the diff body is hidden, so a half-loaded comparison never reads as a change (the bible history's rule).
 */
import { useCallback, useEffect, useRef, useState } from 'react';
import { useTranslations } from 'next-intl';
import { cn } from '@inkquisitor/ui/lib/cn';
import { VersionDiff } from '@/components/ui/VersionDiff';
import type { MaterialActions, VersionsPage, VersionView } from '@/lib/materials/api-client';

/** A version as diff lines: one sentence (a keyword) a line, a blank line where a paragraph starts. */
export function materialDiffText(version: Pick<VersionView, 'items'>): string {
    const lines: string[] = [];
    for (const item of version.items) {
        if (item.para && lines.length > 0) lines.push('');
        lines.push(item.text);
    }
    return lines.join('\n');
}

export function MaterialVersionsDiff({ versions, actions }: { versions: VersionsPage['versions']; actions: Pick<MaterialActions, 'version'> }) {
    const t = useTranslations('materials.versions');
    const latest = versions[0]?.versionNumber ?? 0;
    const [selection, setSelection] = useState<{ from: number; to: number }>(() => ({ from: versions[1]?.versionNumber ?? latest, to: latest }));
    const [texts, setTexts] = useState<ReadonlyMap<number, string>>(new Map());
    const [failed, setFailed] = useState<ReadonlySet<number>>(new Set());
    const requested = useRef(new Set<number>());

    const load = useCallback(
        async (n: number) => {
            if (requested.current.has(n)) return;
            requested.current.add(n);
            setFailed((s) => {
                if (!s.has(n)) return s;
                const next = new Set(s);
                next.delete(n);
                return next;
            });
            try {
                const version = await actions.version(n);
                setTexts((m) => new Map(m).set(n, materialDiffText(version)));
            } catch {
                requested.current.delete(n);
                setFailed((s) => new Set(s).add(n));
            }
        },
        [actions],
    );

    useEffect(() => {
        if (selection.from) void load(selection.from);
        if (selection.to) void load(selection.to);
    }, [selection, load]);

    if (versions.length < 2) return null;
    const ready = texts.has(selection.from) && texts.has(selection.to);
    const broken = failed.has(selection.from) || failed.has(selection.to);
    return (
        <section className="space-y-tight" aria-label={t('compare')} data-testid="material-versions-diff">
            <h3 className="text-sm font-medium text-content-emphasis">{t('compare')}</h3>
            <div className={cn(!ready && '[&_[data-testid=version-diff-body]]:invisible')} aria-busy={!ready}>
                <VersionDiff
                    versions={versions.map((v) => ({ id: String(v.versionNumber), versionNumber: v.versionNumber, contentType: null, text: texts.get(v.versionNumber) ?? '' }))}
                    fromVersionId={String(selection.from)}
                    toVersionId={String(selection.to)}
                    onSelectionChange={({ fromId, toId }) => setSelection({ from: Number(fromId), to: Number(toId) })}
                />
            </div>
            {!ready ? (
                <p className="text-xs text-content-muted" role="status">
                    {broken ? t('compareFailed') : t('compareLoading')}
                </p>
            ) : null}
        </section>
    );
}

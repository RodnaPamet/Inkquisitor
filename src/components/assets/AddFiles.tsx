'use client';

/**
 * "Add files" (Phase 14.1, D77): where they are on this computer, what each is for, and where they came from. Nothing is
 * uploaded: the paths are sent, and the part of the application that works with files copies them. A file that was changed
 * says which version it was made from, and nothing of its licence: that is the version's.
 */
import { useId, useState } from 'react';
import { useTranslations } from 'next-intl';
import { Button } from '@/components/ui/button';
import { Combobox } from '@/components/ui/combobox';
import { FormField } from '@/components/ui/form-field';
import { Input } from '@/components/ui/input';
import { RadioGroup, RadioGroupItem } from '@/components/ui/radio-group';
import type { AssetAsk } from '@/lib/game/asset/ask';
import { ASKED_FILES_MAX, ASKED_ROLES, type AskedRole } from '@/lib/game/asset/vocabulary';
import type { LicenceChoice } from '@/lib/game/asset/licences';
import { ROOT_PATH_MAX_CHARS } from '@/lib/tools/run-vocabulary';

const NOBODY_SAID = 'not-known';

export interface AddFilesProps {
    /** What was asked last and refused, to be put right. */
    start: AssetAsk | null;
    firstRole: AskedRole;
    /** The asset's versions, newest first. */
    versions: readonly number[];
    licences: readonly LicenceChoice[];
    today: string;
    busy: boolean;
    onAdd: (ask: AssetAsk) => Promise<boolean>;
    /** A shell stands round the application (14.6): files come by its own dialog, and no path is typed here. */
    shell?: boolean;
}

type TypedFile = { role: AskedRole; path: string };
const typed = (files: AssetAsk['files'] | undefined): TypedFile[] | null => {
    const list = (files ?? []).flatMap((f) => ('path' in f ? [{ role: f.role, path: f.path }] : []));
    return list.length > 0 ? list : null;
};

export function AddFiles({ start: asked, firstRole, versions, licences, today, busy, onAdd, shell = false }: AddFilesProps) {
    const t = useTranslations('game.assets');
    const id = useId();
    // What the application fetched itself is not something to type again.
    const start = asked?.origin === 'LIBRARY' ? null : asked;
    const from = start?.origin === 'IMPORTED' ? start : null;
    const [files, setFiles] = useState<TypedFile[]>(typed(start?.files) ?? [{ role: firstRole, path: '' }]);
    const [origin, setOrigin] = useState<'IMPORTED' | 'EDITED'>(start?.origin ?? 'IMPORTED');
    const [picked, setPicked] = useState<number | null>(start?.parentVersion ?? null);
    // The newest, until another is picked: the first version may come while this form is open.
    const parent = picked ?? versions[0] ?? null;
    const [licence, setLicence] = useState<string | null>(from ? (from.licence ?? NOBODY_SAID) : null);
    const [author, setAuthor] = useState(from?.author ?? '');
    const [sourceUrl, setSourceUrl] = useState(from?.sourceUrl ?? '');
    const [obtainedAt, setObtainedAt] = useState(from?.obtainedAt ?? today);

    const put = (i: number, over: Partial<TypedFile>) => setFiles(files.map((f, n) => (n === i ? { ...f, ...over } : f)));
    const chosen = licences.find((l) => l.code === licence);
    const ready = files.every((f) => f.path.trim() !== '') && (origin === 'EDITED' ? parent !== null : licence !== null && obtainedAt !== '');
    const submit = async () => {
        const ask: AssetAsk = origin === 'EDITED' ? { files, origin, parentVersion: parent! } : { files, origin, licence: licence === NOBODY_SAID ? null : licence, author: author.trim() || null, sourceUrl: sourceUrl.trim() || null, obtainedAt, parentVersion: null };
        if (!(await onAdd(ask))) return;
        setFiles([{ role: firstRole, path: '' }]);
    };

    // Until the application's own dialog is there (11.5), a packaged application says so and takes no path.
    if (shell) return <p className="max-w-prose text-sm text-content-muted" data-testid="asset-add-by-dialog">{t('add.byDialog')}</p>;
    return (
        <form
            className="space-y-default"
            aria-label={t('add.title')}
            onSubmit={(e) => {
                e.preventDefault();
                void submit();
            }}
        >
            <p className="max-w-prose text-sm text-content-muted">{t('add.help')}</p>
            {files.map((f, i) => (
                <fieldset key={i} className="space-y-tight">
                    <legend className="text-sm font-medium text-content-emphasis">{t('add.file', { number: i + 1 })}</legend>
                    <RadioGroup value={f.role} onValueChange={(v) => put(i, { role: v as AskedRole })} aria-label={t('add.role')} className="flex flex-wrap gap-default">
                        {ASKED_ROLES.map((r) => (
                            <label key={r} htmlFor={`${id}-${i}-${r}`} className="flex items-center gap-tight text-sm text-content-default">
                                <RadioGroupItem value={r} id={`${id}-${i}-${r}`} />
                                {t(`roles.${r}`)}
                            </label>
                        ))}
                    </RadioGroup>
                    <FormField label={t('add.path')} description={i === 0 ? t('add.pathHelp') : undefined}>
                        <Input id={`asset-path-${i}`} value={f.path} onChange={(e) => put(i, { path: e.target.value })} maxLength={ROOT_PATH_MAX_CHARS} autoComplete="off" spellCheck={false} />
                    </FormField>
                    {files.length > 1 ? (
                        <Button variant="ghost" size="sm" disabled={busy} onClick={() => setFiles(files.filter((_, n) => n !== i))} aria-label={t('add.takeAwayLabel', { number: i + 1 })}>
                            {t('add.takeAway')}
                        </Button>
                    ) : null}
                </fieldset>
            ))}
            {files.length < ASKED_FILES_MAX ? (
                <Button variant="ghost" size="sm" disabled={busy} onClick={() => setFiles([...files, { role: firstRole, path: '' }])}>
                    {t('add.another')}
                </Button>
            ) : null}

            {versions.length > 0 ? (
                <fieldset className="space-y-tight">
                    <legend className="text-sm font-medium text-content-emphasis">{t('add.where')}</legend>
                    <RadioGroup value={origin} onValueChange={(v) => setOrigin(v as 'IMPORTED' | 'EDITED')} aria-label={t('add.where')} className="space-y-tight">
                        {(['IMPORTED', 'EDITED'] as const).map((o) => (
                            <label key={o} htmlFor={`${id}-${o}`} className="flex items-center gap-tight text-sm text-content-default">
                                <RadioGroupItem value={o} id={`${id}-${o}`} />
                                {t(`add.origins.${o}`)}
                            </label>
                        ))}
                    </RadioGroup>
                </fieldset>
            ) : null}
            {origin === 'EDITED' ? (
                <Pick label={t('add.parent')} help={t('add.parentHelp')} value={parent === null ? null : String(parent)} options={versions.map((n) => ({ value: String(n), label: t('version.one', { number: n }) }))} onPick={(v) => setPicked(Number(v))} />
            ) : (
                <>
                    <Pick
                        label={t('add.licence')}
                        help={t('add.licenceHelp')}
                        value={licence}
                        options={[...licences.map((l) => ({ value: l.code, label: l.allowed ? l.name : t('add.notAllowed', { name: l.name }) })), { value: NOBODY_SAID, label: t('add.notKnown') }]}
                        onPick={setLicence}
                    />
                    {licence === NOBODY_SAID || chosen?.allowed === false ? <p className="text-sm text-content-warning">{t('add.noApproval')}</p> : null}
                    <FormField label={t('add.author')} description={t('add.authorHelp')}>
                        <Input id="asset-author" value={author} onChange={(e) => setAuthor(e.target.value)} maxLength={200} autoComplete="off" />
                    </FormField>
                    <FormField label={t('add.source')} description={t('add.sourceHelp')}>
                        <Input id="asset-source" value={sourceUrl} onChange={(e) => setSourceUrl(e.target.value)} maxLength={2_000} autoComplete="off" spellCheck={false} />
                    </FormField>
                    <FormField label={t('add.obtained')}>
                        <Input id="asset-obtained" type="date" value={obtainedAt} onChange={(e) => setObtainedAt(e.target.value)} />
                    </FormField>
                </>
            )}
            <Button type="submit" variant="primary" disabled={busy || !ready} id="asset-add">
                {t('add.submit')}
            </Button>
        </form>
    );
}

/** One of a list, by name. */
export function Pick({ label, help, value, options, onPick }: { label: string; help?: string; value: string | null; options: Array<{ value: string; label: string }>; onPick: (value: string) => void }) {
    const t = useTranslations('game.assets.add');
    const selected = options.find((o) => o.value === value) ?? null;
    return (
        <FormField label={label} description={help}>
            <Combobox<undefined, undefined> options={options} selected={selected} onSelect={(o) => onPick(o.value)} placeholder={t('choose')} buttonProps={{ 'aria-label': t('picked', { label, value: selected?.label ?? t('choose') }) }} />
        </FormField>
    );
}

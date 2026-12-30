'use client';

/**
 * "Bring files in" (Phase 14.6): a whole folder, or something of the one free library; and the credits file.
 *
 * A FOLDER IS LISTED FIRST and nothing is copied: what each file is, what cannot be taken and why, and what is in the game
 * already. Nothing is chosen beforehand: for each file the author says which asset it becomes a new version of, and one
 * button brings them all in. A file no asset is called after offers a link that opens the form for a new asset entry with
 * its name filled in; bringing files in never writes the bible.
 *
 * THE LIBRARY is off until somebody turns it on in Settings, and then this panel asks nobody. Every result says where it
 * is from and under which licence. Its pictures come through our own server. A title, a maker's name and a file's name are
 * somebody else's text: drawn through `shownText`, as text.
 */
import { useEffect, useId, useRef, useState } from 'react';
import { useTranslations } from 'next-intl';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { FormField } from '@/components/ui/form-field';
import { Heading } from '@/components/ui/typography';
import { Input } from '@/components/ui/input';
import { useFileSize } from '@/components/engine/use-figures';
import { APP_ROUTES } from '@/lib/app-routes';
import type { assetsApi, ErrandAsk, ErrandView } from '@/lib/game/asset/api-client';
import type { FolderFile } from '@/lib/game/asset/intake/errand-words';
import { FOLDER_FILES_MAX } from '@/lib/game/asset/intake/kinds';
import { LIBRARY_KINDS, LIBRARY_SIZES, LIBRARY_WORD_MAX } from '@/lib/game/asset/library/words';
import type { LicenceChoice } from '@/lib/game/asset/licences';
import { LOOSE_ROLE, type AskedRole } from '@/lib/game/asset/vocabulary';
import { ROOT_PATH_MAX_CHARS } from '@/lib/tools/run-vocabulary';
import { shownText } from '@/lib/tools/shown-text';
import { useAssetWords } from './use-asset-words';

const ERRAND_POLL_MS = 1_000;
const ERRAND_POLLS_MAX = 300;
const NOBODY_SAID = 'not-known';
const LEAVE = '';

type Api = ReturnType<typeof assetsApi>;
type Settled = Exclude<ErrandView, { state: 'WAITING' }>;

/** Ask, and read the answer until there is one. A refusal by the server is thrown; one by the host is the errand's own. */
function useErrand(api: Api) {
    const alive = useRef(true);
    // Raised by the effect itself, not only where the ref is made: run from source, React runs every effect, its clean-up and
    // the effect again, and a flag that only the clean-up touched would stay lowered and end every wait before its first read.
    useEffect(() => {
        alive.current = true;
        return () => void (alive.current = false);
    }, []);
    return async (ask: ErrandAsk): Promise<{ errandId: string; errand: Settled } | null> => {
        const { errandId, sent } = await api.errand(ask);
        if (!sent) return { errandId, errand: { state: 'REFUSED', reason: 'NOT_SENT', result: null } };
        for (let n = 0; n < ERRAND_POLLS_MAX && alive.current; n++) {
            await new Promise((r) => setTimeout(r, ERRAND_POLL_MS));
            const errand = await api.errandNow(errandId);
            if (errand.state !== 'WAITING') return { errandId, errand };
        }
        return alive.current ? { errandId, errand: { state: 'REFUSED', reason: 'HOST_STOPPED', result: null } } : null;
    };
}

export interface BringInProps {
    workspaceSlug: string;
    bookId: string;
    api: Api;
    /** The assets that can take files, by their keys. `role`: what a model brought into it is for, by the engine it was planned for. */
    assets: ReadonlyArray<{ id: string; key: string; role: AskedRole }>;
    /** The asset that is open, which the library brings things into. */
    open: { id: string; key: string } | null;
    licences: readonly LicenceChoice[];
    today: string;
    canRun: boolean;
    canEdit: boolean;
    shell: boolean;
    libraryOn: boolean;
    onBrought: () => void;
}

export function BringIn(props: BringInProps) {
    const t = useTranslations('game.assets.bring');
    return (
        <section aria-labelledby="assets-bring-title" className="space-y-default" data-testid="assets-bring">
            <Heading level={2} id="assets-bring-title">
                {t('title')}
            </Heading>
            <div className="space-y-tight text-sm">
                <a id="assets-credits" className="font-medium text-content-emphasis underline" href={props.api.credits()} download>
                    {t('credits')}
                </a>
                <p className="max-w-prose text-content-muted">{t('creditsHelp')}</p>
            </div>
            {props.canRun ? <FolderPanel {...props} /> : null}
            {props.canRun ? <LibraryPanel {...props} /> : null}
        </section>
    );
}

function FolderPanel({ workspaceSlug, bookId, api, assets, licences, today, canEdit, shell, onBrought }: BringInProps) {
    const t = useTranslations('game.assets.bring.folder');
    const ta = useTranslations('game.assets.add');
    const tb = useTranslations('game.assets');
    const words = useAssetWords();
    const size = useFileSize();
    const id = useId();
    const run = useErrand(api);
    const [path, setPath] = useState('');
    const [busy, setBusy] = useState(false);
    const [said, setSaid] = useState<string | null>(null);
    const [list, setList] = useState<{ errandId: string; files: FolderFile[]; cut: boolean; heldCut: boolean } | null>(null);
    const [into, setInto] = useState<Record<number, string>>({});
    const [licence, setLicence] = useState(LEAVE);
    const [author, setAuthor] = useState('');
    const [sourceUrl, setSourceUrl] = useState('');
    const [obtainedAt, setObtainedAt] = useState(today);

    const look = async () => {
        setBusy(true);
        setSaid(t('looking'));
        setList(null);
        setInto({});
        try {
            const got = await run({ do: 'FOLDER', path, handle: null });
            if (!got) return;
            const { errand, errandId } = got;
            if (errand.state === 'DONE' && errand.result?.of === 'FOLDER') {
                setList({ errandId, ...errand.result });
                setSaid(errand.result.files.length === 0 ? t('empty') : null);
            } else setSaid(t('refused', { reason: words.reason(errand.reason ?? '') }));
        } catch (err) {
            setSaid(t('refused', { reason: words.refusal(err) }));
        } finally {
            setBusy(false);
        }
    };
    const chosen = Object.entries(into).filter(([, assetId]) => assetId !== LEAVE);
    const confirm = async () => {
        if (!list) return;
        setBusy(true);
        try {
            const { assets: answered } = await api.confirmFolder(list.errandId, {
                files: chosen.map(([index, assetId]) => ({ index: Number(index), assetId, role: list.files[Number(index)]!.is === 'MODEL' ? (assets.find((a) => a.id === assetId)?.role ?? LOOSE_ROLE) : LOOSE_ROLE })),
                licence: licence === NOBODY_SAID ? null : licence,
                author: author.trim() || null,
                sourceUrl: sourceUrl.trim() || null,
                obtainedAt,
            });
            const keyOf = (assetId: string) => assets.find((a) => a.id === assetId)?.key ?? '';
            setSaid(answered.map((a) => (a.asked ? t('done', { count: a.files, key: keyOf(a.assetId) }) : t('notDone', { key: keyOf(a.assetId), reason: words.reason(a.reason ?? '') }))).join(' '));
            setList(null);
            setInto({});
            onBrought();
        } catch (err) {
            setSaid(words.refusal(err));
        } finally {
            setBusy(false);
        }
    };
    const standing = (f: FolderFile): string => {
        if (f.refused) return t('refusedFile', { reason: words.reason(f.refused) });
        if (f.heldAt) return t('held', { key: f.heldAt.key, version: f.heldAt.version, path: f.heldAt.path });
        return f.sha256 === null ? t('notCompared') : t('new');
    };
    const takeable = (f: FolderFile): boolean => f.refused === null && f.heldAt === null && f.sha256 !== null;
    const nameOf = (f: FolderFile): string => {
        const base = f.name.slice(f.name.lastIndexOf('/') + 1);
        return base.includes('.') ? base.slice(0, base.lastIndexOf('.')) : base;
    };

    return (
        <Card className="space-y-default p-default" data-testid="assets-folder">
            <Heading level={3}>{t('title')}</Heading>
            <p className="max-w-prose text-sm text-content-muted">{t('help')}</p>
            {shell ? (
                <p className="max-w-prose text-sm text-content-muted">{ta('byDialog')}</p>
            ) : (
                <form
                    className="space-y-tight"
                    aria-label={t('title')}
                    onSubmit={(e) => {
                        e.preventDefault();
                        void look();
                    }}
                >
                    <FormField label={t('path')} description={t('pathHelp')}>
                        <Input id="assets-folder-path" value={path} onChange={(e) => setPath(e.target.value)} maxLength={ROOT_PATH_MAX_CHARS} autoComplete="off" spellCheck={false} />
                    </FormField>
                    <Button type="submit" variant="secondary" disabled={busy || path.trim() === ''} id="assets-folder-look">
                        {t('look')}
                    </Button>
                </form>
            )}
            <p role="status" className="text-sm text-content-default" data-testid="assets-folder-said">
                {said}
            </p>
            {list && list.files.length > 0 ? (
                <div className="space-y-default">
                    {list.cut ? <p className="text-sm text-content-warning" data-testid="assets-folder-cut">{t('cut', { max: FOLDER_FILES_MAX })}</p> : null}
                    {list.heldCut ? <p className="text-sm text-content-warning">{t('heldCut')}</p> : null}
                    {assets.length === 0 ? <p className="max-w-prose text-sm text-content-muted">{t('noAssetsYet')}</p> : null}
                    <div className="overflow-x-auto">
                        <table className="w-full text-left text-sm">
                            <caption className="sr-only">{t('caption')}</caption>
                            <thead>
                                <tr className="text-content-muted">
                                    <th scope="col" className="p-1 font-medium">{t('name')}</th>
                                    <th scope="col" className="p-1 font-medium">{t('is')}</th>
                                    <th scope="col" className="p-1 font-medium">{t('standing')}</th>
                                    <th scope="col" className="p-1 font-medium">{t('into')}</th>
                                </tr>
                            </thead>
                            <tbody>
                                {list.files.map((f, i) => (
                                    <tr key={i} className="border-t border-border-subtle align-top" data-testid="assets-folder-file">
                                        <th scope="row" className="break-all p-1 font-normal text-content-emphasis">
                                            {shownText(f.name)} <span className="text-content-muted">({size(f.bytes)})</span>
                                        </th>
                                        <td className="p-1 text-content-default">{t(`kinds.${f.is ?? 'none'}`)}</td>
                                        <td className="break-all p-1 text-content-default">{standing(f)}</td>
                                        <td className="p-1 text-content-default">
                                            {!takeable(f) ? null : assets.length > 0 ? (
                                                <select
                                                    id={`${id}-into-${i}`}
                                                    className="max-w-full rounded border border-border-strong bg-bg-default p-1 text-content-default"
                                                    aria-label={t('choiceLabel', { name: shownText(f.name) })}
                                                    value={into[i] ?? LEAVE}
                                                    disabled={busy}
                                                    onChange={(e) => setInto({ ...into, [i]: e.target.value })}
                                                >
                                                    <option value={LEAVE}>{t('leave')}</option>
                                                    {/* The asset called as the file is comes first; it is offered, never chosen for the author. */}
                                                    {[...assets].sort((a, b) => Number(b.id === f.match?.assetId) - Number(a.id === f.match?.assetId)).map((a) => (
                                                        <option key={a.id} value={a.id}>
                                                            {t('newVersionOf', { key: a.key })}
                                                        </option>
                                                    ))}
                                                </select>
                                            ) : null}
                                            {takeable(f) && !f.match && canEdit ? (
                                                <p className="mt-1">
                                                    {t('noAsset')}{' '}
                                                    <a className="underline" href={APP_ROUTES.newAssetEntry(workspaceSlug, bookId, nameOf(f))}>
                                                        {t('makeEntry', { name: shownText(nameOf(f)) })}
                                                    </a>
                                                </p>
                                            ) : null}
                                        </td>
                                    </tr>
                                ))}
                            </tbody>
                        </table>
                    </div>
                    {chosen.length > 0 ? (
                        <fieldset className="space-y-tight">
                            <legend className="text-sm font-medium text-content-emphasis">{t('from')}</legend>
                            <FormField label={ta('licence')} description={ta('licenceHelp')}>
                                <select id="assets-folder-licence" className="max-w-full rounded border border-border-strong bg-bg-default p-1 text-content-default" value={licence} onChange={(e) => setLicence(e.target.value)}>
                                    <option value={LEAVE}>{ta('choose')}</option>
                                    {licences.map((l) => (
                                        <option key={l.code} value={l.code}>
                                            {l.allowed ? l.name : ta('notAllowed', { name: l.name })}
                                        </option>
                                    ))}
                                    <option value={NOBODY_SAID}>{ta('notKnown')}</option>
                                </select>
                            </FormField>
                            {licence === NOBODY_SAID || licences.find((l) => l.code === licence)?.allowed === false ? <p className="text-sm text-content-warning">{ta('noApproval')}</p> : null}
                            <FormField label={ta('author')} description={ta('authorHelp')}>
                                <Input id="assets-folder-author" value={author} onChange={(e) => setAuthor(e.target.value)} maxLength={200} autoComplete="off" />
                            </FormField>
                            <FormField label={ta('source')} description={ta('sourceHelp')}>
                                <Input id="assets-folder-source" value={sourceUrl} onChange={(e) => setSourceUrl(e.target.value)} maxLength={2_000} autoComplete="off" spellCheck={false} />
                            </FormField>
                            <FormField label={ta('obtained')}>
                                <Input id="assets-folder-obtained" type="date" value={obtainedAt} onChange={(e) => setObtainedAt(e.target.value)} />
                            </FormField>
                        </fieldset>
                    ) : null}
                    <div className="flex flex-wrap gap-tight">
                        <Button variant="primary" disabled={busy || chosen.length === 0 || licence === LEAVE || obtainedAt === ''} onClick={() => void confirm()} id="assets-folder-confirm">
                            {t('confirm', { count: chosen.length })}
                        </Button>
                        <Button variant="ghost" disabled={busy} onClick={() => setList(null)}>
                            {t('away')}
                        </Button>
                    </div>
                    <p className="sr-only">{tb('notEncrypted')}</p>
                </div>
            ) : null}
        </Card>
    );
}

type Item = Extract<NonNullable<ErrandView['result']>, { of: 'LIBRARY_SEARCH' }>['items'][number];

function LibraryPanel({ api, open, libraryOn, onBrought }: BringInProps) {
    const t = useTranslations('game.assets.bring.library');
    const words = useAssetWords();
    const run = useErrand(api);
    const [kind, setKind] = useState<(typeof LIBRARY_KINDS)[number]>('SURFACE');
    const [word, setWord] = useState('');
    const [size, setSize] = useState<(typeof LIBRARY_SIZES)[number]>('1k');
    const [busy, setBusy] = useState(false);
    const [said, setSaid] = useState<string | null>(null);
    const [found, setFound] = useState<{ items: Item[]; found: number } | null>(null);

    const ask = async (what: ErrandAsk, doing: string, done: (result: NonNullable<ErrandView['result']>) => string | null) => {
        setBusy(true);
        setSaid(doing);
        try {
            const got = await run(what);
            if (!got) return;
            const { errand } = got;
            setSaid(errand.state === 'DONE' && errand.result ? done(errand.result) : t('refused', { reason: words.reason(errand.reason ?? '') }));
        } catch (err) {
            setSaid(t('refused', { reason: words.refusal(err) }));
        } finally {
            setBusy(false);
        }
    };
    const search = () =>
        ask({ do: 'LIBRARY_SEARCH', kind, word }, t('searching'), (r) => {
            if (r.of !== 'LIBRARY_SEARCH') return null;
            setFound(r);
            return r.items.length === 0 ? t('none') : t('found', { shown: r.items.length, found: r.found });
        });
    const bring = (item: Item) =>
        open &&
        ask({ do: 'LIBRARY_BRING', assetId: open.id, kind: item.kind, id: item.id, size }, t('bringing'), (r) => {
            if (r.of !== 'LIBRARY_BRING') return null;
            onBrought();
            if (r.outcome !== 'REGISTERED') return t('refused', { reason: words.reason(r.outcome) });
            return [t('brought'), ...(r.missing.length > 0 ? [t('missing', { parts: r.missing.map((p) => t.has(`parts.${p}`) ? t(`parts.${p as 'NORMAL'}`) : p).join(', ') })] : [])].join(' ');
        });

    return (
        <Card className="space-y-default p-default" data-testid="assets-library">
            <Heading level={3}>{t('title')}</Heading>
            <p className="max-w-prose text-sm text-content-muted">{t('help')}</p>
            {!libraryOn ? (
                <p className="max-w-prose text-sm text-content-default" data-testid="assets-library-off">
                    {t('off')}
                </p>
            ) : (
                <>
                    <form
                        className="flex flex-wrap items-end gap-default"
                        aria-label={t('title')}
                        onSubmit={(e) => {
                            e.preventDefault();
                            void search();
                        }}
                    >
                        <FormField label={t('kind')}>
                            <select id="assets-library-kind" className="rounded border border-border-strong bg-bg-default p-1 text-content-default" value={kind} onChange={(e) => setKind(e.target.value as typeof kind)}>
                                {LIBRARY_KINDS.map((k) => (
                                    <option key={k} value={k}>
                                        {t(`kinds.${k}`)}
                                    </option>
                                ))}
                            </select>
                        </FormField>
                        <FormField label={t('word')}>
                            <Input id="assets-library-word" value={word} onChange={(e) => setWord(e.target.value)} maxLength={LIBRARY_WORD_MAX} autoComplete="off" />
                        </FormField>
                        <FormField label={t('size')}>
                            <select id="assets-library-size" className="rounded border border-border-strong bg-bg-default p-1 text-content-default" value={size} onChange={(e) => setSize(e.target.value as typeof size)}>
                                {LIBRARY_SIZES.map((s) => (
                                    <option key={s} value={s}>
                                        {s}
                                    </option>
                                ))}
                            </select>
                        </FormField>
                        <Button type="submit" variant="secondary" disabled={busy} id="assets-library-search">
                            {t('search')}
                        </Button>
                    </form>
                    <p className="max-w-prose text-sm text-content-muted">{t('wordNotSent')}</p>
                    <p role="status" className="text-sm text-content-default" data-testid="assets-library-said">
                        {said}
                    </p>
                    {found && found.items.length > 0 ? (
                        <ul className="grid gap-default sm:grid-cols-2 lg:grid-cols-3">
                            {found.items.map((item) => (
                                <li key={item.id} className="space-y-tight rounded border border-border-subtle p-default text-sm" data-testid="assets-library-item">
                                    {/* eslint-disable-next-line @next/next/no-img-element -- a picture our own route hands on; Next's optimiser would fetch it again */}
                                    <img src={api.libraryPicture(item.id)} alt={t('pictureOf', { title: shownText(item.title) })} width={128} height={128} loading="lazy" className="size-32 rounded object-cover" />
                                    <p className="break-words font-medium text-content-emphasis">{shownText(item.title)}</p>
                                    {item.makers.length > 0 ? <p className="break-words text-content-default">{t('by', { makers: item.makers.map(shownText).join(', ') })}</p> : null}
                                    <p className="text-content-default" data-testid="assets-library-credit">
                                        {t('credit')}
                                    </p>
                                    <p className="break-all text-content-muted">{t('page', { page: shownText(item.page) })}</p>
                                    {open ? (
                                        <Button variant="secondary" size="sm" disabled={busy} onClick={() => void bring(item)} aria-label={t('bringNamed', { title: shownText(item.title), key: open.key })}>
                                            {t('into', { key: open.key })}
                                        </Button>
                                    ) : (
                                        <p className="text-content-muted">{t('openAssetFirst')}</p>
                                    )}
                                </li>
                            ))}
                        </ul>
                    ) : null}
                </>
            )}
        </Card>
    );
}

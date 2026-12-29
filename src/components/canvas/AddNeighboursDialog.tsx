'use client';

/**
 * "Add everything one step away" (12.6): it looks first and SAYS HOW MANY, then adds on the author's word. At most fifty
 * go on at a time; what would take the map past its bounds is refused here, in words, before anything is drawn.
 *
 * The map is saved before the question is asked, because "not on the map" is judged by the map as it is stored; a card put
 * on it since is left out here as well. Every sentence is the catalogue's; a name is the author's, drawn as text.
 */
import { useEffect, useRef, useState } from 'react';
import { useTranslations } from 'next-intl';

import { Button } from '@/components/ui/button';
import { Modal } from '@/components/ui/modal';
import { bibleFetch } from '@/lib/bible/api-client';
import { MAP_API, type MapNeighbours } from '@/lib/canvas/api-client';
import { MAX_MAP_EDGES, MAX_MAP_NODES, MAP_NEIGHBOURS_MAX } from '@/lib/canvas/limits';

export interface AddNeighboursDialogProps {
    workspaceSlug: string;
    bookId: string;
    kindSlug: string;
    from: { elementId: string; name: string };
    /** Save what the canvas holds; false when it could not be saved. */
    beforeLook: () => Promise<boolean>;
    /** What the canvas holds now: the entries drawn, and how many links. */
    drawn: () => { elementIds: ReadonlySet<string>; edges: number };
    onAdd: (found: MapNeighbours) => void;
    onClose: () => void;
}

type Look = { state: 'looking' } | { state: 'failed'; why: 'failed' | 'unsaved' } | { state: 'found'; found: MapNeighbours; nodes: number; edges: number };

export function AddNeighboursDialog({ workspaceSlug, bookId, kindSlug, from, beforeLook, drawn, onAdd, onClose }: AddNeighboursDialogProps) {
    const t = useTranslations('game.maps.neighbours');
    const [look, setLook] = useState<Look>({ state: 'looking' });
    // Asked once, when the dialog opens, with what the host then handed over.
    const ask = useRef({ beforeLook, drawn });
    useEffect(() => {
        let live = true;
        const { beforeLook: save, drawn: read } = ask.current;
        void (async () => {
            try {
                if (!(await save())) {
                    if (live) setLook({ state: 'failed', why: 'unsaved' });
                    return;
                }
                const found = await bibleFetch<MapNeighbours>(MAP_API.neighbours(workspaceSlug, bookId, kindSlug, from.elementId));
                if (!live) return;
                const now = read();
                const entries = found.entries.filter((e) => !now.elementIds.has(e.id));
                setLook({ state: 'found', found: { ...found, entries, total: found.total - (found.entries.length - entries.length) }, nodes: now.elementIds.size, edges: now.edges });
            } catch {
                if (live) setLook({ state: 'failed', why: 'failed' });
            }
        })();
        return () => {
            live = false;
        };
    }, [workspaceSlug, bookId, kindSlug, from.elementId]);

    const adding = look.state === 'found' ? look.found.entries.length : 0;
    const refusal =
        look.state !== 'found' || adding === 0
            ? null
            : look.nodes + adding > MAX_MAP_NODES
              ? t('tooMany', { adding, max: MAX_MAP_NODES, count: look.nodes })
              : look.edges + look.found.relations.length > MAX_MAP_EDGES
                ? t('tooManyLinks', { max: MAX_MAP_EDGES, count: look.edges })
                : null;
    const mayAdd = look.state === 'found' && adding > 0 && refusal === null;

    return (
        <Modal showModal setShowModal={(next) => !next && onClose()} title={t('title', { name: from.name })}>
            <Modal.Header title={t('title', { name: from.name })} />
            <Modal.Body className="space-y-default">
                <div className="space-y-tight text-sm text-content-default" role="status" data-testid="map-neighbours-found" data-state={look.state}>
                    {look.state === 'looking' ? <p>{t('looking')}</p> : null}
                    {look.state === 'failed' ? <p>{t(look.why)}</p> : null}
                    {look.state === 'found' && adding === 0 ? <p>{t('none', { name: from.name })}</p> : null}
                    {look.state === 'found' && adding > 0 ? <p>{t('count', { count: look.found.total })}</p> : null}
                    {look.state === 'found' && look.found.total > adding && adding > 0 ? <p>{t('first', { max: MAP_NEIGHBOURS_MAX })}</p> : null}
                    {refusal ? <p className="text-content-error">{refusal}</p> : null}
                </div>
            </Modal.Body>
            <Modal.Actions>
                <Button type="button" variant="secondary" onClick={onClose} id="map-neighbours-cancel">
                    {mayAdd || look.state === 'looking' ? t('cancel') : t('close')}
                </Button>
                {mayAdd ? (
                    <Button type="button" variant="primary" onClick={() => onAdd(look.found)} id="map-neighbours-add">
                        {t('add', { count: adding })}
                    </Button>
                ) : null}
            </Modal.Actions>
        </Modal>
    );
}

'use client';

/**
 * Autosave for one scene's text (Phase 5.1, D33). The editor reports every
 * edit (`edit(html)`); the hook sends the latest text, debounced, through
 * `PUT …/scenes/:id/text`, naming the revision it was based on.
 *
 * As the bible's `useElementAutosave`, the parts that are easy to get wrong:
 *
 *   - ONE SAVE AT A TIME; an edit made while one is in flight goes in the next.
 *   - AN ERROR LOSES NOTHING: the text stays queued (the newest text is always
 *     the one sent) and the next edit, or Retry, sends it.
 *   - A SAVE'S ANSWER NEVER OVERWRITES THE EDITOR: it moves the revision and
 *     the word count, nothing else.
 *   - A CONFLICT (409 VERSION_CONFLICT: the scene was saved elsewhere) HOLDS
 *     the edit and sends nothing more until the author chooses: `keepMine()`
 *     re-bases on the revision the scene is at and saves over it, knowingly;
 *     reloading is the page's. Never a silent overwrite.
 *
 * CHECKPOINTS (D33, owner decision 2026-11-27). Autosave keeps the text safe
 * continuously; a HISTORY VERSION is asked for when the author pauses or leaves:
 *
 *   - after `SCENE_IDLE_CHECKPOINT_MS` (about two minutes) with no edit, the
 *     next save is a checkpoint (or, with nothing unsaved, a bare checkpoint);
 *   - leaving the scene (the page unmounts), the tab hidden, or the page
 *     unloading: unsaved text is sent as a checkpoint, and with nothing unsaved
 *     a bare checkpoint goes with `keepalive` (a few bytes, so it survives the
 *     unload whatever the scene's length).
 *
 * The server decides whether a version is due (the text differs from the
 * newest version), and writes one anyway when the newest is older than its
 * bound, so a signal the network lost never leaves a long gap in history.
 * Unsaved text when the page unloads asks first.
 *
 * THE LOCAL DRAFT BUFFER (5.H-b, roadmap 5.H item 1, D37): every edit is also
 * kept in this browser's IndexedDB (`draft-buffer.ts`, keyed by the person and
 * the scene, one write at a time, the newest text winning) until a save the
 * server confirmed carried it; then it is deleted. A save that lands while newer
 * text waits re-keeps that text over the new revision, so the buffer never holds
 * text based on a revision its own save moved past. Taking the server's text
 * (`rebase`: a reload, a restored version) deletes it — except a draft an
 * earlier visit left that is still ON OFFER: the author has not answered for it,
 * so it stays on this device until they restore or discard it (a restored
 * version shown meanwhile is never a reason to lose it). `adopt` puts a buffered
 * draft back after a crash or a closed tab: over the server's revision it is
 * saved like any edit; over an older one it is HELD as a conflict, for the
 * author to reload theirs or keep it (5.1's flow), never sent unasked.
 *
 * THE OPEN READ comes FIRST in the buffer's one queue: the draft an earlier
 * visit left (`offered`) is read before any edit of this visit is kept, so a
 * keystroke typed while IndexedDB opens is never read back as an unsaved draft
 * (which froze a brand-new scene behind a restore offer) and never overwrites
 * the older draft before it is offered (D37: never silently). Nor after: while
 * that draft is on offer the buffer keeps nothing of this visit and a confirmed
 * save deletes nothing (`offerOpen`, read inside the queue), so a keystroke
 * typed before the read answered is saved to the server and the draft stays
 * on this device until the author restores or discards it. The editor is never
 * held on the buffer: a browser whose IndexedDB never answers still types.
 */
import { useCallback, useEffect, useRef, useState } from 'react';
import { BibleApiError, bibleFetch, reasonOf } from '@/lib/bible/api-client';
import { MANUSCRIPT_API, sendCheckpointOnLeave, type SceneTextResult } from '@/lib/manuscript/api-client';
import { SCENE_IDLE_CHECKPOINT_MS } from '@/lib/manuscript/vocabulary';
import { indexedDbDraftBuffer, sameSceneText, type DraftBufferStore } from '@/lib/manuscript/draft-buffer';

export type SceneSaveState = 'idle' | 'pending' | 'saving' | 'saved' | 'error' | 'conflict';

export interface UseSceneAutosaveOptions {
    workspaceSlug: string;
    bookId: string;
    sceneId: string;
    enabled: boolean;
    initialRevision: number;
    debounceMs?: number;
    /** The idle pause before a checkpoint (tests shorten it). */
    idleMs?: number;
    /** Every successful save's answer (the page updates counts and, when links changed, the side panel). */
    onSaved?: (result: SceneTextResult) => void;
    /** 5.H-b (D37): whose buffer this is; with none, nothing is kept locally. */
    userId?: string | null;
    /** The local draft buffer (tests); omitted: this browser's IndexedDB. */
    buffer?: DraftBufferStore | null;
    /** The scene's stored text as the page opened: a kept draft equal to it is deleted, not offered. */
    initialText?: string;
}

/** A draft an earlier visit kept on this device and the server never confirmed (D37). */
export interface OfferedDraft {
    html: string;
    baseRevision: number;
    savedAt: number;
}

export interface SceneAutosave {
    state: SceneSaveState;
    /** The refusal's reason when a save failed (null: a network failure). */
    errorReason: string | null;
    /** The revision the scene is at elsewhere, while a conflict is held. */
    conflictRevision: number | null;
    revision: number;
    /**
     * The revision the next save names, read when called (A-53): a closure's `revision` is the one its render saw, and
     * a flush awaited inside that closure moves the real one past it.
     */
    currentRevision: () => number;
    edit: (html: string) => void;
    /**
     * Send what is unsaved now (Retry). Resolves true only when nothing typed is left unsaved: no text waiting (a save
     * that failed puts its text back), no conflict held. A caller about to replace the text (a restore) stops on false.
     */
    flush: () => Promise<boolean>;
    /** Re-base the held edit on the scene's current revision and save over it (the author chose to keep theirs). */
    keepMine: () => void;
    /**
     * A restore or a reload set a new base (the editor now holds that revision's text). The local buffer's entry is
     * deleted, unless it holds an earlier visit's draft still on offer (`offered`), which waits for the author's answer.
     */
    rebase: (revision: number) => void;
    /**
     * Send what is unsaved, then let `work` save something else of the scene (its details) at the revision it returns.
     * The text loop is HELD while `work` runs (A-54): an edit typed meanwhile is saved after it, over the revision it
     * produced, never beside it over the same one (which the second to land would lose as a conflict).
     */
    alongside: <T extends { revision: number }>(work: (baseRevision: number) => Promise<T>) => Promise<T>;
    /**
     * 5.H-b (D37): put a buffered draft back as the author's unsaved text: typed over `baseRevision`, the scene now at
     * `serverRevision`. The same revision: saved like an edit. An older one: held as a conflict (reload or keep mine).
     */
    adopt: (html: string, baseRevision: number, serverRevision: number) => void;
    /** 5.H-b (D37): forget the buffered draft (the author discarded it). */
    discardBuffered: () => void;
    /** 5.H-b (D37): the draft an earlier visit kept, read before anything of this visit is kept; null: none. */
    offered: OfferedDraft | null;
    /** The offer was answered (restored or discarded): stop showing it. */
    clearOffer: () => void;
}

export function useSceneAutosave(opts: UseSceneAutosaveOptions): SceneAutosave {
    const { workspaceSlug, bookId, sceneId, enabled } = opts;
    const debounceMs = opts.debounceMs ?? 1_000;
    const idleMs = opts.idleMs ?? SCENE_IDLE_CHECKPOINT_MS;
    const [state, setState] = useState<SceneSaveState>('idle');
    const [errorReason, setErrorReason] = useState<string | null>(null);
    const [conflictRevision, setConflictRevision] = useState<number | null>(null);
    const [revision, setRevision] = useState(opts.initialRevision);

    const pending = useRef<string | null>(null);
    const revisionRef = useRef(opts.initialRevision);
    const inFlight = useRef<Promise<void> | null>(null);
    const conflict = useRef(false);
    const mounted = useRef(true);
    const debounce = useRef<ReturnType<typeof setTimeout> | null>(null);
    /** While above zero a details save (`alongside`) is in flight: no text save is sent until it lands (A-54). */
    const held = useRef(0);
    const idle = useRef<ReturnType<typeof setTimeout> | null>(null);
    /** The author paused (idle) or is leaving: the next save asks for a version. */
    const checkpointDue = useRef(false);
    /** Text was saved since the last checkpoint, so a bare checkpoint may version it. */
    const savedSinceCheckpoint = useRef(false);
    const onSaved = useRef(opts.onSaved);
    useEffect(() => {
        onSaved.current = opts.onSaved;
    }, [opts.onSaved]);

    // The local draft buffer (D37): opened on the client only, its operations one at a time, in order.
    const userId = opts.userId ?? null;
    const bufferOpt = opts.buffer;
    const buffer = useRef<DraftBufferStore | null>(null);
    const bufferChain = useRef<Promise<void>>(Promise.resolve());
    const [offered, setOffered] = useState<OfferedDraft | null>(null);
    /**
     * An earlier visit's draft is on offer and unanswered. A ref, set where the open read sets the offer and cleared with
     * it, because the buffer's queue reads it: a delete queued behind the open read must see the offer that read made,
     * before React has rendered it.
     */
    const offerOpen = useRef(false);
    const initialText = useRef(opts.initialText);
    useEffect(() => {
        const b = userId ? (bufferOpt !== undefined ? bufferOpt : indexedDbDraftBuffer()) : null;
        buffer.current = b;
        if (!b || !userId || !enabled) return;
        let live = true;
        // The open read, queued before any edit of this visit is kept (every buffer write waits behind it).
        bufferChain.current = bufferChain.current
            .then(async () => {
                // Another account's drafts never wait on this browser for this one.
                await b.deleteOtherUsers(userId);
                const d = await b.get(userId, sceneId);
                if (!d) return;
                // The editor's HTML against the sanitiser's: compared as content, not as bytes (A-56).
                if (initialText.current !== undefined && sameSceneText(d.html, initialText.current)) {
                    await b.delete(userId, sceneId);
                    return;
                }
                if (!live) return;
                offerOpen.current = true;
                setOffered({ html: d.html, baseRevision: d.baseRevision, savedAt: d.savedAt });
            })
            .catch(() => undefined);
        return () => {
            live = false;
        };
    }, [userId, bufferOpt, enabled, sceneId]);
    const clearOffer = useCallback(() => {
        offerOpen.current = false;
        setOffered(null);
    }, []);
    const bufferOp = useCallback((work: (b: DraftBufferStore, user: string) => Promise<void>) => {
        const b = buffer.current;
        if (!b || !userId) return;
        bufferChain.current = bufferChain.current.then(() => work(b, userId)).catch(() => undefined);
    }, [userId]);
    /**
     * Keep this visit's text, unless an earlier visit's draft is on offer when the queue reaches it: that draft holds the
     * one entry until the author answers for it. Text typed before the open read answered (the editor never waits on the
     * buffer) is still saved; it is never kept over the draft the read then offers.
     */
    const keepLocally = useCallback(
        (html: string, baseRevision: number) =>
            bufferOp(async (b, user) => {
                if (!offerOpen.current) await b.put({ userId: user, sceneId, html, baseRevision, savedAt: Date.now() });
            }),
        [bufferOp, sceneId],
    );
    /** Delete the entry whatever it holds: the author discarded the draft on offer. */
    const forgetLocally = useCallback(() => bufferOp((b, user) => b.delete(user, sceneId)), [bufferOp, sceneId]);
    /**
     * As `forgetLocally`, but a draft still on offer when the queue reaches it is kept: the author has not answered for
     * it. A confirmed save and a new base (a reload, a restored version) delete only through this.
     */
    const forgetUnlessOffered = useCallback(
        () =>
            bufferOp(async (b, user) => {
                if (!offerOpen.current) await b.delete(user, sceneId);
            }),
        [bufferOp, sceneId],
    );

    const textUrl = MANUSCRIPT_API.text(workspaceSlug, bookId, sceneId);
    const checkpointUrl = MANUSCRIPT_API.checkpoint(workspaceSlug, bookId, sceneId);

    const run = useCallback((): Promise<void> => {
        if (inFlight.current) return inFlight.current;
        // A details save is in flight: it moves the revision, and `alongside` sends what waits once it lands.
        if (held.current > 0) return Promise.resolve();
        const loop = async () => {
            while (pending.current !== null && !conflict.current) {
                const html = pending.current;
                const checkpoint = checkpointDue.current;
                pending.current = null;
                checkpointDue.current = false;
                if (mounted.current) setState('saving');
                try {
                    const result = await bibleFetch<SceneTextResult>(textUrl, { method: 'PUT', body: { html, baseRevision: revisionRef.current, checkpoint } });
                    revisionRef.current = result.revision;
                    savedSinceCheckpoint.current = !checkpoint;
                    // D37: the server holds this text. Newer text waiting is kept over the new revision; none, and the buffer goes
                    // (an earlier visit's draft on offer stays: this save never carried it).
                    if (pending.current === null) forgetUnlessOffered();
                    else keepLocally(pending.current, result.revision);
                    if (mounted.current) {
                        setRevision(result.revision);
                        setErrorReason(null);
                    }
                    onSaved.current?.(result);
                } catch (err) {
                    // Put it back under anything typed since (the newer text wins).
                    if (pending.current === null) pending.current = html;
                    if (checkpoint) checkpointDue.current = true;
                    if (err instanceof BibleApiError && err.status === 409 && err.reason === 'VERSION_CONFLICT') {
                        conflict.current = true;
                        const current = (err.details as { currentRevision?: unknown } | null)?.currentRevision;
                        if (mounted.current) {
                            setConflictRevision(typeof current === 'number' ? current : null);
                            setState('conflict');
                        }
                    } else if (mounted.current) {
                        setErrorReason(reasonOf(err));
                        setState('error');
                    }
                    return;
                }
            }
            if (mounted.current && !conflict.current) setState(pending.current === null ? 'saved' : 'pending');
        };
        const p = loop().finally(() => {
            inFlight.current = null;
        });
        inFlight.current = p;
        return p;
    }, [textUrl, forgetUnlessOffered, keepLocally]);

    /** The author paused, or is leaving: version what is unsaved, or (nothing unsaved) what was saved. */
    const checkpointNow = useCallback(
        (leaving: boolean) => {
            if (!enabled || conflict.current) return;
            if (debounce.current) clearTimeout(debounce.current);
            if (pending.current !== null) {
                checkpointDue.current = true;
                void run();
                return;
            }
            if (!savedSinceCheckpoint.current) return;
            savedSinceCheckpoint.current = false;
            if (leaving) {
                sendCheckpointOnLeave(checkpointUrl, revisionRef.current);
            } else {
                void bibleFetch(checkpointUrl, { method: 'POST', body: { revision: revisionRef.current } }).catch(() => {
                    savedSinceCheckpoint.current = true;
                });
            }
        },
        [enabled, run, checkpointUrl],
    );

    const edit = useCallback(
        (html: string) => {
            if (!enabled) return;
            pending.current = html;
            keepLocally(html, revisionRef.current);
            if (!conflict.current) setState('pending');
            if (debounce.current) clearTimeout(debounce.current);
            debounce.current = setTimeout(() => void run(), debounceMs);
            if (idle.current) clearTimeout(idle.current);
            idle.current = setTimeout(() => checkpointNow(false), idleMs);
        },
        [enabled, run, debounceMs, idleMs, checkpointNow, keepLocally],
    );

    const flush = useCallback(async () => {
        if (debounce.current) clearTimeout(debounce.current);
        await run();
        return pending.current === null && !conflict.current;
    }, [run]);

    const currentRevision = useCallback(() => revisionRef.current, []);

    const keepMine = useCallback(() => {
        if (!conflict.current) return;
        conflict.current = false;
        if (conflictRevision !== null) revisionRef.current = conflictRevision;
        setConflictRevision(null);
        void run();
    }, [conflictRevision, run]);

    const rebase = useCallback(
        (next: number) => {
            conflict.current = false;
            pending.current = null;
            revisionRef.current = next;
            setRevision(next);
            setConflictRevision(null);
            setState('idle');
            // The author took the server's text: nothing of THIS visit is unsaved now. An earlier visit's draft still on
            // offer is not: it stays on this device until the author restores or discards it.
            forgetUnlessOffered();
        },
        [forgetUnlessOffered],
    );

    const adopt = useCallback(
        (html: string, baseRevision: number, serverRevision: number) => {
            if (!enabled) return;
            pending.current = html;
            if (baseRevision === serverRevision) {
                revisionRef.current = serverRevision;
                setRevision(serverRevision);
                setState('pending');
                void run();
                return;
            }
            // Typed over an older revision: never sent unasked. The author reloads theirs or keeps this (5.1's flow).
            conflict.current = true;
            revisionRef.current = baseRevision;
            setConflictRevision(serverRevision);
            setState('conflict');
        },
        [enabled, run],
    );

    const alongside = useCallback(
        async <T extends { revision: number }>(work: (baseRevision: number) => Promise<T>): Promise<T> => {
            if (debounce.current) clearTimeout(debounce.current);
            await run();
            held.current += 1;
            try {
                const result = await work(revisionRef.current);
                // The details save moved the revision; text typed meanwhile is saved on top of it.
                revisionRef.current = result.revision;
                if (mounted.current) setRevision(result.revision);
                return result;
            } finally {
                held.current -= 1;
                if (held.current === 0 && pending.current !== null && !conflict.current) void run();
            }
        },
        [run],
    );

    // Leaving: the tab hidden or the page unloading checkpoints; unsaved text asks first.
    useEffect(() => {
        if (!enabled) return;
        const onVisibility = () => {
            if (document.visibilityState === 'hidden') checkpointNow(true);
        };
        const onBeforeUnload = (e: BeforeUnloadEvent) => {
            const unsaved = pending.current !== null || conflict.current;
            checkpointNow(true);
            if (unsaved) e.preventDefault();
        };
        document.addEventListener('visibilitychange', onVisibility);
        window.addEventListener('beforeunload', onBeforeUnload);
        return () => {
            document.removeEventListener('visibilitychange', onVisibility);
            window.removeEventListener('beforeunload', onBeforeUnload);
        };
    }, [enabled, checkpointNow]);

    // Leaving the scene in the app: send what is unsaved as a checkpoint, or a bare checkpoint.
    useEffect(() => {
        mounted.current = true;
        return () => {
            mounted.current = false;
            if (debounce.current) clearTimeout(debounce.current);
            if (idle.current) clearTimeout(idle.current);
            checkpointNow(true);
        };
    }, [checkpointNow]);

    return { state, errorReason, conflictRevision, revision, currentRevision, edit, flush, keepMine, rebase, alongside, adopt, discardBuffered: forgetLocally, offered, clearOffer };
}

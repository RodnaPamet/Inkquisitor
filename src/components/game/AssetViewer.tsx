'use client';

/**
 * A model to look at, and two of them side by side (Phase 14.5, D77). The picture is `viewer/scene.ts`'s; this is its
 * buttons, and what is said where there is no picture. Loaded on demand by `components/assets/AssetLook.tsx`, which shows the
 * figures beside it: they are never only in here.
 *
 * EVERY BUTTON IS A BUTTON: whatever a hand on the picture can do, one of them does. What the picture shows is said in words
 * under it, and aloud when a button changed it.
 */
import { useEffect, useRef, useState } from 'react';
import { useTranslations } from 'next-intl';
import { Button } from '@/components/ui/button';
import { ModelPicture, NoDrawing, type Command, type ModelToDraw, type Shows } from './viewer/scene';
import { VIEWS, type View } from './viewer/views';

export interface AssetViewerProps {
    /** One, or two to compare: `label` says which is which. The caller keys this by what they are. */
    models: ReadonlyArray<ModelToDraw & { readonly label: string; readonly hasCollision: boolean }>;
    /** A file of the preview is gone or damaged: the caller has it made again. */
    onBroken: () => void;
}

type Phase = 'opening' | 'drawn' | 'lost' | 'none';
const TURNS = ['left', 'right', 'up', 'down'] as const;
const DISTANCES = ['nearer', 'farther'] as const;
const LAYERS = ['wrongWay', 'wire', 'collision'] as const;

export default function AssetViewer({ models, onBroken }: AssetViewerProps) {
    const t = useTranslations('game.assets.look');
    const host = useRef<HTMLDivElement>(null);
    const picture = useRef<ModelPicture | null>(null);
    const [phase, setPhase] = useState<Phase>('opening');
    const [attempt, setAttempt] = useState(0);
    const [from, setFrom] = useState<View | 'start' | 'own'>('start');
    const levels = [...new Set(models.flatMap((m) => m.levels.map((l) => l.level)))].sort((a, b) => a - b);
    const [shows, setShows] = useState<Shows>({ level: levels[0] ?? 0, wrongWay: false, wire: false, collision: false });
    const front = t('front');
    const now = useRef({ models, shows, front, onBroken });
    useEffect(() => {
        now.current = { models, shows, front, onBroken };
    });

    useEffect(() => {
        const { models: of, shows: first, front: word } = now.current;
        let gone = false;
        const start = async () => {
            picture.current = new ModelPicture(host.current!, of, { moved: () => setFrom('own'), lost: () => setPhase('lost') });
            await picture.current.open(word, first);
        };
        start().then(
            () => gone || setPhase((p) => (p === 'opening' ? 'drawn' : p)),
            (err: unknown) => {
                if (gone) return;
                if (err instanceof NoDrawing) setPhase('none');
                else now.current.onBroken();
            },
        );
        return () => {
            gone = true;
            picture.current?.close();
            picture.current = null;
        };
    }, [attempt]);

    const act = (command: Command, seen: View | 'start' | 'own') => {
        picture.current?.act(command);
        setFrom(seen);
    };
    const put = (over: Partial<Shows>) => {
        const next = { ...shows, ...over };
        setShows(next);
        picture.current?.show(next);
    };
    const again = () => {
        setPhase('opening');
        setFrom('start');
        setAttempt((n) => n + 1);
    };
    const still = phase !== 'drawn';
    const names = models.map((m) => m.label).join(t('and'));
    const layers = LAYERS.filter((l) => l !== 'collision' || models.some((m) => m.hasCollision));

    if (phase === 'none') return <p className="text-sm text-content-default" data-testid="viewer-none">{t('noDrawing')}</p>;
    return (
        <div className="space-y-compact" data-testid="asset-viewer" data-phase={phase}>
            {models.length > 1 ? (
                <ul className="grid grid-cols-2 text-sm font-medium text-content-emphasis">
                    {models.map((m) => (
                        <li key={m.label}>{m.label}</li>
                    ))}
                </ul>
            ) : null}
            <div className="relative h-96 overflow-hidden rounded-lg border border-border-subtle bg-bg-subtle">
                <div key={attempt} ref={host} role="img" aria-label={t('picture', { names, from: t(`from.${from}`) })} className="h-full w-full" data-testid="viewer-picture" />
                {phase === 'opening' ? <p className="absolute inset-0 grid place-items-center text-sm text-content-muted">{t('opening')}</p> : null}
                {phase === 'lost' ? (
                    <div role="alert" className="absolute inset-0 flex flex-col items-center justify-center gap-compact bg-bg-default text-sm text-content-default" data-testid="viewer-lost">
                        <p>{t('lost')}</p>
                        <Button variant="secondary" size="sm" onClick={again}>
                            {t('again')}
                        </Button>
                    </div>
                ) : null}
            </div>
            <p role="status" className="text-sm text-content-muted" data-testid="viewer-from">
                {still ? '' : t(`from.${from}`)}
            </p>
            <div className="space-y-tight">
                <div role="group" aria-label={t('views')} className="flex flex-wrap gap-tight">
                    {VIEWS.map((v) => (
                        <Button key={v} variant="secondary" size="sm" disabled={still} onClick={() => act({ look: v }, v)}>
                            {t(`view.${v}`)}
                        </Button>
                    ))}
                    <Button variant="secondary" size="sm" disabled={still} onClick={() => act({ reset: true }, 'start')}>
                        {t('reset')}
                    </Button>
                </div>
                <div role="group" aria-label={t('move')} className="flex flex-wrap gap-tight">
                    {TURNS.map((way) => (
                        <Button key={way} variant="secondary" size="sm" disabled={still} onClick={() => act({ turn: way }, 'own')}>
                            {t(`turn.${way}`)}
                        </Button>
                    ))}
                    {DISTANCES.map((go) => (
                        <Button key={go} variant="secondary" size="sm" disabled={still} onClick={() => act({ go }, from)}>
                            {t(`go.${go}`)}
                        </Button>
                    ))}
                </div>
                <div role="group" aria-label={t('layers')} className="flex flex-wrap gap-tight">
                    {layers.map((l) => (
                        <Button key={l} variant={shows[l] ? 'primary' : 'secondary'} size="sm" disabled={still} aria-pressed={shows[l]} onClick={() => put({ [l]: !shows[l] })}>
                            {t(`layer.${l}`)}
                        </Button>
                    ))}
                </div>
                {levels.length > 1 ? (
                    <div role="group" aria-label={t('levels')} className="flex flex-wrap gap-tight">
                        {levels.map((level) => (
                            <Button key={level} variant={shows.level === level ? 'primary' : 'secondary'} size="sm" disabled={still} aria-pressed={shows.level === level} onClick={() => put({ level })}>
                                {t('level', { level })}
                            </Button>
                        ))}
                    </div>
                ) : null}
            </div>
            {shows.wrongWay ? <p className="text-sm text-content-muted">{t('wrongWayHelp')}</p> : null}
        </div>
    );
}

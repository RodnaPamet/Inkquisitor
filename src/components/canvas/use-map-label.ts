'use client';

/**
 * What a map is called on a page (12.6). A story's three keep their names in the book catalogue; a game's are in the
 * game's own (`messages/game/en.json`), so counsel reads them apart from the launch's wording. ONE reading, so a map has
 * one name on the board, on an entry's page, on its own page and on a share link.
 */
import { useCallback } from 'react';
import { useTranslations } from 'next-intl';

import { isGameMap, type ShippedMapKind } from '@/lib/canvas/map-kinds';

export function useMapLabel(): (kind: ShippedMapKind) => string {
    const story = useTranslations('canvas.kinds');
    const game = useTranslations('game.maps.kinds');
    return useCallback((kind) => (isGameMap(kind) ? game(kind) : story(kind)), [story, game]);
}

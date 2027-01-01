'use client';

/**
 * A voice's name and summary, from the catalogue that holds it (12.5): a book's voices from `interview.personas`, a
 * game's four from `game.personas`, the game's own wording (`GAME_REVIEWED_PATHS`).
 */

import { useCallback } from 'react';
import { useTranslations } from 'next-intl';
import { isGamePersona, type PersonaKey } from '@/lib/interview/vocabulary';

export function usePersonaText(): (key: PersonaKey, part: 'name' | 'summary') => string {
    const tBook = useTranslations('interview.personas');
    const tGame = useTranslations('game.personas');
    return useCallback((key: PersonaKey, part: 'name' | 'summary') => (isGamePersona(key) ? tGame(`${key}.${part}`) : tBook(`${key}.${part}`)), [tBook, tGame]);
}

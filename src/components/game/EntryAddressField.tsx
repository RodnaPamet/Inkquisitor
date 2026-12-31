'use client';

/**
 * A game entry's ADDRESS (12.9; owner, 2026-12-30): the short name an export names its files by. A quest's file in the ink
 * source is `quests/<address>.ink`, so a quest called "Con" has a file Windows cannot open, and the Exports page says that
 * changing its address fixes the next export: this is where it is changed.
 *
 * Never autosaved: an address typed letter by letter passes through names that are not one (`con-`), so it is sent only
 * when the author asks, once every edit waiting on the page has been saved, as one save of the entry (a version). The
 * server holds the shape (`SLUG_PATTERN`) and that no other entry of the game has it (409 `SLUG_TAKEN`); the field asks
 * the shape first so that nothing it would refuse is sent.
 */
import { useState } from 'react';
import { useTranslations } from 'next-intl';
import { Button } from '@/components/ui/button';
import { FormField } from '@/components/ui/form-field';
import { Input } from '@/components/ui/input';
import { useApiErrorMessage } from '@/components/bible/error-messages';
import { SLUG_MAX, SLUG_PATTERN } from '@/lib/bible/slug';

export interface EntryAddressFieldProps {
    /** The address the entry has now. */
    address: string;
    /** Save `address`; resolves null once saved, else the refusal's reason (`UNSAVED`: an edit of the page could not be saved first). */
    change: (address: string) => Promise<string | null>;
}

export function EntryAddressField({ address, change }: EntryAddressFieldProps) {
    const t = useTranslations('game.entryAddress');
    const errorMessage = useApiErrorMessage();
    const [draft, setDraft] = useState(address);
    const [busy, setBusy] = useState(false);
    const [refusal, setRefusal] = useState<string | null>(null);
    // A saved address (or one the page re-read) is what the box holds next: adjusted as it renders, never in an effect.
    const [shown, setShown] = useState(address);
    if (shown !== address) {
        setShown(address);
        setDraft(address);
    }

    const shaped = draft.length <= SLUG_MAX && SLUG_PATTERN.test(draft);
    const error = refusal ?? (draft !== '' && !shaped ? t('shape') : undefined);

    async function save() {
        if (!shaped || draft === address) return;
        setBusy(true);
        setRefusal(null);
        try {
            const reason = await change(draft);
            if (reason === null) return;
            setRefusal(reason === 'UNSAVED' ? t('unsaved') : reason === 'SLUG_TAKEN' ? t('taken') : errorMessage(reason));
        } finally {
            setBusy(false);
        }
    }

    return (
        <form
            className="space-y-tight"
            data-testid="entry-address"
            onSubmit={(e) => {
                e.preventDefault();
                void save();
            }}
        >
            <FormField label={t('label')} description={t('help')} error={error}>
                <Input
                    id="element-address"
                    value={draft}
                    onChange={(e) => {
                        setDraft(e.target.value);
                        setRefusal(null);
                    }}
                    autoComplete="off"
                    spellCheck={false}
                    disabled={busy}
                />
            </FormField>
            <Button type="submit" variant="secondary" size="sm" disabled={busy || !shaped || draft === address}>
                {t('change')}
            </Button>
        </form>
    );
}

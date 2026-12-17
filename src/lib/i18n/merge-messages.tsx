'use client';

/**
 * The client half of `<ClientMessages>` (issue #120): lays the messages its server half picked over the ones the
 * enclosing provider already holds, and provides the result to its subtree. The locale, time zone, formats and error
 * handling are the enclosing provider's (next-intl's provider inherits what it is not given).
 *
 * A nested next-intl provider REPLACES its parent's messages rather than adding to them, so the merge is what lets a
 * page pass only what its own components read: the layouts' messages stay in the tree above it and are not sent again.
 */
import { NextIntlClientProvider, useLocale, useMessages } from 'next-intl';
import { useMemo, type ReactNode } from 'react';
import { mergeMessages, type MessageTree } from './pick-messages';

export function MergeMessages({ messages, children }: { messages: MessageTree; children: ReactNode }) {
    const locale = useLocale();
    const parent = useMessages() as MessageTree;
    const merged = useMemo(() => mergeMessages(parent, messages), [parent, messages]);
    return (
        <NextIntlClientProvider locale={locale} messages={merged}>
            {children}
        </NextIntlClientProvider>
    );
}

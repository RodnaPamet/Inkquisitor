/**
 * `<ClientMessages namespaces={[…]}>` — what a segment's client components may read from the catalogue (issue #120).
 *
 * The root layout used to hand `NextIntlClientProvider` the whole of `messages/en.json` (about 260 KB), and React
 * serialises a client component's props into the page's data, so every page, and every redirect a page answered, carried
 * all of it. Now each layout and page wraps what it renders in this component, naming the catalogue paths its client
 * components read (`'common'`, `'bible.board'`); the server picks those subtrees and the client lays them over the
 * enclosing layouts' (`MergeMessages`). Server components are untouched: `getTranslations` and a server component's
 * `useTranslations` read the full catalogue from the request config (`src/i18n.ts`).
 *
 * THE LIST IS DERIVED, NOT TRUSTED. `tests/guards/client-message-namespaces.test.ts` walks each segment's import graph,
 * reads every `useTranslations(…)` a client module makes, and fails unless the segment declares exactly what it reads
 * and its enclosing layouts do not already pass — printing the list to paste. Write the array as a literal.
 */
import type { ReactNode } from 'react';
import { getMessages } from 'next-intl/server';
import { MergeMessages } from './merge-messages';
import { pickMessages, type MessageTree } from './pick-messages';

export async function ClientMessages({ namespaces, children }: { namespaces: readonly string[]; children: ReactNode }) {
    const messages = pickMessages((await getMessages()) as MessageTree, namespaces);
    return <MergeMessages messages={messages}>{children}</MergeMessages>;
}

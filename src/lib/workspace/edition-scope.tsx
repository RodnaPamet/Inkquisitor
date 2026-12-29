'use client';

/**
 * WHAT THIS EDITION OFFERS, for the screens (10.3, D70). The desktop application has no collaborators, share links,
 * plans, email or operator; a screen that belongs to the hosted service asks here whether to draw itself. The
 * workspace layout works the answer out on the server (`pageCapabilities`, `src/lib/edition.ts`) and hands it down, as
 * it does for `ViewerScopeProvider`: no `NEXT_PUBLIC_` variable, so one build serves both editions.
 *
 * It decides what is SHOWN, never what is allowed: the server refuses on its own reading. No screen asks yet (11.6).
 * Outside a provider (the kitchen sink, a rendered test) every hosted screen reads as offered.
 */
import { createContext, useContext, type ReactNode } from 'react';
import type { PageCapabilities } from '@/lib/edition';

const HOSTED: PageCapabilities = { collaboration: true, shareLinks: true, email: true, billing: true, publicPages: true, operations: true };

const EditionScopeContext = createContext<PageCapabilities>(HOSTED);
EditionScopeContext.displayName = 'EditionScopeContext';

export function EditionScopeProvider(props: { capabilities: PageCapabilities; children: ReactNode }) {
    return <EditionScopeContext.Provider value={props.capabilities}>{props.children}</EditionScopeContext.Provider>;
}

/** What this edition offers a page. */
export function useEditionCapabilities(): PageCapabilities {
    return useContext(EditionScopeContext);
}

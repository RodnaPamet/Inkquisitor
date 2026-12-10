'use client';

/**
 * WHO IS VIEWING, as far as plan wording goes (Phase 7.3, D46: the owner's answer of 2026-12-10 to 7.3's question 3).
 *
 * A collaborator (a membership with a collaborator kind: no `workspace.shared`) cannot change the workspace's plan, so
 * a plan refusal or a gated control never names a plan to them: they are told the workspace's plan does not include
 * it and to ask its owner. The OWNER and full members keep the wording that names the plans.
 *
 * Kept OUT of `WorkspaceContextValue` on purpose: that interface is a contract (its header) and must not change. The
 * workspace layout feeds this from the same page context it already builds; outside a provider (the kitchen sink, a
 * rendered test) the viewer reads as a full member.
 */
import { createContext, useContext, type ReactNode } from 'react';

const ViewerIsCollaboratorContext = createContext<boolean>(false);
ViewerIsCollaboratorContext.displayName = 'ViewerIsCollaboratorContext';

export function ViewerScopeProvider(props: { collaborator: boolean; children: ReactNode }) {
    return <ViewerIsCollaboratorContext.Provider value={props.collaborator}>{props.children}</ViewerIsCollaboratorContext.Provider>;
}

/** True when the viewer is a collaborator, who is never shown a plan's name. */
export function useViewerIsCollaborator(): boolean {
    return useContext(ViewerIsCollaboratorContext);
}

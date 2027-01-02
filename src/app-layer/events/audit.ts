/**
 * `logEvent(ctx, …)` — the one way application code writes to the audit
 * trail. It routes through `appendAuditEntry` (`src/lib/audit/audit-writer.ts`),
 * which hash-chains the row onto the workspace's trail under row-level
 * security.
 *
 * `details` carries ids, counts and codes only — never author text, an email
 * address, a password or a token (roadmap rule 4). The trail is read by the
 * workspace's OWNER and is immutable: what goes in cannot be taken out.
 *
 * Pass `{ db }` to append inside a transaction the caller holds (under the
 * workspace's RLS), so the row commits or rolls back with the change it
 * records. Without it the append is a transaction of its own.
 *
 * Adapted from inflect-compliance's `src/app-layer/events/audit.ts` (see
 * docs/carve-manifest.md): no legacy free-text `details`, no metadata blob,
 * and a closed set of action names.
 */
import type { RequestContext } from '@/app-layer/types';
import { appendAuditEntry, appendAuditEntryWithin, type AuditActorType } from '@/lib/audit/audit-writer';
import type { PrismaTx } from '@/lib/db/rls-middleware';

/** Every action the trail records. Add one here, with its emitter. */
export type AuditAction =
    | 'USER_SIGNED_UP'
    | 'WORKSPACE_CREATED'
    | 'WORKSPACE_EXPORTED'
    | 'WORKSPACE_DELETION_REQUESTED'
    | 'WORKSPACE_RESTORED'
    | 'MEMBERSHIP_CREATED'
    | 'MEMBERSHIP_ROLE_CHANGED'
    | 'MEMBERSHIP_REMOVED'
    | 'USER_SIGNED_IN'
    // No longer written (sign-in is social only since 2026-12-10); earlier trails hold such rows.
    | 'USER_SIGN_IN_FAILED'
    | 'USER_SIGNED_OUT'
    // Phase 7.2 (D44): email choices, onboarding and the sample book.
    | 'EMAIL_PREFERENCE_CHANGED'
    | 'ONBOARDING_STARTED'
    | 'ONBOARDING_SKIPPED'
    | 'SAMPLE_BOOK_CREATED'
    // A lifecycle email: its send started (the ledger row settled SENT, before the provider is called), then the
    // outcome — SENT once the provider took it, NOT_DELIVERED (with the ledger's reason) when it reached nobody.
    | 'LIFECYCLE_EMAIL_SEND_STARTED'
    | 'LIFECYCLE_EMAIL_SENT'
    | 'LIFECYCLE_EMAIL_NOT_DELIVERED'
    // Phase 7.3 (D46): collaborators, comments, editor questions and share links. Ids, codes and counts only.
    | 'INVITE_CREATED'
    | 'INVITE_REVOKED'
    | 'INVITE_ACCEPTED'
    | 'COLLABORATOR_BOOKS_CHANGED'
    | 'COMMENT_THREAD_CREATED'
    | 'COMMENT_ADDED'
    | 'COMMENT_EDITED'
    | 'COMMENT_DELETED'
    | 'COMMENT_THREAD_RESOLVED'
    | 'COMMENT_THREAD_REOPENED'
    | 'EDITOR_QUESTION_QUEUED'
    | 'EDITOR_QUESTION_WITHDRAWN'
    | 'EDITOR_QUESTIONS_ASKED'
    | 'SHARE_LINK_CREATED'
    | 'SHARE_LINK_REVOKED'
    | 'NOTIFICATION_PREFERENCE_SET'
    | 'ACCOUNT_LINKED'
    | 'ACCOUNT_CLAIMED'
    | 'SESSION_REVOKED'
    | 'AUTHZ_DENIED'
    | 'BOOK_CREATED'
    | 'BOOK_UPDATED'
    | 'BOOK_DELETED'
    | 'BOOK_RESTORED'
    | 'BOOK_PURGED'
    // 7.4 (D41, #89): an old embedding revision's vectors deleted, once the backfill verified the new one. Tags and a count.
    | 'EMBEDDING_REVISION_RETIRED'
    | 'BIBLE_ELEMENT_CREATED'
    | 'BIBLE_ELEMENT_UPDATED'
    | 'BIBLE_ELEMENT_DELETED'
    | 'BIBLE_ELEMENT_MOVED'
    | 'BIBLE_ORDER_REBALANCED'
    | 'BIBLE_FIELDS_UPDATED'
    | 'BIBLE_RELATION_CREATED'
    | 'BIBLE_RELATION_DELETED'
    | 'BIBLE_RELATION_FIELDS_SAVED'
    | 'BIBLE_VERSION_RESTORED'
    | 'BIBLE_EXPORTED'
    // Phase 7.4: a book's AI-use record downloaded (counts only).
    | 'AI_USE_RECORD_EXPORTED'
    | 'BIBLE_BUNDLE_IMPORTED'
    | 'BIBLE_CONCEPT_NOTE_IMPORTED'
    | 'ENRICHMENT_RECONCILED'
    | 'ENRICHMENT_PROPOSAL_ACCEPTED'
    | 'ENRICHMENT_PROPOSAL_REJECTED'
    | 'RESEARCH_BRIEF_CREATED'
    | 'RESEARCH_SOURCE_ATTACHED'
    | 'RESEARCH_RUN_DISPATCHED'
    | 'RESEARCH_RUN_FINISHED'
    | 'RESEARCH_PROPOSAL_ACCEPTED'
    | 'RESEARCH_PROPOSAL_REJECTED'
    | 'RESEARCH_FINDING_KEPT'
    | 'INTERVIEW_STARTED'
    | 'INTERVIEW_ROUND_OPENED'
    | 'INTERVIEW_ROUND_CLOSED'
    | 'INTERVIEW_ENDED'
    | 'INTERVIEW_DEFAULTS_UPDATED'
    | 'INTERVIEW_QUESTION_REPHRASED'
    | 'STORY_MAP_SAVED'
    | 'STORY_MAP_RESTORED'
    | 'STORY_MAP_CASCADED'
    | 'SOURCE_UPLOADED'
    | 'SOURCE_REMOVED'
    | 'SOURCE_INGEST_DISPATCHED'
    | 'SOURCE_INGEST_FINISHED'
    | 'SOURCE_SERIES_OPT_IN_CHANGED'
    | 'STORY_FACT_DECIDED'
    | 'STORY_FACTS_BULK_CONFIRMED'
    | 'STORY_FACT_OVERRIDE_SET'
    | 'STORY_FACT_OVERRIDE_CLEARED'
    | 'BIBLE_FACTS_EXTRACTED'
    | 'STORY_FACT_PROPOSAL_DECIDED'
    // Phase 4.2 (D28): the nightly continuity check, the registries, propagation debt.
    | 'CONTINUITY_CHECKED'
    | 'STORY_THREAD_CREATED'
    | 'STORY_THREAD_UPDATED'
    | 'STORY_THREAD_DELETED'
    | 'STORY_THREAD_PROPOSAL_DECIDED'
    | 'STALE_FLAG_DISMISSED'
    /** Reasoning roadmap I4.H: an explanation of the nightly check dismissed, or every dismissal of a book cleared. */
    | 'CONTINUITY_EXPLANATION_DISMISSED'
    | 'CONTINUITY_EXPLANATION_DISMISSALS_CLEARED'
    // Phase 4.3 (D29): book-level interrogation.
    | 'STRESS_TEST_REQUESTED'
    | 'STRESS_TEST_FINISHED'
    | 'GAP_HUNT_RUN'
    | 'INTERVIEW_COMPACTED'
    /** Phase 4.4 (D30): the author chose to go on past the minor questions. */
    | 'INTERVIEW_MINOR_ACCEPTED'
    // Phase 5.1 (D33): the manuscript's structure, a scene's restore, an import (ids and counts only; an autosave is not audited).
    | 'MANUSCRIPT_PART_CREATED'
    | 'MANUSCRIPT_PART_DELETED'
    | 'MANUSCRIPT_CHAPTER_CREATED'
    | 'MANUSCRIPT_CHAPTER_DELETED'
    | 'MANUSCRIPT_SCENE_CREATED'
    | 'MANUSCRIPT_SCENE_DELETED'
    | 'MANUSCRIPT_SCENE_UNDELETED'
    | 'MANUSCRIPT_SCENE_PURGED'
    | 'MANUSCRIPT_CHAPTER_UNDELETED'
    | 'MANUSCRIPT_CHAPTER_PURGED'
    | 'MANUSCRIPT_PART_UNDELETED'
    | 'MANUSCRIPT_PART_PURGED'
    | 'MANUSCRIPT_SCENE_RESTORED'
    | 'MANUSCRIPT_IMPORTED'
    /** A spent rank gap re-spaced one parent's parts, chapters or scenes (no version; a count). */
    | 'MANUSCRIPT_ORDER_REBALANCED'
    /** Phase 5.2 (D34): a prose note dismissed (its rule and ids, never the sentence), every dismissal cleared, the settings changed. */
    | 'PROSE_FINDING_DISMISSED'
    | 'PROSE_DISMISSALS_CLEARED'
    | 'PROSE_CHECK_SETTINGS_CHANGED'
    | 'PROSE_USEFULNESS_OVERRULED'
    // Phase 8.2 (D111): the owner's verdict on a catalogue reading's occurrence, set or cleared (its work, key, hash and verdict).
    | 'PATTERN_CATALOGUE_VERDICT_SET'
    // Phase 8.3: a recombination plan's changes (ids, positions, keys and codes; never a title, a note or a pattern's text).
    | 'RECOMBINATION_PLAN_CREATED'
    | 'RECOMBINATION_PLAN_UPDATED'
    | 'RECOMBINATION_PLAN_DELETED'
    | 'RECOMBINATION_PATTERN_ADDED'
    | 'RECOMBINATION_PATTERN_REMOVED'
    | 'RECOMBINATION_PATTERN_REPINNED'
    | 'RECOMBINATION_ROLE_BOUND'
    | 'RECOMBINATION_STEP_SET'
    // Phase 8.4 (D55): a plan's proposals made, accepted and rejected.
    | 'PATTERN_STRUCTURE_PROPOSED'
    | 'PATTERN_PROPOSAL_ACCEPTED'
    | 'PATTERN_PROPOSAL_REJECTED'
    // The operator's switch for the nightly injection red-team (2026-12-17): `{ enabled }` only.
    | 'OPERATIONS_INJECTION_REDTEAM_SET'
    // The 5.H-b review (the D37 addendum A): the parts a part-scoped style sheet covers.
    | 'STYLE_SHEET_PARTS_CHANGED'
    // Phase 5.3 (D35): the nightly draft reading, a draft mismatch decided, the bible updated from a scene, a
    // thread-to-scene link decided, a scene's card saved (ids, counts and codes only).
    | 'DRAFT_READ'
    | 'DRAFT_MISMATCH_DECIDED'
    | 'DRAFT_BIBLE_UPDATED'
    | 'THREAD_SCENE_LINK_DECIDED'
    | 'SCENE_CARD_SAVED'
    // D35 addendum A: a book's continuity settings changed (whether the deep check reads the draft; ids and the value only).
    | 'CONTINUITY_SETTINGS_SAVED'
    // Phase 6.1 (D38): a book's publishing path chosen or cleared (ids and the value only).
    | 'BOOK_PUBLISHING_PATH_SET'
    // Phase 6.2 (D39): exports — requested, built (or failed), downloaded, expired; a book's cover uploaded or removed.
    // Ids, kinds, option codes, counts and sizes only: never a title, a sentence or a validation message.
    | 'EXPORT_REQUESTED'
    | 'EXPORT_READY'
    | 'EXPORT_FAILED'
    | 'EXPORT_DOWNLOADED'
    | 'EXPORT_EXPIRED'
    | 'EXPORT_SNAPSHOT_EXPIRED'
    | 'EXPORT_COVER_UPLOADED'
    | 'EXPORT_COVER_REMOVED'
    | 'EXPORT_COVER_DELETED'
    // Phase 6.3 (D40): materials — answers saved, a draft made, an edit saved, a per-agent query letter created,
    // edited or deleted, the author bio's answers saved. Ids, kinds, counts and codes only: never a sentence or a name.
    | 'MATERIAL_ANSWERED'
    | 'MATERIAL_DRAFTED'
    | 'MATERIAL_EDITED'
    | 'QUERY_VARIANT_CREATED'
    | 'QUERY_VARIANT_UPDATED'
    | 'QUERY_VARIANT_DELETED'
    | 'AUTHOR_BIO_ANSWERED'
    // Phase 7.1 (D43): billing — a checkout started (the plan asked for), the customer portal opened, and a Stripe
    // event applied to the account (the plan or the subscription's status changed: from, to, the event's type and id).
    // Ids and codes only: never an amount paid, a card, a name or an email.
    | 'BILLING_CHECKOUT_STARTED'
    | 'BILLING_PORTAL_OPENED'
    | 'BOOK_WRITABLE_CHOSEN'
    | 'BILLING_SUBSCRIPTION_KEPT'
    | 'BILLING_DUPLICATE_SUBSCRIPTION_CANCELLED'
    | 'BILLING_PLAN_CHANGED'
    | 'BILLING_STATUS_CHANGED'
    // Phase 13.2 (D77): an engine folder linked to a game or let go, a tool's call approved, refused or settled, a run
    // stopped. Ids, codes, counts and effects only: never a path, a goal, a name or a tool's words.
    | 'GAME_PROJECT_LINKED'
    | 'GAME_PROJECT_UNLINKED'
    // Phase 13.4: what the author said of a program found on this computer. The tool's code, never a path.
    | 'TOOL_CHOSEN'
    | 'TOOL_TURNED_OFF'
    | 'TOOL_TURNED_ON'
    // Phase 13.6: the author's answer to "do you trust this project's files" (`trusted`).
    | 'GAME_PROJECT_TRUST_SET'
    | 'TOOL_CALL_APPROVED'
    | 'TOOL_CALL_REFUSED'
    | 'TOOL_CALL_SETTLED'
    | 'AGENT_RUN_STOPPED'
    // Phase 14.1 (D77): an asset made or changed, a version of it recorded, and the author's decision on one. Ids, codes,
    // counts and the hash that was decided on: never a key, a maker's name or an address.
    | 'GAME_ASSET_CREATED'
    | 'GAME_ASSET_CHANGED'
    | 'GAME_ASSET_FILES_ASKED'
    // 14.6: the free library turned on or off for this computer (`library`, `on`), and the credits file handed out (counts).
    | 'GAME_ASSET_LIBRARY_SET'
    | 'GAME_ASSET_CREDITS_EXPORTED'
    | 'GAME_ASSET_VERSION_REGISTERED'
    | 'GAME_ASSET_VERSION_DECIDED'
    // 13.3: a copy of the project before a change, and going back to it. Ids, codes and counts, never a path.
    | 'PROJECT_CHECKPOINT_FOLDER_SET'
    | 'PROJECT_CHECKPOINT_TAKEN'
    | 'PROJECT_CHECKPOINT_NOT_TAKEN'
    | 'PROJECT_CHECKPOINTS_PRUNED'
    | 'PROJECT_ROLLBACK_APPROVED'
    | 'PROJECT_ROLLBACK_REFUSED'
    | 'PROJECT_ROLLED_BACK'
    // Phase 14.3 (D77): a level's layout saved as its next number. Ids, the state code and counts only.
    | 'GAME_LAYOUT_SAVED'
    // Phase 12.9 (D74): a game's milestone marked or deleted. Ids, the stage code and counts only, never its title.
    | 'GAME_MILESTONE_MARKED'
    | 'GAME_MILESTONE_DELETED'
    // Phase 17.1 (D81, D82): a study of a game declared, refused or deleted. The basis, the country, a refusal's code and
    // counts only: never a game's, a studio's or a file's name, and never a file's plain hash, which names the game.
    | 'GAME_STUDY_CREATED'
    | 'GAME_STUDY_DECLARED'
    | 'GAME_STUDY_REFUSED'
    | 'GAME_STUDY_DELETED'
    | 'GAME_STUDY_SESSION_STARTED'
    | 'GAME_STUDY_SESSION_ENDED'
    | 'GAME_STUDY_NOTES_DOWNLOADED';

export interface AuditEventPayload {
    action: AuditAction;
    entityType: string;
    entityId: string | null;
    /** Ids, counts, codes. Never author text or a credential. */
    details?: Record<string, unknown>;
}

/** The context an event needs: a workspace to chain into, and whoever acted (if anyone). */
export type AuditContext = Pick<RequestContext, 'requestId' | 'userId'> & { workspaceId: string };

export async function logEvent(
    ctx: AuditContext,
    payload: AuditEventPayload,
    options: { db?: PrismaTx; actorType?: AuditActorType } = {},
): Promise<void> {
    const input = {
        workspaceId: ctx.workspaceId,
        actorUserId: ctx.userId ?? null,
        actorType: options.actorType ?? (ctx.userId ? 'USER' : 'SYSTEM'),
        action: payload.action,
        entityType: payload.entityType,
        entityId: payload.entityId,
        detailsJson: payload.details ?? {},
        requestId: ctx.requestId,
    } as const;
    if (options.db) {
        await appendAuditEntryWithin(options.db, input);
    } else {
        await appendAuditEntry(input);
    }
}

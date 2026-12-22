/**
 * THE SHAPE OF THE FOUR PUBLIC PAGES (Phase 7.4): their sections, in order, and how many paragraphs and list items each
 * has. The words are in the message catalogue (`legal.<page>.sections.<id>.{title,p1…,i1…}`); `LegalDocument` renders a
 * page from its spec and nothing else, and `tests/unit/legal/documents.test.ts` holds the spec and the catalogue equal
 * both ways (no key the spec names is missing, no key under a page's sections is left unread).
 *
 * A section may carry SLOTS, filled by the page with what is not a fixed sentence: the model provider's retention as
 * this deployment is configured (`retention`, `./retention.ts`) and the sub-processor table (`subProcessors`). And it
 * may carry LINKS to the other public pages, each a message key and a path.
 *
 * The VALUES a sentence may name (`{operatorName}`, `{workspaceRestoreDays}` …) are `legalValues()`, read from the
 * constants the product enforces, so a page cannot state a window the code does not keep.
 *
 * Client-safe: imports constants only.
 */
import { BOOK_RESTORE_DAYS } from '@/lib/bible/book-retention';
import { SCENE_RESTORE_DAYS } from '@/lib/manuscript/scene-retention';
import { WORKSPACE_RESTORE_DAYS } from '@/lib/workspace/workspace-retention';
import { BACKUP_RETENTION_DAYS, PRE_MIGRATION_DUMP_MAX_AGE_DAYS, PRE_MIGRATION_DUMPS_KEPT } from './backups';
import { COVERS_KEPT_PER_BOOK_MAX, EXPORT_RETENTION_DAYS, EXPORT_SNAPSHOT_RETENTION_DAYS } from '@/lib/export/options';
import { INVITE_TTL_DAYS_MAX, SHARE_LINK_TTL_DAYS_MAX } from '@/lib/collaboration/vocabulary';
import { ENDED_INVITE_RETENTION_DAYS, ENDED_SESSION_RETENTION_DAYS, ENDED_SHARE_LINK_RETENTION_DAYS, NOTIFICATION_RETENTION_DAYS, STRIPE_EVENT_RETENTION_DAYS } from '@/lib/data-retention';
import { HELP_SITE_URL, OPERATOR, SUPERVISORY_AUTHORITY } from './operator';
import { LEGAL_PAGES_UPDATED } from './status';

import { LEGAL_PAGES, LEGAL_PATHS, type LegalPage } from './paths';

export { LEGAL_PAGES, LEGAL_PATHS, type LegalPage };

export type LegalSlot = 'retention' | 'subProcessors';

export interface LegalSection {
    readonly id: string;
    /** Paragraphs `p1` … `pN` (before the list). */
    readonly paragraphs: number;
    /** List items `i1` … `iN`. */
    readonly items?: number;
    /** Paragraphs after the list, `q1` … `qN`. */
    readonly after?: number;
    /** What the page fills in after the paragraphs. */
    readonly slot?: LegalSlot;
    /** Links to the other public pages, each worded by `legal.links.<page>`. */
    readonly links?: readonly LegalPage[];
    /**
     * Links to another party's own pages, by name: each is `sections.<id>.external.<name>.label` and `.url` in the
     * catalogue (the address lives there, never in src/: the model provider's host is spelled by its client alone), and
     * renders as a link only when the url is an https address.
     */
    readonly external?: readonly string[];
}

export const LEGAL_DOCUMENTS: Record<LegalPage, readonly LegalSection[]> = {
    privacy: [
        { id: 'controller', paragraphs: 2 },
        { id: 'scope', paragraphs: 1 },
        { id: 'data', paragraphs: 1, items: 10 },
        { id: 'purposes', paragraphs: 1, items: 4 },
        { id: 'ai', paragraphs: 2, slot: 'retention', after: 1, links: ['aiUse'] },
        { id: 'research', paragraphs: 2 },
        { id: 'recipients', paragraphs: 2, links: ['subProcessors'] },
        { id: 'transfers', paragraphs: 1 },
        { id: 'retention', paragraphs: 1, items: 13 },
        { id: 'security', paragraphs: 1 },
        { id: 'rights', paragraphs: 1, items: 7, after: 2 },
        { id: 'complaints', paragraphs: 1 },
        { id: 'cookies', paragraphs: 1, items: 7, after: 1 },
        { id: 'children', paragraphs: 1 },
        { id: 'decisions', paragraphs: 1 },
        { id: 'changes', paragraphs: 1 },
    ],
    terms: [
        { id: 'about', paragraphs: 2, links: ['privacy'] },
        { id: 'eligibility', paragraphs: 2 },
        { id: 'account', paragraphs: 2 },
        { id: 'yourWork', paragraphs: 3 },
        { id: 'ai', paragraphs: 3, links: ['aiUse'] },
        { id: 'plans', paragraphs: 1, items: 5 },
        { id: 'refunds', paragraphs: 2 },
        { id: 'acceptableUse', paragraphs: 1, items: 6 },
        { id: 'collaboration', paragraphs: 1 },
        { id: 'availability', paragraphs: 2 },
        { id: 'termination', paragraphs: 3 },
        { id: 'liability', paragraphs: 3 },
        { id: 'law', paragraphs: 2 },
        { id: 'changes', paragraphs: 1 },
        { id: 'contact', paragraphs: 1 },
    ],
    aiUse: [
        { id: 'purpose', paragraphs: 1 },
        { id: 'neverWrites', paragraphs: 1, items: 5, after: 1 },
        { id: 'bible', paragraphs: 1, items: 5 },
        { id: 'model', paragraphs: 1, items: 5 },
        { id: 'materials', paragraphs: 2 },
        { id: 'research', paragraphs: 2 },
        { id: 'record', paragraphs: 2 },
        { id: 'provider', paragraphs: 1, slot: 'retention', links: ['privacy', 'subProcessors'] },
    ],
    subProcessors: [
        { id: 'list', paragraphs: 2, slot: 'subProcessors' },
        { id: 'model', paragraphs: 1, slot: 'retention' },
        { id: 'research', paragraphs: 1, external: ['anthropicTerms'] },
        { id: 'inDeployment', paragraphs: 1 },
        { id: 'changes', paragraphs: 1, links: ['privacy'] },
    ],
};

/** Every message key a page's spec reads, under `legal.<page>`. */
export function legalKeysOf(page: LegalPage): string[] {
    const keys = ['metaTitle', 'title', 'intro'];
    for (const s of LEGAL_DOCUMENTS[page]) {
        const base = `sections.${s.id}`;
        keys.push(`${base}.title`);
        for (let i = 1; i <= s.paragraphs; i++) keys.push(`${base}.p${i}`);
        for (let i = 1; i <= (s.items ?? 0); i++) keys.push(`${base}.i${i}`);
        for (let i = 1; i <= (s.after ?? 0); i++) keys.push(`${base}.q${i}`);
        for (const name of s.external ?? []) keys.push(`${base}.external.${name}.label`, `${base}.external.${name}.url`);
    }
    return keys;
}

/** The values every sentence may name. Strings and numbers only, so the catalogue's simple `{name}` placeholders fill. */
export function legalValues(aiCallLogRetentionDays: number): Record<string, string | number> {
    return {
        operatorName: OPERATOR.name,
        operatorRegisteredName: OPERATOR.registeredName,
        operatorForm: OPERATOR.form,
        operatorUic: OPERATOR.uic,
        operatorVat: OPERATOR.vat,
        operatorAddress: OPERATOR.address,
        domain: OPERATOR.domain,
        privacyEmail: OPERATOR.privacyEmail,
        authorityName: SUPERVISORY_AUTHORITY.name,
        authorityRegisteredName: SUPERVISORY_AUTHORITY.registeredName,
        authorityAddress: SUPERVISORY_AUTHORITY.address,
        authorityWebsite: SUPERVISORY_AUTHORITY.website,
        helpSite: HELP_SITE_URL,
        updated: LEGAL_PAGES_UPDATED,
        bookRestoreDays: BOOK_RESTORE_DAYS,
        sceneRestoreDays: SCENE_RESTORE_DAYS,
        workspaceRestoreDays: WORKSPACE_RESTORE_DAYS,
        exportRetentionDays: EXPORT_RETENTION_DAYS,
        exportSnapshotRetentionDays: EXPORT_SNAPSHOT_RETENTION_DAYS,
        coversKeptPerBook: COVERS_KEPT_PER_BOOK_MAX,
        inviteMaxDays: INVITE_TTL_DAYS_MAX,
        shareLinkMaxDays: SHARE_LINK_TTL_DAYS_MAX,
        endedInviteRetentionDays: ENDED_INVITE_RETENTION_DAYS,
        endedShareLinkRetentionDays: ENDED_SHARE_LINK_RETENTION_DAYS,
        endedSessionRetentionDays: ENDED_SESSION_RETENTION_DAYS,
        stripeEventRetentionDays: STRIPE_EVENT_RETENTION_DAYS,
        notificationRetentionDays: NOTIFICATION_RETENTION_DAYS,
        backupRetentionDays: BACKUP_RETENTION_DAYS,
        dumpsKept: PRE_MIGRATION_DUMPS_KEPT,
        dumpMaxAgeDays: PRE_MIGRATION_DUMP_MAX_AGE_DAYS,
        aiCallLogRetentionDays,
    };
}

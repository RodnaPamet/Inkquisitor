/**
 * A PERSON'S LIFECYCLE EMAIL CHOICES (Phase 7.2, D44): which categories they receive.
 *
 *   getEmailPreferences     Settings: each category's state (their choice, or the default while they have made none).
 *   setEmailPreference      Settings' switch. Signed in; the choice is the caller's own.
 *   unsubscribeByToken      the one-click link in every lifecycle email: no sign-in, the signed token names the person
 *                           and the category (`src/lib/email/unsubscribe-token.ts`) and works for a year. It only
 *                           unsubscribes: turning an email back on is `setEmailPreference`, signed in (issue #106
 *                           item 3, owner decision 2026-12-18).
 *   subscribedTo            what the dispatcher and the send job ask.
 *
 * `EmailPreference` is global (the person's, across workspaces) with no app_user grant, so every read and write is
 * `runWithoutRls({ reason: 'email-preferences' })`, bound to one user id. A change is audited in each of the person's
 * workspaces (a category code and a boolean).
 */
import { z } from 'zod';
import type { PrismaClient } from '@prisma/client';
import type { UserRequestContext } from '@/app-layer/context';
import { recordUserAuthEvent } from '@/lib/audit/user-auth-events';
import { runWithoutRls } from '@/lib/db/rls-middleware';
import { checkUnsubscribe } from '@/lib/email/unsubscribe-token';
import { EMAIL_CATEGORY_DEFAULTS, LIFECYCLE_EMAIL_CATEGORIES, type LifecycleEmailCategory } from '@/lib/email/vocabulary';
import { ValidationError } from '@/lib/errors/types';

export const EmailPreferenceInput = z.object({ category: z.enum(LIFECYCLE_EMAIL_CATEGORIES), subscribed: z.boolean() }).strict();

export interface EmailPreferenceView {
    category: LifecycleEmailCategory;
    subscribed: boolean;
    /** True while the person has made no choice (the state shown is the default). */
    isDefault: boolean;
}

async function readChoices(db: PrismaClient, userId: string): Promise<Map<string, boolean>> {
    const rows = await db.emailPreference.findMany({ where: { userId }, select: { category: true, subscribed: true }, take: LIFECYCLE_EMAIL_CATEGORIES.length });
    return new Map(rows.map((r) => [r.category, r.subscribed]));
}

function viewOf(choices: ReadonlyMap<string, boolean>): EmailPreferenceView[] {
    return LIFECYCLE_EMAIL_CATEGORIES.map((category) => ({
        category,
        subscribed: choices.get(category) ?? EMAIL_CATEGORY_DEFAULTS[category],
        isDefault: !choices.has(category),
    }));
}

export async function getEmailPreferences(ctx: UserRequestContext): Promise<{ preferences: EmailPreferenceView[] }> {
    return { preferences: viewOf(await runWithoutRls({ reason: 'email-preferences' }, (db) => readChoices(db, ctx.userId))) };
}

/** Whether `userId` receives `category` (their choice, else the default). */
export async function subscribedTo(db: PrismaClient, userId: string, category: LifecycleEmailCategory): Promise<boolean> {
    const row = await db.emailPreference.findUnique({ where: { userId_category: { userId, category } }, select: { subscribed: true } });
    return row?.subscribed ?? EMAIL_CATEGORY_DEFAULTS[category];
}

async function write(userId: string, category: LifecycleEmailCategory, subscribed: boolean, via: 'settings' | 'link', requestId?: string): Promise<boolean> {
    const changed = await runWithoutRls({ reason: 'email-preferences' }, async (db) => {
        // A link may outlive its account: nothing is written for a person who is gone.
        if (!(await db.user.findUnique({ where: { id: userId }, select: { id: true } }))) return null;
        const before = await db.emailPreference.findUnique({ where: { userId_category: { userId, category } }, select: { subscribed: true } });
        if (before?.subscribed === subscribed) return false;
        await db.emailPreference.upsert({ where: { userId_category: { userId, category } }, create: { userId, category, subscribed }, update: { subscribed } });
        return true;
    });
    if (changed === null) throw new ValidationError('This link is no longer valid.', { reason: 'TOKEN_INVALID' });
    if (changed) await recordUserAuthEvent({ userId, action: 'EMAIL_PREFERENCE_CHANGED', details: { category, subscribed, via }, requestId });
    return changed;
}

export async function setEmailPreference(ctx: UserRequestContext, input: unknown): Promise<{ preferences: EmailPreferenceView[] }> {
    const parsed = EmailPreferenceInput.parse(input);
    await write(ctx.userId, parsed.category, parsed.subscribed, 'settings', ctx.requestId);
    return getEmailPreferences(ctx);
}

/**
 * The emailed link's click: turn the token's category OFF. Idempotent: a second click changes nothing and answers the
 * same. It never turns one on (that is Settings, signed in). A token this deployment did not sign is a 400
 * `TOKEN_INVALID`; a genuine one past its year a 400 `TOKEN_EXPIRED`.
 */
export async function unsubscribeByToken(token: unknown, requestId?: string): Promise<{ category: LifecycleEmailCategory; subscribed: false }> {
    const check = checkUnsubscribe(token);
    if (!check.ok) {
        throw new ValidationError(check.reason === 'TOKEN_EXPIRED' ? 'This link has expired.' : 'This link is no longer valid.', { reason: check.reason });
    }
    await write(check.claims.userId, check.claims.category, false, 'link', requestId);
    return { category: check.claims.category, subscribed: false };
}

/**
 * The retention windows (owner decisions 2026-12-12, #123 and #115) and the webhook's age bound that keeps a processed
 * Stripe id alive for every event the webhook still applies.
 */
import {
    ENDED_INVITE_RETENTION_DAYS,
    ENDED_SESSION_RETENTION_DAYS,
    ENDED_SHARE_LINK_RETENTION_DAYS,
    NOTIFICATION_RETENTION_DAYS,
    STRIPE_EVENT_MAX_AGE_DAYS,
    STRIPE_EVENT_RETENTION_DAYS,
} from '@/lib/data-retention';
import { eventTooOld } from '@/app-layer/usecases/stripe-webhook';
import { legalValues } from '@/lib/legal/documents';

const DAY = 24 * 60 * 60;

describe('the retention windows', () => {
    it('are the owner’s figures', () => {
        expect([ENDED_INVITE_RETENTION_DAYS, ENDED_SHARE_LINK_RETENTION_DAYS, ENDED_SESSION_RETENTION_DAYS, STRIPE_EVENT_RETENTION_DAYS]).toEqual([30, 30, 90, 90]);
        expect(NOTIFICATION_RETENTION_DAYS).toBe(90); // #110, owner decision 2026-12-18
    });

    it('the webhook accepts no event older than the ids are kept, with room to spare (Stripe resends within 30 days)', () => {
        expect(STRIPE_EVENT_MAX_AGE_DAYS).toBeGreaterThanOrEqual(30);
        expect(STRIPE_EVENT_MAX_AGE_DAYS).toBeLessThan(STRIPE_EVENT_RETENTION_DAYS);
    });

    it('the privacy policy reads the figures from the constants', () => {
        const v = legalValues(400);
        expect(v.endedInviteRetentionDays).toBe(ENDED_INVITE_RETENTION_DAYS);
        expect(v.endedShareLinkRetentionDays).toBe(ENDED_SHARE_LINK_RETENTION_DAYS);
        expect(v.endedSessionRetentionDays).toBe(ENDED_SESSION_RETENTION_DAYS);
        expect(v.stripeEventRetentionDays).toBe(STRIPE_EVENT_RETENTION_DAYS);
        expect(v.notificationRetentionDays).toBe(NOTIFICATION_RETENTION_DAYS);
    });
});

describe('eventTooOld', () => {
    const now = new Date('2027-03-01T00:00:00Z');
    const at = (secondsAgo: number) => ({ created: Math.floor(now.getTime() / 1000) - secondsAgo });

    it('refuses an event created more than the bound ago, and only then', () => {
        expect(eventTooOld(at(STRIPE_EVENT_MAX_AGE_DAYS * DAY + 1), now)).toBe(true);
        expect(eventTooOld(at(STRIPE_EVENT_MAX_AGE_DAYS * DAY - 60), now)).toBe(false);
        expect(eventTooOld(at(0), now)).toBe(false);
        expect(eventTooOld(at(-3600), now)).toBe(false);
    });

    it('an event with no usable date is not judged old', () => {
        expect(eventTooOld({ created: Number.NaN }, now)).toBe(false);
        expect(eventTooOld({} as { created: number }, now)).toBe(false);
    });
});

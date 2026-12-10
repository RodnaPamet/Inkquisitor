/**
 * The browser's side of the onboarding and account-email APIs (Phase 7.2, D44): URL tables over the bible's
 * `bibleFetch` (a refusal throws `BibleApiError` with its `details.reason`). Client-safe: types only from the usecases.
 */
import { bibleFetch } from '@/lib/bible/api-client';
import type { OnboardingStarted, OnboardingTourView } from '@/app-layer/usecases/onboarding';
import type { EmailPreferenceView } from '@/app-layer/usecases/email-preferences';
import type { LifecycleEmailCategory } from '@/lib/email/vocabulary';
import type { AudienceChoiceKey, GenreChoiceKey, TourStep } from './vocabulary';

const enc = encodeURIComponent;
const base = (slug: string) => `/api/w/${enc(slug)}/onboarding`;

export const ONBOARDING_API = {
    start: (slug: string) => base(slug),
    skip: (slug: string) => `${base(slug)}/skip`,
    tour: (slug: string) => `${base(slug)}/tour`,
    sampleBook: (slug: string) => `${base(slug)}/sample-book`,
} as const;

export const ACCOUNT_EMAIL_API = {
    preferences: '/api/account/email-preferences',
    resend: '/api/account/email-verification',
    confirm: '/api/account/email-verification/confirm',
    forgot: '/api/auth/forgot-password',
    reset: '/api/auth/reset-password',
    unsubscribe: '/api/email/unsubscribe',
} as const;

export interface OnboardingStartBody {
    concept: string;
    title?: string;
    genre: GenreChoiceKey;
    audience: AudienceChoiceKey;
}

export const onboardingApi = {
    start: (slug: string, body: OnboardingStartBody) => bibleFetch<OnboardingStarted>(ONBOARDING_API.start(slug), { method: 'POST', body }),
    skip: (slug: string) => bibleFetch<{ skipped: true }>(ONBOARDING_API.skip(slug), { method: 'POST' }),
    tour: (slug: string, body: { seen: TourStep } | { dismiss: true }) => bibleFetch<{ tour: OnboardingTourView }>(ONBOARDING_API.tour(slug), { method: 'POST', body }),
    sampleBook: (slug: string) => bibleFetch<{ bookId: string }>(ONBOARDING_API.sampleBook(slug), { method: 'POST' }),
};

export const accountEmailApi = {
    setPreference: (category: LifecycleEmailCategory, subscribed: boolean) =>
        bibleFetch<{ preferences: EmailPreferenceView[] }>(ACCOUNT_EMAIL_API.preferences, { method: 'PUT', body: { category, subscribed } }),
    resend: () => bibleFetch<{ queued: boolean; verified: boolean }>(ACCOUNT_EMAIL_API.resend, { method: 'POST' }),
    confirm: (token: string) => bibleFetch<{ verified: true }>(ACCOUNT_EMAIL_API.confirm, { method: 'POST', body: { token } }),
    forgot: (email: string) => bibleFetch<{ accepted: true }>(ACCOUNT_EMAIL_API.forgot, { method: 'POST', body: { email } }),
    reset: (token: string, password: string) => bibleFetch<{ reset: true }>(ACCOUNT_EMAIL_API.reset, { method: 'POST', body: { token, password } }),
    unsubscribe: (token: string, subscribed: boolean) =>
        bibleFetch<{ category: LifecycleEmailCategory; subscribed: boolean }>(ACCOUNT_EMAIL_API.unsubscribe, { method: 'POST', body: { token, subscribed } }),
};

/** The token an email link carries in its fragment (`#token=…` or `#t=…`), or null. Never read from the query. */
export function fragmentToken(hash: string, key: 'token' | 't'): string | null {
    const value = new URLSearchParams(hash.replace(/^#/, '')).get(key);
    return value && value.length > 0 ? value : null;
}

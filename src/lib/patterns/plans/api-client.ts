/**
 * The recombination plan API, as the Patterns tab calls it (Phase 8.3c). Client-safe: paths and the bible API's fetch
 * (`bibleFetch`, which throws `BibleApiError` with the refusal's `details.reason`). Every change sends the version the
 * page read; a DELETE sends it in the query, as the route reads it.
 */
import { bibleFetch } from '@/lib/bible/api-client';
import type { PlanOperator } from './compose';

const enc = encodeURIComponent;
const base = (slug: string, bookId: string) => `/api/w/${enc(slug)}/books/${enc(bookId)}/patterns/plans`;
const one = (slug: string, bookId: string, planId: string) => `${base(slug, bookId)}/${enc(planId)}`;

export const PLAN_API = {
    plans: base,
    plan: one,
    patterns: (slug: string, bookId: string, planId: string) => `${one(slug, bookId, planId)}/patterns`,
    repin: (slug: string, bookId: string, planId: string) => `${one(slug, bookId, planId)}/repin`,
    roles: (slug: string, bookId: string, planId: string) => `${one(slug, bookId, planId)}/roles`,
    steps: (slug: string, bookId: string, planId: string) => `${one(slug, bookId, planId)}/steps`,
} as const;

export interface PlanIds {
    readonly workspaceSlug: string;
    readonly bookId: string;
    readonly planId: string;
}

type Version = { version: number };

export const planApi = {
    create: (slug: string, bookId: string, body: { title: string; notes?: string | null }) => bibleFetch<{ plan: { id: string; version: number } }>(PLAN_API.plans(slug, bookId), { method: 'POST', body }),
    rename: (ids: PlanIds, expectedVersion: number, body: { title?: string; notes?: string | null }) => bibleFetch<Version>(PLAN_API.plan(ids.workspaceSlug, ids.bookId, ids.planId), { method: 'PATCH', body: { expectedVersion, ...body } }),
    remove: (ids: PlanIds, expectedVersion: number) => bibleFetch<{ id: string }>(`${PLAN_API.plan(ids.workspaceSlug, ids.bookId, ids.planId)}?expectedVersion=${expectedVersion}`, { method: 'DELETE' }),
    addPattern: (ids: PlanIds, expectedVersion: number, body: { patternKey: string; operator?: PlanOperator | null; shares?: readonly { role: string; planRole: string }[] }) =>
        bibleFetch<Version>(PLAN_API.patterns(ids.workspaceSlug, ids.bookId, ids.planId), { method: 'POST', body: { expectedVersion, ...body } }),
    removeLastPattern: (ids: PlanIds, expectedVersion: number) => bibleFetch<Version>(`${PLAN_API.patterns(ids.workspaceSlug, ids.bookId, ids.planId)}?expectedVersion=${expectedVersion}`, { method: 'DELETE' }),
    repin: (ids: PlanIds, expectedVersion: number, position: number) => bibleFetch<Version>(PLAN_API.repin(ids.workspaceSlug, ids.bookId, ids.planId), { method: 'POST', body: { expectedVersion, position } }),
    bindRole: (ids: PlanIds, expectedVersion: number, roleKey: string, elementId: string | null) => bibleFetch<Version>(PLAN_API.roles(ids.workspaceSlug, ids.bookId, ids.planId), { method: 'PUT', body: { expectedVersion, roleKey, elementId } }),
    setStep: (ids: PlanIds, expectedVersion: number, stepKey: string, beatId: string | null, skipped: boolean) =>
        bibleFetch<Version>(PLAN_API.steps(ids.workspaceSlug, ids.bookId, ids.planId), { method: 'PUT', body: { expectedVersion, stepKey, beatId, skipped } }),
};

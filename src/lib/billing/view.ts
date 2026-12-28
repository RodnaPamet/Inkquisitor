/**
 * The billing surfaces' wire types (Phase 7.1, D43): what the Billing page and the setup sheet's meter receive. Types
 * only, client-safe: the client words every figure itself and never reads a server module.
 */
import type { BillingMode } from './billing-config';
import type { PaidPlan, Plan, PlanFeature } from './plans';
import type { ProjectMedium } from '../bible/kinds';

/** The month's metered figures (a calendar month in UTC, as the ledger's). */
export interface UsageMeter {
    readonly mode: BillingMode;
    readonly plan: Plan;
    /** `YYYY-MM`. */
    readonly period: string;
    readonly questions: {
        readonly used: number;
        /** null: unlimited (bounded by the AI cap). */
        readonly allowance: number | null;
        readonly remaining: number | null;
    };
    readonly deepSessions: number;
    readonly ai: {
        /** Settled spend this month, micro-dollars. */
        readonly spentMicroUsd: number;
        /** Calls in flight (reservations), micro-dollars. */
        readonly reservedMicroUsd: number;
        /** The workspace's ceiling this month, micro-dollars. */
        readonly ceilingMicroUsd: number;
    };
    /**
     * The most one token of a session's budget can cost (the balanced tier's output price, micro-dollars a token): the
     * setup sheet's "at most" for a session is its token budget times this.
     */
    readonly sessionMicroUsdPerToken: number;
    /** The viewer may open the Billing page (the OWNER): a gated control links to it only then. */
    readonly canManageBilling: boolean;
}

/**
 * What a page needs to show a gated control's plan before the author tries (D43 item 3: never hidden): the workspace's
 * plan, and whether the viewer may open the Billing page (the gate links there only then).
 */
export interface PlanAccess {
    readonly plan: Plan;
    readonly canManageBilling: boolean;
}

/** A plan as the Billing page lists it: its limits and features from the plan table, its price from Stripe. */
export interface PlanOffer {
    readonly plan: Plan;
    readonly books: number | null;
    readonly questionsPerMonth: number | null;
    readonly aiCapMicroUsd: number;
    readonly features: readonly PlanFeature[];
    /** Stripe's Price for a paid plan (null: free, self-hosted, not configured or not readable). */
    readonly price: { readonly unitAmount: number | null; readonly currency: string; readonly interval: string | null } | null;
}

export interface BillingPageView {
    readonly mode: BillingMode;
    readonly plan: Plan;
    /** The subscription's state as a code (`NONE`, `ACTIVE`, `TRIALING`, `PAST_DUE`, `UNPAID`, `CANCELED`, `INCOMPLETE`). */
    readonly status: string;
    /** ISO date-time, or null. */
    readonly currentPeriodEnd: string | null;
    /**
     * The 7.1 review (#98): the subscription ends at its period's close (a workspace deletion asked it, or the portal);
     * the page then offers "Keep my subscription".
     */
    readonly cancelAtPeriodEnd: boolean;
    readonly usage: UsageMeter;
    readonly books: number;
    readonly offers: readonly PlanOffer[];
    /** The paid plans a checkout may start for now (SaaS, the plan's price configured, no live subscription). */
    readonly checkoutPlans: readonly PaidPlan[];
    /** The customer portal is reachable (SaaS and a Stripe customer exists). */
    readonly canManage: boolean;
    /**
     * The 7.1 review (#97): when the workspace holds more books than its plan allows, which stay writable — the
     * OWNER's choice, else the most recently worked on — and the rest read-only. Null within the plan.
     */
    readonly writableBooks: WritableBooksView | null;
}

/** The books of a workspace past its plan's book limit (#97): each with whether it is writable now. */
export interface WritableBooksView {
    /** The plan's book limit. */
    readonly allows: number;
    /** The workspace's live books. */
    readonly current: number;
    /** Whether the writable ones are the OWNER's choice (false: the most recently worked on). */
    readonly chosen: boolean;
    /** The live books, writable first, then by title (at most `WRITABLE_BOOKS_LISTED_MAX`). */
    readonly books: ReadonlyArray<{ readonly id: string; readonly title: string; readonly medium: ProjectMedium; readonly writable: boolean }>;
    /** More live books than are listed. */
    readonly truncated: boolean;
}

/** How many books the Plan and billing page lists for the choice (#97). */
export const WRITABLE_BOOKS_LISTED_MAX = 200;

/** What the OWNER's payment banner says (D48, 7.H-a): a renewal Stripe is retrying, or one it stopped retrying. */
export type PaymentNotice = 'PAST_DUE' | 'UNPAID';

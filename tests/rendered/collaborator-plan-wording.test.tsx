/**
 * Plan wording for a collaborator (Phase 7.3, D46: the owner's answer of 2026-12-10 to 7.3's question 3). A
 * collaborator cannot change the workspace's plan, so a gated control and a plan refusal never name a plan to them:
 * both read "The workspace's plan doesn't include this; ask its owner.", with no See plans link. The OWNER and full
 * members (no provider: the default) keep the wording that names the plans. The sample book's refusal names no plan,
 * so it reads the same to both.
 */
import { render, screen } from '@testing-library/react';
import type { ReactNode } from 'react';
import { PlanGate } from '@/components/billing/PlanGate';
import { usePlanRefusalMessage } from '@/components/billing/plan-refusal-message';
import { ViewerScopeProvider } from '@/lib/workspace/viewer-scope';

const ASK_OWNER = "The workspace's plan doesn't include this; ask its owner.";

const REFUSALS: Record<string, unknown> = {
    feature: { reason: 'PLAN_FEATURE_REQUIRED', feature: 'STRESS_TEST', plan: 'AUTHOR', unlockedBy: 'PRO' },
    limit: { reason: 'PLAN_LIMIT_EXCEEDED', limit: 'QUESTIONS_PER_MONTH', plan: 'FREE', unlockedBy: 'AUTHOR', allows: 150, current: 150 },
    readOnly: { reason: 'BOOK_READ_ONLY_ON_PLAN', plan: 'FREE', unlockedBy: 'AUTHOR', allows: 1, current: 2 },
};

function Refusals() {
    const message = usePlanRefusalMessage();
    return (
        <ul>
            {Object.entries(REFUSALS).map(([key, details]) => (
                <li key={key} data-testid={`refusal-${key}`}>
                    {message(details)}
                </li>
            ))}
            <li data-testid="refusal-sample">{message({ reason: 'SAMPLE_BOOK_READ_ONLY' })}</li>
            <li data-testid="refusal-other">{String(message({ reason: 'VERSION_CONFLICT' }))}</li>
        </ul>
    );
}

function asViewer(collaborator: boolean | null, node: ReactNode) {
    return render(collaborator === null ? <>{node}</> : <ViewerScopeProvider collaborator={collaborator}>{node}</ViewerScopeProvider>);
}

describe.each([
    ['a full member (no provider)', null],
    ['the owner or a full member', false],
])('%s', (_label, collaborator) => {
    it('sees the plan that unlocks a gated control, and See plans when they may open Billing', () => {
        asViewer(collaborator, <PlanGate plan="PRO" workspaceSlug="ada" canManageBilling id="gate" />);
        const gate = screen.getByTestId('plan-gate');
        expect(gate).toHaveTextContent('Needs the Pro plan');
        expect(gate).toHaveAttribute('data-plan', 'PRO');
        expect(screen.getByRole('link', { name: 'See plans' })).toHaveAttribute('href', '/w/ada/settings/billing');
        expect(gate).not.toHaveTextContent(ASK_OWNER);
    });

    it('reads plan refusals with the plans named', () => {
        asViewer(collaborator, <Refusals />);
        expect(screen.getByTestId('refusal-feature')).toHaveTextContent('The stress test is part of the Pro plan.');
        expect(screen.getByTestId('refusal-limit')).toHaveTextContent(/Your Free plan's 150 generated questions/);
        expect(screen.getByTestId('refusal-readOnly')).toHaveTextContent(/read-only on your Free plan/);
        for (const key of Object.keys(REFUSALS)) expect(screen.getByTestId(`refusal-${key}`)).not.toHaveTextContent(ASK_OWNER);
        expect(screen.getByTestId('refusal-other')).toHaveTextContent('null');
    });
});

describe('a collaborator', () => {
    it('is told to ask the owner at a gated control: no plan named, no link', () => {
        asViewer(true, <PlanGate plan="PRO" workspaceSlug="ada" canManageBilling id="gate" />);
        const gate = screen.getByTestId('plan-gate');
        expect(gate).toHaveTextContent(ASK_OWNER);
        expect(gate).not.toHaveAttribute('data-plan');
        expect(gate).not.toHaveTextContent(/Free|Author|Pro/);
        expect(screen.queryByRole('link')).toBeNull();
    });

    it('reads every plan refusal as "ask its owner", never a plan name', () => {
        asViewer(true, <Refusals />);
        for (const key of Object.keys(REFUSALS)) {
            const node = screen.getByTestId(`refusal-${key}`);
            expect(node).toHaveTextContent(ASK_OWNER);
            expect(node).not.toHaveTextContent(/Free|Author|Pro/);
        }
        // The sample book's refusal names no plan, and is not a plan the owner could change: it reads as for anyone.
        expect(screen.getByTestId('refusal-sample')).toHaveTextContent(/The sample book is read-only/);
        // Any other refusal is still left to the feature's own wording.
        expect(screen.getByTestId('refusal-other')).toHaveTextContent('null');
    });
});

'use client';

/**
 * What the picture of a model is drawn inside (Phase 14.5): three.js is a large library loaded on demand, and if its file does
 * not come or it throws, the page around it stands and says so. The figures are outside it. The error is never shown.
 */
import { Component, type ReactNode } from 'react';
import { useTranslations } from 'next-intl';
import { Button } from '@/components/ui/button';

function Failed({ onRetry }: { onRetry: () => void }) {
    const t = useTranslations('game.assets.look');
    return (
        <div role="alert" className="flex flex-wrap items-center gap-tight text-sm text-content-default" data-testid="picture-failed">
            <p>{t('failed')}</p>
            <Button variant="secondary" size="sm" onClick={onRetry}>
                {t('tryAgain')}
            </Button>
        </div>
    );
}

export class PictureBoundary extends Component<{ children: ReactNode }, { failed: boolean; attempt: number }> {
    override state = { failed: false, attempt: 0 };
    static getDerivedStateFromError(): { failed: boolean } {
        return { failed: true };
    }
    override render() {
        if (this.state.failed) return <Failed onRetry={() => this.setState((s) => ({ failed: false, attempt: s.attempt + 1 }))} />;
        return <div key={this.state.attempt}>{this.props.children}</div>;
    }
}
